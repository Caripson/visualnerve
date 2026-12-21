import type { StudioClock } from '../studio/clock';
import type {
  StudioBreakpoint,
  StudioDebugAction,
  StudioDebugPause,
} from '../behaviors/debug-types';
import type { StudioTextRun } from '../behaviors/text-runs';
import type { StudioFieldLayout } from '../behaviors/field-layout';
import type { StudioPointerHit } from '../behaviors/input-state';
import type { StudioKeyData, StudioPointerData } from '../behaviors/language';
import type { StudioProjectV1 } from '../studio/document';
import type {
  StudioBehaviorFault,
  StudioBehaviorSnapshot,
  StudioBehaviorSource,
} from '../studio/behavior-runtime';
import type { StudioPhysicsContact, StudioPhysicsSnapshot } from '../studio/physics-runtime';
import type { StudioPhysicsCommand } from '../studio/physics-definition';
import type {
  StudioChartActivation,
  StudioScoreIntent,
  StudioScorePosition,
  StudioScoreStart,
  StudioScoreProjection,
  StudioScoreSnapshot,
  StudioScoreTraceRow,
  StudioSpriteActivationIntent,
} from '../studio/score-runtime';
import type { StudioTrailLayer } from '../studio/sprite-trails';
import type {
  RunOptions,
  SimulationModel,
  SimulationReserveClose,
  SimulationResult,
  SimulationState,
} from './types';

export type SimulationSpeed = 1 | 10 | 100 | 'max';
export type ExecutionOptions = RunOptions & {
  durationSeconds: number;
  seed: number;
  speed?: SimulationSpeed;
  animated?: boolean;
  startPaused?: boolean;
};
export type WorkerCommand =
  | { kind: 'start'; model: SimulationModel; options: ExecutionOptions }
  | { kind: 'pause' | 'resume' | 'stop' }
  | { kind: 'speed'; speed: SimulationSpeed }
  | { kind: 'closeReserve'; nodeId: string; requestId: string }
  | {
      kind: 'seek';
      timeSeconds: number;
      terminal?: { status: 'stopped' | 'completed' | 'failed'; processedEvents: number };
      reserveCloses?: SimulationReserveClose[];
    };
export type WorkerUpdate =
  | {
      kind: 'state';
      state: SimulationState;
      result?: SimulationResult;
      reserveClose?: { requestId: string; command?: SimulationReserveClose };
    }
  | { kind: 'error'; message: string };

export interface StudioQueueSignals {
  upper: number;
  lower: number;
  upSignal: string;
  downSignal: string;
  closeReserveNodeId?: string;
}

export interface StudioRunCapture {
  /** Title captured at startup for local level-two Cast diagnostics. */
  movieName?: string;
  project: StudioProjectV1;
  model: SimulationModel;
  options: ExecutionOptions;
  physicsScenarioId?: string;
  /** Omit to activate every captured definition. An empty list activates none. */
  initialBodyIds?: readonly string[];
  start?: StudioScoreStart;
  queueSignals?: StudioQueueSignals;
  behaviorSources?: StudioBehaviorSource[];
}

export type StudioExploreIntent = {
  kind: 'explore-set';
  controlId: string;
  value: boolean | number;
};
export type StudioStageActivityIntent = {
  kind: 'stage-activity';
  input: 'pointer' | 'keyboard';
};
export type StudioStagePointerIntent = StudioPointerData &
  StudioPointerHit & {
    kind: 'stage-pointer';
    /** Empty on the Stage background. */
    spriteId: string;
    /** Snapshot used to measure a positive field text hit. */
    observedRevision?: number;
  };
export type StudioStageKeyIntent = StudioKeyData & {
  kind: 'stage-key';
  /** Empty for the Stage itself, including global focus cancellation. */
  spriteId: string;
};
export type StudioStageFieldIntent = {
  kind: 'stage-field';
  spriteId: string;
} & (
  | { action: 'focus' | 'select' | 'blur'; start: number; end: number }
  | { action: 'cut'; start: number; end: number; observedRevision?: number }
  | {
      action: 'insert';
      text: string;
      input: 'paste' | 'composition';
      runs?: readonly StudioTextRun[];
    }
);
export type { StudioFieldLayout } from '../behaviors/field-layout';
export interface StudioFieldScrollIntent {
  kind: 'stage-field-scroll';
  spriteId: string;
  top: number;
  observedRevision: number;
  scrollRevision: number;
  /** Required on first display and after a change of text or wrapping. */
  layout?: StudioFieldLayout;
}
export type { StudioPanoramaIntent } from '../studio/panorama';
export type StudioActivationIntent =
  | import('../studio/media-tracks').StudioTrackIntent
  | import('../studio/panorama').StudioPanoramaIntent
  | StudioFieldScrollIntent
  | StudioStagePointerIntent
  | StudioStageKeyIntent
  | StudioStageFieldIntent
  | { kind: 'chart-activate'; nodeId: string }
  | StudioStageActivityIntent
  | StudioSpriteActivationIntent;
export type StudioRuntimeIntent =
  | StudioScoreIntent
  | StudioActivationIntent
  | { kind: 'physics-command'; command: StudioPhysicsCommand }
  | StudioExploreIntent;

export interface StudioPhysicsCommandChange {
  tick: number;
  sequence: number;
  source: 'user' | 'behavior' | 'runtime';
  command: StudioPhysicsCommand;
  reason?: 'pause' | 'scene-change';
}

export interface StudioExploreChange {
  tick: number;
  sequence: number;
  controlId: string;
  value: boolean | number;
  source: 'user' | 'behavior';
}

