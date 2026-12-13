import {
  getBehaviorLibrary,
  removeBehaviorDefinition,
  setBehaviorLibrary,
  validateBehaviorLibrary,
  type BehaviorDefinition,
  type BehaviorParameters,
} from '../behaviors/document';
import {
  compileStudioBehavior,
  validateBehaviorBindings,
  type BehaviorStudioScope,
} from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION } from '../behaviors/language-contract';
import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { studioEventComparisonRemovalMessage } from './behavior-event-usage';
import {
  getStudioProject,
  StudioDocumentError,
  type StudioBehaviorInstance,
  type StudioFrameBehaviorInstance,
  type StudioProjectV1,
} from './document';
import type { StudioScorePosition } from './score-runtime';

export type StudioBehaviorBinding = Omit<StudioBehaviorInstance, 'spriteId' | 'spanId'>;
type SpriteTarget = { spriteId: string } | { spanId: string };
export type StudioBehaviorTarget = SpriteTarget | StudioScorePosition;
export interface StudioBehaviorAttachment {
  definition: BehaviorDefinition;
  target: StudioBehaviorTarget;
  bindingId: string;
}
export type StudioBehaviorBindingEdit =
  | {
      kind: 'attach';
      definition: BehaviorDefinition;
      binding: StudioBehaviorBinding;
      createDefinition?: boolean;
    }
  | ({
      original: StudioBehaviorBinding;
      definition?: BehaviorDefinition;
    } & (
      | { kind: 'enabled'; enabled: boolean }
      | { kind: 'parameter'; name: string; value: BehaviorParameters[string] | undefined }
      | { kind: 'remove' }
    ));

function boundToSpriteTarget(instance: StudioBehaviorInstance, target: SpriteTarget): boolean {
  return 'spanId' in target
    ? instance.spanId === target.spanId
    : instance.spriteId === target.spriteId && instance.spanId === undefined;
}

function boundToTarget(
  instance: StudioBehaviorInstance | StudioFrameBehaviorInstance,
  target: StudioBehaviorTarget,
): boolean {
  return 'sceneId' in target
    ? 'sceneId' in instance &&
        instance.sceneId === target.sceneId &&
        instance.frame === target.frame
    : 'spriteId' in instance && boundToSpriteTarget(instance, target);
}

function bindingById(project: StudioProjectV1, bindingId: string) {
  return (
    project.behaviorInstances?.find(({ id }) => id === bindingId) ??
    project.frameBehaviors?.find(({ id }) => id === bindingId)
  );
}

