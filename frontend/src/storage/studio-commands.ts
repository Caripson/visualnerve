import { isStudioTrackIntent } from '../studio/media-tracks';
import { isStudioPanoramaIntent } from '../studio/panorama';
import { isStudioKeyData, isStudioPointerData } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import {
  simulationService,
  type StudioSimulationStart,
  type StudioSimulationView,
} from '../simulation/service';
import type { StudioControlCommand } from '../simulation/protocol';
import {
  applyStudioBridgeCommands,
  assertStudioBridgeAccess,
  assertStudioBridgeVersion,
  hasBitmapConversions,
  prepareStudioBridgeConversions,
  prepareStudioBridgeOriginals,
  readStudioBridgeBatch,
  readStudioBridgeProjection,
  StudioBridgeCommandError,
  studioBridgeOriginalRequests,
} from '../studio/bridge-commands';
import { getStudioProject, validateStudioExploreValue } from '../studio/document';
import { isStudioFieldScrollIntent } from '../studio/field-scroll';
import { isStudioStageFieldIntent } from '../studio/field-input';
import { prepareStudioDuplicate } from '../studio/duplicate';
import { validateStudioPhysicsCommand } from '../studio/physics-definition';
import { validStudioLoopRange } from '../studio/score-runtime';
import { studioBridgeGrant, studioRunVersionConflict } from '../studio/bridge-authority';
import type { StudioPlayerRunOptions, StudioPlayerSelection } from '../studio/player/document';
import {
  getPreparedStudioPlayerPackage,
  stageStudioPlayerPackage,
} from '../studio/player/preparations';
import { reviewStudioPlayerPackage } from '../studio/player/review';
import type { StageFrameExportSourceSelection } from '../studio/stage-frame-export-jobs';
import type { WorkspaceStorage } from './contracts';
import type { CommandOptions, Repository } from './repository';
import type { StudioTransaction } from './studio-cast-collections-command';

type StudioWrite = (
  change: (graph: Graph) => Graph,
  guard: (scope: WorkspaceStorage) => Promise<void>,
) => Promise<Graph>;

interface StudioValidationResult {
  diagramId: string;
  baseVersion: number;
  actionCount: number;
}

type StudioInspect = <Result>(
  inspect: (graph: Graph) => Result,
  guard: (scope: WorkspaceStorage) => Promise<void>,
) => Promise<Result>;

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const preparePath = '/player-packages/prepare';
const frameExportPath = '/frame-exports';

function fields(payload: unknown, keys: readonly string[], label: string) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(payload)) ||
    Reflect.ownKeys(payload).some((key) => typeof key !== 'string' || !keys.includes(key))
  )
    throw new StorageError(422, `Provide only ${keys.join(', ')} in ${label}.`);
  return payload as Record<string, unknown>;
}

function entityId(value: unknown, label: string) {
  if (typeof value !== 'string' || !uuid.test(value))
    throw new StorageError(422, `Provide a stable UUID for ${label}.`);
  return value;
}

function nonnegative(value: unknown, label: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new StorageError(422, `${label} requires a nonnegative whole number.`);
  return value;
}

function signalName(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > BEHAVIOR_LIMITS.messageLength ||
    /\p{Cc}/u.test(value)
  )
    throw new StorageError(422, 'Choose a nonempty printable Score signal name.');
  return value;
}

function positionOf(value: unknown) {
  const { sceneId, frame } = fields(value, ['sceneId', 'frame'], 'a Score position');
  return { sceneId: entityId(sceneId, 'sceneId'), frame: nonnegative(frame, 'Frame') };
}

