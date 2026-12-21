import { activeScoreEffects, hasDisabledScoreContent } from '../score-effects';
import {
  getBehaviorLibrary,
  validateBehaviorLibrary,
  type BehaviorDefinition,
} from '../../behaviors/document';
import {
  BEHAVIOR_LIMITS,
  compileBehavior,
  type BehaviorBindings,
  type BehaviorProgram,
} from '../../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../../behaviors/language-contract';
import { StorageError } from '../../model/errors';
import type { Graph } from '../../model/types';
import { validateGraph } from '../../model/validation';
import { getPresentation } from '../../presentation/definition';
import { validateLogicalJson } from '../../security/vault-logical-json';
import {
  captureSimulationBehaviors,
  initializeSimulationBehaviorSnapshot,
} from '../../simulation/behaviors';
import type { StudioQueueSignals, StudioRunCapture } from '../../simulation/protocol';
import { resolveScenario } from '../../simulation/schema';
import { createEmptySimulationModel } from '../../simulation/starter';
import type { SimulationModel } from '../../simulation/types';
import { namedMediaReference, studioBehaviorMediaCatalog } from '../behavior-media';
import { studioFieldDependencies, studioPointTextIds } from '../behavior-reference-remap';
import {
  studioBehaviorStatements,
  studioEditableFieldIds,
  studioMarkerParameters,
  studioSpriteTargetRoles,
  studioScopedPrograms,
  studioSpritePrograms,
} from '../behavior-references';
import { captureStudioBehaviorSources, compileStudioBehaviorBindings } from '../behavior-runtime';
import {
  getStudioProject,
  studioCastImageIds,
  studioCastMediaIds,
  studioFilmLoopCastIds,
  studioBehaviorInstances,
  validateStudioGraph,
  type StudioBehaviorInstance,
  type StudioExplainStep,
  type StudioExploreControl,
  type StudioProjectV1,
} from '../document';
import { getStudioExplainStepMissingReferences } from '../explain-step-authoring';
import { getStudioExploreTargetIssue, selectStudioExploreControls } from '../explore-controls';
import { resolveStudioPhysicsScenario } from '../physics-definition';
import { hasStudioPropertyBindingSource } from '../property-binding-definition';
import { resolveRuntimeMember } from '../runtime-sprites';
import { usesMoviePalette } from '../score-palettes';
import type { StudioMarker, StudioScorePosition } from '../score-runtime';

export interface StudioPlayerSelection {
  sceneIds: string[];
  explainStepIds: string[];
  controlIds: string[];
  nodeIds?: string[];
  edgeIds?: string[];
  scenarioIds?: string[];
  physicsScenarioIds?: string[];
}

export interface StudioPlayerRunOptions {
  seed: number;
  durationSeconds: number;
  scenarioId?: string;
  physicsScenarioId?: string;
  start?: StudioRunCapture['start'];
  queueSignals?: StudioQueueSignals;
  useModelBehaviors?: boolean;
}

export interface StudioPlayerContent {
  format: 'visual-nerve-player-content';
  formatVersion: 1;
  graph: Graph;
  exposedControlIds: string[];
  exposedScenarioIds?: string[];
  exposedPhysicsScenarioIds?: string[];
  options: StudioPlayerRunOptions;
}

export function studioPlayerStartPosition(
  project: Pick<StudioProjectV1, 'scenes' | 'markers'>,
  start: StudioPlayerRunOptions['start'],
): StudioScorePosition | StudioMarker | undefined {
  if (start && 'markerId' in start) {
    const marker = project.markers?.find(({ id }) => id === start.markerId);
    if (marker) return marker;
  } else if (start) return start;
  const scene = project.scenes[0];
  return scene && { sceneId: scene.id, frame: 0 };
}

export function studioPlayerExposedControls(
  controls: readonly StudioExploreControl[] | undefined,
  exposedIds: readonly string[],
) {
  const exposed = new Set(exposedIds);
  return new Map(
    (controls ?? []).filter(({ id }) => exposed.has(id)).map((control) => [control.id, control]),
  );
}

export function studioPlayerExposedScenarios(content: StudioPlayerContent) {
  const { graph, exposedScenarioIds } = content;
  const scenarios = graph.simulation?.scenarios ?? [];
  if (exposedScenarioIds === undefined) return scenarios;
  const exposed = new Set(exposedScenarioIds);
  return scenarios.filter(({ id }) => exposed.has(id));
}

export function studioPlayerStepControls(
  exposed: ReadonlyMap<string, StudioExploreControl>,
  step?: StudioExplainStep,
): StudioExploreControl[] {
  if (step?.exploreControlIds === undefined) return [...exposed.values()];
  return selectStudioExploreControls(exposed, step.exploreControlIds);
}

export interface StudioPlayerDependencies {
  sceneIds: string[];
  addedSceneIds: string[];
  explainStepIds: string[];
  spriteIds: string[];
  castIds: string[];
  assetIds: string[];
  bodyIds: string[];
  nodeIds: string[];
  edgeIds: string[];
  behaviorDefinitionIds: string[];
  controlIds: string[];
  scenarioIds: string[];
  exposedScenarioIds?: string[];
  physicsScenarioIds?: string[];
}

const graphKeys = [
  'format',
  'formatVersion',
  'diagram',
  'nodes',
  'edges',
  'owners',
  'simulation',
] as const;
const baseKeys = ['id', 'version', 'createdAt', 'updatedAt'] as const;
const diagramKeys = [...baseKeys, 'name', 'description', 'type', 'notation'] as const;
const nodeKeys = [
  ...baseKeys,
  'diagramId',
  'nodeType',
  'flowchartSymbol',
  'notation',
  'title',
  'description',
  'x',
  'y',
  'width',
  'height',
  'color',
  'backgroundColor',
  'parentId',
] as const;
const edgeKeys = [
  ...baseKeys,
  'diagramId',
  'sourceNodeId',
  'targetNodeId',
  'label',
  'edgeType',
  'notation',
  'direction',
  'style',
  'description',
] as const;
const optionKeys = [
  'seed',
  'durationSeconds',
  'scenarioId',
  'physicsScenarioId',
  'start',
  'queueSignals',
  'useModelBehaviors',
] as const;
const definitionKeys = ['id', 'name', 'version', 'source'] as const;
const bindingKeys = ['id', 'definitionId', 'nodeId', 'enabled', 'parameters'] as const;

function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new StorageError(422, message);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fields(value: unknown, allowed: readonly string[], label: string) {
  requireValue(
    record(value) && Object.keys(value).every((key) => allowed.includes(key)),
    `Unsupported ${label} fields.`,
  );
  return value;
}

function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(
    keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]),
  ) as Pick<T, K>;
}

function index<T extends { id: string }>(items: readonly T[] = []) {
  return new Map(items.map((item) => [item.id, item]));
}

function ids(items: readonly { id: string }[] = []) {
  return items.map(({ id }) => id);
}

