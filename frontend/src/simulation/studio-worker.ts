import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { StudioBehaviorRuntime } from '../studio/behavior-runtime';
import type { StudioChartBinding } from '../studio/document';
import { studioPhysicsStepTicks } from '../studio/physics-definition';
import type { StudioPhysicsRuntime, StudioPhysicsContact } from '../studio/physics-runtime';
import {
  StudioScoreRuntime,
  studioScoreTicksPerSecond,
  type StudioScoreBoundaryIntent,
  type StudioScoreIntent,
  type StudioScorePosition,
  type StudioScoreProjection,
} from '../studio/score-runtime';
import { SimulationEngine, type SimulationQueueChange } from './engine';
import type {
  StudioQueueSignals,
  StudioRunCapture,
  StudioRunState,
  StudioRuntimeIntent,
} from './protocol';
import { BoundedRing } from './ring';

const ticksPerMillisecond = studioScoreTicksPerSecond / 1000;
const nativeTick = (seconds: number) => Math.round(seconds * 1000) * ticksPerMillisecond;
const limits = {
  boundariesPerSlice: 64,
  nativeEventsPerSlice: 512,
  pendingInputs: 256,
  runInputs: 4_096,
  signalsPerBoundary: 256,
  physicsContacts: 512,
};

interface Boundary {
  tick: number;
  native: boolean;
  physics: boolean;
  signals: StudioScoreIntent[];
  signalOverflow: boolean;
  closeReserve: boolean;
}

function validateQueueSignals(config: StudioQueueSignals) {
  if (
    !Number.isSafeInteger(config.lower) ||
    !Number.isSafeInteger(config.upper) ||
    config.lower < 0 ||
    config.upper <= config.lower
  ) {
    throw new Error('Queue signal thresholds require whole numbers with 0 ≤ lower < upper.');
  }
  if (
    config.upSignal === config.downSignal ||
    [config.upSignal, config.downSignal].some(
      (name) =>
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > BEHAVIOR_LIMITS.messageLength ||
        /\p{Cc}/u.test(name),
    )
  ) {
    throw new Error(
      'Choose two different, nonempty queue signal names without control characters.',
    );
  }
}

/** One Studio run in the existing worker. The worker's timer only supplies advancement targets. */
export class StudioWorkerRun {
  readonly horizonTick: number;
  private readonly capture: StudioRunCapture;
  private readonly chartActivations: ReadonlyMap<string, StudioChartBinding>;
  private score: StudioScoreRuntime;
  private behaviors: StudioBehaviorRuntime | undefined;
  private physics: StudioPhysicsRuntime | undefined;
  private physicsTick = 0;
  private contacts = new BoundedRing<StudioPhysicsContact>(limits.physicsContacts);
  private engine: SimulationEngine;
  private status: StudioRunState['status'] = 'paused';
  private completedThrough = -1;
  private boundary: Boundary | undefined;
  private pressureHigh = false;
  private pending: { tick: number; intent: StudioRuntimeIntent }[] = [];
  private inputs: StudioRunState['inputs'] = [];
  private pauseRequested = false;
  private pauseAfterTick: number | undefined;
  private preview: StudioScoreProjection | undefined;
  private pendingPreview: StudioScoreProjection | undefined;
  private message: string | undefined;

  constructor(
    capture: StudioRunCapture,
    private readonly physicsRuntime?: typeof StudioPhysicsRuntime,
  ) {
    this.capture = structuredClone(capture);
    if (this.capture.project.schemaVersion !== 1)
      throw new Error('Unsupported Studio project version.');
    this.chartActivations = new Map(
      this.capture.project.chartBindings?.map((binding) => [binding.nodeId, binding]),
    );
    if (this.capture.queueSignals) validateQueueSignals(this.capture.queueSignals);
    this.behaviors = this.createBehaviors();
    this.physics = this.createPhysics();
    this.score = this.createScore(this.behaviors);
    this.engine = this.createEngine();
    this.horizonTick = nativeTick(this.engine.options.durationSeconds);
  }

  get running() {
    return this.status === 'running';
  }

  get canPublish() {
    return !this.boundary;
  }

  get tick() {
    return Math.max(0, this.completedThrough);
  }

  state(): StudioRunState {
    if (!this.canPublish) throw new Error('Studio is still finishing its current boundary.');
    return {
      status: this.status,
      tick: this.tick,
      horizonTick: this.horizonTick,
      model: this.engine.state(),
      score: this.score.snapshot(),
      trace: this.score.trace(),
      ...(this.behaviors ? { behaviors: this.behaviors.snapshot() } : {}),
      ...(this.physics
        ? {
            physics: {
              ...this.physics.snapshot(),
              contacts: structuredClone(this.contacts.values()),
            },
          }
        : {}),
      pendingInputs: this.pending.length,
      inputs: structuredClone(this.inputs),
      ...(this.preview ? { preview: structuredClone(this.preview) } : {}),
      ...(this.message ? { message: this.message } : {}),
    };
  }

