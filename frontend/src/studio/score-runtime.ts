import { createScoreGifs } from './score-gifs';
import { activeScoreEffects, type StudioScoreEffect } from './score-effects';
import type { StudioGifFrame } from './gif-time';
import { createMediaWaitResolver, type StudioMediaWaitProject } from './score-media-waits';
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
import type { StudioPalettePoint } from './score-palettes';
import {
  indexStudioTempoPoints,
  isStudioTempoFps,
  isStudioTempoRate,
  startsStudioFrameInterval,
  studioScoreTicksPerSecond,
  studioScoreWaitDurationLimitMs,
  studioTempoFpsAt,
  studioTempoPointAt,
  type StudioTempoPoint,
} from './score-tempo';

export { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

export const studioScoreLimits = {
  cueHopsPerTick: 64,
  sequenceDepth: 32,
  traceRows: 4_096,
  waitDurationMs: studioScoreWaitDurationLimitMs,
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
    | { kind: 'wait'; signal: string; markerId?: string }
    | StudioScoreInputWaitAction
    | StudioScoreTimeWaitAction
    | StudioScoreMediaWaitAction;
}

export type StudioScoreWaitDevice = 'pointer' | 'key';

export interface StudioScoreInputWaitAction {
  kind: 'waitInput';
  /** Omit to accept either a click or a keypress. */
  device?: StudioScoreWaitDevice;
  markerId?: string;
}

export interface StudioScoreTimeWaitAction {
  kind: 'waitTime';
  durationMs: number;
  markerId?: string;
}

interface StudioScoreWaitVisit {
  cueId: string;
  arrivalOrdinal: number;
  fromTick: number;
  markerId?: string;
}

export interface StudioScoreInputWait extends StudioScoreWaitVisit {
  device?: StudioScoreWaitDevice;
}

export interface StudioScoreTimeWait extends StudioScoreWaitVisit {
  untilTick: number;
}

export interface StudioScorePaletteWait {
  pointId: string;
  arrivalOrdinal: number;
  fromTick: number;
  untilTick: number;
}

export interface StudioScoreMediaWaitAction {
  kind: 'waitMedia';
  target: 'audio' | 'video';
  targetId: string;
  cuePointMs?: number;
  nextCue?: true;
  markerId?: string;
}

export interface StudioScoreMediaWait extends Omit<StudioScoreMediaWaitAction, 'kind'> {
  cueId: string;
  arrivalOrdinal: number;
  castId: string;
  fromTick: number;
  untilTick: number;
  sourceTick: number;
  targetTick: number;
}

export interface StudioScoreMediaOffset {
  target: 'audio' | 'video';
  targetId: string;
  extraTicks: number;
}

export interface StudioScoreProgram extends StudioMediaWaitProject {
  disabledScoreEffects?: readonly StudioScoreEffect[];
  scenes: readonly Scene[];
  channels?: readonly ScoreChannel[];
  spans?: readonly ScoreSpan[];
  markers?: readonly StudioMarker[];
  cues?: readonly StudioScoreCue[];
  tempoPoints?: readonly StudioTempoPoint[];
  palettePoints?: readonly StudioPalettePoint[];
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
  | { kind: 'return' }
  | { kind: 'step-forward' }
  | { kind: 'step-backward' };
export type StudioScoreScriptControl =
  | { kind: 'hold' }
  | { kind: 'resume' }
  | { kind: 'tempo'; fps: number };
export type StudioScoreScriptAction = StudioScoreNavigation | StudioScoreScriptControl;
export function isScoreNavigation(
  effect: StudioBehaviorScoreIntent,
): effect is StudioScoreNavigation {
  return (
    effect.kind !== 'signal' &&
    effect.kind !== 'tempo' &&
    effect.kind !== 'hold' &&
    effect.kind !== 'resume'
  );
}
export type StudioScoreBehaviorEffect =
  | StudioPhysicsContactSignal
  | StudioSpriteMessageSignal
  | (StudioScoreScriptAction & { depth?: number; cause?: StudioPhysicsContactCause });

export type StudioScoreIntent =
  | { kind: 'hold' }
  | { kind: 'resume' }
  | { kind: 'next' }
  | { kind: 'step-forward' }
  | { kind: 'step-backward' }
  | ({ kind: 'loop-range' } & StudioScoreLoopRange)
  | { kind: 'clear-loop' }
  | StudioScoreGoto
  | { kind: 'wait-input'; device: StudioScoreWaitDevice; arrivalOrdinal: number }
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
  inputWait?: StudioScoreInputWait;
  timeWait?: StudioScoreTimeWait;
  paletteWait?: StudioScorePaletteWait;
  mediaWait?: StudioScoreMediaWait;
  mediaOffsets?: StudioScoreMediaOffset[];
  gifFrames?: StudioGifFrame[];
  loopRange?: StudioScoreLoopRange;
  nextBoundaryTick?: number;
  sequenceDepth?: number;
  /** Present while a VNS 4 script overrides the saved Score tempo. */
  scriptTempoFps?: number;
  fault?: StudioScoreFault;
}

type ArrivalCause =
  | { via: 'start'; markerId?: string }
  | { via: 'automatic' | 'next' | 'step-forward' | 'step-backward' | 'range-loop' }
  | { via: 'play'; markerId: string }
  | { via: 'return' | 'frame' }
  | { via: 'marker-loop'; markerId?: string }
  | { via: 'goto'; markerId: string; cueId?: string; chartActivation?: StudioChartActivation }
  | { via: 'loop' | 'signal' | 'media' | 'input' | 'time'; markerId: string; cueId: string };

type TraceDetail =
  | ({ kind: 'arrival'; enteredSpanIds: string[]; exitedSpanIds: string[] } & ArrivalCause)
  | { kind: 'cue'; cueId: string; action: StudioScoreCue['action'] }
  | {
      kind: 'waitInput';
      device: StudioScoreWaitDevice;
      outcome: 'matched' | 'ignored';
      cueId?: string;
    }
  | { kind: 'timeReady'; cueId: string }
  | { kind: 'paletteReady'; pointId: string }
  | {
      kind: 'mediaReady';
      cueId: string;
      target: 'audio' | 'video';
      targetId: string;
      castId: string;
      timeMs: number;
      cuePointMs?: number;
    }
  | { kind: 'signal'; signal: string; outcome: 'matched' | 'ignored'; cueId?: string }
  | { kind: 'control'; control: 'hold' | 'resume' }
  | { kind: 'tempo'; fps: number }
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
  previousTempo?: { frameTempo: number; authoredFrameTempo: number };
  canStepForward?: boolean;
  canStepBackward?: boolean;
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
) => { signals: (string | StudioScoreScriptAction)[]; fault?: StudioBehaviorFault };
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
  action: StudioScoreScriptAction;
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
  private readonly paletteDelays = new Map<string, { pointId: string; ticks: number }>();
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
  private inputWait?: StudioScoreInputWait;
  private timeWait?: StudioScoreTimeWait;
  private paletteWait?: StudioScorePaletteWait;
  private mediaWait?: StudioScoreMediaWait;
  readonly gifs?: ReturnType<typeof createScoreGifs>;
  private readonly mediaOffsets = new Map<string, StudioScoreMediaOffset>();
  private readonly mediaEnds = new Map<string, number>();
  private readonly resolveMedia?: ReturnType<typeof createMediaWaitResolver>;
  private readonly returns: SequenceReturn[] = [];
  private tick = 0;
  private openingTick = 0;
  private sequence = 0;
  private arrivalOrdinal = 0;
  private held: boolean;
  private scriptTempoFps?: number;
  // Rounding error at the end of the pending interval, in logical ticks.
  private tempoRemainder = 0;
  // A scripted hold can separate the outgoing frame and its destination by many ticks.
  private pendingExit?: { signals: string[]; depth: number; behaviorCause?: ScoreBehaviorCause };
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
    program = activeScoreEffects(program);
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
    this.gifs = createScoreGifs(program, this.tempoPoints, this.puppets);
    for (const points of this.tempoPoints.values()) {
      for (const [index, point] of points.entries()) {
        this.checkedPosition(point);
        if (Object.hasOwn(point, 'fps')) {
          if (Object.hasOwn(point, 'rate') || !isStudioTempoFps(point.fps))
            throw new RangeError('Choose a valid Score tempo in fps without a preset.');
        } else if (!isStudioTempoRate(point.rate))
          throw new RangeError(`Unsupported Score tempo rate "${point.rate}".`);
        if (points[index - 1]?.frame === point.frame)
          throw new Error(
            `Duplicate Score tempo at frame ${point.frame} in scene "${point.sceneId}".`,
          );
      }
    }
    for (const point of program.palettePoints ?? []) {
      if (!Object.hasOwn(point, 'betweenMs')) continue;
      this.checkedPosition(point);
      const { betweenMs } = point;
      if (
        betweenMs === undefined ||
        !Number.isSafeInteger(betweenMs) ||
        betweenMs < 1 ||
        betweenMs > studioScoreLimits.waitDurationMs ||
        point.fadeFrames !== undefined ||
        point.cycle !== undefined
      )
        throw new RangeError(
          `Choose a palette change between frames of 1 to ${studioScoreLimits.waitDurationMs} whole milliseconds without a frame fade or cycle.`,
        );
      const key = `${point.sceneId}:${point.frame}`;
      if (this.paletteDelays.has(key))
        throw new Error('A Score frame can have one palette change.');
      this.paletteDelays.set(key, {
        pointId: point.id,
        ticks: betweenMs * (studioScoreTicksPerSecond / 1000),
      });
    }
    for (const marker of program.markers ?? []) {
      if (this.markers.has(marker.id)) throw new Error(`Duplicate Score marker "${marker.id}".`);
      this.markers.set(marker.id, this.checkedPosition(marker));
    }
    if (program.cues?.some(({ action }) => action.kind === 'waitMedia')) {
      this.resolveMedia = createMediaWaitResolver(program);
      for (const clip of program.audioClips ?? [])
        this.mediaEnds.set('audio:' + clip.id, clip.endFrame);
      for (const span of program.spans ?? []) this.mediaEnds.set('video:' + span.id, span.endFrame);
    }
    for (const cue of program.cues ?? []) {
      this.checkedPosition(cue);
      if (cue.action.markerId !== undefined && !this.markers.has(cue.action.markerId)) {
        throw new Error(`Score cue "${cue.id}" points to unknown marker "${cue.action.markerId}".`);
      }
      const sceneCues = this.cues.get(cue.sceneId) ?? new Map<number, StudioScoreCue[]>();
      const frameCues = sceneCues.get(cue.frame) ?? [];
      if (cue.action.kind === 'waitInput') {
        const { device } = cue.action;
        if (device !== undefined && device !== 'pointer' && device !== 'key')
          throw new Error('Choose pointer, key or either for the Score input wait.');
        if (frameCues.some(({ action }) => action.kind === 'waitInput'))
          throw new Error('A Score frame can have one input wait.');
      } else if (cue.action.kind === 'waitTime') {
        const { durationMs } = cue.action;
        if (
          !Number.isSafeInteger(durationMs) ||
          durationMs < 1 ||
          durationMs > studioScoreLimits.waitDurationMs
        )
          throw new RangeError(
            `Wait for 1 to ${studioScoreLimits.waitDurationMs} whole milliseconds.`,
          );
        if (frameCues.some(({ action }) => action.kind === 'waitTime'))
          throw new Error('A Score frame can have one timed wait.');
      } else if (cue.action.kind === 'waitMedia') {
        const { cuePointMs } = cue.action;
        const choice = this.resolveMedia!(cue, cue.action);
        if (
          !choice ||
          (cuePointMs !== undefined &&
            !choice.cuePoints.some((point) => point.timeMs === cuePointMs))
        )
          throw new Error('Choose a media clip and cue point available at this Score frame.');
        if (frameCues.some(({ action }) => action.kind === 'waitMedia'))
          throw new Error('A Score frame can wait for one media clip.');
      }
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
    if (!this.started) return this.openingTick;
    const deadline = Math.min(
      this.timeWait?.untilTick ?? Infinity,
      this.mediaWait?.untilTick ?? Infinity,
      this.paletteWait?.untilTick ?? Infinity,
    );
    return deadline === Infinity ? this.automaticTick : deadline;
  }

  // Wait deadlines keep the Score stationary. Scripts taking over a video
  // sample that frame at zero rate until playback resumes.
  nextFrameTick(): number | undefined {
    return this.mediaWait || this.timeWait || this.paletteWait
      ? undefined
      : this.nextBoundaryTick();
  }

  get started(): boolean {
    return this.arrivalOrdinal > 0;
  }

  deferForPausedExplore(fromTick: number, throughTick: number) {
    if (!this.started) {
      this.openingTick = throughTick + 1;
      return;
    }
    const elapsed = throughTick - fromTick;
    if (this.inputWait) this.inputWait.fromTick += elapsed;
    for (const wait of [this.timeWait, this.mediaWait, this.paletteWait]) {
      if (!wait) continue;
      wait.fromTick += elapsed;
      wait.untilTick += elapsed;
    }
    if (this.automaticTick !== undefined) this.automaticTick += elapsed;
  }

  get pendingAutomaticBehaviorCause() {
    return this.automaticBehaviorCause;
  }

  clearPendingAutomaticBehaviorCause() {
    this.automaticBehaviorCause = undefined;
  }

  replayPendingExit() {
    return this.pendingExit && structuredClone(this.pendingExit);
  }

  clearPendingPlayback() {
    this.pendingExit = undefined;
    this.clearPendingAutomaticBehaviorCause();
  }

  private get authoredFrameTempo() {
    const { sceneId, frame } = this.projection.position;
    return studioTempoFpsAt(this.tempoPoints.get(sceneId), frame);
  }

  get tempo() {
    const authoredFrameTempo = this.authoredFrameTempo;
    return { frameTempo: this.scriptTempoFps ?? authoredFrameTempo, authoredFrameTempo };
  }

  get replayTempoRemainder() {
    return this.tempoRemainder;
  }

  private liveProjection() {
    return this.puppets?.project(this.projection) ?? this.projection;
  }

  snapshot(sampleTick = this.tick): StudioScoreSnapshot {
    const nextBoundaryTick = this.nextBoundaryTick();
    return {
      ...structuredClone(this.liveProjection()),
      tick: this.tick,
      arrivalOrdinal: this.arrivalOrdinal,
      started: this.started,
      held: this.held,
      ...(this.scriptTempoFps !== undefined && { scriptTempoFps: this.scriptTempoFps }),
      waits: structuredClone(this.liveWaits),
      ...(this.inputWait && { inputWait: { ...this.inputWait } }),
      ...(this.timeWait && { timeWait: { ...this.timeWait } }),
      ...(this.paletteWait && { paletteWait: { ...this.paletteWait } }),
      ...(this.mediaWait && { mediaWait: { ...this.mediaWait } }),
      ...(this.gifs &&
        this.started && {
          gifFrames: this.gifs.sample(sampleTick, this.projection.position.frame),
        }),
      ...(this.mediaOffsets.size && {
        mediaOffsets: Array.from(this.mediaOffsets.values(), (offset) => ({ ...offset })),
      }),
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
    this.gifs?.reset();
    this.projection = this.initial;
    this.loopRange = undefined;
    this.log = new BoundedRing(studioScoreLimits.traceRows);
    this.clearCueWaits();
    this.paletteWait = undefined;
    this.mediaOffsets.clear();
    this.returns.length = 0;
    this.pendingExit = undefined;
    this.scriptTempoFps = undefined;
    this.tempoRemainder = 0;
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
          if ('kind' in signal)
            return {
              kind: 'behavior-jump',
              action: signal,
              depth: signal.depth ?? 1,
              ...(signal.depth !== undefined && {
                behaviorCause: { contact: signal.cause, fromMessage: true },
              }),
            };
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
    // Process ordered inputs first. On equal deadlines media wins over the timeout.
    let cursor = 0;
    while (!this.fault) {
      if (cursor < boundary.work.length) {
        const input = boundary.work[cursor++];
        if (input !== openingLoop) this.apply(boundary, input);
      } else if (this.mediaWait?.untilTick === tick) this.finishMediaWait(boundary, this.mediaWait);
      else if (this.timeWait?.untilTick === tick) {
        this.record(boundary, { kind: 'timeReady', cueId: this.timeWait.cueId });
        this.finishWait(boundary, 'time', this.timeWait);
      } else if (this.paletteWait?.untilTick === tick) {
        this.record(boundary, { kind: 'paletteReady', pointId: this.paletteWait.pointId });
        this.paletteWait = undefined;
        this.schedule(boundary);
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

  private setTempo(boundary: Boundary, fps: number) {
    const override = fps || undefined;
    if (override === this.scriptTempoFps) return;
    const previous = this.scriptTempoFps ?? this.authoredFrameTempo;
    this.scriptTempoFps = override;
    this.record(boundary, { kind: 'tempo', fps });
    const next = this.automaticTick;
    this.tempoRemainder = 0;
    // Keep progress within this frame. A change at the due tick cannot
    // postpone an exit, and a change during Hold or a wait cannot start playback.
    if (next !== undefined && next > this.tick) {
      // A rounded-down first interval has still consumed zero time when
      // an entry handler takes over the newly authored tempo.
      const fresh = boundary.events.some(startsStudioFrameInterval);
      this.schedule(
        boundary,
        fresh ? 1 : Math.min(1, ((next - this.tick) * previous) / studioScoreTicksPerSecond),
      );
    }
  }

  private schedule(boundary: Boundary, remaining = 1) {
    const { sceneId, frame } = this.projection.position;
    this.automaticTick = undefined;
    if (
      this.held ||
      this.inputWait ||
      this.timeWait ||
      this.paletteWait ||
      this.mediaWait ||
      this.liveWaits.length ||
      (!this.loopRange &&
        !this.returns.length &&
        frame + 1 >= this.scenes.get(sceneId)! &&
        !this.frameNavigation?.canNavigateOnExit(this.projection.position))
    )
      return;
    const fps = this.scriptTempoFps ?? this.authoredFrameTempo;
    const exact = (remaining * studioScoreTicksPerSecond) / fps + this.tempoRemainder;
    const ticks = Math.max(1, Math.round(exact));
    this.tempoRemainder = Math.max(-0.5, exact - ticks);
    const nextTick = this.tick + ticks;
    if (Number.isSafeInteger(nextTick)) this.automaticTick = nextTick;
    else
      this.fail(boundary, {
        code: 'tick-overflow',
        message: 'Score reached the logical tick limit.',
      });
  }

  private runExit(
    boundary: Boundary,
    depth: number,
    behaviorCause: ScoreBehaviorCause | undefined,
    explicit: boolean,
  ) {
    const exit = this.frameNavigation!.exitForAdvance(
      this.tick,
      depth,
      behaviorCause?.contact,
      explicit,
    );
    if (exit.fault) {
      this.failBehavior(boundary, exit.fault);
      return;
    }
    for (const control of exit.controls) this.scriptAction(boundary, control, depth, behaviorCause);
    if (exit.signals.length) this.pendingExit = { signals: exit.signals, depth, behaviorCause };
    return exit.navigation;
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
    // An explicit choice fixes the destination, but any outgoing tempo
    // change still precedes that destination's saved tempo point.
    if (this.started && this.frameNavigation?.canNavigateOnExit(this.projection.position)) {
      this.runExit(boundary, depth, behaviorCause, true);
      if (this.fault) return;
    }
    const previous = this.arrivalOrdinal > 0 ? this.liveProjection() : undefined;
    const previousTempo = previous && this.frameNavigation ? this.tempo : undefined;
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
    // A real visit to a tempo point restores the saved lane before entry
    // handlers run. A script on this frame may take control again.
    if (
      this.scriptTempoFps !== undefined &&
      studioTempoPointAt(this.tempoPoints.get(position.sceneId), position.frame)?.frame ===
        position.frame
    ) {
      this.scriptTempoFps = undefined;
      this.tempoRemainder = 0;
    }
    if (this.automaticTick !== this.tick) this.tempoRemainder = 0;
    this.clearCueWaits();
    this.paletteWait = undefined;
    // Keep source progress only during continuous forward playback. A jump,
    // a range wrap or a manual step samples the authored placement afresh.
    if (cause.via !== 'automatic') this.mediaOffsets.clear();
    else
      for (const key of this.mediaOffsets.keys()) {
        if (position.frame >= this.mediaEnds.get(key)!) this.mediaOffsets.delete(key);
      }
    this.projection = this.project(position);
    this.gifs?.arrive(this.liveProjection(), this.tick, cause.via === 'automatic');
    this.arrivalOrdinal++;
    const active = this.liveProjection().activeSpanIds;
    const previousSet = new Set(previousSpans);
    const activeSet = new Set(active);
    const arrival = this.record(boundary, {
      kind: 'arrival',
      ...cause,
      exitedSpanIds: previousSpans.filter((id) => !activeSet.has(id)),
      enteredSpanIds: active.filter((id) => !previousSet.has(id)),
    });
    // A between-frames change starts once on every visit. It runs alongside
    // cues, and only leaving this frame can interrupt it.
    const delay = this.paletteDelays.get(`${position.sceneId}:${position.frame}`);
    if (delay) {
      const untilTick = this.tick + delay.ticks;
      if (!Number.isSafeInteger(untilTick)) {
        this.fail(boundary, {
          code: 'tick-overflow',
          message: 'The palette change exceeds the Score clock.',
        });
        return;
      }
      this.paletteWait = {
        pointId: delay.pointId,
        arrivalOrdinal: this.arrivalOrdinal,
        fromTick: this.tick,
        untilTick,
      };
    }
    const effects = this.onArrival?.(
      {
        ...arrival,
        ...(continuation && {
          continuation,
          hasCaller: this.returns.length > 0,
          canStepForward:
            !!this.loopRange ||
            position.frame + 1 < this.scenes.get(position.sceneId)! ||
            this.returns.length > 0,
          canStepBackward: !!this.loopRange || position.frame > 0,
        }),
        previousTempo,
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
      if (action.kind === 'waitMedia') {
        this.startMediaWait(boundary, cue.id, action);
        if (this.fault) return;
      } else if (action.kind === 'waitTime' || action.kind === 'waitInput') {
        const visit: StudioScoreWaitVisit = {
          cueId: cue.id,
          arrivalOrdinal: this.arrivalOrdinal,
          fromTick: this.tick,
          ...(action.markerId !== undefined && { markerId: action.markerId }),
        };
        if (action.kind === 'waitInput') {
          this.inputWait = { ...visit, ...(action.device && { device: action.device }) };
        } else {
          const untilTick = this.tick + action.durationMs * (studioScoreTicksPerSecond / 1000);
          if (!Number.isSafeInteger(untilTick)) {
            this.fail(boundary, {
              code: 'tick-overflow',
              cueId: cue.id,
              message: 'The timed wait exceeds the Score clock.',
            });
            return;
          }
          this.timeWait = { ...visit, untilTick };
        }
      } else if (action.kind === 'wait') {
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
    if (this.pendingExit) {
      for (const signal of this.pendingExit.signals) {
        boundary.work.push({
          kind: 'behavior-signal',
          signal,
          arrivalOrdinal: this.arrivalOrdinal,
          depth: this.pendingExit.depth + 1,
          behaviorCause: this.pendingExit.behaviorCause,
        });
      }
      this.pendingExit = undefined;
    }
    for (const effect of effects?.signals ?? []) {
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

  videoSourceTick(spanId: string, tick: number, base: number) {
    const wait = this.mediaWait;
    if (wait?.target === 'video' && wait.targetId === spanId)
      return Math.min(
        wait.sourceTick + Math.max(0, tick - wait.fromTick),
        Math.max(wait.sourceTick, wait.targetTick),
      );
    return base + (this.mediaOffsets.get('video:' + spanId)?.extraTicks ?? 0);
  }

  private startMediaWait(boundary: Boundary, cueId: string, action: StudioScoreMediaWaitAction) {
    const { target, targetId, nextCue, markerId } = action;
    const {
      castId,
      sourceTick: base,
      endTick,
      cuePoints,
    } = this.resolveMedia!(this.projection.position, action)!;
    const offset = this.mediaOffsets.get(target + ':' + targetId)?.extraTicks ?? 0;
    const sourceTick = Math.min(endTick, base + offset);
    const ticksPerMs = studioScoreTicksPerSecond / 1000;
    const cuePointMs = nextCue
      ? cuePoints.find((point) => point.timeMs * ticksPerMs >= sourceTick)?.timeMs
      : action.cuePointMs;
    const targetTick = cuePointMs === undefined ? endTick : cuePointMs * ticksPerMs;
    // Already reached and in-point markers take one tick. This also keeps
    // a marker jump back to this same cue from re-entering the current tick.
    const untilTick = this.tick + Math.max(1, targetTick - sourceTick);
    if (!Number.isSafeInteger(untilTick)) {
      this.fail(boundary, {
        code: 'tick-overflow',
        cueId,
        message: 'The media wait exceeds the Score clock.',
      });
      return;
    }
    this.mediaWait = {
      cueId,
      arrivalOrdinal: this.arrivalOrdinal,
      target,
      targetId,
      castId,
      fromTick: this.tick,
      untilTick,
      sourceTick,
      targetTick,
      ...(cuePointMs !== undefined && { cuePointMs }),
      ...(nextCue && { nextCue }),
      ...(markerId !== undefined && { markerId }),
    };
  }

  private keepMediaProgress(wait: StudioScoreMediaWait) {
    const { target, targetId, fromTick, sourceTick, targetTick } = wait;
    const elapsed = Math.min(this.tick - fromTick, targetTick - sourceTick);
    if (elapsed <= 0) return;
    const key = target + ':' + targetId;
    const extraTicks = elapsed + (this.mediaOffsets.get(key)?.extraTicks ?? 0);
    this.mediaOffsets.set(key, { target, targetId, extraTicks });
  }

  private finishMediaWait(boundary: Boundary, wait: StudioScoreMediaWait) {
    const { cueId, target, targetId, castId, cuePointMs, targetTick } = wait;
    this.record(boundary, {
      kind: 'mediaReady',
      cueId,
      target,
      targetId,
      castId,
      timeMs: Math.round((targetTick * 1000) / studioScoreTicksPerSecond),
      ...(cuePointMs !== undefined && { cuePointMs }),
    });
    this.finishWait(boundary, 'media', wait);
  }

  private clearCueWaits() {
    this.liveWaits = [];
    this.inputWait = undefined;
    this.timeWait = undefined;
    this.mediaWait = undefined;
  }

  // The first cue release retires the alternative cue waits. A palette
  // change can still keep this frame stationary when no jump was requested.
  private finishWait(
    boundary: Boundary,
    via: 'input' | 'time' | 'media' | 'signal',
    { cueId, markerId }: Pick<StudioScoreWait, 'cueId' | 'markerId'>,
    depth = 0,
    behaviorCause?: ScoreBehaviorCause,
  ) {
    if (this.mediaWait) this.keepMediaProgress(this.mediaWait);
    this.clearCueWaits();
    if (markerId !== undefined) {
      this.jump(boundary, { via, markerId, cueId }, depth, behaviorCause);
      return;
    }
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

  private advance(
    boundary: Boundary,
    via: 'automatic' | 'next' | 'step-forward' | 'step-backward',
    script?: { depth: number; behaviorCause?: ScoreBehaviorCause },
  ): void {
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
    const depth = script?.depth ?? cause?.depth ?? 0;
    const behaviorCause =
      script?.behaviorCause ?? (cause && { ...cause.cause, automaticArrivalUsed: true as const });
    if (via === 'automatic' && this.frameNavigation?.canNavigateOnExit(this.projection.position)) {
      // Consume this boundary even if the last frame's conditional jump falls through.
      this.clearPendingAutomaticBehaviorCause();
      const navigation = this.runExit(boundary, depth, behaviorCause, false);
      if (this.fault || (this.held && !navigation)) return;
      if (navigation) return this.scriptAction(boundary, navigation, depth, behaviorCause);
    }
    if (target === this.scenes.get(sceneId) && this.returns.length) {
      this.scriptAction(boundary, { kind: 'return' }, depth, behaviorCause);
    } else if (target >= 0 && target < this.scenes.get(sceneId)!) {
      this.arrive(
        boundary,
        { sceneId, frame: target },
        { via: via === 'automatic' && target !== adjacent ? 'range-loop' : via },
        depth,
        behaviorCause,
      );
    } else if (via === 'automatic') {
      this.automaticTick = undefined;
      this.tempoRemainder = 0;
    }
  }

  private scriptAction(
    boundary: Boundary,
    action: StudioScoreScriptAction,
    depth = 1,
    behaviorCause?: ScoreBehaviorCause,
  ): void {
    if (action.kind === 'hold' || action.kind === 'resume') return this.apply(boundary, action);
    if (action.kind === 'tempo') return this.setTempo(boundary, action.fps);
    if (action.kind === 'return' && !this.returns.length) return;
    if (boundary.cueHops >= studioScoreLimits.cueHopsPerTick) {
      this.fail(boundary, {
        code: 'cue-hop-limit',
        message: `Score exceeded ${studioScoreLimits.cueHopsPerTick} script jumps at tick ${this.tick}.`,
        ...('markerId' in action && { markerId: action.markerId }),
      });
      return;
    }
    boundary.cueHops++;
    if (action.kind === 'step-forward' || action.kind === 'step-backward')
      return this.advance(boundary, action.kind, { depth, behaviorCause });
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
    cause: Extract<ArrivalCause, { markerId: string }>,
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
          this.tempoRemainder = 0;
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
            this.scriptAction(boundary, effect);
          }
          if (this.fault) break;
        }
        break;
      }
      case 'behavior-jump':
        this.scriptAction(boundary, intent.action, intent.depth, intent.behaviorCause);
        break;
      case 'cue-jump':
        this.jump(
          boundary,
          { via: intent.via, cueId: intent.cueId, markerId: intent.markerId },
          intent.depth,
          intent.behaviorCause,
        );
        break;
      case 'wait-input': {
        const { device, arrivalOrdinal } = intent;
        const wait = this.inputWait;
        if (
          !wait ||
          arrivalOrdinal !== wait.arrivalOrdinal ||
          (wait.device && wait.device !== device)
        ) {
          this.record(boundary, { kind: 'waitInput', device, outcome: 'ignored' });
          break;
        }
        this.record(boundary, { kind: 'waitInput', device, outcome: 'matched', cueId: wait.cueId });
        this.finishWait(boundary, 'input', wait);
        break;
      }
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
        if (intent.kind === 'behavior-signal')
          this.finishWait(boundary, 'signal', wait, intent.depth, intent.behaviorCause);
        else this.finishWait(boundary, 'signal', wait);
        break;
      }
    }
  }
}
