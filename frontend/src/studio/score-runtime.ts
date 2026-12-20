import type { ScorePuppets } from './score-puppets';
import { BoundedRing } from '../simulation/ring';
import type { StudioSpriteActivationInput } from '../behaviors/language';
import type {
  StudioBehaviorFault,
  StudioBehaviorRuntime,
  StudioBehaviorScoreIntent,
  StudioSequenceContinuation,
  StudioPhysicsContactCause,
  StudioPhysicsContactSignal,
  StudioSpriteMessageSignal,
} from './behavior-runtime';
import type { Scene, ScoreChannel, ScoreSpan } from './document';
import {
  indexStudioTempoPoints,
  studioScoreFrameTicks,
  studioTempoRateAt,
  studioTempoRates,
  type StudioTempoPoint,
} from './score-tempo';

export { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

export const studioScoreLimits = {
  cueHopsPerTick: 64,
  sequenceDepth: 32,
  traceRows: 4_096,
} as const;

export interface StudioScorePosition {
  sceneId: string;
  frame: number;
}

export interface StudioScoreLoopRange {
  sceneId: string;
  firstFrame: number;
  endFrame: number;
}

export function validStudioLoopRange(range: StudioScoreLoopRange, frameCount: number | undefined) {
  return (
    frameCount !== undefined &&
    Number.isSafeInteger(range.firstFrame) &&
    Number.isSafeInteger(range.endFrame) &&
    range.firstFrame >= 0 &&
    range.firstFrame < range.endFrame &&
    range.endFrame <= frameCount
  );
}

export type StudioScoreStart = StudioScorePosition | { markerId: string };

export function sameStudioScoreStart(left?: StudioScoreStart, right?: StudioScoreStart) {
  if (!left || !right) return left === right;
  if ('markerId' in left) return 'markerId' in right && left.markerId === right.markerId;
  return !('markerId' in right) && left.sceneId === right.sceneId && left.frame === right.frame;
}

export interface StudioMarker extends StudioScorePosition {
  id: string;
  name: string;
}

export interface StudioScoreCue extends StudioScorePosition {
  id: string;
  action:
    | { kind: 'goto' | 'loop'; markerId: string }
    | { kind: 'wait'; signal: string; markerId?: string };
}

export interface StudioScoreProgram {
  scenes: readonly Scene[];
  channels?: readonly ScoreChannel[];
  spans?: readonly ScoreSpan[];
  markers?: readonly StudioMarker[];
  cues?: readonly StudioScoreCue[];
  tempoPoints?: readonly StudioTempoPoint[];
}

export function resolveStudioScoreStartPosition(
  program: Pick<StudioScoreProgram, 'scenes' | 'markers'>,
  start?: StudioScoreStart,
): StudioScorePosition | undefined {
  if (start) {
    return 'markerId' in start ? program.markers?.find(({ id }) => id === start.markerId) : start;
  }
  const [scene] = program.scenes;
  return scene && { sceneId: scene.id, frame: 0 };
}

// Private to the running Score. Never use a return address as a public position:
// its saved local values belong only to the caller and replay verification.
type SequenceReturn = StudioScorePosition & { continuation?: StudioSequenceContinuation };

type StudioScoreGoto = { kind: 'goto'; markerId: string };
export type StudioScoreNavigation =
  | StudioScoreGoto
  | ({ kind: 'frame' | 'marker-loop' } & StudioScorePosition)
  | { kind: 'play'; markerId: string; resumeAt: SequenceReturn }
  | { kind: 'return' };
export type StudioScoreBehaviorEffect =
  | StudioPhysicsContactSignal
  | StudioSpriteMessageSignal
  | StudioScoreNavigation;

export type StudioScoreIntent =
  | { kind: 'hold' }
  | { kind: 'resume' }
  | { kind: 'next' }
  | { kind: 'step-forward' }
  | { kind: 'step-backward' }
  | ({ kind: 'loop-range' } & StudioScoreLoopRange)
  | { kind: 'clear-loop' }
  | StudioScoreGoto
  | { kind: 'signal'; signal: string; arrivalOrdinal?: number };

export interface StudioChartActivation {
  nodeId: string;
  bindingId: string;
}

export interface StudioSpriteActivationIntent {
  kind: 'sprite-activate';
  spriteId: string;
  input: StudioSpriteActivationInput;
}

export type StudioScoreBoundaryIntent =
  | Exclude<StudioScoreIntent, StudioScoreGoto>
  | (StudioScoreGoto & { chartActivation?: StudioChartActivation })
  | StudioSpriteActivationIntent;

export interface StudioScoreWait {
  cueId: string;
  signal: string;
  markerId?: string;
  arrivalOrdinal: number;
}

export interface StudioScoreFault {
  code: 'invalid-marker' | 'cue-hop-limit' | 'tick-overflow' | 'behavior-limit' | 'sequence-limit';
  message: string;
  markerId?: string;
  cueId?: string;
  behavior?: StudioBehaviorFault;
}

export interface StudioScoreProjection {
  position: StudioScorePosition;
  activeSpanIds: string[];
  activeSpriteIds: string[];
}

export interface StudioScoreSnapshot extends StudioScoreProjection {
  tick: number;
  arrivalOrdinal: number;
  started: boolean;
  held: boolean;
  waits: StudioScoreWait[];
  loopRange?: StudioScoreLoopRange;
  nextBoundaryTick?: number;
  sequenceDepth?: number;
  fault?: StudioScoreFault;
}

type ArrivalCause =
  | { via: 'start'; markerId?: string }
  | { via: 'automatic' | 'next' | 'step-forward' | 'step-backward' | 'range-loop' }
  | { via: 'play'; markerId: string }
  | { via: 'return' | 'frame' }
  | { via: 'marker-loop'; markerId?: string }
  | { via: 'goto'; markerId: string; cueId?: string; chartActivation?: StudioChartActivation }
  | { via: 'loop' | 'signal'; markerId: string; cueId: string };

type TraceDetail =
  | ({ kind: 'arrival'; enteredSpanIds: string[]; exitedSpanIds: string[] } & ArrivalCause)
  | { kind: 'cue'; cueId: string; action: StudioScoreCue['action'] }
  | { kind: 'signal'; signal: string; outcome: 'matched' | 'ignored'; cueId?: string }
  | { kind: 'control'; control: 'hold' | 'resume' }
  | {
      kind: 'spriteActivation';
      spriteId: string;
      input: StudioSpriteActivationInput;
      outcome: 'handled' | 'inactive';
    }
  | { kind: 'error'; fault: StudioScoreFault };

export type StudioScoreTraceRow = TraceDetail & {
  tick: number;
  sequence: number;
  position: StudioScorePosition;
  arrivalOrdinal: number;
};

export interface StudioScoreStep {
  snapshot: StudioScoreSnapshot;
  events: StudioScoreTraceRow[];
  /** On fault, the number of supplied intents reached, including the triggering intent. */
  processedIntents?: number;
}

/** Extra dispatch context stays out of the retained Score trace. */
export type StudioScoreArrival = Extract<StudioScoreTraceRow, { kind: 'arrival' }> & {
  previousPosition?: StudioScorePosition;
  activeSpanIds: readonly string[];
  authored?: StudioScoreProjection;
  continuation?: StudioSequenceContinuation;
  hasCaller?: boolean;
};

type ScoreBehaviorCause = {
  contact?: StudioPhysicsContactCause;
  fromMessage?: true;
  automaticArrivalUsed?: true;
};

type ArrivalHandler = (
  arrival: StudioScoreArrival,
  depth: number,
  contactCause?: StudioPhysicsContactCause,
) => { signals: (string | StudioScoreNavigation)[]; fault?: StudioBehaviorFault };
type ActivationHandler = (
  intent: StudioSpriteActivationIntent,
  snapshot: StudioScoreSnapshot,
) => {
  activated: boolean;
  scoreIntents: StudioBehaviorScoreIntent[];
  fault?: StudioBehaviorFault;
};

type CueJump = {
  kind: 'cue-jump';
  via: 'goto' | 'loop';
  cueId: string;
  markerId: string;
  depth: number;
  behaviorCause?: ScoreBehaviorCause;
};
type BehaviorJump = {
  kind: 'behavior-jump';
  action: StudioScoreNavigation;
  depth: number;
  behaviorCause?: ScoreBehaviorCause;
};
type BehaviorSignal = {
  kind: 'behavior-signal';
  signal: string;
  depth: number;
  arrivalOrdinal: number;
  behaviorCause?: ScoreBehaviorCause;
};

type FrameNavigation = Pick<StudioBehaviorRuntime, 'canNavigateOnExit' | 'exitForAdvance'>;

interface Boundary {
  exitSignals?: string[];
  work: (StudioScoreBoundaryIntent | CueJump | BehaviorSignal | BehaviorJump)[];
  events: StudioScoreTraceRow[];
  cueHops: number;
}

/** Score phase only. The worker owns clock advancement, pause and accepted input order. */
export class StudioScoreRuntime {
  private readonly scenes = new Map<string, number>();
  private readonly markers = new Map<string, StudioScorePosition>();
  private readonly cues = new Map<string, Map<number, StudioScoreCue[]>>();
  private readonly spans = new Map<string, ScoreSpan[]>();
  private readonly tempoPoints: ReadonlyMap<string, readonly StudioTempoPoint[]>;
  private readonly initial: StudioScoreProjection;
  private readonly initialMarker?: string;
  private readonly initialHold: boolean;
  private readonly puppets?: ScorePuppets;
  private readonly onArrival: ArrivalHandler | undefined;
  private readonly frameNavigation?: FrameNavigation;
  private readonly onSpriteActivation: ActivationHandler | undefined;

  private projection: StudioScoreProjection;
  private log = new BoundedRing<StudioScoreTraceRow>(studioScoreLimits.traceRows);
  private liveWaits: StudioScoreWait[] = [];
  private readonly returns: SequenceReturn[] = [];
  private tick = 0;
  private openingTick = 0;
  private sequence = 0;
  private arrivalOrdinal = 0;
  private held: boolean;
  private loopRange?: StudioScoreLoopRange;
  private automaticTick: number | undefined;
  private automaticBehaviorCause: { cause: ScoreBehaviorCause; depth: number } | undefined;
  private fault: StudioScoreFault | undefined;

  constructor(
    program: StudioScoreProgram,
    options: {
      start?: StudioScoreStart;
      held?: boolean;
      puppets?: ScorePuppets;
      onArrival?: ArrivalHandler;
      frameNavigation?: FrameNavigation;
      onSpriteActivation?: ActivationHandler;
    } = {},
  ) {
    this.puppets = options.puppets;
    this.onArrival = options.onArrival;
    this.frameNavigation = options.frameNavigation;
    this.onSpriteActivation = options.onSpriteActivation;
    for (const scene of program.scenes) {
      if (!Number.isSafeInteger(scene.frameCount) || scene.frameCount < 1) {
        throw new RangeError(`Score scene "${scene.id}" requires a positive integer frame count.`);
      }
      if (this.scenes.has(scene.id)) throw new Error(`Duplicate Score scene "${scene.id}".`);
      this.scenes.set(scene.id, scene.frameCount);
    }
    this.tempoPoints = indexStudioTempoPoints(program.tempoPoints);
    for (const points of this.tempoPoints.values()) {
      for (const [index, point] of points.entries()) {
        this.checkedPosition(point);
        if (!studioTempoRates.includes(point.rate))
          throw new RangeError(`Unsupported Score tempo rate "${point.rate}".`);
        if (points[index - 1]?.frame === point.frame)
          throw new Error(
            `Duplicate Score tempo at frame ${point.frame} in scene "${point.sceneId}".`,
          );
      }
    }
    for (const marker of program.markers ?? []) {
      if (this.markers.has(marker.id)) throw new Error(`Duplicate Score marker "${marker.id}".`);
      this.markers.set(marker.id, this.checkedPosition(marker));
    }
    for (const cue of program.cues ?? []) {
      this.checkedPosition(cue);
      if (cue.action.markerId !== undefined && !this.markers.has(cue.action.markerId)) {
        throw new Error(`Score cue "${cue.id}" points to unknown marker "${cue.action.markerId}".`);
      }
      const sceneCues = this.cues.get(cue.sceneId) ?? new Map<number, StudioScoreCue[]>();
      const frameCues = sceneCues.get(cue.frame) ?? [];
      frameCues.push({ ...cue, action: { ...cue.action } });
      sceneCues.set(cue.frame, frameCues);
      this.cues.set(cue.sceneId, sceneCues);
    }

    const channelSpans = new Map<string, ScoreSpan[]>();
    for (const span of program.spans ?? []) {
      const spans = channelSpans.get(span.channelId) ?? [];
      spans.push({ ...span });
      channelSpans.set(span.channelId, spans);
    }
    for (const channel of program.channels ?? []) {
      const spans = this.spans.get(channel.sceneId) ?? [];
      for (const span of channelSpans.get(channel.id) ?? []) spans.push(span);
      this.spans.set(channel.sceneId, spans);
    }

    const firstScene = program.scenes[0];
    if (!firstScene) throw new RangeError('Score requires a scene.');
    const start = options.start ?? { sceneId: firstScene.id, frame: 0 };
    if ('markerId' in start) {
      const marker = this.markers.get(start.markerId);
      if (!marker) throw new Error(`Unknown Score start marker "${start.markerId}".`);
      this.initialMarker = start.markerId;
      this.initial = this.seekPreview(marker);
    } else {
      this.initial = this.seekPreview(start);
    }
    this.initialHold = options.held ?? false;
    this.held = this.initialHold;
    this.projection = this.initial;
  }

  nextBoundaryTick(): number | undefined {
    if (this.fault) return undefined;
    return this.started ? this.automaticTick : this.openingTick;
  }

  get started(): boolean {
    return this.arrivalOrdinal > 0;
  }

  deferForPausedExplore(fromTick: number, throughTick: number) {
    if (!this.started) this.openingTick = throughTick + 1;
    else if (this.automaticTick !== undefined) this.automaticTick += throughTick - fromTick;
  }

  get pendingAutomaticBehaviorCause() {
    return this.automaticBehaviorCause;
  }

  clearPendingAutomaticBehaviorCause() {
    this.automaticBehaviorCause = undefined;
  }

  private liveProjection() {
    return this.puppets?.project(this.projection) ?? this.projection;
  }

  snapshot(): StudioScoreSnapshot {
    const nextBoundaryTick = this.nextBoundaryTick();
    return {
      ...structuredClone(this.liveProjection()),
      tick: this.tick,
      arrivalOrdinal: this.arrivalOrdinal,
      started: this.started,
      held: this.held,
      waits: structuredClone(this.liveWaits),
      ...(this.returns.length && { sequenceDepth: this.returns.length }),
      ...(this.loopRange && { loopRange: { ...this.loopRange } }),
      ...(nextBoundaryTick === undefined ? {} : { nextBoundaryTick }),
      ...(this.fault ? { fault: structuredClone(this.fault) } : {}),
    };
  }

  // Two runs at the same depth can have different destinations waiting.
  replayReturns() {
    return structuredClone(this.returns);
  }

  trace(): StudioScoreTraceRow[] {
    return structuredClone(this.log.values());
  }

  seekPreview(position: StudioScorePosition): StudioScoreProjection {
    return this.project(this.checkedPosition(position));
  }

  reset(): StudioScoreSnapshot {
    this.puppets?.clear();
    this.projection = this.initial;
    this.loopRange = undefined;
    this.log = new BoundedRing(studioScoreLimits.traceRows);
    this.liveWaits = [];
    this.returns.length = 0;
    this.tick = 0;
    this.openingTick = 0;
    this.sequence = 0;
    this.arrivalOrdinal = 0;
    this.held = this.initialHold;
    this.automaticTick = undefined;
    this.clearPendingAutomaticBehaviorCause();
    this.fault = undefined;
    return this.snapshot();
  }

  /** Process one worker boundary. Every due Score frame must be visited explicitly. */
  step(
    tick: number,
    intents: readonly StudioScoreBoundaryIntent[] = [],
    behaviorEffects: readonly StudioScoreBehaviorEffect[] = [],
  ): StudioScoreStep {
    if (this.fault) return { snapshot: this.snapshot(), events: [], processedIntents: 0 };
    if (!Number.isSafeInteger(tick) || tick < 0 || (this.arrivalOrdinal > 0 && tick <= this.tick)) {
      throw new RangeError('Score requires a new, nonnegative integer boundary tick.');
    }
    const due = this.nextBoundaryTick();
    if (!this.started && tick < this.openingTick)
      throw new RangeError(`Score opening at ${this.openingTick} is still deferred.`);
    if (due !== undefined && tick > due)
      throw new RangeError(`Score boundary ${due} is still due.`);
    this.tick = tick;
    const boundary: Boundary = {
      work: [
        ...intents,
        ...behaviorEffects.map((signal): BehaviorSignal | BehaviorJump => {
          if ('kind' in signal) return { kind: 'behavior-jump', action: signal, depth: 1 };
          const fromMessage = 'depth' in signal;
          return {
            kind: 'behavior-signal',
            signal: signal.signal,
            depth: fromMessage ? signal.depth : 1,
            arrivalOrdinal: this.arrivalOrdinal,
            behaviorCause: { contact: signal.cause, ...(fromMessage ? { fromMessage: true } : {}) },
          };
        }),
      ],
      events: [],
      cueHops: 0,
    };

    // Opening directly on a selection dispatches startMovie only once and skips
    // unrelated frame scripts and cues at the original opening position.
    const openingLoop = !this.started && intents.find((item) => item.kind === 'loop-range');
    if (!this.started) {
      const markerId = !openingLoop && this.initialMarker;
      const position = openingLoop ? this.setLoop(openingLoop) : this.initial.position;
      this.arrive(boundary, position, {
        via: 'start',
        ...(markerId ? { markerId } : {}),
      });
    }
    let cursor = 0;
    while (!this.fault) {
      if (cursor < boundary.work.length) {
        const input = boundary.work[cursor++];
        if (input !== openingLoop) this.apply(boundary, input);
      } else if (this.automaticTick === tick) this.advance(boundary, 'automatic');
      else break;
    }
    const snapshot = this.snapshot();
    return {
      snapshot,
      events: structuredClone(boundary.events),
      ...(snapshot.fault ? { processedIntents: Math.min(cursor, intents.length) } : {}),
    };
  }

  private checkedPosition(position: StudioScorePosition): StudioScorePosition {
    const frameCount = this.scenes.get(position.sceneId);
    if (frameCount === undefined)
      throw new RangeError(`Unknown Score scene "${position.sceneId}".`);
    if (
      !Number.isSafeInteger(position.frame) ||
      position.frame < 0 ||
      position.frame >= frameCount
    ) {
      throw new RangeError(`Frame ${position.frame} is outside Score scene "${position.sceneId}".`);
    }
    return { sceneId: position.sceneId, frame: position.frame };
  }

  private project(position: StudioScorePosition): StudioScoreProjection {
    const spans = (this.spans.get(position.sceneId) ?? []).filter(
      (span) => span.firstFrame <= position.frame && position.frame < span.endFrame,
    );
    return {
      position,
      activeSpanIds: spans.map((span) => span.id),
      activeSpriteIds: [...new Set(spans.map((span) => span.spriteId))],
    };
  }

  private record<Detail extends TraceDetail>(boundary: Boundary, detail: Detail) {
    const row = {
      ...detail,
      tick: this.tick,
      sequence: ++this.sequence,
      position: this.projection.position,
      arrivalOrdinal: this.arrivalOrdinal,
    };
    this.log.push(row);
    boundary.events.push(row);
    return row;
  }

  private fail(boundary: Boundary, fault: StudioScoreFault) {
    this.fault = fault;
    this.automaticTick = undefined;
    this.clearPendingAutomaticBehaviorCause();
    this.record(boundary, { kind: 'error', fault });
  }

  private failBehavior(boundary: Boundary, behavior: StudioBehaviorFault) {
    this.fail(boundary, {
      code: 'behavior-limit',
      message: behavior.message,
      behavior: structuredClone(behavior),
    });
  }

  private setLoop({ sceneId, firstFrame, endFrame }: StudioScoreLoopRange) {
    const range = { sceneId, firstFrame, endFrame };
    if (!validStudioLoopRange(range, this.scenes.get(sceneId)))
      throw new RangeError('Choose a nonempty loop inside one Score scene.');
    this.loopRange = range;
    return { sceneId, frame: firstFrame };
  }

  private schedule(boundary: Boundary) {
    const { sceneId, frame } = this.projection.position;
    this.automaticTick = undefined;
    if (
      this.held ||
      this.liveWaits.length ||
      (!this.loopRange &&
        !this.returns.length &&
        frame + 1 >= this.scenes.get(sceneId)! &&
        !this.frameNavigation?.canNavigateOnExit(this.projection.position))
    )
      return;
    const rate = studioTempoRateAt(this.tempoPoints.get(sceneId), frame);
    const nextTick = this.tick + studioScoreFrameTicks / rate;
    if (Number.isSafeInteger(nextTick)) this.automaticTick = nextTick;
    else
      this.fail(boundary, {
        code: 'tick-overflow',
        message: 'Score reached the logical tick limit.',
      });
  }

  private arrive(
    boundary: Boundary,
    position: StudioScorePosition,
    cause: ArrivalCause,
    depth = 0,
    behaviorCause?: ScoreBehaviorCause,
    continuation?: StudioSequenceContinuation,
  ) {
    this.clearPendingAutomaticBehaviorCause();
    const previous = this.arrivalOrdinal > 0 ? this.liveProjection() : undefined;
    const previousSpans = previous?.activeSpanIds ?? [];
    // Authored cue/marker jumps take precedence over a local playback selection.
    const loop = this.loopRange;
    if (
      loop &&
      (position.sceneId !== loop.sceneId ||
        position.frame < loop.firstFrame ||
        position.frame >= loop.endFrame)
    )
      this.loopRange = undefined;
    this.projection = this.project(position);
    this.arrivalOrdinal++;
    this.liveWaits = [];
    const active = this.liveProjection().activeSpanIds;
    const previousSet = new Set(previousSpans);
    const activeSet = new Set(active);
    const arrival = this.record(boundary, {
      kind: 'arrival',
      ...cause,
      exitedSpanIds: previousSpans.filter((id) => !activeSet.has(id)),
      enteredSpanIds: active.filter((id) => !previousSet.has(id)),
    });
    const effects = this.onArrival?.(
      {
        ...arrival,
        ...(continuation && { continuation, hasCaller: this.returns.length > 0 }),
        previousPosition: previous?.position,
        activeSpanIds: active,
        ...(this.puppets && { authored: this.projection }),
      },
      depth,
      behaviorCause?.contact,
    );
    if (effects?.fault) {
      this.failBehavior(boundary, effects.fault);
      return;
    }

    for (const cue of this.cues.get(position.sceneId)?.get(position.frame) ?? []) {
      const { action } = cue;
      this.record(boundary, { kind: 'cue', cueId: cue.id, action });
      if (action.kind === 'wait') {
        this.liveWaits.push({
          cueId: cue.id,
          signal: action.signal,
          ...(action.markerId === undefined ? {} : { markerId: action.markerId }),
          arrivalOrdinal: this.arrivalOrdinal,
        });
      } else {
        if (boundary.cueHops >= studioScoreLimits.cueHopsPerTick) {
          this.fail(boundary, {
            code: 'cue-hop-limit',
            message: `Score exceeded ${studioScoreLimits.cueHopsPerTick} cue jumps at tick ${this.tick}.`,
            cueId: cue.id,
            markerId: action.markerId,
          });
          return;
        }
        boundary.cueHops++;
        boundary.work.push({
          kind: 'cue-jump',
          via: action.kind,
          cueId: cue.id,
          markerId: action.markerId,
          depth,
          behaviorCause,
        });
      }
    }
    // Deliver outgoing signals to the chosen visit, after its cues have opened waits.
    const signals = effects?.signals ?? [];
    if (boundary.exitSignals) {
      signals.unshift(...boundary.exitSignals);
      boundary.exitSignals = undefined;
    }
    for (const effect of signals) {
      const cause = { depth: depth + 1, behaviorCause };
      boundary.work.push(
        typeof effect === 'string'
          ? {
              kind: 'behavior-signal',
              signal: effect,
              arrivalOrdinal: this.arrivalOrdinal,
              ...cause,
            }
          : { kind: 'behavior-jump', action: effect, ...cause },
      );
    }
    this.schedule(boundary);
  }

  private advance(
    boundary: Boundary,
    via: 'automatic' | 'next' | 'step-forward' | 'step-backward',
  ) {
    const { sceneId, frame } = this.projection.position;
    const loop = this.loopRange;
    const adjacent = frame + (via === 'step-backward' ? -1 : 1);
    const target =
      loop && adjacent >= loop.endFrame
        ? loop.firstFrame
        : loop && adjacent < loop.firstFrame
          ? loop.endFrame - 1
          : adjacent;
    const cause = via === 'automatic' ? this.automaticBehaviorCause : undefined;
    const depth = cause?.depth ?? 0;
    const behaviorCause = cause && { ...cause.cause, automaticArrivalUsed: true as const };
    if (via === 'automatic' && this.frameNavigation?.canNavigateOnExit(this.projection.position)) {
      // Consume this boundary even if the last frame's conditional jump falls through.
      this.automaticTick = undefined;
      this.clearPendingAutomaticBehaviorCause();
      const exit = this.frameNavigation.exitForAdvance(this.tick, depth, behaviorCause?.contact);
      if (exit.fault) return this.failBehavior(boundary, exit.fault);
      if (exit.signals.length) boundary.exitSignals = exit.signals;
      if (exit.navigation) return this.scriptJump(boundary, exit.navigation, depth, behaviorCause);
    }
    if (target === this.scenes.get(sceneId) && this.returns.length) {
      this.scriptJump(boundary, { kind: 'return' }, depth, behaviorCause);
    } else if (target >= 0 && target < this.scenes.get(sceneId)!) {
      this.arrive(
        boundary,
        { sceneId, frame: target },
        { via: via === 'automatic' && target !== adjacent ? 'range-loop' : via },
        depth,
        behaviorCause,
      );
    }
  }

  private scriptJump(
    boundary: Boundary,
    action: StudioScoreNavigation,
    depth = 1,
    behaviorCause?: ScoreBehaviorCause,
  ) {
    if (action.kind === 'return' && !this.returns.length) return;
    if (boundary.cueHops >= studioScoreLimits.cueHopsPerTick) {
      this.fail(boundary, {
        code: 'cue-hop-limit',
        message: `Score exceeded ${studioScoreLimits.cueHopsPerTick} marker jumps at tick ${this.tick}.`,
        ...('markerId' in action && { markerId: action.markerId }),
      });
      return;
    }
    boundary.cueHops++;
    if (action.kind === 'return') {
      const { sceneId, frame, continuation } = this.returns.pop()!;
      this.arrive(
        boundary,
        { sceneId, frame },
        { via: 'return' },
        depth,
        behaviorCause,
        continuation,
      );
      return;
    }
    if ('sceneId' in action) {
      const { sceneId, frame } = action;
      if (action.kind === 'frame') {
        this.arrive(boundary, { sceneId, frame }, { via: 'frame' }, depth, behaviorCause);
        return;
      }
      // A marker on this very frame wins. Keep the first authored marker on ties.
      let markerId: string | undefined;
      let target = -1;
      for (const [id, marker] of this.markers) {
        if (marker.sceneId === sceneId && marker.frame <= frame && marker.frame > target) {
          markerId = id;
          target = marker.frame;
        }
      }
      this.arrive(
        boundary,
        { sceneId, frame: Math.max(target, 0) },
        { via: 'marker-loop', ...(markerId && { markerId }) },
        depth,
        behaviorCause,
      );
      return;
    }
    const { markerId } = action;
    if (action.kind === 'play') {
      const { sceneId, frame, continuation } = action.resumeAt;
      const atEnd = frame === this.scenes.get(sceneId);
      // A tail call on the final frame inherits the outer return. If the
      // handler still has work, finish it on that last frame instead.
      if (!atEnd || continuation) {
        if (this.returns.length >= studioScoreLimits.sequenceDepth) {
          this.fail(boundary, {
            code: 'sequence-limit',
            message: `Score exceeded ${studioScoreLimits.sequenceDepth} nested play calls.`,
            markerId,
          });
          return;
        }
        if (this.markers.has(markerId)) {
          const position = this.checkedPosition({ sceneId, frame: atEnd ? frame - 1 : frame });
          this.returns.push(continuation ? { ...position, continuation } : position);
        }
      }
    }
    this.jump(boundary, { via: action.kind, markerId }, depth, behaviorCause);
  }

  private jump(
    boundary: Boundary,
    cause: Extract<ArrivalCause, { via: 'goto' | 'loop' | 'signal' | 'play' }>,
    depth = 0,
    behaviorCause?: ScoreBehaviorCause,
  ) {
    const marker = this.markers.get(cause.markerId);
    if (marker) this.arrive(boundary, marker, cause, depth, behaviorCause);
    else {
      this.fail(boundary, {
        code: 'invalid-marker',
        message: `Unknown Score marker "${cause.markerId}".`,
        markerId: cause.markerId,
        ...('cueId' in cause && cause.cueId !== undefined && { cueId: cause.cueId }),
      });
    }
  }

  private apply(
    boundary: Boundary,
    intent: StudioScoreBoundaryIntent | CueJump | BehaviorSignal | BehaviorJump,
  ) {
    switch (intent.kind) {
      case 'hold':
      case 'resume': {
        const held = intent.kind === 'hold';
        if (held !== this.held) {
          this.held = held;
          this.record(boundary, { kind: 'control', control: intent.kind });
          this.schedule(boundary);
        }
        break;
      }
      case 'next':
      case 'step-forward':
      case 'step-backward':
        this.advance(boundary, intent.kind);
        break;
      case 'loop-range':
        this.arrive(boundary, this.setLoop(intent), { via: 'range-loop' });
        break;
      case 'clear-loop': {
        this.loopRange = undefined;
        const { sceneId, frame } = this.projection.position;
        // Preserve the remaining time on this frame unless there is no successor.
        if (
          !this.returns.length &&
          frame + 1 >= this.scenes.get(sceneId)! &&
          !this.frameNavigation?.canNavigateOnExit(this.projection.position)
        ) {
          this.automaticTick = undefined;
          this.clearPendingAutomaticBehaviorCause();
        }
        break;
      }
      case 'goto':
        this.jump(boundary, {
          via: 'goto',
          markerId: intent.markerId,
          ...(intent.chartActivation ? { chartActivation: intent.chartActivation } : {}),
        });
        break;
      case 'sprite-activate': {
        const activation = this.onSpriteActivation?.(intent, this.snapshot());
        this.record(boundary, {
          kind: 'spriteActivation',
          spriteId: intent.spriteId,
          input: intent.input,
          outcome: activation?.activated ? 'handled' : 'inactive',
        });
        if (activation?.fault) {
          this.failBehavior(boundary, activation.fault);
          break;
        }
        for (const effect of activation?.scoreIntents ?? []) {
          if (effect.kind === 'signal') {
            this.apply(boundary, {
              kind: 'behavior-signal',
              signal: effect.signal,
              depth: 1,
              arrivalOrdinal: this.arrivalOrdinal,
            });
          } else {
            this.scriptJump(boundary, effect);
          }
          if (this.fault) break;
        }
        break;
      }
      case 'behavior-jump':
        this.scriptJump(boundary, intent.action, intent.depth, intent.behaviorCause);
        break;
      case 'cue-jump':
        this.jump(
          boundary,
          { via: intent.via, cueId: intent.cueId, markerId: intent.markerId },
          intent.depth,
          intent.behaviorCause,
        );
        break;
      case 'behavior-signal':
      case 'signal': {
        const wait = this.liveWaits.find(
          (item) =>
            item.signal === intent.signal &&
            (intent.arrivalOrdinal === undefined || item.arrivalOrdinal === intent.arrivalOrdinal),
        );
        if (!wait) {
          this.record(boundary, { kind: 'signal', signal: intent.signal, outcome: 'ignored' });
          break;
        }
        this.record(boundary, {
          kind: 'signal',
          signal: intent.signal,
          outcome: 'matched',
          cueId: wait.cueId,
        });
        this.liveWaits = [];
        const behaviorCause = intent.kind === 'behavior-signal' ? intent.behaviorCause : undefined;
        const depth = intent.kind === 'behavior-signal' ? intent.depth : 0;
        if (wait.markerId !== undefined) {
          this.jump(
            boundary,
            { via: 'signal', markerId: wait.markerId, cueId: wait.cueId },
            depth,
            behaviorCause,
          );
        } else {
          const { sceneId, frame } = this.projection.position;
          if (
            behaviorCause &&
            !behaviorCause.automaticArrivalUsed &&
            (this.loopRange || this.returns.length || frame + 1 < this.scenes.get(sceneId)!)
          )
            this.automaticBehaviorCause = {
              cause: behaviorCause,
              depth: behaviorCause.fromMessage ? depth : 0,
            };
          this.schedule(boundary);
        }
        break;
      }
    }
  }
}