function startOptions(payload: unknown, graph: Graph) {
  const input = fields(
    payload,
    [
      'baseVersion',
      'seed',
      'durationSeconds',
      'scenarioId',
      'physicsScenarioId',
      'start',
      'replacePreview',
      'replaceReady',
      'queueSignals',
      'useModelBehaviors',
    ],
    'a Studio run',
  );
  if (input.baseVersion === undefined)
    throw new StorageError(428, 'Read the saved Studio revision before creating a run.');
  if (nonnegative(input.baseVersion, 'Base version') < 1)
    throw new StorageError(422, 'Base version must be positive.');
  if (input.baseVersion !== graph.diagram.version) throw studioRunVersionConflict();
  const project = getStudioProject(graph);
  if (!project || (!project.scenes.length && !project.exploreControls?.length))
    throw new StorageError(422, 'Create a Score scene or Explore control before starting Studio.');
  const { durationSeconds, scenarioId, useModelBehaviors } = input;
  if (
    durationSeconds !== undefined &&
    (typeof durationSeconds !== 'number' ||
      !Number.isFinite(durationSeconds) ||
      durationSeconds <= 0 ||
      durationSeconds > 315360000)
  )
    throw new StorageError(422, 'Specify a positive run duration of at most ten years.');
  if (useModelBehaviors !== undefined && typeof useModelBehaviors !== 'boolean')
    throw new StorageError(422, 'useModelBehaviors must be boolean.');
  if (
    scenarioId !== undefined &&
    (typeof scenarioId !== 'string' ||
      !graph.simulation?.scenarios.some(({ id }) => id === scenarioId))
  )
    throw new StorageError(422, 'Choose a saved Studio simulation scenario.');
  let start: StudioSimulationStart['start'];
  if (input.start !== undefined) {
    const raw = fields(input.start, ['markerId', 'sceneId', 'frame'], 'the start position');
    if (Object.hasOwn(raw, 'markerId')) {
      fields(raw, ['markerId'], 'a start marker');
      const markerId = entityId(raw.markerId, 'markerId');
      if (!project.markers?.some(({ id }) => id === markerId))
        throw new StorageError(422, 'Choose a start marker in this Studio project.');
      start = { markerId };
    } else {
      const position = positionOf(raw);
      if (
        !project.scenes.some(
          ({ id, frameCount }) => id === position.sceneId && position.frame < frameCount,
        )
      )
        throw new StorageError(422, 'Choose a start frame in a saved Studio scene.');
      start = position;
    }
  }
  let queueSignals: StudioSimulationStart['queueSignals'];
  if (input.queueSignals !== undefined) {
    const { upper, lower, upSignal, downSignal, closeReserveNodeId } = fields(
      input.queueSignals,
      ['upper', 'lower', 'upSignal', 'downSignal', 'closeReserveNodeId'],
      'queue signals',
    );
    queueSignals = {
      upper: nonnegative(upper, 'Upper threshold'),
      lower: nonnegative(lower, 'Lower threshold'),
      upSignal: signalName(upSignal),
      downSignal: signalName(downSignal),
      ...(closeReserveNodeId === undefined
        ? {}
        : { closeReserveNodeId: entityId(closeReserveNodeId, 'closeReserveNodeId') }),
    };
    if (
      queueSignals.upper <= queueSignals.lower ||
      queueSignals.upSignal === queueSignals.downSignal
    )
      throw new StorageError(
        422,
        'Use distinct signals and an upper threshold above the lower threshold.',
      );
  }
  const options = {
    baseVersion: graph.diagram.version,
    seed: input.seed === undefined ? undefined : nonnegative(input.seed, 'Seed'),
    durationSeconds,
    scenarioId,
    ...(input.physicsScenarioId === undefined
      ? {}
      : { physicsScenarioId: entityId(input.physicsScenarioId, 'physicsScenarioId') }),
    useModelBehaviors,
    start,
    queueSignals,
  } satisfies StudioSimulationStart;
  if (Object.hasOwn(input, 'replaceReady')) {
    fields(payload, ['baseVersion', 'start', 'replaceReady'], 'a Ready Score replacement');
    const { runId, snapshotId, resetRevision } = fields(
      input.replaceReady,
      ['runId', 'snapshotId', 'resetRevision'],
      'a Ready Score run to replace',
    );
    return {
      options: { start },
      replaceReady: {
        runId: entityId(runId, 'runId'),
        snapshotId: nonnegative(snapshotId, 'Snapshot ID'),
        resetRevision: nonnegative(resetRevision, 'Reset revision'),
      },
    };
  }
  if (!Object.hasOwn(input, 'replacePreview')) return { options };
  if (!start || !('sceneId' in start))
    throw new StorageError(422, 'Choose the exact scene and frame to replace a Score preview.');
  const { runId, snapshotId } = fields(
    input.replacePreview,
    ['runId', 'snapshotId'],
    'a Score preview to replace',
  );
  return {
    options: { ...options, start },
    replacePreview: {
      runId: entityId(runId, 'runId'),
      snapshotId: nonnegative(snapshotId, 'Snapshot ID'),
    },
  };
}

type RuntimeCommand = (
  | StudioControlCommand
  | { kind: 'studio-stop' }
  | { kind: 'studio-replay' }
) & {
  scoreResetRevision?: number;
};

const keyFields = ['phase', 'key', 'code', 'repeat', 'shift', 'ctrl', 'alt', 'meta'] as const;
const pointerFields = [
  'hitSpriteId',
  'inside',
  'phase',
  'button',
  'pointerType',
  'x',
  'y',
  'shift',
  'ctrl',
  'alt',
  'meta',
  'charIndex',
  'wordIndex',
  'lineIndex',
] as const;

