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
  prepareStudioBridgeOriginals,
  readStudioBridgeBatch,
  readStudioBridgeProjection,
  StudioBridgeCommandError,
  studioBridgeOriginalRequests,
} from '../studio/bridge-commands';
import { getStudioProject, validateStudioExploreValue } from '../studio/document';
import { validateStudioPhysicsCommand } from '../studio/physics-definition';
import { studioBridgeGrant } from '../studio/bridge-authority';
import type { StudioPlayerRunOptions, StudioPlayerSelection } from '../studio/player/document';
import {
  getPreparedStudioPlayerPackage,
  stageStudioPlayerPackage,
} from '../studio/player/preparations';
import { reviewStudioPlayerPackage } from '../studio/player/review';
import type { WorkspaceStorage } from './contracts';
import type { CommandOptions } from './repository';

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

function startOptions(payload: unknown, graph: Graph): StudioSimulationStart {
  const input = fields(
    payload,
    [
      'baseVersion',
      'seed',
      'durationSeconds',
      'scenarioId',
      'start',
      'queueSignals',
      'useModelBehaviors',
    ],
    'a Studio run',
  );
  if (input.baseVersion === undefined)
    throw new StorageError(428, 'Read the saved Studio revision before creating a run.');
  if (nonnegative(input.baseVersion, 'Base version') < 1)
    throw new StorageError(422, 'Base version must be positive.');
  if (input.baseVersion !== graph.diagram.version)
    throw new StorageError(
      409,
      'The saved Studio revision changed. Read the current project again.',
    );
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
  return {
    baseVersion: graph.diagram.version,
    seed: input.seed === undefined ? undefined : nonnegative(input.seed, 'Seed'),
    durationSeconds,
    scenarioId,
    useModelBehaviors,
    start,
    queueSignals,
  };
}

type RuntimeCommand = StudioControlCommand | { kind: 'studio-stop' } | { kind: 'studio-replay' };