function selectedIds(
  values: unknown,
  available: ReadonlyMap<string, unknown>,
  label: string,
): Set<string> {
  requireValue(Array.isArray(values), `Choose ${label} as an ID list.`);
  const result = new Set<string>();
  for (const id of values) {
    requireValue(typeof id === 'string', `Choose ${label} IDs as text.`);
    requireValue(available.has(id), `Missing ${label} ID “${id}”.`);
    requireValue(!result.has(id), `Choose each ${label} only once.`);
    result.add(id);
  }
  return result;
}

function group<T>(items: readonly T[], keyOf: (item: T) => string) {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const existing = result.get(key);
    if (existing) existing.push(item);
    else result.set(key, [item]);
  }
  return result;
}

function readStart(input: unknown, project: StudioProjectV1): StudioPlayerRunOptions['start'] {
  if (input === undefined) return;
  const start = fields(input, ['markerId', 'sceneId', 'frame'], 'Player start');
  if (Object.hasOwn(start, 'markerId')) {
    fields(start, ['markerId'], 'Player marker start');
    const { markerId } = start;
    requireValue(
      typeof markerId === 'string' && project.markers?.some(({ id }) => id === markerId),
      'Player start references a missing Score marker.',
    );
    return { markerId };
  }
  const { sceneId, frame } = start;
  const scene = project.scenes.find(({ id }) => id === sceneId);
  requireValue(
    scene &&
      typeof frame === 'number' &&
      Number.isSafeInteger(frame) &&
      frame >= 0 &&
      frame < scene.frameCount,
    'Player start references a missing Score frame.',
  );
  return { sceneId: scene.id, frame };
}

function readOptions(
  value: unknown,
  project: StudioProjectV1,
  model?: SimulationModel,
): StudioPlayerRunOptions {
  const options = fields(value, optionKeys, 'Player run option');
  const { seed, durationSeconds, scenarioId, physicsScenarioId, useModelBehaviors } = options;
  requireValue(
    typeof seed === 'number' && Number.isSafeInteger(seed) && seed >= 0,
    'Choose a nonnegative Player seed.',
  );
  requireValue(
    typeof durationSeconds === 'number' &&
      Number.isFinite(durationSeconds) &&
      durationSeconds > 0 &&
      durationSeconds <= 315360000,
    'Choose a positive Player duration of at most ten years.',
  );
  requireValue(
    scenarioId === undefined ||
      (typeof scenarioId === 'string' && model?.scenarios.some(({ id }) => id === scenarioId)),
    'Player references a missing simulation scenario.',
  );
  requireValue(
    physicsScenarioId === undefined || typeof physicsScenarioId === 'string',
    'Choose a saved physics scenario for Player.',
  );
  resolveStudioPhysicsScenario(project.physicsScenarios, physicsScenarioId);
  requireValue(
    useModelBehaviors === undefined || typeof useModelBehaviors === 'boolean',
    'Choose whether Player uses native model Behaviors.',
  );
  const start = readStart(options.start, project);
  let queueSignals: StudioQueueSignals | undefined;
  if (options.queueSignals !== undefined) {
    requireValue(model, 'Player queue signals require a simulation model.');
    const config = fields(
      options.queueSignals,
      ['upper', 'lower', 'upSignal', 'downSignal', 'closeReserveNodeId'],
      'Player queue signal',
    );
    const { upper, lower, upSignal, downSignal, closeReserveNodeId } = config;
    const validSignal = (signal: unknown): signal is string =>
      typeof signal === 'string' &&
      !!signal.trim() &&
      signal.length <= BEHAVIOR_LIMITS.messageLength &&
      !/\p{Cc}/u.test(signal);
    requireValue(
      typeof upper === 'number' &&
        Number.isSafeInteger(upper) &&
        typeof lower === 'number' &&
        Number.isSafeInteger(lower) &&
        lower >= 0 &&
        upper > lower &&
        validSignal(upSignal) &&
        validSignal(downSignal) &&
        upSignal !== downSignal,
      'Choose distinct Player queue signals and ordered nonnegative thresholds.',
    );
    requireValue(
      closeReserveNodeId === undefined ||
        (typeof closeReserveNodeId === 'string' &&
          useModelBehaviors &&
          model.nodes.some(({ id, type }) => id === closeReserveNodeId && type === 'work')),
      'Player reserve closure requires a Work node and native model Behaviors.',
    );
    queueSignals = {
      upper,
      lower,
      upSignal,
      downSignal,
      ...(closeReserveNodeId === undefined ? {} : { closeReserveNodeId }),
    };
  }
  return {
    seed,
    durationSeconds,
    ...(scenarioId === undefined ? {} : { scenarioId }),
    ...(physicsScenarioId === undefined ? {} : { physicsScenarioId }),
    ...(start === undefined ? {} : { start }),
    ...(queueSignals === undefined ? {} : { queueSignals }),
    ...(useModelBehaviors === undefined ? {} : { useModelBehaviors }),
  };
}

// Resolve names only in reachable programs. Each literal is independent of the
// binding parameters, even when the same script runs on several Cast members.
function collectScriptMembers(project: StudioProjectV1, add: (id: string) => void) {
  const visited = new Set<BehaviorProgram>();
  const names = new Set<string>();
  const soundNames = new Set<string>();
  let media: ReturnType<typeof studioBehaviorMediaCatalog> | undefined;
  return (program: BehaviorProgram) => {
    if (visited.has(program)) return;
    visited.add(program);
    for (const reference of [
      ...(program.mediaCueMembers ?? []),
      ...(program.directToStageMembers ?? []),
    ]) {
      media ??= studioBehaviorMediaCatalog(project.cast, project.mediaAssets);
      const { member, description } = namedMediaReference(media, reference);
      requireValue(
        member,
        `Choose ${description} Cast member uniquely named “${reference.member}”.`,
      );
      add(member.id);
    }
    for (const { body } of program.handlers)
      for (const statement of studioBehaviorStatements(body)) {
        if (statement.kind === 'placeSprite' && !names.has(statement.member)) {
          names.add(statement.member);
          add(resolveRuntimeMember(project, statement.member).id);
        } else if (
          (statement.kind === 'playSound' || statement.kind === 'queueSound') &&
          !soundNames.has(statement.member)
        ) {
          media ??= studioBehaviorMediaCatalog(project.cast, project.mediaAssets);
          const sound = media.sounds.get(statement.member);
          requireValue(sound, `Choose an audio Cast member uniquely named “${statement.member}”.`);
          soundNames.add(statement.member);
          add(sound.id);
        }
      }
  };
}

function playerFieldValidator(
  fields: ReadonlySet<string>,
  text: ReadonlySet<string>,
  name: string,
) {
  return (id: string, point: boolean) =>
    requireValue(
      (point ? text : fields).has(id),
      point
        ? `${name} references a missing text sprite “${id}”.`
        : `${name} references a missing editable text field “${id}”.`,
    );
}

function needsMoviePalette(cast: StudioProjectV1['cast'], included: (id: string) => boolean) {
  return cast.some(({ id, content }) => included(id) && usesMoviePalette(content));
}