function control(payload: unknown, live: StudioSimulationView): RuntimeCommand {
  const input = fields(
    payload,
    [
      'kind',
      'markerId',
      'nodeId',
      'spriteId',
      ...pointerFields,
      ...keyFields,
      'pan',
      'tilt',
      'fieldOfView',
      'hotspotId',
      'track',
      'enabled',
      'action',
      'start',
      'end',
      'observedRevision',
      'scrollRevision',
      'layout',
      'top',
      'text',
      'runs',
      'input',
      'signal',
      'device',
      'arrivalOrdinal',
      'resetRevision',
      'position',
      'sceneId',
      'firstFrame',
      'endFrame',
      'controlId',
      'value',
      'command',
    ],
    'a Studio control',
  );
  switch (input.kind) {
    case 'play':
    case 'pause':
    case 'reset':
    case 'replay':
    case 'stop':
    case 'leave-preview':
      fields(payload, ['kind'], 'this control');
      return { kind: `studio-${input.kind}` };
    case 'hold':
    case 'resume':
    case 'next':
    case 'step-forward':
    case 'step-backward':
    case 'clear-loop':
      fields(payload, ['kind'], 'this Score control');
      return { kind: 'studio-input', intent: { kind: input.kind } };
    case 'loop-range': {
      fields(payload, ['kind', 'sceneId', 'firstFrame', 'endFrame'], 'a Score loop');
      const range = {
        sceneId: entityId(input.sceneId, 'sceneId'),
        firstFrame: nonnegative(input.firstFrame, 'First frame'),
        endFrame: nonnegative(input.endFrame, 'End frame'),
      };
      const scene = live.project.scenes.find(({ id }) => id === range.sceneId);
      if (!validStudioLoopRange(range, scene?.frameCount))
        throw new StorageError(422, 'Choose at least one frame in a scene captured by this run.');
      return { kind: 'studio-input', intent: { kind: 'loop-range', ...range } };
    }
    case 'goto': {
      fields(payload, ['kind', 'markerId'], 'a marker control');
      const markerId = entityId(input.markerId, 'markerId');
      return { kind: 'studio-input', intent: { kind: 'goto', markerId } };
    }
    case 'wait-input': {
      fields(payload, ['kind', 'device', 'arrivalOrdinal', 'resetRevision'], 'a Score wait input');
      const { device, arrivalOrdinal, resetRevision } = input;
      if (device !== 'pointer' && device !== 'key')
        throw new StorageError(422, 'Choose a pointer click or key press.');
      if (
        typeof arrivalOrdinal !== 'number' ||
        !Number.isSafeInteger(arrivalOrdinal) ||
        arrivalOrdinal < 1
      )
        throw new StorageError(422, 'Arrival ordinal requires a positive whole number.');
      return {
        kind: 'studio-input',
        intent: { kind: 'wait-input', device, arrivalOrdinal },
        scoreResetRevision: nonnegative(resetRevision, 'Reset revision'),
      };
    }
    case 'signal': {
      fields(payload, ['kind', 'signal', 'arrivalOrdinal', 'resetRevision'], 'a signal control');
      const { arrivalOrdinal, resetRevision } = input;
      if (
        arrivalOrdinal !== undefined &&
        (typeof arrivalOrdinal !== 'number' ||
          !Number.isSafeInteger(arrivalOrdinal) ||
          arrivalOrdinal < 1)
      )
        throw new StorageError(422, 'Arrival ordinal requires a positive whole number.');
      if (resetRevision !== undefined && arrivalOrdinal === undefined)
        throw new StorageError(422, 'A Score signal reset revision requires an arrival ordinal.');
      return {
        kind: 'studio-input',
        intent: {
          kind: 'signal',
          signal: signalName(input.signal),
          ...(arrivalOrdinal === undefined ? {} : { arrivalOrdinal }),
        },
        ...(resetRevision === undefined
          ? {}
          : { scoreResetRevision: nonnegative(resetRevision, 'Reset revision') }),
      };
    }
    case 'chart-activate': {
      fields(payload, ['kind', 'nodeId'], 'a Chart activation');
      const nodeId = entityId(input.nodeId, 'nodeId');
      return { kind: 'studio-input', intent: { kind: 'chart-activate', nodeId } };
    }
    case 'stage-track': {
      if (!isStudioTrackIntent(input))
        throw new StorageError(422, 'Choose a video sprite, track number and enabled flag.');
      return {
        kind: 'studio-input',
        intent: { ...input, spriteId: entityId(input.spriteId, 'spriteId') },
      };
    }
    case 'stage-panorama': {
      if (!isStudioPanoramaIntent(input))
        throw new StorageError(
          422,
          'Choose a panorama sprite and a valid camera or hotspot action.',
        );
      return {
        kind: 'studio-input',
        intent: { ...input, spriteId: entityId(input.spriteId, 'spriteId') },
      };
    }
    case 'stage-field-scroll': {
      if (!isStudioFieldScrollIntent(input))
        throw new StorageError(
          422,
          'Choose a Stage field, scroll position, revisions and valid visual line measurements.',
        );
      return {
        kind: 'studio-input',
        intent: { ...input, spriteId: entityId(input.spriteId, 'spriteId') },
      };
    }
    case 'stage-field': {
      if (!isStudioStageFieldIntent(input))
        throw new StorageError(
          422,
          'Choose a Stage field and a valid focus, select, blur, cut or insert operation.',
        );
      return {
        kind: 'studio-input',
        intent: { ...input, spriteId: entityId(input.spriteId, 'spriteId') },
      };
    }
    case 'stage-key': {
      fields(payload, ['kind', 'spriteId', ...keyFields], 'a Stage keyboard event');
      const spriteId = input.spriteId === '' ? '' : entityId(input.spriteId, 'spriteId');
      if (!isStudioKeyData(input) || (input.phase === 'cancel' && spriteId !== ''))
        throw new StorageError(
          422,
          'Provide a key and physical code with phase, repeat and modifier flags. Cancel clears all held keys with empty IDs and key values.',
        );
      return { kind: 'studio-input', intent: { ...input, kind: 'stage-key', spriteId } };
    }
    case 'stage-pointer': {
      fields(
        payload,
        ['kind', 'spriteId', 'observedRevision', ...pointerFields],
        'a Stage pointer event',
      );
      const spriteId = input.spriteId === '' ? '' : entityId(input.spriteId, 'spriteId');
      if (Object.hasOwn(input, 'inside') || Object.hasOwn(input, 'hitSpriteId')) {
        if (
          typeof input.inside !== 'boolean' ||
          typeof input.hitSpriteId !== 'string' ||
          (!input.inside && input.hitSpriteId !== '')
        )
          throw new StorageError(
            422,
            'Supply inside and hitSpriteId together. Use an empty hit outside the Stage.',
          );
        if (input.hitSpriteId !== '') entityId(input.hitSpriteId, 'hitSpriteId');
      }
      if (input.observedRevision !== undefined) {
        nonnegative(input.observedRevision, 'Observed field revision');
        if (
          typeof input.charIndex !== 'number' ||
          input.charIndex <= 0 ||
          (input.hitSpriteId !== undefined && input.hitSpriteId !== spriteId)
        )
          throw new StorageError(
            422,
            'Only a positive field text hit can carry an observed revision.',
          );
      }
      if (!isStudioPointerData(input))
        throw new StorageError(
          422,
          'Provide a pointer phase, device, button, integer Stage coordinates, modifier flags and consistent text indices.',
        );
      return { kind: 'studio-input', intent: { ...input, kind: 'stage-pointer', spriteId } };
    }
    case 'stage-activity': {
      fields(payload, ['kind', 'input'], 'Stage activity');
      if (input.input !== 'pointer' && input.input !== 'keyboard')
        throw new StorageError(422, 'Choose pointer or keyboard for Stage activity.');
      return { kind: 'studio-input', intent: { kind: 'stage-activity', input: input.input } };
    }
    case 'sprite-activate': {
      fields(payload, ['kind', 'spriteId'], 'a Stage activation');
      const spriteId = entityId(input.spriteId, 'spriteId');
      return { kind: 'studio-input', intent: { kind: 'sprite-activate', spriteId, input: 'api' } };
    }
    case 'explore-set': {
      fields(payload, ['kind', 'controlId', 'value'], 'an Explore control');
      const controlId = entityId(input.controlId, 'controlId');
      const target = live.project.exploreControls?.find(({ id }) => id === controlId);
      if (!target) throw new StorageError(422, 'Choose an Explore control captured by this run.');
      const value = validateStudioExploreValue(target, input.value, 'Explore value');
      return { kind: 'studio-input', intent: { kind: 'explore-set', controlId, value } };
    }
    case 'physics-command': {
      fields(payload, ['kind', 'command'], 'a physics control');
      const { command } = input;
      validateStudioPhysicsCommand(command, live.project.bodies ?? []);
      return { kind: 'studio-input', intent: { kind: 'physics-command', command } };
    }
    case 'preview': {
      fields(payload, ['kind', 'position'], 'a preview control');
      const position = positionOf(input.position);
      if (
        !live.project.scenes.some(
          ({ id, frameCount }) => id === position.sceneId && position.frame < frameCount,
        )
      )
        throw new StorageError(422, 'Choose a frame captured by this Studio run.');
      return { kind: 'studio-preview', position };
    }
    default:
      throw new StorageError(422, 'Choose a supported Studio run control.');
  }
}