  play() {
    if (this.preview || this.pendingPreview)
      throw new Error('Leave Studio preview before playing.');
    if (this.status === 'paused') this.status = 'running';
    this.pauseRequested = false;
  }

  pause() {
    if (!this.running) return;
    if (this.boundary) this.pauseRequested = true;
    else this.status = 'paused';
  }

  input(intent: StudioRuntimeIntent) {
    if (this.status === 'completed' || this.status === 'failed') {
      throw new Error('Reset this Studio run before sending more inputs.');
    }
    if (intent.kind === 'chart-activate' && !this.chartActivations.has(intent.nodeId)) {
      throw new Error('This Chart node has no Score activation binding in the captured run.');
    }
    const tick = (this.boundary?.tick ?? this.completedThrough) + 1;
    if (tick > this.horizonTick) throw new Error('Studio has no remaining input boundaries.');
    if (this.pending.length >= limits.pendingInputs) throw new Error('Studio input queue is full.');
    if (this.inputs.length + this.pending.length >= limits.runInputs)
      throw new Error(
        `Studio reached the ${limits.runInputs} input limit. Reset before adding input.`,
      );
    this.pending.push({ tick, intent: structuredClone(intent) });
    return tick;
  }

  enterExplainMarker(markerId: string | undefined, pause: boolean) {
    if (markerId !== undefined && !this.capture.project.markers?.some(({ id }) => id === markerId))
      throw new Error('Choose a Score marker from the captured run.');
    const tick =
      markerId === undefined
        ? (this.boundary?.tick ?? this.completedThrough) + 1
        : this.input({ kind: 'goto', markerId });
    this.leavePreview();
    this.play();
    this.pauseAfterTick = pause ? tick : undefined;
  }

  seekPreview(position: StudioScorePosition) {
    const preview = this.score.seekPreview(position);
    this.pause();
    if (this.boundary) this.pendingPreview = preview;
    else this.preview = preview;
  }

  leavePreview() {
    this.preview = undefined;
    this.pendingPreview = undefined;
  }

  reset() {
    const behaviors = this.createBehaviors();
    const score = this.createScore(behaviors);
    const engine = this.createEngine();
    const physics = this.createPhysics();
    this.dispose();
    this.behaviors = behaviors;
    this.score = score;
    this.engine = engine;
    this.physics = physics;
    this.physicsTick = 0;
    this.contacts = new BoundedRing(limits.physicsContacts);
    this.status = 'paused';
    this.completedThrough = -1;
    this.pressureHigh = false;
    this.inputs = [];
    this.message = undefined;
  }

  dispose() {
    this.engine.stop();
    this.physics = undefined;
    this.boundary = undefined;
    this.pending = [];
    this.pauseRequested = false;
    this.pauseAfterTick = undefined;
    this.leavePreview();
  }

  /** True when the target or any requested pause has been reached. False means yield and retry. */
  advance(targetTick: number): boolean {
    if (
      !Number.isSafeInteger(targetTick) ||
      targetTick < Math.max(this.tick, this.boundary?.tick ?? 0)
    ) {
      throw new RangeError('Studio requires a monotone integer tick.');
    }
    const target = Math.min(targetTick, this.horizonTick);
    for (let count = 0; this.running && count < limits.boundariesPerSlice; count++) {
      const delegate = this.nextNativeTick();
      const physics = this.physics ? this.physicsTick + studioPhysicsStepTicks : Infinity;
      const tick =
        this.boundary?.tick ??
        Math.min(
          delegate ?? Infinity,
          physics,
          this.score.nextBoundaryTick() ?? Infinity,
          this.pending[0]?.tick ?? Infinity,
          this.pauseAfterTick ?? Infinity,
          this.horizonTick,
        );
      if (tick > target) {
        this.completedThrough = target;
        return true;
      }
      this.boundary ??= {
        tick,
        native: tick === delegate,
        physics: tick === physics,
        signals: [],
        signalOverflow: false,
        closeReserve: false,
      };
      if (
        this.boundary.native &&
        !this.engine.advance(
          tick / studioScoreTicksPerSecond,
          limits.nativeEventsPerSlice,
          tick === this.horizonTick,
        )
      ) {
        return false;
      }
      this.finishBoundary(this.boundary);
      if (this.completedThrough === target) return true;
    }
    return !this.running;
  }

  private createScore(behaviors?: StudioBehaviorRuntime) {
    return new StudioScoreRuntime(this.capture.project, {
      start: this.capture.start,
      onArrival: behaviors ? (arrival, depth) => behaviors.arrive(arrival, depth) : undefined,
    });
  }