function paletteOriginals(
  { paletteCastId, palettePoints }: Pick<StudioProjectV1, 'paletteCastId' | 'palettePoints'>,
  mapped: boolean,
) {
  return paletteCastId && (palettePoints?.length || mapped)
    ? new Set([paletteCastId, ...(palettePoints ?? []).map(({ castId }) => castId)])
    : new Set<string>();
}

function checkStudioSources(
  project: StudioProjectV1,
  definitions: ReadonlyMap<string, BehaviorDefinition>,
) {
  const markers = index(project.markers);
  const fieldIds = studioEditableFieldIds(project);
  const textIds = studioPointTextIds(project);
  const fieldDependencies = new Map<string, ReturnType<typeof studioFieldDependencies>>();
  const declaredParameters = new Map<string, ReadonlySet<string>>();
  let needsPhysics = false;
  const bindings = studioBehaviorInstances(project);
  for (const binding of bindings) {
    requireValue(binding.enabled, 'Published Studio Behavior attachments must be enabled.');
    const source = definitions.get(binding.definitionId);
    requireValue(source, `Missing Player Behavior definition “${binding.definitionId}”.`);
    requireValue(
      source.version === BEHAVIOR_STUDIO_VERSION,
      `${source.name} needs Visual Nerve Script version ${BEHAVIOR_STUDIO_VERSION} for Studio playback.`,
    );
  }
  const sources = captureStudioBehaviorSources(project, [...definitions.values()]);
  const used = new Set(sources.map(({ id }) => id));
  const compiled = compileStudioBehaviorBindings(project, sources);
  const usedMembers = new Set(
    [...project.sprites, ...(project.audioClips ?? [])].map(({ castId }) => castId),
  );
  for (const span of project.spans)
    for (const key of span.castFrames ?? []) usedMembers.add(key.castId);
  const addScriptMembers = collectScriptMembers(project, (id) => usedMembers.add(id));
  for (const entry of compiled) {
    const { source, program, parameters } = entry;
    if (entry.scope !== 'cast') addScriptMembers(program);
    needsPhysics ||= entry.needsPhysics;
    declaredParameters.set(source.id, new Set(program.parameters.map(({ name }) => name)));
    const resolveFields = fieldDependencies.get(source.id) ?? studioFieldDependencies(program);
    fieldDependencies.set(source.id, resolveFields);
    resolveFields(parameters, playerFieldValidator(fieldIds, textIds, source.name));
    for (const name of studioMarkerParameters(program)) {
      const markerId = parameters[name];
      requireValue(
        typeof markerId === 'string' && markers.has(markerId),
        `${source.name} references a missing Score marker “${String(markerId)}”.`,
      );
    }
  }
  // A cycle of Cast scripts alone is not a root. Follow only members reached
  // from saved placements or other scopes, visiting each new member once.
  const memberBindings = group(
    compiled.filter((entry) => entry.scope === 'cast'),
    ({ binding }) => binding.castId,
  );
  for (const id of usedMembers)
    for (const { program } of memberBindings.get(id) ?? []) addScriptMembers(program);
  // Passive Cast originals supply artwork, colors and samples without activating Cast scripts.
  for (const { ink } of project.sprites)
    if (ink?.kind === 'mask') {
      requireValue(
        usedMembers.has(ink.castId) || !memberBindings.has(ink.castId),
        'Player includes an unused Cast Behavior on a mask.',
      );
      usedMembers.add(ink.castId);
    }
  for (const { id, content } of project.cast)
    if (usedMembers.has(id) && content.kind === 'filmLoop')
      for (const dependency of studioFilmLoopCastIds(content.source)) {
        requireValue(
          usedMembers.has(dependency) || !memberBindings.has(dependency),
          'Player includes an unused Cast Behavior on a Film Loop original.',
        );
        usedMembers.add(dependency);
      }
  for (const id of paletteOriginals(
    project,
    needsMoviePalette(project.cast, (id) => usedMembers.has(id)),
  )) {
    requireValue(
      usedMembers.has(id) || !memberBindings.has(id),
      'Player includes an unused Cast Behavior on a palette.',
    );
    usedMembers.add(id);
  }
  return { used, usedMembers, needsPhysics, declaredParameters };
}

function retainedScenarioIds(
  project: StudioProjectV1,
  options: StudioPlayerRunOptions,
  exposed?: ReadonlySet<string>,
) {
  const result = new Set(exposed);
  if (options.scenarioId !== undefined) result.add(options.scenarioId);
  for (const step of project.explainSteps ?? []) {
    if (step.score?.scenarioId !== undefined) result.add(step.score.scenarioId);
  }
  return result;
}

function explainPhysicsScenarioIds(steps: readonly StudioExplainStep[] = []) {
  const ids = new Set<string>();
  for (const { score } of steps) {
    if (typeof score?.physicsScenarioId === 'string') ids.add(score.physicsScenarioId);
  }
  return ids;
}

function hasPlayableStudioContent(project: StudioProjectV1) {
  return project.scenes.length > 0 || !!project.exploreControls?.length;
}

function requirePlayerReserveBehaviors(
  options: StudioPlayerRunOptions,
  model: SimulationModel,
  scenarioId: string | undefined,
  snapshot: ReturnType<typeof captureSimulationBehaviors>,
) {
  if (!options.queueSignals?.closeReserveNodeId || snapshot) return;
  const name = model.scenarios.find(({ id }) => id === scenarioId)?.name ?? 'Base scenario';
  throw new StorageError(
    422,
    `Player reserve closing needs enabled native Behaviors for “${name}”.`,
  );
}

function modelSources(
  graph: Graph,
  project: StudioProjectV1,
  options: StudioPlayerRunOptions,
  scenarios: ReadonlySet<string>,
) {
  const definitions = new Set<string>();
  const bindings = new Set<string>();
  if (!options.useModelBehaviors) return { definitions, bindings };
  const model = graph.simulation;
  requireValue(model, 'Player native model Behaviors require a simulation model.');
  const playable = hasPlayableStudioContent(project);
  for (const scenarioId of [undefined, ...scenarios]) {
    const snapshot = captureSimulationBehaviors(graph, undefined, scenarioId);
    if (playable || scenarioId === options.scenarioId)
      requirePlayerReserveBehaviors(options, model, scenarioId, snapshot);
    if (snapshot) {
      initializeSimulationBehaviorSnapshot(snapshot, resolveScenario(model, scenarioId));
      for (const item of snapshot.definitions) definitions.add(item.id);
      for (const item of snapshot.bindings) bindings.add(item.id);
    }
  }
  return { definitions, bindings };
}