// Keep trail layers and Message history in the workspace. An explicit trial
// evaluates its own output independently of this live run.
function publicRunState({ trails: _trails, ...state }: NonNullable<StudioSimulationView['state']>) {
  if (!state.behaviors?.output) return state;
  const { output: _output, ...behaviors } = state.behaviors;
  return { ...state, behaviors };
}

function runProjection(live: StudioSimulationView, stopped = false) {
  return {
    id: live.id,
    diagramId: live.diagramId,
    baseVersion: live.diagramVersion,
    seed: live.options.seed,
    durationSeconds: live.options.durationSeconds,
    ...(live.options.scenarioId === undefined ? {} : { scenarioId: live.options.scenarioId }),
    ...(live.physicsScenarioId === undefined ? {} : { physicsScenarioId: live.physicsScenarioId }),
    status: stopped ? 'stopped' : live.error ? 'failed' : (live.state?.status ?? 'paused'),
    ...(!stopped && live.state
      ? {
          state: publicRunState(live.state),
          ...(live.error ? {} : { snapshotId: live.snapshotId, resetRevision: live.resetRevision }),
        }
      : {}),
    ...(!stopped && live.lastReplay ? { lastReplay: live.lastReplay } : {}),
    ...(!stopped && live.error ? { error: live.error } : {}),
  };
}

