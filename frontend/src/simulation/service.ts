import type { WorkspaceDatabase } from '../storage/database';
import type { Graph } from '../model/types';
import { asWorkspaceStorage } from '../storage/adapter';
import { workspaceStorage } from '../storage/runtime';
import type { WorkspaceStorage, WorkspaceOperation } from '../storage/contracts';
import { readWorkspaceIdentity } from '../storage/migration-settings';
import { StorageError } from '../model/validation';
import { AppUpdateBlockedError } from '../updates/errors';
import { behaviorsEnabled } from '../behaviors/feature';
import {
  studioBreakpointLimit,
  studioWatchLimit,
  studioWatchLength,
  type StudioBreakpoint,
  type StudioDebugAction,
  type StudioDebugPause,
} from '../behaviors/debug-types';
import { behaviorLineBreak } from '../behaviors/source-lexer';
import { getBehaviorLibrary } from '../behaviors/document';
import {
  behaviorTrust,
  captureBehaviorAuthority,
  captureBehaviorReviewScope,
} from '../behaviors/trust';
import { collaborationPermissions } from '../collaboration/access';
import { createStudioSimulationClient, SimulationClient } from './client';
import { SimulationRunStore, simulationRetentionLimits } from './run-store';
import { awaitStudioInputConfirmation } from './studio-client';
import { StudioReplayInterrupted, verifyStudioReplayWithDeadline } from './studio-replay-request';
import { assertSimulationModel, resolveScenario } from './schema';
import { compareSimulationResults } from './engine';
import {
  captureSimulationBehaviors,
  initializeSimulationBehaviorSnapshot,
  SimulationBehaviorError,
} from './behaviors';
import {
  canHaveWorker,
  ownRun,
  RunAlreadyOwned,
  runOwners,
  type RunOwnership,
} from './run-ownership';
import type { SimulationRunRecord } from './storage';
import type {
  RunOptions,
  SimulationBehaviorSnapshot,
  SimulationModel,
  SimulationReserveClose,
  SimulationResult,
  SimulationState,
} from './types';
import {
  blockedByStudioBehaviorFault,
  isStudioRunTerminal,
  studioBehaviorFaultPauseMessage,
  studioPreviewScoreInputMessage,
  studioTerminalPlayMessage,
  type ExecutionOptions,
  type SimulationSpeed,
  type StudioControlCommand,
  type StudioMonitorRate,
  type StudioReplayVerification,
  type StudioRunCapture,
  type StudioRunState,
  type StudioWorkerViewUpdate,
  type WorkerUpdate,
} from './protocol';
import { getStudioProject, validateStudioExploreValue } from '../studio/document';
import {
  captureStudioBehaviorSources,
  compileStudioBehaviorPlan,
  type StudioBehaviorSource,
} from '../studio/behavior-runtime';
import {
  indexStudioSpriteActivations,
  type StudioSpriteActivationIndex,
} from '../studio/behavior-references';
import { studioEnabled } from '../studio/feature';
import {
  StudioBridgeCommandError,
  studioBridgeGrant,
  studioRunVersionConflict,
} from '../studio/bridge-authority';
import { getStudioExploreTargetIssue } from '../studio/explore-controls';
import {
  resolveStudioPhysicsScenario,
  validateStudioPhysicsCommand,
} from '../studio/physics-definition';
import { suggestedStudioPlaybackSeconds } from '../studio/score-duration';
import { resolveStudioScoreStartPosition, type StudioScorePosition } from '../studio/score-runtime';
import { activeScoreEffects } from '../studio/score-effects';
import {
  captureStudioStageChart,
  studioStageLinkedNodeIds,
  type StudioStageChart,
} from '../studio/stage-projection';
import { createEmptySimulationModel } from './starter';

export type SimulationStartOptions = RunOptions & {
  speed?: SimulationSpeed;
  animated?: boolean;
  origin?: 'ui' | 'api';
  startPaused?: boolean;
  beforeWrite?: (scope: WorkspaceStorage) => Promise<void>;
};
export interface SimulationRunInfo {
  id: string;
  diagramId: string;
  status: SimulationState['status'];
  options: ExecutionOptions;
  model: SimulationModel;
  reserveCloses?: SimulationReserveClose[];
  createdAt: string;
  updatedAt: string;
  result?: SimulationResult;
  error?: string;
}
export interface SimulationView {
  run: SimulationRunInfo;
  state?: SimulationState;
  replayTimeSeconds?: number;
}
export interface StudioSimulationView {
  /** Local Message uses the same opening instant and declaration types as the worker.
   * Neither field is part of the public Studio run state. */
  openingClock?: import('../studio/clock').StudioClock;
  globalDeclarations?: readonly import('../behaviors/language').BehaviorProperty[];
  debugPause?: StudioDebugPause;
  id: string;
  diagramId: string;
  diagramVersion: number;
  snapshotId: number;
  resetRevision: number;
  project: StudioRunCapture['project'];
  stageChart: StudioStageChart;
  behaviorSources?: readonly Readonly<StudioBehaviorSource>[];
  model: SimulationModel;
  options: ExecutionOptions;
  physicsScenarioId?: string;
  opening: Pick<
    StudioSimulationStart,
    'start' | 'queueSignals' | 'seed' | 'durationSeconds' | 'useModelBehaviors'
  >;
  spriteActivationIds?: ReadonlySet<string>;
  spriteActivationIndex?: StudioSpriteActivationIndex;
  state?: StudioRunState;
  lastReplay?: StudioReplayVerification;
  error?: string;
}

export type StudioSimulationStart = Pick<StudioRunCapture, 'start' | 'queueSignals'> & {
  baseVersion?: number;
  seed?: number;
  scenarioId?: string;
  physicsScenarioId?: string;
  durationSeconds?: number;
  useModelBehaviors?: boolean;
  origin?: 'ui' | 'api';
  beforeWrite?: (scope: WorkspaceStorage) => Promise<void>;
};
type StudioPreviewStart = StudioSimulationStart & {
  baseVersion: number;
  start: StudioScorePosition;
};
interface StudioPreviewRequest {
  runId?: string;
  snapshotId?: number;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
}
interface StudioExplainStartRequest {
  runId?: string;
  signal: AbortSignal;
  pauseAtStart?: boolean;
}
interface StudioReadyStartRequest {
  runId: string;
  snapshotId: number;
  resetRevision: number;
  isCurrent?: () => boolean;
  signal?: AbortSignal;
}
interface StudioCompletedRestart {
  snapshotId: number;
  resetRevision: number;
  isCurrent: () => boolean;
}
type StudioStartRequest =
  | (StudioPreviewRequest & { kind: 'preview'; position: StudioScorePosition })
  | (StudioReadyStartRequest & { kind: 'ready' })
  | (StudioExplainStartRequest & { kind: 'explain' });
interface LiveStudioRun {
  view: StudioSimulationView;
  appliedBreakpoints?: readonly StudioBreakpoint[];
  origin: 'ui' | 'api';
  operation: WorkspaceOperation;
  client?: ReturnType<typeof createStudioSimulationClient>;
  ownership?: RunOwnership;
  behaviorAuthority?: BehaviorAuthority;
  bridgeGrant?: AbortSignal;
  replay?: AbortController;
  controlScope?: AbortController;
  automaticPlay?: AbortController;
  stopping?: boolean;
  abort: () => void;
}

export class StudioControlReset extends StorageError {
  constructor() {
    super(
      409,
      'The Studio run was reset before this command completed. It may have affected the prior playback state.',
    );
  }
}

export class StudioAutomaticPlayInterrupted extends Error {
  constructor() {
    super('A newer Studio control superseded automatic Play.');
  }
}

function interruptStudioAutomaticPlay(live: LiveStudioRun) {
  const automaticPlay = live.automaticPlay;
  live.automaticPlay = undefined;
  automaticPlay?.abort(new StudioAutomaticPlayInterrupted());
}
interface LiveRun {
  view: SimulationView;
  client?: SimulationClient;
  replayClient?: SimulationClient;
  replayOrigin?: 'ui' | 'api';
  behaviorResumeOrigin?: 'ui' | 'api';
  replayToken?: symbol;
  origin: 'ui' | 'api';
  writes: Promise<unknown>;
  operation: WorkspaceOperation;
  workspaceIdentity: string;
  release?: () => void;
  ownership?: RunOwnership;
  ownershipUpdate?: Promise<void>;
  replayReject?: (error: Error) => void;
  behaviorAuthority?: BehaviorAuthority;
  archiveReplayAuthority?: BehaviorAuthority;
  replayAuthority?: BehaviorAuthority;
  lastReserveClose?: { requestId: string; command?: SimulationReserveClose; saved?: Promise<void> };
  unsavedArchive?: { run: SimulationRunInfo; state?: SimulationState; requireExisting?: boolean };
}
export const simulationRuntimeLimits = { cachedRuns: 60, activeRuns: 4 };
const studioStartupTimeoutMs = 10_000;
const debuggerPausedMessage =
  'Execution is paused in the Message debugger. Continue there, reset or stop this run.';

function studioRunActive() {
  return new StudioBridgeCommandError(
    409,
    'STUDIO_RUN_ACTIVE',
    'diagramId',
    'This Studio project already has a live runtime.',
  );
}

type BehaviorAuthority = () => boolean;

function changedSimulationWorkspace() {
  return new StorageError(409, 'The workspace changed. Open the saved simulation run again.');
}

async function requireSimulationWorkspace(scope: WorkspaceStorage, expectedIdentity?: string) {
  const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
  if (transferPending)
    throw new StorageError(
      409,
      'Wait for the encrypted transfer to be verified before using simulation runs.',
    );
  if (expectedIdentity !== undefined && expectedIdentity !== incarnation)
    throw changedSimulationWorkspace();
  return incarnation;
}

function studioStartCancelled() {
  return new StorageError(
    409,
    'Studio playback was cancelled. Try again from the current Score state.',
  );
}

function sameScorePosition(left: StudioScorePosition | undefined, right: StudioScorePosition) {
  return !!left && left.sceneId === right.sceneId && left.frame === right.frame;
}

function sameStageChart(left: StudioStageChart, right: StudioStageChart) {
  return (
    left.diagramName === right.diagramName &&
    left.nodeTitles.size === right.nodeTitles.size &&
    [...left.nodeTitles].every(([id, title]) => right.nodeTitles.get(id) === title)
  );
}

export const studioPreviewContentChangedMessage =
  'The saved Studio or Stage content changed. Stop the captured run and preview the saved frame again.';

export function matchesStudioPreviewContent(
  project: StudioRunCapture['project'],
  stageChart: StudioStageChart,
  captured: Pick<StudioSimulationView, 'project' | 'stageChart'>,
) {
  // The dialog reads scenario choices from the saved project for the new run.
  const { physicsScenarios: _savedScenarios, ...savedContent } = project;
  const { physicsScenarios: _capturedScenarios, ...capturedContent } = captured.project;
  return (
    JSON.stringify(savedContent) === JSON.stringify(capturedContent) &&
    sameStageChart(stageChart, captured.stageChart)
  );
}

function requireHealthyStudioStart(view: StudioSimulationView) {
  const { state, error } = view;
  const failure =
    error ??
    state?.behaviorFault?.message ??
    (state?.status === 'failed' ? (state.message ?? 'The Studio run failed to start.') : undefined);
  if (failure !== undefined) throw new StorageError(500, failure);
}