function portableModel(
  model: SimulationModel,
  scenarios: ReadonlySet<string>,
  bindings: ReadonlyMap<string, boolean>,
): SimulationModel {
  const copy = structuredClone(model);
  for (const entry of [...copy.nodes, ...copy.resources, ...copy.particleTypes])
    delete entry.metadata;
  copy.scenarios = copy.scenarios.filter(({ id }) => scenarios.has(id));
  for (const { overrides } of copy.scenarios) {
    for (const items of [overrides.nodes, overrides.resources, overrides.particleTypes]) {
      for (const patch of Object.values(items ?? {})) if (patch) delete patch.metadata;
    }
    const applicable = Object.entries(overrides.behaviors ?? {}).filter(([id]) => bindings.has(id));
    for (const [id, override] of applicable)
      if (!(override.enabled ?? bindings.get(id))) delete override.parameters;
    if (applicable.length) overrides.behaviors = Object.fromEntries(applicable);
    else delete overrides.behaviors;
  }
  return copy;
}

function checkedProject(graph: Graph) {
  validateStudioGraph(graph);
  const project = getStudioProject(graph);
  requireValue(project, 'Choose a supported Studio project for Player.');
  return project;
}

function portableParameters<T extends { definitionId: string; parameters: BehaviorBindings }>(
  binding: T,
  declared: ReadonlyMap<string, ReadonlySet<string>>,
): T {
  return {
    ...binding,
    parameters: Object.fromEntries(
      Object.entries(binding.parameters).filter(([name]) =>
        declared.get(binding.definitionId)?.has(name),
      ),
    ),
  };
}

function nativeParameterNames(
  definitions: readonly BehaviorDefinition[],
  native: ReadonlySet<string>,
) {
  const result = new Map<string, ReadonlySet<string>>();
  for (const definition of definitions) {
    if (!native.has(definition.id)) continue;
    const compiled = compileBehavior(definition.source, definition.version);
    requireValue(compiled.ok, `Invalid published native Behavior “${definition.name}”.`);
    result.set(definition.id, new Set(compiled.program.parameters.map(({ name }) => name)));
  }
  return result;
}