function stageFrameSelection(payload: unknown): StageFrameExportSourceSelection {
  const input = fields(
    payload,
    ['kind', 'baseVersion', 'position', 'runId', 'snapshotId'],
    'a Stage frame source',
  );
  if (!Object.hasOwn(input, 'baseVersion'))
    throw new StudioBridgeCommandError(
      428,
      'VERSION_REQUIRED',
      'source.baseVersion',
      'Read the saved or captured Studio revision before exporting a Stage frame.',
    );
  const baseVersion = nonnegative(input.baseVersion, 'Base version');
  if (baseVersion < 1) throw new StorageError(422, 'Base version must be positive.');
  if (input.kind === 'saved') {
    fields(input, ['kind', 'baseVersion', 'position'], 'a saved Stage frame source');
    return {
      kind: 'saved',
      baseVersion,
      ...(Object.hasOwn(input, 'position') ? { position: positionOf(input.position) } : {}),
    };
  }
  if (input.kind === 'run') {
    fields(input, ['kind', 'baseVersion', 'runId', 'snapshotId'], 'a run Stage frame source');
    return {
      kind: 'run',
      baseVersion,
      runId: entityId(input.runId, 'runId'),
      snapshotId: nonnegative(input.snapshotId, 'Snapshot ID'),
    };
  }
  throw new StorageError(422, 'Choose a saved Stage frame or a published run snapshot.');
}

function frameExportInteger(query: URLSearchParams, key: string, fallback: number) {
  const values = query.getAll(key);
  if (!values.length) return fallback;
  if (values.length > 1 || !/^\d+$/.test(values[0]))
    throw new StorageError(422, `Stage export ${key} must be a nonnegative integer.`);
  return nonnegative(Number(values[0]), key);
}

