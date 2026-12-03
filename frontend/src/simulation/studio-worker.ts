import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { StudioBehaviorRuntime } from '../studio/behavior-runtime';
import {
  StudioScoreRuntime,
  studioScoreTicksPerSecond,
  type StudioScoreIntent,
  type StudioScorePosition,
  type StudioScoreProjection,
} from '../studio/score-runtime';
import { SimulationEngine, type SimulationQueueChange } from './engine';
import type { StudioQueueSignals, StudioRunCapture, StudioRunState } from './protocol';

const ticksPerMillisecond = studioScoreTicksPerSecond / 1000;
const nativeTick = (seconds: number) => Math.round(seconds * 1000) * ticksPerMillisecond;
const limits = {
  boundariesPerSlice: 64,
  nativeEventsPerSlice: 512,
  pendingInputs: 256,
  signalsPerBoundary: 256,
};

interface Boundary {
  tick: number;
  native: boolean;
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
  private score: StudioScoreRuntime;
  private behaviors: StudioBehaviorRuntime | undefined;
  private engine: SimulationEngine;
  private status: StudioRunState['status'] = 'paused';
  private completedThrough = -1;
  private boundary: Boundary | undefined;
  private pressureHigh = false;
  private pending: { tick: number; intent: StudioScoreIntent }[] = [];
  private pauseRequested = false;
  private preview: StudioScoreProjection | undefined;
  private pendingPreview: StudioScoreProjection | undefined;
  private message: string | undefined;

  constructor(capture: StudioRunCapture) {
    this.capture = structuredClone(capture);
    if (this.capture.project.schemaVersion !== 1)
      throw new Error('Unsupported Studio project version.');
    if (this.capture.queueSignals) validateQueueSignals(this.capture.queueSignals);
    this.behaviors = this.createBehaviors();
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
      pendingInputs: this.pending.length,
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

  input(intent: StudioScoreIntent) {
    if (this.status === 'completed' || this.status === 'failed') {
      throw new Error('Reset this Studio run before sending more inputs.');
    }
    const tick = (this.boundary?.tick ?? this.completedThrough) + 1;
    if (tick > this.horizonTick) throw new Error('Studio has no remaining input boundaries.');
    if (this.pending.length >= limits.pendingInputs) throw new Error('Studio input queue is full.');
    this.pending.push({ tick, intent: structuredClone(intent) });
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
    this.dispose();
    this.behaviors = behaviors;
    this.score = score;
    this.engine = engine;
    this.status = 'paused';
    this.completedThrough = -1;
    this.pressureHigh = false;
    this.message = undefined;
  }

  dispose() {
    this.engine.stop();
    this.boundary = undefined;
    this.pending = [];
    this.pauseRequested = false;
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
      const tick =
        this.boundary?.tick ??
        Math.min(
          delegate ?? Infinity,
          this.score.nextBoundaryTick() ?? Infinity,
          this.pending[0]?.tick ?? Infinity,
          this.horizonTick,
        );
      if (tick > target) {
        this.completedThrough = target;
        return true;
      }
      this.boundary ??= {
        tick,
        native: tick === delegate,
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
    if (this.pauseRequested && this.running) this.status = 'paused';
    this.pauseRequested = false;
  }

  private finishScorePhase({ tick, signals }: Boundary) {
    let inputCount = 0;
    while (this.pending[inputCount]?.tick === tick) inputCount++;
    const inputs = this.pending.splice(0, inputCount).map(({ intent }) => intent);

    // Queue observations arrive in native event order. Accepted inputs keep their own order.
    if (signals.length || inputs.length || this.score.nextBoundaryTick() === tick) {
      const { snapshot } = this.score.step(tick, [...signals, ...inputs]);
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