function requireStudioStartup(
  view: StudioSimulationView,
  kind: StudioStartRequest['kind'],
  position?: StudioScorePosition,
) {
  requireHealthyStudioStart(view);
  const { state } = view;
  if (
    state?.status !== 'paused' ||
    state.preview ||
    state.tick !== 0 ||
    !state.score ||
    state.score.started !== false ||
    state.score.fault ||
    (position && !sameScorePosition(state.score.position, position))
  )
    throw new StorageError(
      500,
      kind === 'preview'
        ? 'Studio worker did not initialize at the selected preview frame.'
        : kind === 'ready'
          ? 'Studio worker did not initialize at the selected Score start.'
          : 'Studio worker did not initialize the new Explain run.',
    );
}

function behaviorAuthorityError(diagramId: string, authority?: BehaviorAuthority) {
  if (collaborationPermissions.role(diagramId))
    return new SimulationBehaviorError(
      409,
      'SIMULATION_BEHAVIOR_SHARED_UNSUPPORTED',
      'Behavior execution is unavailable during live collaboration.',
      'diagramId',
    );
  if (!authority?.())
    return new SimulationBehaviorError(
      403,
      'SIMULATION_BEHAVIOR_NOT_APPROVED',
      'Review and allow the saved Behavior source before running this simulation.',
      'behaviorsEnabled',
    );
}

function assertBehaviorAuthority(
  diagramId: string,
  authority?: BehaviorAuthority,
): asserts authority is BehaviorAuthority {
  const error = behaviorAuthorityError(diagramId, authority);
  if (error) throw error;
}

export function requireSimulationBehaviorPreview(diagramId: string) {
  if (!behaviorsEnabled)
    throw new SimulationBehaviorError(
      409,
      'SIMULATION_BEHAVIOR_UNAVAILABLE',
      'Enable Behaviors in this browser before running this simulation.',
      'behaviorsEnabled',
    );
  if (collaborationPermissions.role(diagramId)) throw behaviorAuthorityError(diagramId);
}

function authorizeBehaviorExecution(
  diagramId: string,
  snapshot: SimulationBehaviorSnapshot,
  previous?: BehaviorAuthority,
) {
  requireSimulationBehaviorPreview(diagramId);
  const authority = previous ?? captureBehaviorAuthority(diagramId, snapshot.definitions);
  assertBehaviorAuthority(diagramId, authority);
  return authority;
}

function archivedRun(run: SimulationRunRecord): SimulationRunRecord {
  if (!canHaveWorker(run.status)) return run;
  return {
    ...run,
    status: 'stopped',
    error:
      'Execution ended when this browser was closed. Start a new run or replay the saved model.',
  };
}

class SimulationCurrencyError extends StorageError {
  readonly code = 'SIMULATION_CURRENCY_MISMATCH';
  readonly issues: { path: string; code: string; message: string }[];
  constructor(currencies: string[]) {
    super(
      422,
      `Compare runs with the same currency. These runs use ${currencies.join(', ')}; exchange-rate conversion is not supported.`,
    );
    this.issues = [{ path: 'runIds', code: this.code, message: this.message }];
  }
}

type StudioPlaybackEndReason = 'controls' | 'explain-restart';