export function projectStudioPlayer(
  graph: Graph,
  selection: StudioPlayerSelection,
  options: StudioPlayerRunOptions,
): { content: StudioPlayerContent; dependencies: StudioPlayerDependencies } {
  // Resolve switches before collecting dependencies. A disabled cue must not
  // publish another scene, or muted frame code a private script or its assets.
  const original = activeScoreEffects(checkedProject(graph));
  const run = readOptions(options, original, graph.simulation);
  const scenes = index(original.scenes);
  const markers = index(original.markers);
  const sprites = index(original.sprites);
  const cast = index(original.cast);
  const library = getBehaviorLibrary(graph);
  validateBehaviorLibrary(library);
  const nodes = index(graph.nodes);
  const edges = index(graph.edges);
  const channelScene = new Map(original.channels.map(({ id, sceneId }) => [id, sceneId]));
  const spansByScene = group(original.spans, ({ channelId }) => channelScene.get(channelId)!);
  const spansBySprite = group(original.spans, ({ spriteId }) => spriteId);
  const clipsByScene = group(original.audioClips ?? [], ({ sceneId }) => sceneId);
  const cuesByScene = group(original.cues ?? [], ({ sceneId }) => sceneId);
  const transitionsByScene = group(original.transitionPoints ?? [], ({ sceneId }) => sceneId);
  const enabledSpriteBehaviors = (original.behaviorInstances ?? []).filter(
    ({ enabled }) => enabled,
  );
  const behaviorsBySprite = group(
    enabledSpriteBehaviors.filter(({ spanId }) => spanId === undefined),
    ({ spriteId }) => spriteId,
  );
  const behaviorsBySpan = group(
    enabledSpriteBehaviors.filter(({ spanId }) => spanId !== undefined),
    ({ spanId }) => spanId!,
  );
  const castBehaviors = original.castBehaviors?.filter(({ enabled }) => enabled);
  const behaviorsByMember = group(castBehaviors ?? [], ({ castId }) => castId);
  const movieBehaviors = original.movieBehaviors?.filter(({ enabled }) => enabled);
  const behaviorsByScene = group(
    [...(original.frameBehaviors ?? []), ...(original.sceneBehaviors ?? [])].filter(
      ({ enabled }) => enabled,
    ),
    ({ sceneId }) => sceneId,
  );
  const spritePrograms = studioSpritePrograms(original, library.definitions);
  const castPrograms = studioScopedPrograms(castBehaviors, library.definitions, 'cast');
  const framePrograms = studioScopedPrograms(original.frameBehaviors, library.definitions, 'frame');
  const moviePrograms = studioScopedPrograms(movieBehaviors, library.definitions, 'movie');
  const scenePrograms = studioScopedPrograms(original.sceneBehaviors, library.definitions, 'scene');
  // Marker jumps, messages, timer targets, field references and sprite geometry extend the scene selection. A broadcast discovers
  // handlers on active spans and untimed sprites within the published project.
  const behaviorTargets = new Map(
    [...spritePrograms, ...castPrograms, ...framePrograms, ...moviePrograms, ...scenePrograms].map(
      ([id, program]) => [
        id,
        {
          program,
          markers: studioMarkerParameters(program),
          roles: studioSpriteTargetRoles(program),
          fields: studioFieldDependencies(program),
        },
      ],
    ),
  );
  const bindingByNode = new Map(
    original.chartBindings?.map((binding) => [binding.nodeId, binding]),
  );
  const bindingsByScene = group(
    original.chartBindings ?? [],
    ({ action }) => markers.get(action.markerId)!.sceneId,
  );
  const requestedScenes = selectedIds(selection.sceneIds, scenes, 'Score scene');
  const requestedSteps = selectedIds(
    selection.explainStepIds,
    index(original.explainSteps),
    'Explain step',
  );
  const exposed = selectedIds(
    selection.controlIds,
    index(original.exploreControls),
    'Explore control',
  );
  const requestedNodes = selectedIds(
    selection.nodeIds === undefined ? [] : selection.nodeIds,
    nodes,
    'Chart node',
  );
  const requestedEdges = selectedIds(
    selection.edgeIds === undefined ? [] : selection.edgeIds,
    edges,
    'Chart connection',
  );
  const exposedModel = selectedIds(
    selection.scenarioIds === undefined ? [] : selection.scenarioIds,
    index(graph.simulation?.scenarios),
    'model scenario',
  );
  if (run.scenarioId !== undefined) exposedModel.add(run.scenarioId);
  const exposedPhysics = selectedIds(
    selection.physicsScenarioIds === undefined ? [] : selection.physicsScenarioIds,
    index(original.physicsScenarios),
    'physics scenario',
  );
  requireValue(
    requestedScenes.size || requestedSteps.size || exposed.size || run.start,
    'Choose at least one scene, Explain step or Explore control for Player.',
  );
  const explainSteps = (original.explainSteps ?? []).filter(({ id }) => requestedSteps.has(id));
  if (run.physicsScenarioId !== undefined) exposedPhysics.add(run.physicsScenarioId);
  const stepPhysics = explainPhysicsScenarioIds(explainSteps);
  const physicsScenarios = (original.physicsScenarios ?? []).filter(
    ({ id }) => exposedPhysics.has(id) || stepPhysics.has(id),
  );
  const exposedPhysicsScenarioIds = ids(physicsScenarios).filter((id) => exposedPhysics.has(id));
  if (!run.start) {
    const firstScene = original.scenes.find(({ id }) => requestedScenes.has(id));
    const firstExplain = explainSteps.find(({ score }) => score)?.score;
    if (firstScene) run.start = { sceneId: firstScene.id, frame: 0 };
    else if (firstExplain) run.start = { markerId: firstExplain.markerId };
  }

  const includedScenes = new Set<string>();
  const includedNodes = new Set<string>();
  const includedEdges = new Set<string>();
  const includedSprites = new Set<string>();
  const includedCast = new Set<string>();
  const fieldIds = studioEditableFieldIds(original);
  const textIds = studioPointTextIds(original);
  const validateField = playerFieldValidator(fieldIds, textIds, 'Player');
  let computedFieldTarget = false;
  let computedPointTarget = false;
  const pending: { kind: 'scene' | 'node' | 'cast'; id: string }[] = [];
  const addMember = (id: string) => {
    if (includedCast.has(id)) return;
    includedCast.add(id);
    pending.push({ kind: 'cast', id });
  };
  const addScriptMembers = collectScriptMembers(original, addMember);
  const add = (kind: 'scene' | 'node', id: string) => {
    const current = kind === 'scene' ? includedScenes : includedNodes;
    const available = kind === 'scene' ? scenes : nodes;
    requireValue(available.has(id), `Player references a missing ${kind} “${id}”.`);
    if (current.has(id)) return;
    current.add(id);
    pending.push({ kind, id });
  };
  const addMarker = (id: string) => {
    const marker = markers.get(id);
    requireValue(marker, `Player references a missing Score marker “${id}”.`);
    add('scene', marker.sceneId);
  };
  const addEdge = (id: string) => {
    const edge = edges.get(id);
    requireValue(edge, `Player references a missing Chart connection “${id}”.`);
    includedEdges.add(id);
    add('node', edge.sourceNodeId);
    add('node', edge.targetNodeId);
  };
  const addBehaviorDependencies = (
    bindings: readonly Pick<StudioBehaviorInstance, 'definitionId' | 'parameters'>[] = [],
  ) => {
    for (const { definitionId, parameters } of bindings) {
      const targets = behaviorTargets.get(definitionId);
      if (!targets) continue;
      for (const name of targets.markers) {
        const markerId = parameters[name];
        requireValue(typeof markerId === 'string', `Set the Score marker for “${name}”.`);
        addMarker(markerId);
      }
      addScriptMembers(targets.program);
      const fields = targets.fields(parameters, validateField);
      computedFieldTarget ||= fields.computed;
      computedPointTarget ||= fields.computed && !!fields.allTextPoints;
      const targetIds = fields.ids;
      for (const [name, role] of targets.roles) {
        const spriteId = parameters[name];
        requireValue(
          typeof spriteId === 'string' && sprites.has(spriteId),
          `Choose a sprite in this project for the ${role} “${name}”.`,
        );
        targetIds.add(spriteId);
      }
      // Keep every placement of a timed target so it keeps the authored Score eligibility.
      for (const spriteId of targetIds)
        for (const { channelId } of spansBySprite.get(spriteId) ?? [])
          add('scene', channelScene.get(channelId)!);
    }
  };
  const addSprite = (id: string) => {
    if (includedSprites.has(id)) return;
    const sprite = sprites.get(id)!;
    includedSprites.add(id);
    if (sprite.nodeId !== undefined) add('node', sprite.nodeId);
    addMember(sprite.castId);
    addBehaviorDependencies(behaviorsBySprite.get(id));
  };
  for (const id of requestedScenes) add('scene', id);
  addBehaviorDependencies(movieBehaviors);
  if (run.start) {
    if ('markerId' in run.start) addMarker(run.start.markerId);
    else add('scene', run.start.sceneId);
  }
  for (const step of explainSteps) {
    for (const id of step.nodeIds) add('node', id);
    for (const id of step.edgeIds) addEdge(id);
    if (step.score) addMarker(step.score.markerId);
  }
  for (const id of requestedNodes) add('node', id);
  for (const id of requestedEdges) addEdge(id);
  for (const node of graph.simulation?.nodes ?? []) add('node', node.id);
  for (const edge of graph.simulation?.edges ?? []) addEdge(edge.id);
  for (const { id } of original.sprites) if (!spansBySprite.has(id)) addSprite(id);
  for (const { kind, id } of pending) {
    if (kind === 'cast') {
      const { content } = cast.get(id)!;
      if (content.kind === 'button' && content.action) addMarker(content.action.markerId);
      addBehaviorDependencies(behaviorsByMember.get(id));
    } else if (kind === 'node') {
      const node = nodes.get(id)!;
      if (node.parentId) add('node', node.parentId);
      const binding = bindingByNode.get(id);
      if (binding) addMarker(binding.action.markerId);
    } else {
      for (const span of spansByScene.get(id) ?? []) {
        addSprite(span.spriteId);
        for (const key of span.castFrames ?? []) addMember(key.castId);
        addBehaviorDependencies(behaviorsBySpan.get(span.id));
      }
      for (const { castId } of clipsByScene.get(id) ?? []) addMember(castId);
      addBehaviorDependencies(behaviorsByScene.get(id));
      for (const { action } of cuesByScene.get(id) ?? [])
        if (action.markerId !== undefined) addMarker(action.markerId);
      for (const { from } of transitionsByScene.get(id) ?? []) if (from) add('scene', from.sceneId);
      for (const { nodeId } of bindingsByScene.get(id) ?? []) add('node', nodeId);
    }
  }
  // Never publish private scenes merely because a computed ID might select their fields.
  if (computedFieldTarget)
    for (const id of computedPointTarget ? textIds : fieldIds)
      for (const { channelId } of spansBySprite.get(id) ?? [])
        requireValue(
          includedScenes.has(channelScene.get(channelId)!),
          computedPointTarget
            ? 'A Behavior computes a text sprite target. Select every scene containing text sprites or use a direct sprite ID or text parameter.'
            : 'A Behavior computes an editable field target. Select every scene containing editable fields or use a direct field ID or text parameter.',
        );
  if (nodes.size && !includedNodes.size) {
    const cameraStep = explainSteps.find(({ view }) => view !== undefined);
    if (cameraStep)
      throw new StorageError(
        422,
        `“${cameraStep.title}” uses a saved Chart view. Choose Chart nodes or connections under Additional Chart content.`,
      );
  }
  const keptChannels = original.channels.filter(({ sceneId }) => includedScenes.has(sceneId));
  const spans = original.spans.filter(({ channelId }) =>
    includedScenes.has(channelScene.get(channelId)!),
  );
  const spanIds = new Set(ids(spans));
  const audioClips = original.audioClips?.filter(({ sceneId }) => includedScenes.has(sceneId));
  const propertyBindings = original.propertyBindings?.filter(({ spriteId }) =>
    includedSprites.has(spriteId),
  );
  const keptSprites = original.sprites.filter(({ id }) => includedSprites.has(id));
  const palettePoints = original.palettePoints?.filter(({ sceneId }) =>
    includedScenes.has(sceneId),
  );
  const passiveOriginals = new Set<string>();
  for (const { ink } of keptSprites) if (ink?.kind === 'mask') passiveOriginals.add(ink.castId);
  for (const id of includedCast) {
    const content = cast.get(id)?.content;
    if (content?.kind === 'filmLoop')
      for (const dependency of studioFilmLoopCastIds(content.source))
        passiveOriginals.add(dependency);
  }
  // Indexed bitmaps and GIF frames can use the base palette even with no Palette points.
  const mapped = needsMoviePalette(
    original.cast,
    (id) => includedCast.has(id) || passiveOriginals.has(id),
  );
  const palettes: Pick<StudioProjectV1, 'paletteCastId' | 'palettePoints'> =
    original.paletteCastId && (palettePoints?.length || mapped)
      ? { paletteCastId: original.paletteCastId, ...(palettePoints?.length && { palettePoints }) }
      : {};
  for (const id of paletteOriginals(palettes, mapped)) passiveOriginals.add(id);
  // The only explicit editing override can be in an unpublished scene.
  // Keep the remaining siblings scriptable without importing that scene.
  const remainingOverrides = new Set(
    keptSprites.filter((sprite) => sprite.editable !== undefined).map((sprite) => sprite.castId),
  );
  const inheritedFields = new Set(
    keptSprites.filter((sprite) => fieldIds.has(sprite.id)).map((sprite) => sprite.castId),
  );
  // A shared Film Loop caption must remain static. Keep its outer field
  // placements addressable by setting the read-only default on those sprites.
  const readOnlyPlacements = new Set<string>();
  const members = original.cast
    .filter(({ id }) => includedCast.has(id) || passiveOriginals.has(id))
    .map((member) => {
      const { id, content } = member;
      if (!palettes.paletteCastId && usesMoviePalette(content)) {
        if (content.kind === 'asset') {
          const { paletteIndices: _mapping, ...originalImage } = content;
          return { ...member, content: originalImage };
        }
        if (content.kind === 'animatedGif') {
          const frames = content.frames.map(({ paletteIndices: _mapping, ...frame }) => frame);
          return { ...member, content: { ...content, frames } };
        }
      }
      if (
        content.kind === 'text' &&
        content.editable === undefined &&
        inheritedFields.has(id) &&
        !remainingOverrides.has(id)
      ) {
        if (!passiveOriginals.has(id))
          return { ...member, content: { ...content, editable: false } };
        readOnlyPlacements.add(id);
      }
      return member;
    });
  const assetIds = new Set(members.flatMap(({ content }) => studioCastImageIds(content)));
  const mediaIds = new Set(members.flatMap(({ content }) => studioCastMediaIds(content)));
  const project: StudioProjectV1 = {
    schemaVersion: 1,
    assets: original.assets.filter(({ id }) => assetIds.has(id)),
    cast: members,
    sprites: keptSprites.map((sprite) =>
      readOnlyPlacements.has(sprite.castId) ? { ...sprite, editable: false } : sprite,
    ),
    scenes: original.scenes.filter(({ id }) => includedScenes.has(id)),
    channels: keptChannels,
    spans,
    explainSteps,
    ...(audioClips ? { audioClips } : {}),
    ...(propertyBindings?.length ? { propertyBindings } : {}),
    ...(original.mediaAssets
      ? { mediaAssets: original.mediaAssets.filter(({ id }) => mediaIds.has(id)) }
      : {}),
    ...(original.stageFrame ? { stageFrame: original.stageFrame } : {}),
    ...(original.disabledScoreEffects && { disabledScoreEffects: original.disabledScoreEffects }),
    ...(original.stageLayerOrder ? { stageLayerOrder: original.stageLayerOrder } : {}),
    ...(original.tracks
      ? { tracks: original.tracks.filter(({ spanId }) => spanIds.has(spanId)) }
      : {}),
    ...(original.markers
      ? { markers: original.markers.filter(({ sceneId }) => includedScenes.has(sceneId)) }
      : {}),
    ...(original.cues
      ? { cues: original.cues.filter(({ sceneId }) => includedScenes.has(sceneId)) }
      : {}),
    ...(original.tempoPoints
      ? { tempoPoints: original.tempoPoints.filter(({ sceneId }) => includedScenes.has(sceneId)) }
      : {}),
    ...palettes,
    ...(original.transitionPoints
      ? {
          transitionPoints: original.transitionPoints.filter(({ sceneId }) =>
            includedScenes.has(sceneId),
          ),
        }
      : {}),
    ...(original.chartBindings
      ? { chartBindings: original.chartBindings.filter(({ nodeId }) => includedNodes.has(nodeId)) }
      : {}),
    ...(original.exploreControls ? { exploreControls: original.exploreControls } : {}),
    ...(original.behaviorInstances
      ? {
          behaviorInstances: original.behaviorInstances.filter(
            ({ enabled, spriteId, spanId }) =>
              enabled &&
              includedSprites.has(spriteId) &&
              (spanId === undefined || spanIds.has(spanId)),
          ),
        }
      : {}),
    ...(original.frameBehaviors
      ? {
          frameBehaviors: original.frameBehaviors.filter(
            ({ enabled, sceneId }) => enabled && includedScenes.has(sceneId),
          ),
        }
      : {}),
    ...(movieBehaviors ? { movieBehaviors } : {}),
    ...(castBehaviors
      ? { castBehaviors: castBehaviors.filter(({ castId }) => includedCast.has(castId)) }
      : {}),
    ...(original.sceneBehaviors
      ? {
          sceneBehaviors: original.sceneBehaviors.filter(
            ({ enabled, sceneId }) => enabled && includedScenes.has(sceneId),
          ),
        }
      : {}),
    ...(original.physics ? { physics: original.physics, bodies: original.bodies ?? [] } : {}),
    ...(physicsScenarios.length ? { physicsScenarios } : {}),
  };
  const studioSources = checkStudioSources(project, index(library.definitions));
  if (project.behaviorInstances)
    project.behaviorInstances = project.behaviorInstances.map((binding) =>
      portableParameters(binding, studioSources.declaredParameters),
    );
  if (project.frameBehaviors)
    project.frameBehaviors = project.frameBehaviors.map((binding) =>
      portableParameters(binding, studioSources.declaredParameters),
    );
  if (project.movieBehaviors)
    project.movieBehaviors = project.movieBehaviors.map((binding) =>
      portableParameters(binding, studioSources.declaredParameters),
    );
  if (project.castBehaviors)
    project.castBehaviors = project.castBehaviors.map((binding) =>
      portableParameters(binding, studioSources.declaredParameters),
    );
  if (project.sceneBehaviors)
    project.sceneBehaviors = project.sceneBehaviors.map((binding) =>
      portableParameters(binding, studioSources.declaredParameters),
    );
  if (
    !studioSources.needsPhysics &&
    !project.sprites.some(({ bodyId }) => bodyId !== undefined) &&
    !project.propertyBindings?.some(({ source }) => source.kind === 'body') &&
    !physicsScenarios.length
  ) {
    delete project.physics;
    delete project.bodies;
  }
  const selectedScenarios = retainedScenarioIds(project, run, exposedModel);
  const nativeSources = modelSources(graph, project, run, selectedScenarios);
  const definitions = library.definitions
    .filter(({ id }) => studioSources.used.has(id) || nativeSources.definitions.has(id))
    .map((item) => pick(item, definitionKeys));
  const nativeParameters = nativeParameterNames(definitions, nativeSources.definitions);
  const bindings = library.bindings
    .filter(({ id }) => nativeSources.bindings.has(id))
    .map((binding) => portableParameters(pick(binding, bindingKeys), nativeParameters));
  const canonicalGraph: Graph = {
    format: 'visual-nerve',
    formatVersion: 1,
    diagram: {
      ...pick(graph.diagram, diagramKeys),
      favorite: false,
      tags: [],
      metadata: {},
      settings: {
        ...(graph.diagram.settings.presentation
          ? { presentation: { ...getPresentation(graph), nodeIds: [] } }
          : {}),
        ...(definitions.length ? { behaviors: { definitions, bindings } } : {}),
        studio: project,
      },
    },
    nodes: graph.nodes
      .filter(({ id }) => includedNodes.has(id))
      .map((node) => ({
        ...pick(node, nodeKeys),
        collapsed: false,
        ownerIds: [],
        tags: [],
        metadata: {},
      })),
    edges: graph.edges
      .filter(
        (edge) =>
          includedEdges.has(edge.id) ||
          (graph.simulation &&
            edge.edgeType === 'simulation-resource' &&
            includedNodes.has(edge.sourceNodeId) &&
            includedNodes.has(edge.targetNodeId)),
      )
      .map((edge) => ({ ...pick(edge, edgeKeys), metadata: {} })),
    owners: [],
    ...(graph.simulation
      ? {
          simulation: portableModel(
            graph.simulation,
            selectedScenarios,
            new Map(bindings.map(({ id, enabled }) => [id, enabled])),
          ),
        }
      : {}),
  };
  const retainedModelScenarioIds = ids(canonicalGraph.simulation?.scenarios);
  const exposedScenarioIds = retainedModelScenarioIds.filter((id) => exposedModel.has(id));
  const content = validateStudioPlayerContent(
    JSON.parse(
      JSON.stringify({
        format: 'visual-nerve-player-content',
        formatVersion: 1,
        graph: canonicalGraph,
        options: run,
        exposedControlIds: [...exposed],
        ...(retainedModelScenarioIds.length ? { exposedScenarioIds } : {}),
        ...(exposedPhysicsScenarioIds.length < physicsScenarios.length
          ? { exposedPhysicsScenarioIds }
          : {}),
      }),
    ),
  );
  return {
    content,
    dependencies: {
      sceneIds: ids(project.scenes),
      addedSceneIds: ids(project.scenes).filter((id) => !requestedScenes.has(id)),
      explainStepIds: ids(project.explainSteps),
      spriteIds: ids(project.sprites),
      castIds: ids(project.cast),
      assetIds: [...ids(project.assets), ...ids(project.mediaAssets ?? [])],
      bodyIds: ids(project.bodies),
      nodeIds: ids(canonicalGraph.nodes),
      edgeIds: ids(canonicalGraph.edges),
      behaviorDefinitionIds: ids(definitions),
      controlIds: ids(project.exploreControls),
      scenarioIds: retainedModelScenarioIds,
      ...(retainedModelScenarioIds.length ? { exposedScenarioIds } : {}),
      ...(physicsScenarios.length ? { physicsScenarioIds: ids(physicsScenarios) } : {}),
    },
  };
}