function control(payload: unknown, live: StudioSimulationView): RuntimeCommand {
  const input = fields(
    payload,
    [
      'kind',
      'markerId',
      'nodeId',
      'spriteId',
      'signal',
      'position',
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
      fields(payload, ['kind'], 'this Score control');
      return { kind: 'studio-input', intent: { kind: input.kind } };
    case 'goto': {
      fields(payload, ['kind', 'markerId'], 'a marker control');
      const markerId = entityId(input.markerId, 'markerId');
      if (!live.project.markers?.some(({ id }) => id === markerId))
        throw new StorageError(422, 'Choose a marker captured by this Studio run.');
      return { kind: 'studio-input', intent: { kind: 'goto', markerId } };
    }
    case 'signal':
      fields(payload, ['kind', 'signal'], 'a signal control');
      return { kind: 'studio-input', intent: { kind: 'signal', signal: signalName(input.signal) } };
    case 'chart-activate': {
      fields(payload, ['kind', 'nodeId'], 'a Chart activation');
      const nodeId = entityId(input.nodeId, 'nodeId');
      return { kind: 'studio-input', intent: { kind: 'chart-activate', nodeId } };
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

function runProjection(live: StudioSimulationView, stopped = false) {
  return {
    id: live.id,
    diagramId: live.diagramId,
    baseVersion: live.diagramVersion,
    seed: live.options.seed,
    durationSeconds: live.options.durationSeconds,
    ...(live.options.scenarioId === undefined ? {} : { scenarioId: live.options.scenarioId }),
    status: stopped ? 'stopped' : live.error ? 'failed' : (live.state?.status ?? 'paused'),
    ...(!stopped && live.state ? { state: live.state } : {}),
    ...(!stopped && live.lastReplay ? { lastReplay: live.lastReplay } : {}),
    ...(!stopped && live.error ? { error: live.error } : {}),
  };
}

export async function studioCommand(
  repo: { getGraph(id: string): Promise<Graph>; inspect: StudioInspect; mutate: StudioWrite },
  diagramId: string,
  url: URL,
  method: string,
  payload: unknown,
  options: CommandOptions,
) {
  assertStudioBridgeAccess(diagramId);
  const base = `/diagrams/${diagramId}/studio`;
  const tail = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : undefined;
  const runPath = /^\/runs\/([\da-f-]{36})(\/controls)?$/i.exec(tail ?? '');
  if (
    !uuid.test(diagramId) ||
    url.search ||
    url.hash ||
    (!['', '/commands', '/commands/validate', '/runs', preparePath].includes(tail ?? '?') &&
      (!runPath || !uuid.test(runPath[1])))
  )
    throw new StorageError(404, 'Unknown Studio endpoint.');
  const read = tail === '' || !!(runPath && !runPath[2]);
  if (method !== (read ? 'GET' : 'POST'))
    throw new StorageError(405, `Use ${read ? 'GET' : 'POST'} for this Studio endpoint.`);
  if (read && payload !== undefined && payload !== null)
    throw new StorageError(422, 'Read Studio state without a request body.');
  const grant = studioBridgeGrant();
  const check = () => {
    options.signal?.throwIfAborted();
    grant.throwIfAborted();
    assertStudioBridgeAccess(diagramId);
  };
  const beforeWrite = async (scope: WorkspaceStorage) => {
    await options.beforeWrite?.(scope);
    check();
    if ((await scope.settings.get('mcp-access'))?.value !== 'write')
      throw new StorageError(403, 'Studio writes through MCP require Read + write access.');
    check();
  };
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
      ['sceneIds', 'explainStepIds', 'controlIds'],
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
        const saved = await repo.inspect(readRevision, beforeWrite);
        const reviewed = await reviewStudioPlayerPackage(
          saved,
          selection,
          request.options as StudioPlayerRunOptions,
          guard,
        );
        await repo.inspect(readRevision, beforeWrite);
        return reviewed;
      },
    );
  }
  if (tail === '/commands' || tail === '/commands/validate') {
    const batch = readStudioBridgeBatch(payload);
    const requests = studioBridgeOriginalRequests(batch.actions);
    let originals: Awaited<ReturnType<typeof prepareStudioBridgeOriginals>> | undefined;
    if (requests.length) {
      await repo.inspect(
        (graph) => assertStudioBridgeVersion(graph, batch.baseVersion),
        beforeWrite,
      );
      const signal = options.signal ? AbortSignal.any([grant, options.signal]) : grant;
      originals = await prepareStudioBridgeOriginals(requests, signal);
    }
    const apply = (graph: Graph) => {
      check();
      return applyStudioBridgeCommands(graph, batch, originals);
    };
    if (tail === '/commands/validate') {
      return repo.inspect((graph): StudioValidationResult => {
        const { results } = apply(graph);
        return { diagramId, baseVersion: graph.diagram.version, actionCount: results.length };
      }, beforeWrite);
    }
    let results: ReturnType<typeof applyStudioBridgeCommands>['results'] = [];
    const graph = await repo.mutate((current) => {
      const update = apply(current);
      results = update.results;
      return update.graph;
    }, beforeWrite);
    return { diagramId, baseVersion: graph.diagram.version, results };
  }

  const graph = await repo.getGraph(diagramId);
  await options.beforeRequest?.();
  check();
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
    const live = await simulationService.startStudio(graph, {
      ...startOptions(payload, graph),
      beforeWrite,
      origin: 'api',
    });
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

  const command = control(payload, live);
  const commandGrant = options.signal ? AbortSignal.any([grant, options.signal]) : grant;
  const acceptedTick = await simulationService.controlStudio(
    diagramId,
    live.id,
    command,
    beforeWrite,
    commandGrant,
  );
  const current = simulationService.studioView(diagramId);
  return {
    ...runProjection(current?.id === live.id ? current : live, command.kind === 'studio-stop'),
    ...(typeof acceptedTick !== 'number'
      ? {}
      : command.kind === 'studio-input' && command.intent.kind === 'physics-command'
        ? { acceptedPhysicsTick: acceptedTick }
        : { acceptedActivationTick: acceptedTick }),
  };
}