  private createBehaviors() {
    const sources = this.capture.behaviorSources;
    return sources?.length ? new StudioBehaviorRuntime(this.capture.project, sources) : undefined;
  }

  private createPhysics() {
    const { physics, bodies } = this.capture.project;
    if (!physics || !bodies?.length) return;
    if (!this.physicsRuntime) throw new Error('Physics playback requires Studio development mode.');
    return new this.physicsRuntime(physics, bodies);
  }

  private createEngine() {
    return new SimulationEngine(
      this.capture.model,
      this.capture.options,
      [],
      this.capture.queueSignals ? (change) => this.observeQueueChange(change) : undefined,
    );
  }

  private nextNativeTick(): number | undefined {
    const status = this.engine.getStatus();
    if (status === 'completed' || status === 'failed' || status === 'stopped') return undefined;
    if (status === 'ready') return 0;
    const eventTime = this.engine.nextEventTime();
    return eventTime === undefined
      ? this.horizonTick
      : Math.min(this.horizonTick, nativeTick(eventTime));
  }

  private observeQueueChange({ length }: SimulationQueueChange) {
    const config = this.capture.queueSignals!;
    const boundary = this.boundary;
    if (!boundary) return;
    const crossing = this.pressureHigh ? length < config.lower : length > config.upper;
    if (!crossing) return;
    this.pressureHigh = !this.pressureHigh;
    boundary.closeReserve = !this.pressureHigh;
    if (boundary.signals.length === limits.signalsPerBoundary) boundary.signalOverflow = true;
    else
      boundary.signals.push({
        kind: 'signal',
        signal: this.pressureHigh ? config.upSignal : config.downSignal,
      });
  }

  private finishBoundary(boundary: Boundary) {
    this.boundary = undefined;
    this.completedThrough = boundary.tick;
    const reserveNode = this.capture.queueSignals?.closeReserveNodeId;
    if (boundary.closeReserve && reserveNode) this.engine.closeReserveSlot(reserveNode);
    if (this.engine.getStatus() === 'failed') {
      this.fail(this.engine.state().message ?? 'The simulation model failed.');
    } else if (boundary.signalOverflow) {
      this.fail(
        `Studio exceeded ${limits.signalsPerBoundary} queue signals at tick ${boundary.tick}.`,
      );
    } else {
      this.finishScorePhase(boundary);
    }

    if (this.pendingPreview) this.preview = this.pendingPreview;
    this.pendingPreview = undefined;
    const pauseAtMarker = this.pauseAfterTick !== undefined && boundary.tick >= this.pauseAfterTick;
    if ((this.pauseRequested || pauseAtMarker) && this.running) this.status = 'paused';
    if (pauseAtMarker) this.pauseAfterTick = undefined;
    this.pauseRequested = false;
  }

  private takeScoreInputs(tick: number): StudioScoreBoundaryIntent[] {
    let inputCount = 0;
    while (this.pending[inputCount]?.tick === tick) inputCount++;
    return this.pending.splice(0, inputCount).map(({ intent }) => {
      const entry = { tick, sequence: this.inputs.length + 1, intent };
      if (intent.kind !== 'chart-activate') {
        this.inputs.push(entry);
        return intent;
      }
      // Input admission already checked against this immutable binding index.
      const { id: bindingId, action } = this.chartActivations.get(intent.nodeId)!;
      const chartActivation = { nodeId: intent.nodeId, bindingId };
      this.inputs.push({
        ...entry,
        chartActivation: { ...chartActivation, markerId: action.markerId },
      });
      return { ...action, chartActivation };
    });
  }

  private finishScorePhase({ tick, signals, physics }: Boundary) {
    const inputs = this.takeScoreInputs(tick);
    let contactSignals: string[] = [];
    if (physics && this.physics) {
      const contacts = this.physics.step(tick);
      this.physicsTick = tick;
      for (const contact of contacts) this.contacts.push(contact);
      const effects = contacts.length
        ? this.behaviors?.contacts(contacts, this.score.snapshot())
        : undefined;
      if (effects?.fault) {
        this.fail(effects.fault);
        return;
      }
      contactSignals = effects?.signals ?? [];
    }

    // Queue observations arrive in native event order. Accepted inputs keep their own order.
    if (
      signals.length ||
      inputs.length ||
      contactSignals.length ||
      this.score.nextBoundaryTick() === tick
    ) {
      const { snapshot } = this.score.step(tick, [...signals, ...inputs], contactSignals);
      if (snapshot.fault) {
        this.fail(snapshot.fault.message);
        return;
      }
    }
    if (tick === this.horizonTick) {
      // The captured Studio horizon also bounds an unfinished native drain.
      this.engine.stop();
      this.status = 'completed';
    }
  }

  private fail(message: string) {
    this.status = 'failed';
    this.message = message;
    this.pending = [];
  }
}