function emptyField(value: unknown): boolean {
  return record(value) && Object.keys(value).length === 0;
}

function validatePortableGraph(value: unknown): Graph {
  const raw = fields(value, graphKeys, 'Player graph');
  const diagram = fields(
    raw.diagram,
    [...diagramKeys, 'favorite', 'tags', 'metadata', 'settings'],
    'Player diagram',
  );
  // Previously exported v1 packages can include the editor view and timeline settings.
  const settings = fields(
    diagram.settings,
    ['studio', 'behaviors', 'presentation', 'spatialView', 'timelineScale'],
    'Player diagram settings',
  );
  const emptyList = (value: unknown) => Array.isArray(value) && value.length === 0;
  requireValue(
    emptyList(raw.owners) &&
      emptyList(diagram.tags) &&
      diagram.favorite === false &&
      emptyField(diagram.metadata),
    'Player projects cannot contain workspace owners or diagram metadata.',
  );
  requireValue(
    Array.isArray(raw.nodes) && Array.isArray(raw.edges),
    'Provide Player nodes and connections.',
  );
  for (const value of raw.nodes) {
    const node = fields(
      value,
      [
        ...nodeKeys,
        'collapsed',
        'ownerIds',
        'tags',
        'metadata',
        'status',
        'startDate',
        'endDate',
        'dueDate',
      ],
      'Player Chart node',
    );
    requireValue(
      emptyList(node.ownerIds) && emptyList(node.tags) && emptyField(node.metadata),
      'Player Chart nodes cannot contain owners, tags or metadata.',
    );
  }
  for (const value of raw.edges) {
    const edge = fields(value, [...edgeKeys, 'metadata'], 'Player Chart connection');
    requireValue(emptyField(edge.metadata), 'Player Chart connections cannot contain metadata.');
  }
  const graph = raw as unknown as Graph;
  validateGraph(graph);
  if (settings.behaviors !== undefined) {
    fields(settings.behaviors, ['definitions', 'bindings'], 'Player Behavior library');
    const library = getBehaviorLibrary(graph);
    for (const definition of library.definitions)
      fields(definition, definitionKeys, 'Player Behavior definition');
    for (const binding of library.bindings) fields(binding, bindingKeys, 'Player Behavior binding');
  }
  return graph;
}