async function stageFrameExportCommand(
  getGraph: () => Promise<Graph>,
  diagramId: string,
  tail: string,
  query: URLSearchParams,
  method: string,
  payload: unknown,
  options: CommandOptions,
  grant: AbortSignal,
  check: () => void,
) {
  const { beforeRequest, externalJobAuthority } = options;
  if (!beforeRequest || !externalJobAuthority)
    throw new StorageError(403, 'Use Stage frame export through a connected Studio bridge.');
  const authorize = async () => {
    check();
    await beforeRequest();
    check();
  };
  const member = /^\/frame-exports\/([\da-f-]{36})(\/result)?$/i.exec(tail);
  const creation = tail === frameExportPath;
  if (!creation && (!member || !uuid.test(member[1])))
    throw new StorageError(404, 'Unknown Stage frame export endpoint.');
  if (!member?.[2] && query.size)
    throw new StorageError(422, 'Only Stage frame export results accept query parameters.');
  const allowed = creation ? ['POST'] : member?.[2] ? ['GET'] : ['GET', 'DELETE'];
  if (!allowed.includes(method))
    throw new StorageError(405, `Use ${allowed.join(' or ')} for this Stage frame endpoint.`);
  await authorize();
  const { stageFrameExportJobs, stageFrameExportLimits } =
    await import('../studio/stage-frame-export-jobs');
  if (!creation) {
    if (payload !== undefined && payload !== null) fields(payload, [], 'a Stage export job query');
    const [, jobId, result] = member!;
    if (method === 'DELETE') return stageFrameExportJobs.cancel(diagramId, jobId, authorize);
    if (!result) return stageFrameExportJobs.status(diagramId, jobId, authorize);
    if ([...query.keys()].some((key) => key !== 'offset' && key !== 'limit'))
      throw new StorageError(422, 'Stage export results accept only offset and limit.');
    return stageFrameExportJobs.result(
      diagramId,
      jobId,
      authorize,
      frameExportInteger(query, 'offset', 0),
      frameExportInteger(query, 'limit', stageFrameExportLimits.resultChunkBytes),
    );
  }

  const { source, format, transparentBackground, animationsEnabled } = fields(
    payload,
    ['source', 'format', 'transparentBackground', 'animationsEnabled'],
    'a Stage frame export',
  );
  if (format !== 'svg' && format !== 'png')
    throw new StorageError(422, 'Choose svg or png for Stage frame export.');
  if (transparentBackground !== undefined && typeof transparentBackground !== 'boolean')
    throw new StorageError(422, 'transparentBackground must be a boolean.');
  if (animationsEnabled !== undefined && typeof animationsEnabled !== 'boolean')
    throw new StorageError(422, 'animationsEnabled must be a boolean.');
  const selection = stageFrameSelection(source);
  const { stageFrameExportAt } = await import('../studio/stage-projection');
  const original = await externalJobAuthority();
  const authority = {
    dispose: () => original.dispose(),
    guard: {
      ...original.guard,
      signal: AbortSignal.any([original.guard.signal, grant]),
      assertCurrent: () => {
        original.guard.assertCurrent();
        grant.throwIfAborted();
        assertStudioBridgeAccess(diagramId);
      },
    },
  };
  try {
    const graph = await getGraph();
    await authorize();
    await authority.guard.check();
    check();
    let projected;
    if (selection.kind === 'saved') {
      assertStudioBridgeVersion(graph, selection.baseVersion);
      projected = stageFrameExportAt(graph, selection, animationsEnabled);
    } else {
      const run = simulationService.studioView(diagramId);
      if (!run || run.id !== selection.runId)
        throw new StorageError(404, 'Studio run does not exist in this browser.');
      if (run.diagramVersion !== selection.baseVersion)
        throw new StudioBridgeCommandError(
          409,
          'VERSION_CONFLICT',
          'source.baseVersion',
          'Read the captured revision of this Studio run.',
        );
      if (run.snapshotId !== selection.snapshotId)
        throw new StudioBridgeCommandError(
          409,
          'STAGE_EXPORT_SNAPSHOT_CONFLICT',
          'source.snapshotId',
          'The Studio run advanced. Read the latest published snapshot and try again.',
        );
      projected = stageFrameExportAt(graph, { kind: 'run', run }, animationsEnabled);
    }
    if (transparentBackground)
      projected = { ...projected, frame: { ...projected.frame, background: 'transparent' } };
    return stageFrameExportJobs.start(diagramId, selection, format, projected, authority);
  } catch (error) {
    authority.dispose();
    throw error;
  }
}

