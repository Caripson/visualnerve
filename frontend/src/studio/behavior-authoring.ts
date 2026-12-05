import {
  getBehaviorLibrary,
  removeBehaviorDefinition,
  setBehaviorLibrary,
  validateBehaviorLibrary,
  type BehaviorDefinition,
} from '../behaviors/document';
import {
  compileStudioBehavior,
  validateBehaviorBindings,
  type BehaviorStudioScope,
} from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { getStudioProject, type StudioBehaviorInstance } from './document';
import type { StudioScorePosition } from './score-runtime';

type BindingInput = Omit<StudioBehaviorInstance, 'spriteId' | 'spanId'>;
type SpriteTarget = { spriteId: string } | { spanId: string };
export type StudioBehaviorTarget = SpriteTarget | StudioScorePosition;

function boundToSpriteTarget(instance: StudioBehaviorInstance, target: SpriteTarget): boolean {
  return 'spanId' in target
    ? instance.spanId === target.spanId
    : instance.spriteId === target.spriteId && instance.spanId === undefined;
}

function projectForBehaviors(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

function checkProgram(
  definition: BehaviorDefinition,
  scope: BehaviorStudioScope,
  binding?: BindingInput,
) {
  const compiled = compileStudioBehavior(definition.source, definition.version, scope);
  const result =
    compiled.ok && binding?.enabled
      ? validateBehaviorBindings(compiled.program, binding.parameters)
      : compiled;
  if (!result.ok)
    throw new StorageError(
      422,
      `${definition.name} (${result.error.line}:${result.error.column}): ${result.error.message}`,
    );
}

export function saveStudioBehaviorDefinition(
  graph: Graph,
  scope: BehaviorStudioScope,
  definition: BehaviorDefinition,
): Graph {
  const project = projectForBehaviors(graph);
  const library = getBehaviorLibrary(graph);
  const previous = library.definitions.find(({ id }) => id === definition.id);
  if (
    definition.version !== BEHAVIOR_STUDIO_VERSION ||
    (previous && previous.version !== definition.version)
  )
    throw new StorageError(422, 'Choose a Studio Behavior definition.');
  const next = { ...definition, name: definition.name.trim() };
  checkProgram(next, scope);
  for (const [kind, bindings] of [
    ['sprite', project.behaviorInstances],
    ['frame', project.frameBehaviors],
  ] as const)
    for (const binding of bindings ?? [])
      if (binding.definitionId === next.id) checkProgram(next, kind, binding);
  if (previous && JSON.stringify(previous) === JSON.stringify(next)) return graph;
  const updated = {
    ...library,
    definitions: previous
      ? library.definitions.map((item) => (item === previous ? next : item))
      : [...library.definitions, next],
  };
  validateBehaviorLibrary(updated);
  return withStudioProject(setBehaviorLibrary(graph, updated), project);
}

export function removeStudioBehaviorDefinition(graph: Graph, definitionId: string): Graph {
  const definition = getBehaviorLibrary(graph).definitions.find(({ id }) => id === definitionId);
  if (!definition) return graph;
  if (definition.version !== BEHAVIOR_STUDIO_VERSION)
    throw new StorageError(422, 'Choose a Studio Behavior definition.');
  if (graph.diagram.settings.studio === undefined)
    return removeBehaviorDefinition(graph, definitionId);

  const project = projectForBehaviors(graph);
  return withStudioProject(removeBehaviorDefinition(graph, definitionId), {
    ...project,
    ...(project.behaviorInstances && {
      behaviorInstances: project.behaviorInstances.filter(
        (item) => item.definitionId !== definitionId,
      ),
    }),
    ...(project.frameBehaviors && {
      frameBehaviors: project.frameBehaviors.filter((item) => item.definitionId !== definitionId),
    }),
  });
}

function upsert<T extends BindingInput>(items: readonly T[], item: T): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [...items, item];
}

export function setStudioBehaviorBinding(
  graph: Graph,
  target: StudioBehaviorTarget,
  binding: BindingInput,
) {
  const project = projectForBehaviors(graph);
  const definition = getBehaviorLibrary(graph).definitions.find(
    ({ id, version }) => id === binding.definitionId && version === BEHAVIOR_STUDIO_VERSION,
  );
  if (!definition) throw new StorageError(422, 'Save or select a Studio Behavior definition.');
  const { id, definitionId, enabled, parameters } = binding;
  const configuration = { id, definitionId, enabled, parameters };
  if ('spriteId' in target || 'spanId' in target) {
    checkProgram(definition, 'sprite', binding);
    let coordinates: Pick<StudioBehaviorInstance, 'spriteId' | 'spanId'>;
    if ('spanId' in target) {
      const span = project.spans.find(({ id }) => id === target.spanId);
      if (!span) throw new StorageError(422, 'Choose a saved Score span.');
      coordinates = { spriteId: span.spriteId, spanId: span.id };
    } else {
      coordinates = { spriteId: target.spriteId };
    }
    const items = project.behaviorInstances ?? [];
    if (
      items.some((item) => item.id === binding.id && !boundToSpriteTarget(item, target)) ||
      project.frameBehaviors?.some(({ id }) => id === binding.id)
    )
      throw new StorageError(409, 'This Behavior instance is already bound to another target.');
    return withStudioProject(graph, {
      ...project,
      behaviorInstances: upsert(items, { ...configuration, ...coordinates }),
    });
  }
  checkProgram(definition, 'frame', binding);
  const items = project.frameBehaviors ?? [];
  if (
    project.behaviorInstances?.some(({ id }) => id === binding.id) ||
    items.some(
      ({ id, sceneId, frame }) =>
        id === binding.id && (sceneId !== target.sceneId || frame !== target.frame),
    )
  )
    throw new StorageError(409, 'This Behavior instance is already bound to another target.');
  return withStudioProject(graph, {
    ...project,
    frameBehaviors: upsert(items, {
      ...configuration,
      sceneId: target.sceneId,
      frame: target.frame,
    }),
  });
}

export function attachStudioBehavior(
  graph: Graph,
  target: StudioBehaviorTarget,
  definitionId: string,
) {
  const bindingId = crypto.randomUUID();
  return {
    graph: setStudioBehaviorBinding(graph, target, {
      id: bindingId,
      definitionId,
      enabled: false,
      parameters: {},
    }),
    bindingId,
  };
}

export function removeStudioBehaviorBinding(
  graph: Graph,
  target: StudioBehaviorTarget,
  id: string,
): Graph {
  const project = projectForBehaviors(graph);
  if ('spriteId' in target || 'spanId' in target) {
    const current = project.behaviorInstances;
    const remaining = current?.filter(
      (item) => item.id !== id || !boundToSpriteTarget(item, target),
    );
    return remaining?.length === current?.length
      ? graph
      : withStudioProject(graph, { ...project, behaviorInstances: remaining });
  }
  const current = project.frameBehaviors;
  const remaining = current?.filter(
    (item) => item.id !== id || item.sceneId !== target.sceneId || item.frame !== target.frame,
  );
  return remaining?.length === current?.length
    ? graph
    : withStudioProject(graph, { ...project, frameBehaviors: remaining });
}