function assertDeclaredParameters(
  bindings: readonly { definitionId: string; parameters: BehaviorBindings }[],
  declared: ReadonlyMap<string, ReadonlySet<string>>,
) {
  for (const { definitionId, parameters } of bindings) {
    const names = declared.get(definitionId);
    requireValue(
      Object.keys(parameters).every((key) => names?.has(key)),
      `Player contains unused parameters for Behavior “${definitionId}”.`,
    );
  }
}

/** Validate author-visible data without resolving execution authority or opening a workspace. */
export function validateStudioPlayerContent(value: unknown): StudioPlayerContent {
  try {
    validateLogicalJson(value, { bytes: 0, values: 0 });
  } catch {
    throw new StorageError(422, 'Player content must contain bounded JSON data.');
  }
  const input = fields(
    value,
    [
      'format',
      'formatVersion',
      'graph',
      'exposedControlIds',
      'exposedScenarioIds',
      'exposedPhysicsScenarioIds',
      'options',
    ],
    'Player content',
  );
  requireValue(
    input.format === 'visual-nerve-player-content' && input.formatVersion === 1,
    'Unsupported Player content version.',
  );
  const graph = validatePortableGraph(input.graph);
  const project = checkedProject(graph);
  requireValue(!hasDisabledScoreContent(project), 'Player contains disabled Score effects.');
  const options = readOptions(input.options, project, graph.simulation);
  const controls = project.exploreControls ?? [];
  const exposed = selectedIds(input.exposedControlIds, index(controls), 'Explore control');
  // Original archives publish every retained model scenario and have no explicit exposure list.
  const exposedModel =
    input.exposedScenarioIds === undefined
      ? undefined
      : selectedIds(
          input.exposedScenarioIds,
          index(graph.simulation?.scenarios),
          'viewer model scenario',
        );
  requireValue(
    exposedModel === undefined ||
      options.scenarioId === undefined ||
      exposedModel.has(options.scenarioId),
    'Expose the starting model scenario to the Player audience.',
  );
  const retainedPhysics = index(project.physicsScenarios);
  const exposedPhysics =
    input.exposedPhysicsScenarioIds === undefined
      ? new Set(retainedPhysics.keys())
      : selectedIds(input.exposedPhysicsScenarioIds, retainedPhysics, 'viewer physics scenario');
  const stepPhysics = explainPhysicsScenarioIds(project.explainSteps);
  requireValue(
    options.physicsScenarioId === undefined || exposedPhysics.has(options.physicsScenarioId),
    'Expose the starting physics scenario to the Player audience.',
  );
  requireValue(
    [...retainedPhysics.keys()].every((id) => exposedPhysics.has(id) || stepPhysics.has(id)),
    'Player includes an unused physics scenario.',
  );
  requireValue(
    project.scenes.length || project.explainSteps?.length || exposed.size,
    'Player content has no published scene or control.',
  );
  for (const step of project.explainSteps ?? []) {
    const missing = getStudioExplainStepMissingReferences(graph, step);
    requireValue(
      !missing.nodeIds.length && !missing.edgeIds.length,
      `Explain step “${step.title}” references missing Chart objects.`,
    );
  }
  for (const control of controls) {
    const issue = getStudioExploreTargetIssue(graph, control);
    requireValue(!issue, issue ?? 'Invalid Player Explore target.');
  }
  for (const { id, source } of project.propertyBindings ?? []) {
    requireValue(
      hasStudioPropertyBindingSource(source, graph.simulation, project.bodies),
      `Property binding “${id}” references a missing Work node or physics body.`,
    );
  }
  const library = getBehaviorLibrary(graph);
  const studio = checkStudioSources(project, index(library.definitions));
  assertDeclaredParameters(studioBehaviorInstances(project), studio.declaredParameters);
  const publishedScenarios = retainedScenarioIds(project, options, exposedModel);
  const native = modelSources(graph, project, options, publishedScenarios);
  const nativeParameters = nativeParameterNames(library.definitions, native.definitions);
  assertDeclaredParameters(library.bindings, nativeParameters);
  for (const definition of library.definitions)
    requireValue(
      studio.used.has(definition.id) || native.definitions.has(definition.id),
      `Player includes an unused Behavior “${definition.name}”.`,
    );
  for (const binding of library.bindings)
    requireValue(
      native.bindings.has(binding.id),
      `Player includes an unused native Behavior attachment “${binding.id}”.`,
    );
  if (graph.simulation)
    requireValue(
      JSON.stringify(graph.simulation) ===
        JSON.stringify(
          portableModel(
            graph.simulation,
            publishedScenarios,
            new Map(library.bindings.map(({ id, enabled }) => [id, enabled])),
          ),
        ),
      'Player simulation contains unpublished scenarios or metadata.',
    );
  const usedAssets = new Set(project.cast.flatMap(({ content }) => studioCastImageIds(content)));
  const usedMedia = new Set(project.cast.flatMap(({ content }) => studioCastMediaIds(content)));
  requireValue(
    project.cast.every(({ id }) => studio.usedMembers.has(id)) &&
      project.assets.every(({ id }) => usedAssets.has(id)) &&
      (project.mediaAssets?.every(({ id }) => usedMedia.has(id)) ?? true),
    'Player content contains unused Cast members or media.',
  );
  return {
    format: 'visual-nerve-player-content',
    formatVersion: 1,
    graph,
    exposedControlIds: [...exposed],
    ...(exposedModel ? { exposedScenarioIds: [...exposedModel] } : {}),
    ...(exposedPhysics.size < retainedPhysics.size
      ? { exposedPhysicsScenarioIds: [...exposedPhysics] }
      : {}),
    options,
  };
}