export async function studioCommand(
  repo: Pick<Repository, 'db' | 'getGraph' | 'importGraph'>,
  diagramId: string,
  url: URL,
  method: string,
  payload: unknown,
  options: CommandOptions,
  {
    inspect,
    mutate,
    transact,
  }: { inspect: StudioInspect; mutate: StudioWrite; transact: StudioTransaction },
) {
  assertStudioBridgeAccess(diagramId);
  const base = `/diagrams/${diagramId}/studio`;
  const tail = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : undefined;
  const grant = studioBridgeGrant();
  const check = () => {
    options.signal?.throwIfAborted();
    grant.throwIfAborted();
    assertStudioBridgeAccess(diagramId);
  };
  if (
    uuid.test(diagramId) &&
    !url.hash &&
    tail &&
    (tail === frameExportPath || tail.startsWith(frameExportPath + '/'))
  )
    return stageFrameExportCommand(
      () => repo.getGraph(diagramId),
      diagramId,
      tail,
      url.searchParams,
      method,
      payload,
      options,
      grant,
      check,
    );
  const runPath = /^\/runs\/([\da-f-]{36})(\/controls)?$/i.exec(tail ?? '');
  const castPath = /^\/cast-collections(?:\/([\da-fA-F-]{36})\/(preview|import))?$/.exec(
    tail ?? '',
  );
  if (
    !uuid.test(diagramId) ||
    url.search ||
    url.hash ||
    (![
      '',
      '/commands',
      '/commands/validate',
      '/duplicate',
      '/runs',
      '/behavior-trials',
      preparePath,
    ].includes(tail ?? '?') &&
      (!runPath || !uuid.test(runPath[1])) &&
      (!castPath || (castPath[1] !== undefined && !uuid.test(castPath[1]))))
  )
    throw new StorageError(404, 'Unknown Studio endpoint.');
  const read =
    tail === '' || !!(runPath && !runPath[2]) || (tail === '/cast-collections' && method === 'GET');
  if (method !== (read ? 'GET' : 'POST'))
    throw new StorageError(405, `Use ${read ? 'GET' : 'POST'} for this Studio endpoint.`);
  if (read && payload !== undefined && payload !== null)
    throw new StorageError(422, 'Read Studio state without a request body.');
  const beforeWrite = async (scope: WorkspaceStorage) => {
    await options.beforeWrite?.(scope);
    check();
    if ((await scope.settings.get('mcp-access'))?.value !== 'write')
      throw new StorageError(403, 'Studio writes through MCP require Read + write access.');
    check();
  };
  if (castPath) {
    const { studioCastCollectionsCommand } = await import('./studio-cast-collections-command');
    if (read)
      return studioCastCollectionsCommand(transact, { kind: 'list' }, async (scope) => {
        await options.beforeWrite?.(scope);
        check();
      });
    const collectionId = castPath[1];
    const kind = castPath[2] as 'preview' | 'import' | undefined;
    const keys = ['baseVersion', 'memberIds', 'behaviorIds'];
    if (kind === undefined) keys.push('name');
    if (kind === 'import') keys.push('markerTargets');
    const body = fields(payload, keys, 'a Studio Cast collection request');
    if (!Object.hasOwn(body, 'baseVersion'))
      throw new StudioBridgeCommandError(
        428,
        'VERSION_REQUIRED',
        'baseVersion',
        'Read the saved Studio revision before using Cast collections.',
      );
    const baseVersion = nonnegative(body.baseVersion, 'Base version');
    if (baseVersion < 1) throw new StorageError(422, 'Base version must be positive.');
    return studioCastCollectionsCommand(
      transact,
      kind === undefined
        ? { kind: 'create', baseVersion, body }
        : { kind, collectionId, baseVersion, body },
      beforeWrite,
    );
  }
  if (tail === '/duplicate') {
    const request = fields(payload, ['baseVersion', 'name'], 'a Studio duplicate');
    if (!Object.hasOwn(request, 'baseVersion'))
      throw new StudioBridgeCommandError(
        428,
        'VERSION_REQUIRED',
        'baseVersion',
        'Read the saved Studio revision before duplicating a diagram.',
      );
    const baseVersion = nonnegative(request.baseVersion, 'Base version');
    if (baseVersion < 1) throw new StorageError(422, 'Base version must be positive.');
    const copy = await prepareStudioDuplicate(
      repo,
      { diagramId, name: request.name, baseVersion },
      beforeWrite,
    );
    const { diagram } = await repo.importGraph(copy.graph, copy.beforeWrite);
    return { diagramId: diagram.id, baseVersion: diagram.version, name: diagram.name };
  }
  if (tail === preparePath) {
    const request = fields(
      payload,
      ['baseVersion', 'selection', 'options'],
      'a Player preparation',
    );
    if (!Object.hasOwn(request, 'baseVersion'))
      throw new StudioBridgeCommandError(
        428,
        'VERSION_REQUIRED',
        'baseVersion',
        'Read the saved Studio revision before preparing a Player package.',
      );
    const baseVersion = nonnegative(request.baseVersion, 'Base version');
    if (baseVersion < 1) throw new StorageError(422, 'Base version must be positive.');
    const selection = fields(
      request.selection,
      [
        'sceneIds',
        'explainStepIds',
        'controlIds',
        'nodeIds',
        'edgeIds',
        'scenarioIds',
        'physicsScenarioIds',
      ],
      'a Player selection',
    ) as unknown as StudioPlayerSelection;
    const createAuthority = options.externalJobAuthority;
    if (!createAuthority)
      throw new StorageError(403, 'Prepare a Player package through a connected Studio bridge.');
    const readRevision = (graph: Graph) => {
      assertStudioBridgeVersion(graph, baseVersion);
      return graph;
    };
    return stageStudioPlayerPackage(
      async () => {
        const authority = await createAuthority();
        return {
          dispose: () => authority.dispose(),
          guard: {
            ...authority.guard,
            assertCurrent: () => {
              authority.guard.assertCurrent();
              assertStudioBridgeAccess(diagramId);
            },
          },
        };
      },
      grant,
      options.signal,
      async (guard) => {
        const saved = await inspect(readRevision, beforeWrite);
        const reviewed = await reviewStudioPlayerPackage(
          saved,
          selection,
          request.options as StudioPlayerRunOptions,
          guard,
        );
        await inspect(readRevision, beforeWrite);
        return reviewed;
      },
    );
  }
  if (tail === '/commands' || tail === '/commands/validate') {
    const batch = readStudioBridgeBatch(payload);
    const requests = studioBridgeOriginalRequests(batch.actions);
    let originals: Awaited<ReturnType<typeof prepareStudioBridgeOriginals>> | undefined;
    const convert = hasBitmapConversions(batch.actions);
    let conversions: Awaited<ReturnType<typeof prepareStudioBridgeConversions>> | undefined;
    if (requests.length || convert) {
      const current = await inspect((graph) => {
        assertStudioBridgeVersion(graph, batch.baseVersion);
        return convert ? graph : undefined;
      }, beforeWrite);
      const signal = options.signal ? AbortSignal.any([grant, options.signal]) : grant;
      originals = await prepareStudioBridgeOriginals(requests, signal);
      if (current)
        conversions = await prepareStudioBridgeConversions(current, batch, originals, signal);
    }
    const apply = (graph: Graph) => {
      check();
      return applyStudioBridgeCommands(graph, batch, originals, conversions);
    };
    if (tail === '/commands/validate') {
      return inspect((graph): StudioValidationResult => {
        const { results } = apply(graph);
        return { diagramId, baseVersion: graph.diagram.version, actionCount: results.length };
      }, beforeWrite);
    }
    let results: ReturnType<typeof applyStudioBridgeCommands>['results'] = [];
    const graph = await mutate((current) => {
      const update = apply(current);
      results = update.results;
      return update.graph;
    }, beforeWrite);
    return { diagramId, baseVersion: graph.diagram.version, results };
  }

  const trial =
    tail === '/behavior-trials' ? await import('./studio-behavior-trial-command') : undefined;
  const graph = await repo.getGraph(diagramId);
  await options.beforeRequest?.();
  check();
  if (trial)
    return trial.studioBehaviorTrialCommand(graph, payload, () =>
      simulationService.studioView(diagramId),
    );
  if (tail === '') {
    const activeRunId = simulationService.studioView(diagramId)?.id;
    const prepared = getPreparedStudioPlayerPackage()?.summary;
    return {
      ...readStudioBridgeProjection(graph),
      ...(activeRunId ? { activeRunId } : {}),
      ...(prepared?.diagramId === diagramId ? { preparedPlayerPackage: prepared } : {}),
    };
  }
  if (tail === '/runs') {
    const request = startOptions(payload, graph);
    const authority = { beforeWrite, origin: 'api' } as const;
    const signal = options.signal ? AbortSignal.any([grant, options.signal]) : grant;
    const live = request.replaceReady
      ? await simulationService.startStudioFromReady(
          graph,
          { ...request.options, ...authority },
          {
            ...request.replaceReady,
            signal,
          },
        )
      : request.replacePreview
        ? await simulationService.startStudioFromPreview(
            graph,
            { ...request.options, ...authority },
            { ...request.replacePreview, signal },
          )
        : await simulationService.startStudio(graph, { ...request.options, ...authority });
    try {
      check();
      return runProjection(live);
    } catch (error) {
      simulationService.stopStudio(diagramId, live.id);
      throw error;
    }
  }
  const live = simulationService.studioView(diagramId);
  if (!live || live.id !== runPath?.[1])
    throw new StorageError(404, 'Studio run does not exist in this browser.');
  if (read) return runProjection(live);

  const { scoreResetRevision, ...command } = control(payload, live);
  const commandGrant = options.signal ? AbortSignal.any([grant, options.signal]) : grant;
  const acceptedTick = await simulationService.controlStudio(
    diagramId,
    live.id,
    command,
    beforeWrite,
    commandGrant,
    { confirmProjection: true, scoreResetRevision },
  );
  const current = simulationService.studioView(diagramId);
  const projection = runProjection(
    current?.id === live.id ? current : live,
    command.kind === 'studio-stop',
  );
  if (typeof acceptedTick !== 'number' || command.kind !== 'studio-input') return projection;
  return {
    ...projection,
    ...(command.intent.kind === 'physics-command'
      ? { acceptedPhysicsTick: acceptedTick }
      : command.intent.kind === 'explore-set'
        ? { acceptedExploreTick: acceptedTick }
        : { acceptedActivationTick: acceptedTick }),
  };
}