/** One authoritative runtime shared by UI and Repository/API commands. */
export class SimulationService {
  private runs = new Map<string, LiveRun>();
  private studioRuns = new Map<string, LiveStudioRun>();
  private studioStarts = new Map<string, AbortController>();
  private studioBreakpoints = new Map<string, StudioBreakpoint[]>();
  private activeRuns = new Map<string, string>();
  private listeners = new Set<() => void>();
  private studioStopListeners = new Set<
    (diagramId: string, reason: StudioPlaybackEndReason) => void
  >();
  private revision = 0;
  private observer?: () => void;
  private behaviorObserver?: () => void;
  private permissionRefresh = 0;
  private generation = 0;
  private db: WorkspaceStorage;
  private selectedRunId?: string;
  private pendingWorkers = 0;
  constructor(input: WorkspaceStorage | WorkspaceDatabase = workspaceStorage) {
    this.db = asWorkspaceStorage(input);
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  subscribeStudioStop(listener: (diagramId: string, reason: StudioPlaybackEndReason) => void) {
    this.studioStopListeners.add(listener);
    return () => {
      this.studioStopListeners.delete(listener);
    };
  }
  version = () => this.revision;
  /** A restart may retain archives, but cannot silently discard running work. */
  async settleBeforeAppUpdate() {
    const busy = () =>
      this.pendingWorkers > 0 ||
      [...this.runs.values()].some((live) => !!live.client || !!live.replayReject) ||
      [...this.studioRuns.values()].some(
        ({ client, view }) =>
          !!client && view.state?.status !== 'completed' && view.state?.status !== 'failed',
      );
    if (busy()) {
      throw new AppUpdateBlockedError('waitForRun');
    }
    await Promise.all([...this.runs.values()].map((live) => live.writes));
    if (busy()) {
      throw new AppUpdateBlockedError('waitForRun');
    }
    // The background writer retains failures for the UI instead of rejecting
    // its queue. Retry any retained terminal archive; a second failure must
    // reject this preflight, preserving the RAM-only result in the open tab.
    let retried = false;
    try {
      for (const [id, live] of this.runs)
        if (live.unsavedArchive) {
          await this.archiveLive(id, live, live.unsavedArchive);
          retried = true;
        }
    } finally {
      if (retried) this.emit();
    }
  }
  private emit() {
    this.revision++;
    for (const listener of this.listeners) listener();
  }
  private reserveWorker(replacing?: LiveRun) {
    const resident = [...this.runs.values()].reduce(
      (count, live) =>
        count + Number(!!live.client) + Number(live !== replacing && !!live.replayClient),
      [...this.studioRuns.values()].filter(({ client }) => !!client).length,
    );
    if (resident + this.pendingWorkers >= simulationRuntimeLimits.activeRuns)
      throw new StorageError(
        409,
        `At most ${simulationRuntimeLimits.activeRuns} execution or replay workers can be resident at once, including paused runs. Stop a run before starting another.`,
      );
    this.pendingWorkers++;
    return () => {
      this.pendingWorkers--;
    };
  }
  private cancelReplay(live: LiveRun, error?: Error) {
    live.replayClient?.dispose();
    live.replayClient = undefined;
    live.replayOrigin = undefined;
    live.replayToken = undefined;
    live.replayAuthority = undefined;
    const reject = live.replayReject;
    live.replayReject = undefined;
    if (error) reject?.(error);
  }
  view(runId?: string): SimulationView | undefined {
    return runId ? this.runs.get(runId)?.view : undefined;
  }
  current(diagramId: string): SimulationView | undefined {
    const id = this.activeRuns.get(diagramId);
    return id ? this.runs.get(id)?.view : undefined;
  }
  studioView(diagramId: string): StudioSimulationView | undefined {
    return this.studioRuns.get(diagramId)?.view;
  }

  startStudio(graph: Graph, input: StudioSimulationStart = {}): Promise<StudioSimulationView> {
    return this.startStudioRun(graph, input);
  }

  startStudioFromPreview(
    graph: Graph,
    input: StudioPreviewStart,
    request: StudioPreviewRequest,
  ): Promise<StudioSimulationView> {
    return this.startStudioRun(
      graph,
      { ...input },
      { ...request, kind: 'preview', position: { ...input.start } },
    );
  }

  startStudioFromReady(
    graph: Graph,
    input: Pick<StudioSimulationStart, 'start' | 'origin' | 'beforeWrite'>,
    request: StudioReadyStartRequest,
  ): Promise<StudioSimulationView> {
    const active = this.studioView(graph.diagram.id);
    return this.startStudioRun(
      graph,
      {
        ...input,
        baseVersion: graph.diagram.version,
        seed: active?.options.seed,
        durationSeconds: active?.options.durationSeconds,
        scenarioId: active?.options.scenarioId,
        physicsScenarioId: active?.physicsScenarioId,
        useModelBehaviors: active?.opening.useModelBehaviors,
        queueSignals: active?.opening.queueSignals,
      },
      { ...request, kind: 'ready' },
    );
  }

  startStudioForExplain(
    graph: Graph,
    input: StudioSimulationStart,
    request: StudioExplainStartRequest,
  ): Promise<StudioSimulationView> {
    return this.startStudioRun(
      graph,
      { ...input, baseVersion: graph.diagram.version },
      {
        ...request,
        kind: 'explain',
      },
    );
  }

  private async startStudioRun(
    graph: Graph,
    input: StudioSimulationStart,
    request?: StudioStartRequest,
  ): Promise<StudioSimulationView> {
    const preview = request?.kind === 'preview' ? request : undefined;
    const ready = request?.kind === 'ready' ? request : undefined;
    const { id: diagramId, version: diagramVersion } = graph.diagram;
    if (!studioEnabled || collaborationPermissions.role(diagramId))
      throw new StorageError(403, 'Studio playback requires a private Studio workspace.');
    if (this.studioStarts.has(diagramId) || (!request && this.studioRuns.has(diagramId)))
      throw studioRunActive();
    if (input.baseVersion !== undefined && diagramVersion !== input.baseVersion)
      throw studioRunVersionConflict();
    const project = getStudioProject(graph);
    if (!project || (!project.scenes.length && !project.exploreControls?.length))
      throw new StorageError(
        422,
        'Create a Score scene or Explore control before starting Studio.',
      );
    const previous = this.studioRuns.get(diagramId);
    function checkRequest(active: LiveStudioRun | undefined) {
      request?.signal?.throwIfAborted();
      if (active?.view.debugPause) throw new StorageError(409, debuggerPausedMessage);
      if (ready) {
        if (ready.isCurrent && !ready.isCurrent()) throw studioStartCancelled();
        const state = active?.view.state;
        if (
          active !== previous ||
          active?.view.id !== ready.runId ||
          active.view.snapshotId !== ready.snapshotId ||
          active.view.resetRevision !== ready.resetRevision ||
          active.view.error ||
          !active.client ||
          state?.status !== 'paused' ||
          state.preview ||
          state.behaviorFault ||
          state.score.started
        )
          throw new StorageError(
            409,
            'The Ready Score run changed. Choose its starting point again.',
          );
        if (state.pendingInputs)
          throw new StorageError(
            409,
            'The Ready Score run has queued input. Play or reset it before choosing another start.',
          );
        if (active.client.hasPendingControls())
          throw new StorageError(
            409,
            'Wait for the pending Studio control before changing the starting point.',
          );
      }
      if (request?.kind === 'explain') {
        if (active !== previous || active?.view.id !== request.runId)
          throw new StorageError(409, 'The Score run changed while entering this Explain step.');
        if (active?.view.state?.behaviorFault)
          throw new StorageError(409, active.view.state.behaviorFault.message);
      }
      if (!preview) return;
      if (preview.isCurrent && !preview.isCurrent()) throw studioStartCancelled();
      if (
        active !== previous ||
        (active
          ? active.view.id !== preview.runId ||
            active.view.snapshotId !== preview.snapshotId ||
            !active.client ||
            !active.view.state ||
            active.view.state.status === 'running' ||
            !sameScorePosition(active.view.state.preview?.position, preview.position)
          : preview.runId !== undefined || preview.snapshotId !== undefined)
      )
        throw new StorageError(409, 'The paused Score preview changed. Preview the frame again.');
    }
    checkRequest(previous);
    let startupPosition = preview?.position;
    if (ready) {
      startupPosition = resolveStudioScoreStartPosition(project, input.start);
      if (!startupPosition)
        throw new StorageError(422, 'Choose a saved Score marker or the scene start.');
    }
    if (preview) {
      if (input.baseVersion === undefined)
        throw new StorageError(428, 'Save the Studio project before starting from its preview.');
      const { sceneId, frame } = preview.position;
      if (
        !Number.isSafeInteger(frame) ||
        frame < 0 ||
        !project.scenes.some(({ id, frameCount }) => id === sceneId && frame < frameCount)
      )
        throw new StorageError(422, 'Choose a preview frame within a saved Studio scene.');
    }
    const stageChart = captureStudioStageChart(graph, project);
    if (preview && previous && !matchesStudioPreviewContent(project, stageChart, previous.view))
      throw new StorageError(409, studioPreviewContentChangedMessage);
    const model = graph.simulation ?? createEmptySimulationModel();
    assertSimulationModel(model);
    for (const control of project.exploreControls ?? []) {
      const issue = getStudioExploreTargetIssue(graph, control);
      if (issue) throw new StorageError(422, issue);
    }
    if (
      input.scenarioId !== undefined &&
      !model.scenarios.some(({ id }) => id === input.scenarioId)
    )
      throw new StorageError(422, 'Choose a saved Studio simulation scenario.');
    const physicsScenario = resolveStudioPhysicsScenario(
      project.physicsScenarios,
      input.physicsScenarioId,
    );
    const durationSeconds =
      input.durationSeconds ??
      graph.simulation?.defaults.durationSeconds ??
      suggestedStudioPlaybackSeconds(project);
    const seed = input.seed ?? model.defaults.seed;
    if (
      !Number.isSafeInteger(seed) ||
      seed < 0 ||
      !Number.isFinite(durationSeconds) ||
      durationSeconds <= 0 ||
      durationSeconds > 315360000
    )
      throw new StorageError(422, 'Choose a nonnegative seed and a positive Studio run duration.');
    const id = crypto.randomUUID();
    const behaviorSources = captureStudioBehaviorSources(
      project,
      getBehaviorLibrary(graph).definitions,
    );
    const { globals: globalDeclarations } = compileStudioBehaviorPlan(project, behaviorSources);
    const savedModelBehaviors = input.useModelBehaviors
      ? captureSimulationBehaviors(graph, undefined, input.scenarioId)
      : undefined;
    const modelBehaviors = savedModelBehaviors
      ? initializeSimulationBehaviorSnapshot(
          savedModelBehaviors,
          resolveScenario(model, input.scenarioId),
        )
      : undefined;
    const reviewedSources = [...behaviorSources, ...(modelBehaviors?.definitions ?? [])];
    if (
      input.queueSignals?.closeReserveNodeId !== undefined &&
      (!modelBehaviors ||
        !model.nodes.some(
          ({ id, type }) => id === input.queueSignals?.closeReserveNodeId && type === 'work',
        ))
    )
      throw new StorageError(
        422,
        'Choose a work node and enable reviewed model Behaviors to close its reserve.',
      );
    const capture: StudioRunCapture = structuredClone({
      project,
      movieName: graph.diagram.name,
      model,
      options: {
        durationSeconds,
        seed,
        runId: id,
        ...(input.scenarioId === undefined ? {} : { scenarioId: input.scenarioId }),
        ...(modelBehaviors ? { behaviors: modelBehaviors } : {}),
      },
      ...(physicsScenario && {
        physicsScenarioId: physicsScenario.id,
        initialBodyIds: physicsScenario.initialBodyIds,
      }),
      start: preview?.position ?? input.start,
      queueSignals: input.queueSignals,
      ...(behaviorSources.length ? { behaviorSources } : {}),
    });
    const releaseWorker = this.reserveWorker();
    const generation = this.generation;
    const bridgeGrant = input.origin === 'api' ? studioBridgeGrant() : undefined;
    const start = new AbortController();
    this.studioStarts.set(diagramId, start);
    let operation: WorkspaceOperation | undefined;
    let ownership: RunOwnership | undefined;
    let live: LiveStudioRun | undefined;
    const checkStart = () => {
      start.signal.throwIfAborted();
      operation?.signal.throwIfAborted();
      bridgeGrant?.throwIfAborted();
      if (generation !== this.generation || this.studioStarts.get(diagramId) !== start)
        throw studioStartCancelled();
      if (collaborationPermissions.role(diagramId))
        throw new StorageError(403, 'Studio playback requires a local project.');
      checkRequest(this.studioRuns.get(diagramId));
      previous?.operation.signal.throwIfAborted();
      previous?.bridgeGrant?.throwIfAborted();
      if (previous?.behaviorAuthority)
        assertBehaviorAuthority(diagramId, previous.behaviorAuthority);
    };
    const checkSettings = async (scope: WorkspaceStorage) => {
      if ((await scope.settings.get('storage-consent'))?.value !== true)
        throw new StorageError(
          403,
          'Accept local browser storage before starting Studio playback.',
        );
      if (input.origin === 'api' && (await scope.settings.get('mcp-access'))?.value !== 'write')
        throw new StorageError(403, 'Studio playback through MCP requires Read + write access.');
    };
    const checkRevision = (current: Graph['diagram'] | undefined) => {
      if (!current) throw new StorageError(404, 'Studio project does not exist.');
      if (input.baseVersion !== undefined && current.version !== input.baseVersion)
        throw studioRunVersionConflict();
    };
    try {
      operation = await this.db.captureOperation();
      checkStart();
      if (!previous) ownership = await ownRun(`studio:${diagramId}`, true);
      const current = await operation.storage.atomic(
        'r',
        ['settings', 'diagrams', 'nodes', 'edges', 'owners', 'datasets', 'simulationModels'],
        async (scope) => {
          await checkSettings(scope);
          await input.beforeWrite?.(scope);
          const diagram = await scope.diagrams.get(diagramId);
          if (!diagram) return;
          const simulation = (await scope.simulationModels.get(diagramId))?.model;
          // Admission compares the Score, simulation and captured Stage labels.
          // Unlinked Charts, edges and datasets are not part of this capture.
          const linkedIds = [...studioStageLinkedNodeIds(capture.project)];
          const nodes = linkedIds.length
            ? (await scope.nodes.bulkGet(linkedIds)).flatMap((node) =>
                node?.diagramId === diagramId ? [node] : [],
              )
            : [];
          return { diagram, simulation, nodes };
        },
      );
      await operation.check();
      checkStart();
      if (!current) throw new StorageError(404, 'Studio project does not exist.');
      if (request) checkRevision(current.diagram);
      // An admitted run can retain its inputs across saves that do not alter its capture.
      if (
        JSON.stringify(current.diagram.settings.studio) !== JSON.stringify(capture.project) ||
        JSON.stringify(current.simulation ?? createEmptySimulationModel()) !==
          JSON.stringify(capture.model) ||
        !sameStageChart(stageChart, captureStudioStageChart(current, capture.project))
      )
        throw studioRunVersionConflict(
          'The saved Studio project changed. Resume from its current revision.',
        );
      if (reviewedSources.length || input.useModelBehaviors) {
        const saved = new Map(
          getBehaviorLibrary(current).definitions.map((definition) => [definition.id, definition]),
        );
        if (
          reviewedSources.some(
            ({ id, source, version }) =>
              saved.get(id)?.source !== source || saved.get(id)?.version !== version,
          ) ||
          (input.useModelBehaviors &&
            JSON.stringify(captureSimulationBehaviors(current, undefined, input.scenarioId)) !==
              JSON.stringify(savedModelBehaviors))
        )
          throw studioRunVersionConflict(
            'A saved Studio Behavior changed. Play the current project again.',
          );
      }
      let behaviorAuthority: BehaviorAuthority | undefined;
      if (reviewedSources.length) {
        behaviorAuthority = captureBehaviorAuthority(diagramId, reviewedSources);
        assertBehaviorAuthority(diagramId, behaviorAuthority);
        this.watchBehaviorAuthority();
      }
      const spriteActivationIndex = indexStudioSpriteActivations(capture.project, behaviorSources);
      const entry: LiveStudioRun = {
        view: {
          id,
          diagramId,
          diagramVersion,
          snapshotId: 0,
          resetRevision: 0,
          project: capture.project,
          stageChart,
          behaviorSources: capture.behaviorSources,
          ...(globalDeclarations.length && { globalDeclarations }),
          model: capture.model,
          options: capture.options,
          ...(capture.physicsScenarioId === undefined
            ? {}
            : { physicsScenarioId: capture.physicsScenarioId }),
          opening: {
            start: capture.start,
            queueSignals: capture.queueSignals,
            seed: input.seed,
            durationSeconds: input.durationSeconds,
            useModelBehaviors: input.useModelBehaviors,
          },
          spriteActivationIds: new Set(spriteActivationIndex.bySprite.keys()),
          spriteActivationIndex,
        },
        origin: input.origin ?? 'ui',
        operation,
        ownership,
        behaviorAuthority,
        bridgeGrant,
        abort: () => this.stopStudio(diagramId, id),
      };
      live = entry;
      if (request) {
        const signal = AbortSignal.any([
          start.signal,
          operation.signal,
          ...[
            request.signal,
            bridgeGrant,
            previous?.operation.signal,
            previous?.bridgeGrant,
          ].filter((signal): signal is AbortSignal => signal !== undefined),
        ]);
        const checkCandidate = async () => {
          await entry.operation.check();
          await entry.operation.storage.atomic('r', ['settings', 'diagrams'], async (scope) => {
            await checkSettings(scope);
            checkRevision(await scope.diagrams.get(diagramId));
            await input.beforeWrite?.(scope);
          });
          checkStart();
          if (behaviorAuthority) {
            assertBehaviorAuthority(diagramId, behaviorAuthority);
            assertBehaviorAuthority(
              diagramId,
              captureBehaviorAuthority(diagramId, reviewedSources),
            );
          }
        };
        await this.awaitStudioStartup(
          entry,
          capture,
          request,
          signal,
          checkCandidate,
          startupPosition,
        );
        await checkCandidate();
        if (preview || ready) requireStudioStartup(entry.view, request.kind, startupPosition);
        else requireHealthyStudioStart(entry.view);
        // Keep the existing cross-tab lease held until the replacement owns it.
        if (previous) {
          entry.ownership = previous.ownership;
          previous.ownership = undefined;
        }
      }
      this.studioRuns.set(diagramId, entry);
      operation.signal.addEventListener('abort', entry.abort, { once: true });
      bridgeGrant?.addEventListener('abort', entry.abort, { once: true });
      if (previous) this.disposeStudioRun(previous);
      if (request)
        void entry.ownership
          ?.setPaused(entry.view.state?.status !== 'running')
          .catch(() => undefined);
      else
        entry.client = createStudioSimulationClient(capture, (update) =>
          this.publishStudioUpdate(entry, update),
        );
      this.applyStudioBreakpoints(entry);
      this.watchPermissions();
      this.emit();
      return entry.view;
    } catch (error) {
      if (live) {
        if (this.studioRuns.get(diagramId) === live) this.stopStudio(diagramId, id);
        else this.disposeStudioRun(live);
      } else {
        ownership?.release();
        operation?.dispose();
      }
      if (error instanceof RunAlreadyOwned) throw studioRunActive();
      throw error;
    } finally {
      if (this.studioStarts.get(diagramId) === start) this.studioStarts.delete(diagramId);
      releaseWorker();
    }
  }

  private updateStudioView(entry: LiveStudioRun, update: StudioWorkerViewUpdate) {
    const snapshotId = entry.view.snapshotId + 1;
    entry.view =
      update.kind === 'error'
        ? { ...entry.view, snapshotId, debugPause: undefined, error: update.message }
        : {
            ...entry.view,
            snapshotId,
            ...(update.openingClock && { openingClock: update.openingClock }),
            debugPause: update.debugPause,
            state: update.state,
            resetRevision: update.resetRevision,
            error: undefined,
          };
  }

  private publishStudioUpdate(entry: LiveStudioRun, update: StudioWorkerViewUpdate) {
    if (this.studioRuns.get(entry.view.diagramId) !== entry || entry.operation.signal.aborted)
      return;
    if (update.kind === 'studio-state' && update.resetRevision < entry.view.resetRevision) return;
    this.updateStudioView(entry, update);
    if (update.kind === 'studio-state')
      void entry.ownership?.setPaused(update.state.status !== 'running').catch(() => undefined);
    this.emit();
  }

  private async awaitStudioStartup(
    entry: LiveStudioRun,
    capture: StudioRunCapture,
    request: StudioStartRequest,
    signal: AbortSignal,
    checkCandidate: () => Promise<void>,
    startupPosition?: StudioScorePosition,
  ) {
    let inspect: (() => void) | undefined;
    const wait = (ready: (state: StudioRunState) => boolean, timeout: string) =>
      new Promise<void>((resolve, reject) => {
        const finish = (error?: unknown) => {
          inspect = undefined;
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          if (error === undefined) resolve();
          else reject(error);
        };
        const abort = () => finish(signal.reason);
        const timer = setTimeout(
          () => finish(new StorageError(504, timeout)),
          studioStartupTimeoutMs,
        );
        inspect = () => {
          try {
            signal.throwIfAborted();
            requireHealthyStudioStart(entry.view);
            if (entry.view.state && ready(entry.view.state)) finish();
          } catch (error) {
            finish(error);
          }
        };
        signal.addEventListener('abort', abort, { once: true });
        inspect();
      });

    signal.throwIfAborted();
    entry.client = createStudioSimulationClient(capture, (update) => {
      if (this.studioRuns.get(entry.view.diagramId) === entry) {
        this.publishStudioUpdate(entry, update);
        return;
      }
      if (
        signal.aborted ||
        (request.kind === 'preview' && update.kind === 'studio-state' && update.periodic)
      )
        return;
      this.updateStudioView(entry, update);
      inspect?.();
    });
    await wait(
      () => true,
      request.kind === 'preview'
        ? 'Studio worker did not confirm the preview start.'
        : request.kind === 'ready'
          ? 'Studio worker did not confirm the selected Score start.'
          : 'Studio worker did not confirm the new Explain run.',
    );
    requireStudioStartup(entry.view, request.kind, startupPosition);
    if (request.kind === 'explain' && request.pauseAtStart !== undefined) {
      await checkCandidate();
      signal.throwIfAborted();
      requireHealthyStudioStart(entry.view);
      this.applyStudioBreakpoints(entry);
      entry.client.send({ kind: 'studio-explain-marker', pause: request.pauseAtStart });
      await wait(
        (state) =>
          !!entry.view.debugPause ||
          (state.score.started && (!request.pauseAtStart || state.status === 'paused')),
        'Score did not confirm the Explain step.',
      );
    }
  }

  studioControlSignal(diagramId: string, id: string) {
    const live = this.studioRuns.get(diagramId);
    if (!live || live.view.id !== id)
      throw new StorageError(409, 'The Studio runtime ended. Play the current project again.');
    return (live.controlScope ??= new AbortController()).signal;
  }

  setStudioMonitorRate(diagramId: string, id: string, rate: StudioMonitorRate) {
    const live = this.studioRuns.get(diagramId);
    if (live?.view.id === id && !live.view.error && !live.stopping)
      live.client?.setMonitorRate(rate);
  }

  /** Store only editor-session choices. A saved revision with different text cannot inherit them. */
  setStudioBreakpoints(diagramId: string, breakpoints: readonly StudioBreakpoint[]) {
    const points: StudioBreakpoint[] = [];
    for (const { sourceId, source, line } of breakpoints) {
      if (
        !Number.isSafeInteger(line) ||
        line < 1 ||
        line > source.split(behaviorLineBreak).length ||
        points.some(
          (point) => point.sourceId === sourceId && point.line === line && point.source === source,
        )
      )
        continue;
      points.push({ sourceId, source, line });
      if (points.length === studioBreakpointLimit) break;
    }
    if (points.length) this.studioBreakpoints.set(diagramId, points);
    else this.studioBreakpoints.delete(diagramId);
    const live = this.studioRuns.get(diagramId);
    if (live) this.applyStudioBreakpoints(live);
  }

  private applyStudioBreakpoints(live: LiveStudioRun) {
    if (live.origin !== 'ui' || !live.client || live.view.error || live.stopping) return;
    const points = this.studioBreakpoints.get(live.view.diagramId);
    if (live.appliedBreakpoints === points) return;
    const matching = points?.filter(({ sourceId, source }) =>
      live.view.behaviorSources?.some((item) => item.id === sourceId && item.source === source),
    );
    if (matching?.length || live.appliedBreakpoints) live.client.setBreakpoints(matching ?? []);
    live.appliedBreakpoints = points;
  }

  private debugClient(diagramId: string, id: string, pauseId: number, frameIndex?: number) {
    const live = this.studioRuns.get(diagramId);
    if (
      !live?.client ||
      live.origin !== 'ui' ||
      live.view.id !== id ||
      live.view.debugPause?.pauseId !== pauseId ||
      (frameIndex !== undefined &&
        (!Number.isSafeInteger(frameIndex) || !live.view.debugPause.frames[frameIndex])) ||
      live.stopping ||
      live.client.hasPendingReset() ||
      live.operation.signal.aborted ||
      collaborationPermissions.role(diagramId) ||
      !live.behaviorAuthority?.()
    )
      return;
    return live.client;
  }

  studioDebugControl(diagramId: string, id: string, pauseId: number, action: StudioDebugAction) {
    this.debugClient(diagramId, id, pauseId)?.debugControl(pauseId, action);
  }

  setStudioDebugWatches(
    diagramId: string,
    id: string,
    pauseId: number,
    frameIndex: number,
    expressions: readonly string[],
  ) {
    this.debugClient(diagramId, id, pauseId, frameIndex)?.setDebugWatches(
      pauseId,
      frameIndex,
      expressions.slice(0, studioWatchLimit).filter((value) => value.length <= studioWatchLength),
    );
  }

  studioResetPending(diagramId: string, id: string) {
    const live = this.studioRuns.get(diagramId);
    return live?.view.id === id && !!live.client?.hasPendingReset();
  }

  studioAutomaticPlaySignal(diagramId: string, id: string) {
    const live = this.studioRuns.get(diagramId);
    if (!live || live.view.id !== id)
      throw new StorageError(409, 'The Studio runtime ended. Play the current project again.');
    return (live.automaticPlay ??= new AbortController()).signal;
  }

  restartCompletedStudio(
    diagramId: string,
    id: string,
    restartCompleted: StudioCompletedRestart,
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
    requestGrant?: AbortSignal,
  ) {
    return this.controlStudio(diagramId, id, { kind: 'studio-reset' }, beforeWrite, requestGrant, {
      restartCompleted,
    });
  }

  async controlStudio(
    diagramId: string,
    id: string,
    command:
      | StudioControlCommand
      | { kind: 'studio-stop'; reason?: 'explain-restart' }
      | { kind: 'studio-replay' },
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
    requestGrant?: AbortSignal,
    {
      confirmProjection = false,
      restartCompleted,
      scoreResetRevision,
    }: {
      confirmProjection?: boolean;
      restartCompleted?: StudioCompletedRestart;
      scoreResetRevision?: number;
    } = {},
  ) {
    const live = this.studioRuns.get(diagramId);
    if (!live || live.view.id !== id || !live.client)
      throw new StorageError(409, 'The Studio runtime ended. Play the current project again.');
    const client = live.client;
    const controlScope =
      command.kind === 'studio-reset' ||
      command.kind === 'studio-stop' ||
      command.kind === 'studio-replay'
        ? undefined
        : this.studioControlSignal(diagramId, id);
    const checkAuthority = () => {
      if (this.studioRuns.get(diagramId) !== live || collaborationPermissions.role(diagramId))
        throw new StorageError(403, 'Studio playback is no longer available for this project.');
      requestGrant?.throwIfAborted();
      live.bridgeGrant?.throwIfAborted();
      if (live.behaviorAuthority) assertBehaviorAuthority(diagramId, live.behaviorAuthority);
      controlScope?.throwIfAborted();
    };
    await live.operation.check();
    if (beforeWrite) {
      await live.operation.storage.atomic('r', ['settings'], beforeWrite);
      await live.operation.check();
    }
    checkAuthority();
    if (live.stopping) throw new StorageError(409, 'Wait for Studio to finish stopping.');
    if (live.view.debugPause && command.kind !== 'studio-reset' && command.kind !== 'studio-stop') {
      if (command.kind === 'studio-pause') return;
      throw new StorageError(409, debuggerPausedMessage);
    }
    const resetting = client.hasPendingReset();
    if (resetting && (command.kind === 'studio-play' || command.kind === 'studio-replay'))
      throw new StorageError(
        409,
        'Studio is resetting. Wait for the rebuilt run before playing or verifying replay.',
      );
    if (
      restartCompleted &&
      (!restartCompleted.isCurrent() ||
        live.view.snapshotId !== restartCompleted.snapshotId ||
        live.view.resetRevision !== restartCompleted.resetRevision ||
        live.view.state?.status !== 'completed' ||
        live.view.error ||
        resetting)
    )
      throw new StudioAutomaticPlayInterrupted();
    if (command.kind === 'studio-replay') {
      if (live.view.error)
        throw new StorageError(409, 'Reset the Studio run before verifying replay.');
      if (live.replay && !live.replay.signal.aborted)
        throw new StorageError(409, 'Studio is already verifying replay.');
      const replay = new AbortController();
      const signal = AbortSignal.any([
        replay.signal,
        live.operation.signal,
        ...(requestGrant ? [requestGrant] : []),
        ...(live.bridgeGrant ? [live.bridgeGrant] : []),
      ]);
      live.replay = replay;
      this.cancelStudioStart(diagramId);
      try {
        const verification = await verifyStudioReplayWithDeadline(client.verifyReplay, signal);
        signal.throwIfAborted();
        checkAuthority();
        live.view = {
          ...live.view,
          snapshotId: live.view.snapshotId + 1,
          lastReplay: verification,
        };
        this.emit();
        return verification;
      } finally {
        if (live.replay === replay) live.replay = undefined;
      }
    }
    if (live.view.state?.behaviorFault && blockedByStudioBehaviorFault(command.kind))
      throw new StorageError(409, studioBehaviorFaultPauseMessage);
    if (command.kind === 'studio-play' && isStudioRunTerminal(live.view.state?.status))
      throw new StorageError(409, studioTerminalPlayMessage);
    if (
      resetting &&
      (command.kind === 'studio-explain-marker' ||
        (command.kind === 'studio-input' &&
          (command.intent.kind === 'explore-set' ||
            command.intent.kind === 'chart-activate' ||
            command.intent.kind === 'stage-activity' ||
            command.intent.kind === 'stage-track' ||
            command.intent.kind === 'stage-panorama' ||
            command.intent.kind === 'stage-pointer' ||
            command.intent.kind === 'stage-key' ||
            command.intent.kind === 'stage-field-scroll' ||
            command.intent.kind === 'stage-field' ||
            command.intent.kind === 'sprite-activate')))
    )
      throw new StorageError(
        409,
        'Studio is resetting. Wait for the rebuilt run before sending another input.',
      );
    if (
      command.kind === 'studio-pause' ||
      command.kind === 'studio-preview' ||
      command.kind === 'studio-reset' ||
      (command.kind === 'studio-explain-marker' && command.pause)
    )
      interruptStudioAutomaticPlay(live);
    const confirmationSignal = () =>
      AbortSignal.any([
        live.operation.signal,
        ...(controlScope ? [controlScope] : []),
        ...(requestGrant ? [requestGrant] : []),
        ...(live.bridgeGrant ? [live.bridgeGrant] : []),
      ]);
    const confirmControl = async <T>(
      message: string,
      send: (signal: AbortSignal) => Promise<T>,
    ) => {
      const signal = confirmationSignal();
      this.cancelStudioStart(diagramId);
      live.replay?.abort(new StudioReplayInterrupted());
      const result = await awaitStudioInputConfirmation(signal, message, send);
      signal.throwIfAborted();
      checkAuthority();
      return result;
    };
    if (command.kind === 'studio-play')
      return confirmControl(
        'Studio Play could not be confirmed. It may have started.',
        client.sendPlay,
      );
    if (
      (confirmProjection || !live.view.state?.score.started || resetting) &&
      (command.kind === 'studio-pause' ||
        command.kind === 'studio-preview' ||
        command.kind === 'studio-leave-preview')
    )
      return confirmControl(
        command.kind === 'studio-pause'
          ? 'Studio Pause could not be confirmed. It may have taken effect.'
          : 'The Studio preview change could not be confirmed.',
        (signal) => client.sendProjectionControl(command, signal),
      );
    if (command.kind === 'studio-explain-marker' && command.markerId !== undefined) {
      const { markerId, pause } = command;
      return confirmControl('The Explain marker could not be confirmed.', (signal) =>
        client.sendExplainMarker(markerId, pause, signal),
      );
    }
    if (command.kind === 'studio-input' && command.intent.kind === 'chart-activate') {
      const { nodeId } = command.intent;
      if (live.view.error)
        throw new StorageError(409, 'Reset this Studio run before sending more inputs.');
      if (!live.view.project.chartBindings?.some((binding) => binding.nodeId === nodeId))
        throw new StorageError(
          422,
          'This Chart node has no Score activation binding in the captured run.',
        );
    }
    if (command.kind === 'studio-input' && command.intent.kind === 'explore-set') {
      const { controlId, value } = command.intent;
      const control = live.view.project.exploreControls?.find(({ id }) => id === controlId);
      if (!control) throw new StorageError(422, 'Choose an Explore control captured by this run.');
      validateStudioExploreValue(control, value, 'Explore value');
      if (live.view.error || ['completed', 'failed'].includes(live.view.state?.status ?? ''))
        throw new StorageError(409, 'Reset this Studio run before changing Explore controls.');
      if (live.view.state?.preview)
        throw new StorageError(409, 'Leave the Score preview before changing Explore controls.');
    }
    if (command.kind === 'studio-input') {
      const { intent } = command;
      if (intent.kind === 'physics-command') {
        if (resetting)
          throw new StorageError(
            409,
            'Studio is resetting. Wait for the current physics state before sending another command.',
          );
        validateStudioPhysicsCommand(intent.command, live.view.project.bodies ?? []);
      }
      if (live.view.error)
        throw new StorageError(409, 'Reset the Studio run before sending more inputs.');
      switch (intent.kind) {
        case 'physics-command':
          return confirmControl(
            'The physics command could not be confirmed. It may have been accepted.',
            (confirmation) => client.sendPhysics(intent.command, confirmation),
          );
        case 'explore-set':
          return confirmControl(
            'The Explore change could not be confirmed. It may have been applied.',
            (confirmation) => client.sendExplore(intent, confirmation),
          );
        case 'sprite-activate':
        case 'chart-activate':
        case 'stage-pointer':
        case 'stage-key':
        case 'stage-track':
        case 'stage-panorama':
        case 'stage-field-scroll':
        case 'stage-field':
        case 'stage-activity':
          return confirmControl(
            'The activation could not be confirmed. It may have been accepted.',
            (confirmation) => client.sendActivation(intent, confirmation),
          );
        default:
          if (
            intent.kind === 'goto' &&
            !live.view.project.markers?.some(({ id }) => id === intent.markerId)
          )
            throw new StorageError(422, 'Choose a marker captured by this Studio run.');
          if (live.view.state?.preview) throw new StorageError(409, studioPreviewScoreInputMessage);
          if (
            resetting ||
            (scoreResetRevision !== undefined && live.view.resetRevision !== scoreResetRevision)
          )
            throw new StorageError(
              409,
              intent.kind === 'wait-input'
                ? 'Score was reset. Read the current wait before sending another click or key press.'
                : intent.kind === 'signal' && scoreResetRevision !== undefined
                  ? 'Score was reset. Read the current wait before sending its signal.'
                  : 'Score was reset. Use the current Score state before sending another command.',
            );
          await confirmControl(
            'The Score input could not be confirmed. It may have been accepted.',
            (confirmation) => client.sendScore(intent, confirmation),
          );
          return;
      }
    }
    if (command.kind === 'studio-stop') {
      interruptStudioAutomaticPlay(live);
      const { state, project, error } = live.view;
      if (
        !error &&
        !live.view.debugPause &&
        !state?.behaviorFault &&
        !isStudioRunTerminal(state?.status) &&
        (state?.behaviors?.timers?.length ||
          state?.behaviors?.inactivity ||
          [
            project.movieBehaviors,
            project.sceneBehaviors,
            activeScoreEffects(project).frameBehaviors,
          ].some((bindings) => bindings?.some((item) => item.enabled)))
      ) {
        live.stopping = true;
        try {
          await confirmControl('Studio Stop could not be confirmed.', client.sendFinalize);
        } finally {
          live.stopping = false;
        }
      }
      this.endStudioPlayback(diagramId, id, command.reason);
      return;
    }
    this.cancelStudioStart(diagramId);
    live.replay?.abort(new StudioReplayInterrupted());
    if (command.kind !== 'studio-reset') {
      client.send(command);
      return;
    }
    // Reset supersedes any previous automatic Play. Reserve the restart's scope after that.
    const restart = restartCompleted && {
      ...restartCompleted,
      signal: this.studioAutomaticPlaySignal(diagramId, id),
    };
    const reset =
      confirmProjection || restart
        ? awaitStudioInputConfirmation(
            confirmationSignal(),
            'Studio Reset could not be confirmed. It may have taken effect.',
            client.sendReset,
          )
        : client.send(command);
    live.controlScope?.abort(new StudioControlReset());
    live.controlScope = undefined;
    if (live.view.lastReplay) live.view = { ...live.view, lastReplay: undefined };
    this.emit();
    if (reset) {
      await reset;
      await live.operation.check();
      checkAuthority();
    }
    if (restart) {
      restart.signal.throwIfAborted();
      if (
        !restart.isCurrent() ||
        live.view.resetRevision !== restart.resetRevision + 1 ||
        live.view.state?.status !== 'paused' ||
        live.view.state.score.started ||
        live.view.state.preview
      )
        throw new StudioAutomaticPlayInterrupted();
      return confirmControl('Studio Play could not be confirmed. It may have started.', (signal) =>
        client.sendPlay(AbortSignal.any([signal, restart.signal])),
      );
    }
  }

  private cancelStudioStart(diagramId: string) {
    this.studioStarts.get(diagramId)?.abort(studioStartCancelled());
  }

  endStudioPlayback(diagramId: string, id: string, reason: StudioPlaybackEndReason = 'controls') {
    if (this.studioRuns.get(diagramId)?.view.id !== id) return;
    for (const listener of this.studioStopListeners) listener(diagramId, reason);
    this.stopStudio(diagramId, id);
  }

  stopStudio(diagramId: string, id?: string) {
    const live = this.studioRuns.get(diagramId);
    if (!id || live?.view.id === id) this.cancelStudioStart(diagramId);
    if (!live || (id && live.view.id !== id)) return;
    this.studioRuns.delete(diagramId);
    this.disposeStudioRun(live);
    this.emit();
  }

  private disposeStudioRun(live: LiveStudioRun) {
    live.operation.signal.removeEventListener('abort', live.abort);
    live.bridgeGrant?.removeEventListener('abort', live.abort);
    live.replay?.abort(
      live.operation.signal.reason ?? live.bridgeGrant?.reason ?? new StudioReplayInterrupted(),
    );
    interruptStudioAutomaticPlay(live);
    live.client?.dispose(live.operation.signal.reason ?? live.bridgeGrant?.reason);
    live.ownership?.release();
    live.operation.dispose();
  }
  async selectRun(id: string) {
    const run = await this.get(id);
    const live = this.requireLocalRun(id);
    await live.operation.check();
    if (this.runs.get(id) !== live) throw new StorageError(409, 'Simulation service was closed.');
    this.activeRuns.set(run.diagramId, id);
    this.selectedRunId = id;
    this.emit();
    return run;
  }
  /** Synchronously detach an obsolete canvas view without deleting its immutable archive. */
  async detachCanvasRun(diagramId: string, runId: string) {
    if (this.activeRuns.get(diagramId) !== runId) return;
    this.activeRuns.delete(diagramId);
    this.emit();
    const live = this.runs.get(runId);
    if (
      live?.origin === 'ui' &&
      live.client &&
      ['running', 'paused', 'ready'].includes(live.view.run.status)
    ) {
      try {
        await this.control(runId, 'stop');
      } catch (error) {
        // A final worker update may win the race with the stop request.
        if (live.client && ['running', 'paused', 'ready'].includes(live.view.run.status))
          throw error;
      }
      await live.writes;
    }
  }
  private watchPermissions() {
    if (this.observer) return;
    const refresh = () => {
      const token = ++this.permissionRefresh;
      const processRuns = [...this.runs];
      void this.db
        .atomic('r', ['settings', 'diagrams'], async (scope) => ({
          consent: (await scope.settings.get('storage-consent'))?.value === true,
          write: (await scope.settings.get('mcp-access'))?.value === 'write',
          diagrams: new Set((await scope.diagrams.toArray()).map((diagram) => diagram.id)),
          workspace: await readWorkspaceIdentity(scope),
        }))
        .then(({ consent, write, diagrams, workspace }) => {
          if (!this.observer || token !== this.permissionRefresh) return;
          for (const [diagramId, live] of this.studioRuns)
            if (!consent || !diagrams.has(diagramId) || (live.origin === 'api' && !write))
              this.stopStudio(diagramId, live.view.id);
          let replaced = false;
          for (const [id, live] of processRuns) {
            if (this.runs.get(id) !== live) continue;
            if (workspace.transferPending || live.workspaceIdentity !== workspace.incarnation) {
              this.removeLive(id, live, changedSimulationWorkspace());
              replaced = true;
              continue;
            }
            const unavailable = !consent || !diagrams.has(live.view.run.diagramId);
            if (unavailable || (live.replayOrigin === 'api' && !write))
              this.cancelReplay(
                live,
                new StorageError(
                  403,
                  'Replay stopped because access or local storage consent changed.',
                ),
              );
            if (
              unavailable ||
              ((live.origin === 'api' || live.behaviorResumeOrigin === 'api') && !write)
            ) {
              live.client?.dispose();
              live.client = undefined;
              live.ownership?.release();
              if (['completed', 'stopped', 'failed'].includes(live.view.run.status)) continue;
              const error = 'Simulation stopped because access or local storage consent changed.';
              live.view = {
                ...live.view,
                run: { ...live.view.run, status: 'stopped', error },
                ...(live.view.state
                  ? { state: { ...live.view.state, status: 'stopped', message: error } }
                  : {}),
              };
              this.emit();
            }
          }
          if (replaced) this.emit();
        })
        .catch(() => {
          // Originating operation signals synchronously clear locked-session caches.
          // An unrelated transient observer failure must not authorize new work.
        });
    };
    this.observer = this.db.subscribe((change) => {
      if (change.stores.some((store) => store === 'settings' || store === 'diagrams')) refresh();
    });
    refresh();
  }
  private watchBehaviorAuthority() {
    this.behaviorObserver ??= behaviorTrust.subscribe(() => {
      for (const [diagramId, live] of this.studioRuns) {
        if (live.behaviorAuthority && !live.behaviorAuthority())
          this.stopStudio(diagramId, live.view.id);
      }
      let replayChanged = false;
      for (const [id, live] of this.runs) {
        const { diagramId } = live.view.run;
        if (
          live.archiveReplayAuthority &&
          behaviorAuthorityError(diagramId, live.archiveReplayAuthority)
        ) {
          live.archiveReplayAuthority = undefined;
          replayChanged = true;
        }
        if (live.replayAuthority) {
          const error = behaviorAuthorityError(diagramId, live.replayAuthority);
          if (error) {
            this.cancelReplay(live, error);
            replayChanged = true;
          }
        }
        if (live.behaviorAuthority) {
          const error = behaviorAuthorityError(diagramId, live.behaviorAuthority);
          if (error) {
            live.behaviorAuthority = undefined;
            if (live.client) this.stopUnauthorizedRun(id, live, error);
          }
        }
      }
      if (replayChanged) this.emit();
    });
  }
  private stopUnauthorizedRun(id: string, live: LiveRun, error: Error) {
    live.client?.dispose();
    live.client = undefined;
    const run = {
      ...live.view.run,
      status: 'stopped' as const,
      updatedAt: new Date().toISOString(),
      error: error.message,
    };
    const lastWorkerState = live.view.replayTimeSeconds === undefined ? live.view.state : undefined;
    const state = lastWorkerState
      ? { ...lastWorkerState, status: 'stopped' as const, message: error.message }
      : undefined;
    live.view = { run, ...(state ? { state } : {}) };
    this.retainTerminalResult(id, live, run, true);
    this.emit();
  }
  private retained(id: string, live: LiveRun) {
    const abort = () => {
      if (this.runs.get(id) !== live) return;
      this.removeLive(id, live, new StorageError(423, 'Unlock the workspace to continue.'));
      this.emit();
    };
    live.operation.signal.addEventListener('abort', abort, { once: true });
    live.release = () => {
      live.operation.signal.removeEventListener('abort', abort);
      live.operation.dispose();
    };
    if (live.operation.signal.aborted) abort();
  }
  private removeLive(
    id: string,
    live: LiveRun,
    error = new StorageError(409, 'Simulation service was closed.'),
  ) {
    live.client?.dispose();
    live.client = undefined;
    live.ownership?.release();
    this.cancelReplay(live, error);
    live.release?.();
    live.release = undefined;
    this.runs.delete(id);
    if (this.activeRuns.get(live.view.run.diagramId) === id)
      this.activeRuns.delete(live.view.run.diagramId);
    if (this.selectedRunId === id) this.selectedRunId = undefined;
  }
  private async withOperation<T>(work: (operation: WorkspaceOperation) => Promise<T>): Promise<T> {
    const generation = this.generation;
    const operation = await this.db.captureOperation();
    try {
      if (generation !== this.generation)
        throw new StorageError(409, 'Simulation service was closed.');
      const result = await work(operation);
      await operation.check();
      if (generation !== this.generation)
        throw new StorageError(409, 'Simulation service was closed.');
      return result;
    } catch (error) {
      await operation.check();
      if (generation !== this.generation)
        throw new StorageError(409, 'Simulation service was closed.');
      throw error;
    } finally {
      operation.dispose();
    }
  }
  private requireLocalRun(id: string) {
    const live = this.runs.get(id);
    if (!live)
      throw new StorageError(
        409,
        'Open the tab that started this run to inspect or control the live simulation.',
      );
    return live;
  }
  private async guard(
    live: LiveRun,
    origin: 'api' | 'ui',
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
  ) {
    await live.operation.storage.atomic('r', ['settings', 'diagrams'], async (scope) => {
      await requireSimulationWorkspace(scope, live.workspaceIdentity);
      if ((await scope.settings.get('storage-consent'))?.value !== true)
        throw new StorageError(
          403,
          'Accept local browser storage before controlling a simulation.',
        );
      if (!(await scope.diagrams.get(live.view.run.diagramId)))
        throw new StorageError(404, 'Simulation document was deleted.');
      if (origin === 'api' && (await scope.settings.get('mcp-access'))?.value !== 'write')
        throw new StorageError(403, 'Simulation execution requires MCP write access.');
      await beforeWrite?.(scope);
    });
    await live.operation.check();
    if (this.runs.get(live.view.run.id) !== live)
      throw new StorageError(409, 'Simulation service was closed.');
  }
  start(
    diagramId: string,
    model: SimulationModel,
    input: SimulationStartOptions = {},
  ): Promise<SimulationRunInfo> {
    return this.startRun(diagramId, model, input);
  }
  private async startRun(
    diagramId: string,
    model: SimulationModel,
    input: SimulationStartOptions = {},
    previous?: LiveRun,
    previousBehaviorAuthority?: BehaviorAuthority,
  ): Promise<SimulationRunInfo> {
    assertSimulationModel(model);
    const resolved = {
      ...resolveScenario(model, input.scenarioId, input.demandMultiplier),
      scenarios: [],
    };
    assertSimulationModel(resolved);
    let behaviors = input.behaviors ? structuredClone(input.behaviors) : undefined;
    if (input.behaviorsEnabled || behaviors) requireSimulationBehaviorPreview(diagramId);
    if (input.origin === 'api' && behaviors && !previous && input.behaviorsEnabled !== true)
      throw new SimulationBehaviorError(
        409,
        'SIMULATION_BEHAVIOR_SELECTION_REQUIRED',
        'Request saved diagram Behaviors explicitly before starting a simulation.',
        'behaviorsEnabled',
      );
    const behaviorAuthority = behaviors
      ? authorizeBehaviorExecution(diagramId, behaviors, previousBehaviorAuthority)
      : undefined;
    if (behaviors) {
      try {
        behaviors = initializeSimulationBehaviorSnapshot(behaviors, resolved);
      } catch (error) {
        const scenario = model.scenarios.find(({ id }) => id === input.scenarioId);
        if (scenario && error instanceof StorageError && error.status === 422) {
          const issue = error instanceof SimulationBehaviorError ? error.issues[0] : undefined;
          const location =
            issue?.line !== undefined && issue.column !== undefined
              ? { line: issue.line, column: issue.column }
              : undefined;
          throw new SimulationBehaviorError(
            422,
            'SIMULATION_BEHAVIOR_INVALID',
            `Scenario "${scenario.name}": ${error.message}`,
            issue?.path ?? 'scenarioId',
            location,
          );
        }
        throw error;
      }
    }
    if (input.speed !== undefined && ![1, 10, 100, 'max'].includes(input.speed))
      throw new StorageError(422, 'Simulation speed must be 1, 10, 100 or max.');
    for (const key of ['animated', 'startPaused', 'untilComplete'] as const)
      if (input[key] !== undefined && typeof input[key] !== 'boolean')
        throw new StorageError(422, `${key} must be a boolean.`);
    const releaseWorker = this.reserveWorker();
    const generation = this.generation;
    let operation: WorkspaceOperation | undefined;
    let ownership: RunOwnership | undefined;
    let retained = false;
    try {
      operation = await this.db.captureOperation();
      await previous?.operation.check();
      const workspaceIdentity = await operation.storage.atomic(
        'r',
        ['settings', 'diagrams'],
        async (scope) => {
          const identity = await requireSimulationWorkspace(scope, previous?.workspaceIdentity);
          if ((await scope.settings.get('storage-consent'))?.value !== true)
            throw new StorageError(
              403,
              'Accept local browser storage before running a simulation.',
            );
          if (!(await scope.diagrams.get(diagramId)))
            throw new StorageError(404, 'Diagram not found.');
          return identity;
        },
      );
      const { origin: _origin, beforeWrite: _beforeWrite, behaviors: _, ...executionInput } = input;
      const options: ExecutionOptions = {
        ...executionInput,
        ...(behaviors ? { behaviors } : {}),
        durationSeconds: input.durationSeconds ?? model.defaults.durationSeconds,
        seed: input.seed ?? model.defaults.seed,
        speed: input.animated === false ? 'max' : (input.speed ?? 1),
        runId: crypto.randomUUID(),
      };
      if (
        !Number.isFinite(options.durationSeconds) ||
        options.durationSeconds <= 0 ||
        options.durationSeconds > 315360000 ||
        !Number.isSafeInteger(options.seed) ||
        options.seed < 0
      )
        throw new StorageError(422, 'Duration must be positive and seed must be a safe integer.');
      if (
        input.demandMultiplier !== undefined &&
        (!Number.isFinite(input.demandMultiplier) || input.demandMultiplier < 0)
      )
        throw new StorageError(422, 'Demand multiplier must be nonnegative.');
      const timestamp = new Date().toISOString();
      const run: SimulationRunInfo = {
        id: options.runId!,
        diagramId,
        options,
        model: structuredClone(model),
        status: input.startPaused ? 'paused' : 'running',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      ownership = await ownRun(run.id, run.status === 'paused');
      await operation.check();
      if (generation !== this.generation)
        throw new StorageError(409, 'Simulation service was closed.');
      await operation.storage.atomic(
        'rw',
        [
          'settings',
          'diagrams',
          'simulationRuns',
          'simulationCheckpoints',
          ...(input.behaviorsEnabled ? ['simulationModels' as const] : []),
        ],
        async (scope) => {
          await requireSimulationWorkspace(scope, workspaceIdentity);
          if ((await scope.settings.get('storage-consent'))?.value !== true)
            throw new StorageError(
              403,
              'Accept local browser storage before running a simulation.',
            );
          if (input.origin === 'api' && (await scope.settings.get('mcp-access'))?.value !== 'write')
            throw new StorageError(403, 'Simulation execution requires MCP write access.');
          await new SimulationRunStore(scope).put(
            run,
            behaviorAuthority || input.behaviorsEnabled
              ? async () => {
                  // The admission guard can read the saved model in this transaction.
                  await input.beforeWrite?.(scope);
                  requireSimulationBehaviorPreview(diagramId);
                  if (behaviorAuthority) assertBehaviorAuthority(diagramId, behaviorAuthority);
                }
              : input.beforeWrite,
          );
        },
      );
      await operation.check();
      if (generation !== this.generation)
        throw new StorageError(409, 'Simulation service was closed.');
      const live: LiveRun = {
        view: { run },
        origin: input.origin ?? 'ui',
        writes: Promise.resolve(),
        operation,
        workspaceIdentity,
        ownership,
        behaviorAuthority,
      };
      this.runs.set(run.id, live);
      retained = true;
      this.retained(run.id, live);
      this.activeRuns.set(diagramId, run.id);
      this.selectedRunId = run.id;
      this.watchPermissions();
      if (behaviorAuthority) {
        this.watchBehaviorAuthority();
        const error = behaviorAuthorityError(diagramId, behaviorAuthority);
        if (error) {
          live.behaviorAuthority = undefined;
          this.stopUnauthorizedRun(run.id, live, error);
          throw error;
        }
      }
      try {
        live.client = new SimulationClient(run.model, options, (update) => {
          if (behaviorAuthority && behaviorAuthorityError(diagramId, behaviorAuthority)) return;
          this.update(run.id, update);
        });
      } catch (error) {
        this.update(run.id, { kind: 'error', message: (error as Error).message });
        throw error;
      }
      this.prune(run.id);
      this.emit();
      return structuredClone(run);
    } finally {
      if (!retained) {
        ownership?.release();
        operation?.dispose();
      }
      releaseWorker();
    }
  }
  private update(id: string, update: WorkerUpdate) {
    const live = this.runs.get(id);
    if (!live || live.operation.signal.aborted) return;
    const previousStatus = live.view.run.status;
    const run = { ...live.view.run, updatedAt: new Date().toISOString() };
    if (update.kind === 'error') {
      run.status = 'failed';
      run.error = update.message;
      live.client?.dispose();
      live.client = undefined;
      live.view = { ...live.view, run };
    } else {
      run.status = update.state.status;
      if (update.reserveClose) {
        const { command, requestId } = update.reserveClose;
        if (command) {
          run.reserveCloses = [...(run.reserveCloses ?? []), command];
          const saved = live.writes.then(() =>
            this.archiveLive(id, live, { run, requireExisting: true }),
          );
          live.writes = saved.catch(() => {});
          live.lastReserveClose = { requestId, command, saved };
        } else live.lastReserveClose = { requestId };
      }
      if (update.result) {
        run.result = { ...update.result, status: update.state.status };
        live.client?.dispose();
        live.client = undefined;
      }
      live.view = { run, state: update.state };
    }
    if (['completed', 'stopped', 'failed'].includes(run.status)) {
      this.retainTerminalResult(id, live, run);
    } else {
      if (run.status !== previousStatus)
        live.ownershipUpdate = live.ownership?.setPaused(run.status === 'paused').catch(() => {});
      this.emit();
    }
  }
  private retainTerminalResult(
    id: string,
    live: LiveRun,
    run: SimulationRunInfo,
    requireExisting = false,
  ) {
    const archive = { run, state: live.view.state, requireExisting };
    live.unsavedArchive = archive;
    live.writes = live.writes
      .then(() => this.archiveLive(id, live, archive))
      .catch((error) => {
        if (this.runs.get(id) !== live || live.operation.signal.aborted) return;
        const message = `Result could not be saved: ${(error as Error).message}`;
        live.view = {
          ...live.view,
          run: { ...run, status: 'failed', error: message },
          ...(live.view.state ? { state: { ...live.view.state, status: 'failed', message } } : {}),
        };
      })
      .finally(() => {
        live.ownership?.release();
        if (this.runs.get(id) !== live) return;
        this.prune(id);
        this.emit();
      });
  }
  private async archiveLive(
    id: string,
    live: LiveRun,
    archive: NonNullable<LiveRun['unsavedArchive']>,
  ) {
    await live.operation.check();
    if (this.runs.get(id) !== live) throw new StorageError(409, 'Simulation service was closed.');
    const saved = await live.operation.storage.atomic(
      'rw',
      ['settings', 'diagrams', 'simulationRuns', 'simulationCheckpoints'],
      async (scope) => {
        const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
        if (transferPending || incarnation !== live.workspaceIdentity) return false;
        // A restore may already have discarded the revoked run.
        if (archive.requireExisting && !(await scope.simulationRuns.get(id))) return false;
        if ((await scope.settings.get('storage-consent'))?.value !== true)
          throw new StorageError(
            403,
            'Local storage consent was revoked before the result could be saved.',
          );
        if (!(await scope.diagrams.get(archive.run.diagramId)))
          throw new StorageError(
            404,
            'Simulation document was deleted before the result could be saved.',
          );
        if (live.origin === 'api' && (await scope.settings.get('mcp-access'))?.value !== 'write')
          throw new StorageError(403, 'Simulation execution requires MCP write access.');
        const store = new SimulationRunStore(scope);
        await store.put(archive.run);
        if (archive.state) await store.putCheckpoint(id, archive.state.timeSeconds, archive.state);
        return true;
      },
    );
    await live.operation.check();
    if (this.runs.get(id) !== live) throw new StorageError(409, 'Simulation service was closed.');
    if (!saved) {
      this.removeLive(id, live);
      this.emit();
      return;
    }
    if (live.unsavedArchive === archive) {
      live.unsavedArchive = undefined;
      live.view = { run: archive.run, ...(archive.state ? { state: archive.state } : {}) };
    }
  }
  private prune(keep?: string) {
    const completed = [...this.runs].filter(([, live]) => !live.client && !live.replayClient);
    const counts = new Map<string, number>();
    for (const [id, live] of completed.reverse()) {
      const count = (counts.get(live.view.run.diagramId) ?? 0) + 1;
      counts.set(live.view.run.diagramId, count);
      if (
        id !== keep &&
        id !== this.selectedRunId &&
        count > simulationRetentionLimits.runsPerDiagram
      )
        this.removeLive(id, live);
    }
    for (const [id, live] of this.runs) {
      if (this.runs.size <= simulationRuntimeLimits.cachedRuns) break;
      if (id !== keep && id !== this.selectedRunId && !live.client && !live.replayClient)
        this.removeLive(id, live);
    }
  }
  async list(diagramId: string) {
    return this.withOperation(async (operation) => {
      await Promise.all(
        [...this.runs.values()]
          .filter((live) => live.view.run.diagramId === diagramId && !live.client)
          .map((live) => live.writes),
      );
      const store = new SimulationRunStore(operation.storage);
      const persisted = await store.list(diagramId);
      const candidates = persisted.filter(
        (run) => canHaveWorker(run.status) && !this.runs.has(run.id),
      );
      const owners = candidates.length ? await runOwners() : undefined;
      const released = new Set(
        owners ? candidates.filter((run) => !owners.has(run.id)).map((run) => run.id) : [],
      );
      // A worker can save its terminal result between the first read and the ownership query.
      const latest = released.size
        ? new Map((await store.list(diagramId)).map((run) => [run.id, run]))
        : undefined;
      const all = new Map<string, SimulationRunRecord>();
      for (const run of persisted) {
        const status = owners?.get(run.id);
        if (released.has(run.id)) {
          const saved = latest!.get(run.id);
          if (saved) all.set(run.id, archivedRun(saved));
        } else all.set(run.id, canHaveWorker(run.status) && status ? { ...run, status } : run);
      }
      for (const live of this.runs.values())
        if (live.view.run.diagramId === diagramId) all.set(live.view.run.id, live.view.run);
      return [...all.values()]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((run) => ({
          id: run.id,
          diagramId: run.diagramId,
          status: run.status,
          options: run.options,
          currency: run.model.currency,
          scenarioName: run.options.scenarioId
            ? (run.model.scenarios.find((scenario) => scenario.id === run.options.scenarioId)
                ?.name ?? `Scenario ${run.options.scenarioId}`)
            : 'Baseline',
          createdAt: run.createdAt,
          updatedAt: run.updatedAt,
          metrics: run.result?.metrics,
          error: run.error,
        }));
    });
  }
  async get(id: string): Promise<SimulationRunInfo> {
    const generation = this.generation;
    const live = this.runs.get(id);
    if (live) {
      await live.operation.check();
      if (['completed', 'stopped', 'failed'].includes(live.view.run.status)) await live.writes;
      await live.operation.check();
      await live.operation.storage.atomic('r', ['settings'], (scope) =>
        requireSimulationWorkspace(scope, live.workspaceIdentity),
      );
      if (generation !== this.generation || this.runs.get(id) !== live)
        throw new StorageError(409, 'Simulation service was closed.');
      this.runs.delete(id);
      this.runs.set(id, live);
      return structuredClone(live.view.run);
    }
    const operation = await this.db.captureOperation();
    let retained = false;
    try {
      const readStored = (expectedIdentity?: string) =>
        operation.storage.atomic('r', ['settings', 'simulationRuns'], async (scope) => {
          const workspaceIdentity = await requireSimulationWorkspace(scope, expectedIdentity);
          const record = await new SimulationRunStore(scope).get(id);
          return { workspaceIdentity, record };
        });
      const { workspaceIdentity, record } = await readStored();
      let stored = record;
      if (canHaveWorker(stored.status) && !this.runs.has(id)) {
        const owners = await runOwners();
        const status = owners?.get(id);
        if (status) stored = { ...stored, status };
        else if (owners) stored = archivedRun((await readStored(workspaceIdentity)).record);
      }
      await operation.check();
      if (generation !== this.generation)
        throw new StorageError(409, 'Simulation service was closed.');
      // Simultaneous archive reads converge on the same LiveRun/worker owner.
      if (this.runs.has(id)) return this.get(id);
      const run = stored as SimulationRunInfo;
      // A foreign or unverified worker remains inspectable by fresh reads. Do not cache
      // its status as a local run, since its owner can pause, complete or close at any time.
      if (canHaveWorker(run.status)) return structuredClone(run);
      const entry: LiveRun = {
        view: { run, state: run.result },
        origin: 'ui',
        writes: Promise.resolve(),
        operation,
        workspaceIdentity,
      };
      this.runs.set(id, entry);
      retained = true;
      this.retained(id, entry);
      this.watchPermissions();
      this.prune(id);
      this.emit();
      return structuredClone(run);
    } finally {
      if (!retained) operation.dispose();
    }
  }
  async state(id: string): Promise<SimulationState> {
    return this.withOperation(async () => {
      const run = await this.get(id);
      if (run.error?.startsWith('Result could not be saved:'))
        throw new StorageError(500, run.error);
      const state = this.runs.get(id)?.view.state ?? run.result;
      if (!state && !this.runs.has(id)) this.requireLocalRun(id);
      if (!state) throw new StorageError(409, 'Simulation is initializing; retry this read.');
      return structuredClone(state);
    });
  }
  async result(id: string): Promise<SimulationResult> {
    return this.withOperation(async () => {
      const run = await this.get(id);
      if (run.error?.startsWith('Result could not be saved:'))
        throw new StorageError(500, run.error);
      if (!run.result) throw new StorageError(409, 'This run has no final result yet.');
      return structuredClone(run.result);
    });
  }
  async events(id: string, paging: { offset?: number; limit?: number } = {}) {
    return this.withOperation(async () => {
      const state = await this.state(id);
      const offset = Math.max(0, paging.offset ?? 0),
        limit = Math.min(1000, Math.max(1, paging.limit ?? 100));
      return {
        events: state.events.slice(offset, offset + limit),
        offset,
        limit,
        retained: state.events.length,
        dropped: state.retained.droppedEvents,
      };
    });
  }
  async control(
    id: string,
    action: 'pause' | 'resume' | 'stop' | 'reset',
    options: {
      origin?: 'api' | 'ui';
      beforeWrite?: (scope: WorkspaceStorage) => Promise<void>;
    } = {},
  ) {
    const previous = this.runs.get(id);
    await this.get(id);
    const live = this.requireLocalRun(id);
    if (previous && previous !== live) throw changedSimulationWorkspace();
    const { run } = live.view;
    const origin = options.origin ?? live.origin;
    const behaviorAuthority =
      run.options.behaviors && (action === 'resume' || action === 'reset')
        ? authorizeBehaviorExecution(
            run.diagramId,
            run.options.behaviors,
            origin === 'ui' || live.origin === 'api' ? live.behaviorAuthority : undefined,
          )
        : undefined;
    await this.guard(live, origin, options.beforeWrite);
    if (behaviorAuthority) assertBehaviorAuthority(run.diagramId, behaviorAuthority);
    if (action === 'reset') {
      if (live.client) await this.control(id, 'stop', options);
      return this.startRun(
        run.diagramId,
        run.model,
        {
          ...run.options,
          origin,
          startPaused: true,
          beforeWrite: options.beforeWrite,
        },
        live,
        behaviorAuthority,
      );
    }
    if (!live.client || ['completed', 'failed', 'stopped'].includes(run.status))
      throw new StorageError(
        409,
        'This run has finished. Start a new run to change its execution.',
      );
    if (action === 'resume' && behaviorAuthority) live.behaviorResumeOrigin = origin;
    const expected = action === 'pause' ? 'paused' : action === 'stop' ? 'stopped' : 'running';
    const acknowledged = await new Promise<SimulationRunInfo>((resolve, reject) => {
      let unsubscribe = () => {};
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new StorageError(504, 'Simulation worker did not acknowledge the control.'));
      }, 10000);
      unsubscribe = this.subscribe(() => {
        const current = this.runs.get(id)?.view.run;
        if (!current) {
          clearTimeout(timer);
          unsubscribe();
          reject(new StorageError(409, 'Simulation service was closed.'));
          return;
        }
        if (
          current.status === expected ||
          ['completed', 'failed', 'stopped'].includes(current.status)
        ) {
          clearTimeout(timer);
          unsubscribe();
          resolve(structuredClone(current));
        }
      });
      live.client!.send({ kind: action });
    });
    await live.ownershipUpdate;
    await live.operation.check();
    return acknowledged;
  }
  async setSpeed(
    id: string,
    speed: SimulationSpeed,
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
    beforeDispatch?: () => void,
  ) {
    if (![1, 10, 100, 'max'].includes(speed))
      throw new StorageError(422, 'Simulation speed must be 1, 10, 100 or max.');
    await this.get(id);
    const live = this.requireLocalRun(id);
    await this.guard(live, live.origin, beforeWrite);
    beforeDispatch?.();
    live.client?.send({ kind: 'speed', speed });
    const run = live.view.run;
    live.view = { ...live.view, run: { ...run, options: { ...run.options, speed } } };
    this.emit();
    return structuredClone(live.view.run);
  }
  async closeReserveSlot(
    id: string,
    nodeId: string,
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
  ) {
    const run = await this.get(id);
    const live = this.requireLocalRun(id);
    await this.guard(live, 'ui', beforeWrite);
    const client = live.client;
    if (!client || !run.options.behaviors || live.view.replayTimeSeconds !== undefined)
      throw new StorageError(409, 'Close a reserve slot from an active local Behavior run.');
    assertBehaviorAuthority(run.diagramId, live.behaviorAuthority);
    if (!run.model.nodes.some((node) => node.id === nodeId && node.type === 'work'))
      throw new StorageError(422, 'A reserve slot belongs to a Work node.');
    const requestId = crypto.randomUUID();
    const receipt = await new Promise<NonNullable<LiveRun['lastReserveClose']>>(
      (resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer);
          unsubscribe();
          if (error) reject(error);
        };
        const timer = setTimeout(
          () =>
            finish(
              new StorageError(504, 'Simulation worker did not acknowledge the reserve close.'),
            ),
          10000,
        );
        const unsubscribe = this.subscribe(() => {
          if (live.lastReserveClose?.requestId === requestId) {
            finish();
            resolve(live.lastReserveClose);
          } else if (this.runs.get(id) !== live || live.client !== client)
            finish(new StorageError(409, 'The simulation ended before the reserve close.'));
        });
        try {
          client.send({ kind: 'closeReserve', nodeId, requestId });
        } catch (error) {
          finish(error as Error);
        }
      },
    );
    if (!receipt.command)
      throw new StorageError(409, 'The simulation did not accept the reserve close.');
    await receipt.saved;
    await live.operation.check();
    return structuredClone(receipt.command);
  }
  hasReviewedArchiveReplay(id: string) {
    return !!this.runs.get(id)?.archiveReplayAuthority?.();
  }
  async allowReviewedArchiveReplay(
    id: string,
    reviewed: SimulationBehaviorSnapshot,
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
  ) {
    const live = this.requireLocalRun(id);
    const diagramId = live.view.run.diagramId;
    const scope = captureBehaviorReviewScope(diagramId, reviewed.definitions);
    assertBehaviorAuthority(diagramId, scope);
    const run = await this.get(id);
    const snapshot = run.options.behaviors;
    if (!behaviorsEnabled || !snapshot || canHaveWorker(run.status))
      throw new StorageError(409, 'Choose a saved Behavior run before allowing its source.');
    if (JSON.stringify(snapshot) !== JSON.stringify(reviewed))
      throw new StorageError(409, 'The captured source changed. Review the saved run again.');
    initializeSimulationBehaviorSnapshot(
      snapshot,
      resolveScenario(run.model, run.options.scenarioId, run.options.demandMultiplier),
    );
    await this.guard(live, 'ui', beforeWrite);
    assertBehaviorAuthority(diagramId, scope);
    if (live.archiveReplayAuthority?.()) return;
    const authority: BehaviorAuthority = () => live.archiveReplayAuthority === authority && scope();
    live.archiveReplayAuthority = authority;
    this.watchBehaviorAuthority();
    this.emit();
  }
  revokeReviewedArchiveReplay(id: string) {
    const live = this.runs.get(id);
    if (!live?.archiveReplayAuthority) return;
    const current = live.archiveReplayAuthority;
    live.archiveReplayAuthority = undefined;
    if (live.replayAuthority === current)
      this.cancelReplay(
        live,
        new StorageError(403, 'Captured Behavior replay approval was revoked.'),
      );
    this.emit();
  }
  async seek(
    id: string,
    timeSeconds: number,
    options: {
      origin?: 'api' | 'ui';
      beforeWrite?: (scope: WorkspaceStorage) => Promise<void>;
    } = {},
  ) {
    if (!Number.isFinite(timeSeconds) || timeSeconds < 0)
      throw new StorageError(422, 'Replay time must be inside the run duration.');
    const releaseWorker = this.reserveWorker(this.runs.get(id));
    try {
      const run = await this.get(id);
      if (timeSeconds > (run.result?.timeSeconds ?? run.options.durationSeconds))
        throw new StorageError(422, 'Replay time must be inside the run duration.');
      const live = this.requireLocalRun(id);
      if (live.client && run.status === 'running')
        throw new StorageError(409, 'Pause the run before replaying.');
      const origin = options.origin ?? live.origin;
      const behaviorAuthority = run.options.behaviors
        ? authorizeBehaviorExecution(
            run.diagramId,
            run.options.behaviors,
            origin === 'ui'
              ? (live.archiveReplayAuthority ?? live.behaviorAuthority)
              : live.origin === 'api'
                ? live.behaviorAuthority
                : undefined,
          )
        : undefined;
      await this.guard(live, origin, options.beforeWrite);
      if (behaviorAuthority) assertBehaviorAuthority(run.diagramId, behaviorAuthority);
      if (this.runs.get(id) !== live)
        throw new StorageError(409, 'Replay run was unloaded before execution could start.');
      this.cancelReplay(live, new StorageError(409, 'Replay was replaced by another seek.'));
      this.watchPermissions();
      if (behaviorAuthority) this.watchBehaviorAuthority();
      return new Promise<SimulationState>((resolve, reject) => {
        const token = Symbol('replay');
        live.replayToken = token;
        live.replayOrigin = origin;
        live.replayReject = reject;
        live.replayAuthority = behaviorAuthority;
        let seeking = false;
        try {
          live.replayClient = new SimulationClient(
            run.model,
            { ...run.options, startPaused: true },
            (update) => {
              if (live.replayToken !== token || live.operation.signal.aborted) return;
              if (behaviorAuthority && behaviorAuthorityError(run.diagramId, behaviorAuthority))
                return;
              if (update.kind === 'error') {
                this.cancelReplay(live, new Error(update.message));
                return;
              }
              if (!seeking) {
                seeking = true;
                const result = run.result;
                const status = result?.status;
                const terminal =
                  result?.timeSeconds === timeSeconds &&
                  result.behaviorProcessedEvents !== undefined &&
                  (status === 'completed' || status === 'failed' || status === 'stopped')
                    ? { status, processedEvents: result.behaviorProcessedEvents }
                    : undefined;
                live.replayClient?.send({
                  kind: 'seek',
                  timeSeconds,
                  ...(terminal ? { terminal } : {}),
                  ...(run.reserveCloses?.length ? { reserveCloses: run.reserveCloses } : {}),
                });
                return;
              }
              live.view = { ...live.view, state: update.state, replayTimeSeconds: timeSeconds };
              this.cancelReplay(live);
              this.emit();
              resolve(structuredClone(update.state));
            },
          );
        } catch (error) {
          this.cancelReplay(live, error as Error);
        }
      }).then(async (state) => {
        await live.operation.check();
        if (behaviorAuthority) assertBehaviorAuthority(run.diagramId, behaviorAuthority);
        return state;
      });
    } finally {
      releaseWorker();
    }
  }
  async compare(ids: string[]) {
    return this.withOperation(async (operation) => {
      if (ids.length < 2)
        throw new StorageError(422, 'Select a baseline and at least one scenario run.');
      const runs = await Promise.all(ids.map((id) => this.get(id)));
      await operation.check();
      const currencies = [...new Set(runs.map((run) => run.model.currency))];
      if (currencies.length > 1) throw new SimulationCurrencyError(currencies);
      const results = await Promise.all(ids.map((id) => this.result(id)));
      return {
        baselineRunId: ids[0],
        currency: currencies[0],
        comparisons: results.slice(1).map((result) => compareSimulationResults(results[0], result)),
      };
    });
  }
  dispose() {
    this.generation++;
    this.permissionRefresh++;
    for (const diagramId of this.studioStarts.keys()) this.cancelStudioStart(diagramId);
    this.studioStarts.clear();
    this.studioBreakpoints.clear();
    for (const [diagramId, live] of this.studioRuns) this.stopStudio(diagramId, live.view.id);
    for (const [id, live] of this.runs) this.removeLive(id, live);
    this.runs.clear();
    this.activeRuns.clear();
    this.selectedRunId = undefined;
    this.emit();
    this.observer?.();
    this.observer = undefined;
    this.behaviorObserver?.();
    this.behaviorObserver = undefined;
  }
}
export const simulationService = new SimulationService();