/** Build a detached capture. The receiving Player decides whether to execute its inspected source. */
export function createStudioPlayerCapture(
  content: StudioPlayerContent,
  runId: string,
  overrides: {
    scenarioId?: string;
    physicsScenarioId?: string;
    start?: StudioPlayerRunOptions['start'];
  } = {},
): StudioRunCapture {
  const { graph, options } = content;
  const project = getStudioProject(graph);
  requireValue(
    project && hasPlayableStudioContent(project),
    'Player has no Score or Explore run to start.',
  );
  const model = graph.simulation ?? createEmptySimulationModel();
  const scenarioId = Object.hasOwn(overrides, 'scenarioId')
    ? overrides.scenarioId
    : options.scenarioId;
  requireValue(
    scenarioId === undefined || model.scenarios.some(({ id }) => id === scenarioId),
    'Choose a scenario published in this Player package.',
  );
  const physicsScenario = resolveStudioPhysicsScenario(
    project.physicsScenarios,
    Object.hasOwn(overrides, 'physicsScenarioId')
      ? overrides.physicsScenarioId
      : options.physicsScenarioId,
  );
  const start = readStart(
    Object.hasOwn(overrides, 'start') ? overrides.start : options.start,
    project,
  );
  const native = options.useModelBehaviors
    ? captureSimulationBehaviors(graph, undefined, scenarioId)
    : undefined;
  const behaviors = native
    ? initializeSimulationBehaviorSnapshot(native, resolveScenario(model, scenarioId))
    : undefined;
  requirePlayerReserveBehaviors(options, model, scenarioId, behaviors);
  const behaviorSources = captureStudioBehaviorSources(
    project,
    getBehaviorLibrary(graph).definitions,
  );
  return structuredClone({
    project,
    model,
    movieName: graph.diagram.name,
    options: {
      runId,
      seed: options.seed,
      durationSeconds: options.durationSeconds,
      ...(scenarioId === undefined ? {} : { scenarioId }),
      ...(behaviors ? { behaviors } : {}),
    },
    ...(physicsScenario
      ? { physicsScenarioId: physicsScenario.id, initialBodyIds: physicsScenario.initialBodyIds }
      : {}),
    ...(start === undefined ? {} : { start }),
    ...(options.queueSignals === undefined ? {} : { queueSignals: options.queueSignals }),
    ...(behaviorSources.length ? { behaviorSources } : {}),
  });
}