export interface StudioRunState {
  status: 'paused' | 'running' | 'completed' | 'failed';
  tick: number;
  horizonTick: number;
  model: SimulationState;
  score: StudioScoreSnapshot;
  trace: StudioScoreTraceRow[];
  trails?: readonly StudioTrailLayer[];
  behaviors?: StudioBehaviorSnapshot;
  physics?: StudioPhysicsSnapshot & {
    engine: 'planck@1.4.2';
    stepTicks: 50;
    impactThresholdNs: number;
    contacts: StudioPhysicsContact[];
    commands: StudioPhysicsCommandChange[];
    heldForces: { bodyId: string; forceId: string; x: number; y: number }[];
  };
  explore?: {
    values: Record<string, boolean | number>;
    pendingValues: Record<string, boolean | number>;
    edgeEnabled: Record<string, boolean>;
    changes: StudioExploreChange[];
  };
  pendingInputs: number;
  inputs: {
    tick: number;
    sequence: number;
    intent: StudioRuntimeIntent;
    /** Accepted by the host but discarded by a movie script before delivery. */
    flushed?: true;
    chartActivation?: StudioChartActivation & { markerId: string };
    explainMarkerOrdinal?: number;
  }[];
  preview?: StudioScoreProjection;
  behaviorFault?: StudioBehaviorFault;
  message?: string;
}

export type StudioProjectionControl =
  | { kind: 'studio-pause' }
  | { kind: 'studio-preview'; position: StudioScorePosition }
  | { kind: 'studio-leave-preview' };

export type StudioControlCommand =
  | { kind: 'studio-play' }
  | { kind: 'studio-reset' }
  | { kind: 'studio-input'; intent: StudioRuntimeIntent }
  | { kind: 'studio-explain-marker'; markerId?: string; pause: boolean }
  | StudioProjectionControl;

export const studioBehaviorFaultPauseMessage =
  'Studio is paused on a Behavior fault. Reset or stop the run before continuing.';

export const studioTerminalPlayMessage = 'Reset this Studio run or start a new one before playing.';

export function isStudioRunTerminal(status: StudioRunState['status'] | undefined) {
  return status === 'completed' || status === 'failed';
}

export const studioPreviewScoreInputMessage =
  'Leave the Score preview before sending live Score commands.';

export function blockedByStudioBehaviorFault(
  kind: StudioControlCommand['kind'] | 'studio-stop',
): boolean {
  return kind === 'studio-play' || kind === 'studio-input' || kind === 'studio-explain-marker';
}

// Monitor speed only affects wall time. It is not a recorded Score input or a captured option.
export const studioMonitorRates = [0.5, 1, 1.5, 2] as const;
export type StudioMonitorRate = (typeof studioMonitorRates)[number];

export type StudioWorkerCommand =
  | { kind: 'studio-start'; capture: StudioRunCapture }
  | { kind: 'studio-monitor-rate'; rate: StudioMonitorRate }
  | { kind: 'studio-debug-config'; breakpoints: StudioBreakpoint[] }
  | { kind: 'studio-debug-control'; action: StudioDebugAction; pauseId: number }
  | { kind: 'studio-debug-watches'; pauseId: number; frameIndex: number; expressions: string[] }
  | Exclude<StudioControlCommand, { kind: 'studio-reset' }>
  | { kind: 'studio-reset'; resetRevision?: number }
  | { kind: 'studio-play-command'; requestId: string }
  | { kind: 'studio-finalize-command'; requestId: string }
  | { kind: 'studio-projection-command'; requestId: string; control: StudioProjectionControl }
  | { kind: 'studio-replay'; requestId: string; reportProgress?: true }
  | { kind: 'studio-replay-cancel'; requestId: string }
  | { kind: 'studio-physics-command'; requestId: string; command: StudioPhysicsCommand }
  | { kind: 'studio-activation-command'; requestId: string; intent: StudioActivationIntent }
  | { kind: 'studio-explain-command'; requestId: string; markerId: string; pause: boolean }
  | { kind: 'studio-explore-command'; requestId: string; intent: StudioExploreIntent }
  | { kind: 'studio-score-command'; requestId: string; intent: StudioScoreIntent };

export interface StudioReplayVerification {
  version: 1;
  tick: number;
  commandCount: number;
  inputCount: number;
}

export interface StudioExplainMarkerAdmission {
  tick: number;
  explainMarkerOrdinal: number;
}

export type StudioAcknowledgedResult =
  | {
      kind:
        | 'studio-physics-result'
        | 'studio-activation-result'
        | 'studio-explore-result'
        | 'studio-score-result';
      requestId: string;
      tick: number;
    }
  | ({ kind: 'studio-explain-result'; requestId: string } & StudioExplainMarkerAdmission)
  | { kind: 'studio-replay-result'; requestId: string; verification: StudioReplayVerification }
  | {
      kind: 'studio-play-result' | 'studio-projection-result' | 'studio-finalize-result';
      requestId: string;
    };

export type StudioInputResult =
  | StudioAcknowledgedResult
  | {
      kind: StudioAcknowledgedResult['kind'];
      requestId: string;
      error: { status: number; message: string };
    };

export type StudioWorkerViewUpdate =
  | {
      kind: 'studio-state';
      state: StudioRunState;
      resetRevision: number;
      periodic?: true;
      openingClock?: StudioClock;
      /** Local authoring data, separate from the public run and replay projections. */
      debugPause?: StudioDebugPause;
    }
  | Extract<WorkerUpdate, { kind: 'error' }>;

export type StudioWorkerUpdate =
  | StudioWorkerViewUpdate
  | StudioInputResult
  | { kind: 'studio-replay-progress'; requestId: string };