function projectForBehaviors(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

function checkProgram(
  definition: BehaviorDefinition,
  scope: BehaviorStudioScope,
  binding?: StudioBehaviorBinding,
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

function withoutDefinitionAttachments(project: StudioProjectV1, definitionId: string) {
  return {
    ...project,
    ...(project.behaviorInstances && {
      behaviorInstances: project.behaviorInstances.filter(
        (item) => item.definitionId !== definitionId,
      ),
    }),
    ...(project.frameBehaviors && {
      frameBehaviors: project.frameBehaviors.filter((item) => item.definitionId !== definitionId),
    }),
  };
}

export function reviewStudioBehaviorRemoval(graph: Graph, definitionId: string) {
  const library = getBehaviorLibrary(graph);
  const definition = library.definitions.find(({ id }) => id === definitionId);
  if (definition?.version !== BEHAVIOR_STUDIO_VERSION) return;
  const project = getStudioProject(graph);
  return {
    definition,
    unsupportedProject: graph.diagram.settings.studio !== undefined && !project,
    diagramBindings: library.bindings.filter((item) => item.definitionId === definitionId),
    spriteBindings:
      project?.behaviorInstances?.filter((item) => item.definitionId === definitionId) ?? [],
    frameBindings:
      project?.frameBehaviors?.filter((item) => item.definitionId === definitionId) ?? [],
  };
}

export type StudioBehaviorRemovalReview = NonNullable<
  ReturnType<typeof reviewStudioBehaviorRemoval>
>;

export function studioBehaviorDefinitionRemovalBlocker(
  graph: Graph,
  project: StudioProjectV1 | undefined,
  definitionId: string,
) {
  if (project)
    return studioEventComparisonRemovalMessage(
      graph,
      project,
      withoutDefinitionAttachments(project, definitionId),
    );
  if (graph.diagram.settings.studio !== undefined) return 'Open a supported Studio project first.';
}

export function removeStudioBehaviorDefinition(graph: Graph, definitionId: string): Graph {
  const { definitions } = getBehaviorLibrary(graph);
  const index = definitions.findIndex(({ id }) => id === definitionId);
  if (index < 0) return graph;
  if (definitions[index].version !== BEHAVIOR_STUDIO_VERSION)
    throw new StorageError(422, 'Choose a Studio Behavior definition.');
  if (graph.diagram.settings.studio === undefined)
    return removeBehaviorDefinition(graph, definitionId);

  const project = projectForBehaviors(graph);
  const next = withoutDefinitionAttachments(project, definitionId);
  const blocker = studioEventComparisonRemovalMessage(graph, project, next);
  if (blocker)
    throw new StudioDocumentError(
      422,
      'STUDIO_BEHAVIOR_DEFINITION_IN_USE',
      `diagram.settings.behaviors.definitions.${index}`,
      blocker,
    );
  return withStudioProject(removeBehaviorDefinition(graph, definitionId), next);
}

function upsert<T extends StudioBehaviorBinding>(items: readonly T[], item: T): T[] {
  return items.some(({ id }) => id === item.id)
    ? items.map((current) => (current.id === item.id ? item : current))
    : [...items, item];
}

export function setStudioBehaviorBinding(
  graph: Graph,
  target: StudioBehaviorTarget,
  binding: StudioBehaviorBinding,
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

export function applyReviewedStudioBehaviorBinding(
  graph: Graph,
  target: StudioBehaviorTarget,
  edit: StudioBehaviorBindingEdit,
): Graph {
  const project = projectForBehaviors(graph);
  const original = edit.kind === 'attach' ? edit.binding : edit.original;
  const existing = bindingById(project, original.id);
  if (!existing && edit.kind === 'remove') return graph;
  const changedBinding = () =>
    new StorageError(409, 'The saved attachment changed. Discard this edit and review it again.');
  if (
    existing &&
    (!boundToTarget(existing, target) || existing.definitionId !== original.definitionId)
  )
    throw changedBinding();
  const { definitions } = getBehaviorLibrary(graph);
  const definition = definitions.find(({ id }) => id === original.definitionId);
  const create = edit.kind === 'attach' && edit.createDefinition && !definition;
  if (!create && stableJson(definition) !== stableJson(edit.definition))
    throw new StorageError(409, 'The saved source changed. Discard this edit and review it again.');
  const sameConfiguration = (current: StudioBehaviorBinding) =>
    current.enabled === original.enabled &&
    stableJson(current.parameters) === stableJson(original.parameters);
  if (edit.kind === 'attach') {
    if (existing) {
      if (sameConfiguration(existing)) return graph;
      throw changedBinding();
    }
    const scoped = 'sceneId' in target ? project.frameBehaviors : project.behaviorInstances;
    if (
      scoped?.some(
        (item) => item.definitionId === original.definitionId && boundToTarget(item, target),
      )
    )
      throw changedBinding();
    if (
      create &&
      definitions.some(
        ({ source, version }) =>
          source === edit.definition.source && version === edit.definition.version,
      )
    )
      throw new StorageError(
        409,
        'This preset source was saved elsewhere. Discard this edit and choose it again.',
      );
    const base = create
      ? saveStudioBehaviorDefinition(
          graph,
          'sceneId' in target ? 'frame' : 'sprite',
          edit.definition,
        )
      : graph;
    return setStudioBehaviorBinding(base, target, edit.binding);
  }
  if (!existing) throw changedBinding();
  if (edit.kind === 'remove') {
    if (!sameConfiguration(existing)) throw changedBinding();
    return removeStudioBehaviorBinding(graph, target, original.id);
  }
  if (edit.kind === 'enabled') {
    if (existing.enabled === edit.enabled) return graph;
    if (existing.enabled !== original.enabled) throw changedBinding();
    return setStudioBehaviorBinding(graph, target, { ...existing, enabled: edit.enabled });
  }
  const current = Object.hasOwn(existing.parameters, edit.name)
    ? existing.parameters[edit.name]
    : undefined;
  const previous = Object.hasOwn(original.parameters, edit.name)
    ? original.parameters[edit.name]
    : undefined;
  if (current === edit.value) return graph;
  if (current !== previous) throw changedBinding();
  const parameters =
    edit.value === undefined
      ? { ...existing.parameters }
      : { ...existing.parameters, [edit.name]: edit.value };
  if (edit.value === undefined) delete parameters[edit.name];
  return setStudioBehaviorBinding(graph, target, {
    ...existing,
    parameters,
  });
}

export function attachStudioBehavior(
  graph: Graph,
  target: StudioBehaviorTarget,
  definitionId: string,
  bindingId: string = crypto.randomUUID(),
) {
  const project = projectForBehaviors(graph);
  const existing = bindingById(project, bindingId);
  if (existing) {
    if (
      boundToTarget(existing, target) &&
      existing.definitionId === definitionId &&
      !existing.enabled &&
      !Object.keys(existing.parameters).length
    )
      return { graph, bindingId };
    throw new StorageError(409, 'This Behavior attachment changed. Choose the saved target again.');
  }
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
  const isSprite = 'spriteId' in target || 'spanId' in target;
  const collection = isSprite ? 'behaviorInstances' : 'frameBehaviors';
  const current = project[collection] ?? [];
  const index = current.findIndex((item) => item.id === id && boundToTarget(item, target));
  if (index < 0) return graph;
  const next = { ...project, [collection]: current.filter((_, position) => position !== index) };
  const blocker = studioEventComparisonRemovalMessage(graph, project, next);
  if (blocker)
    throw new StudioDocumentError(
      422,
      'STUDIO_BEHAVIOR_BINDING_IN_USE',
      `diagram.settings.studio.${collection}.${index}`,
      blocker,
    );
  return withStudioProject(graph, next);
}
