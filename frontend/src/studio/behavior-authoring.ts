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
import { BEHAVIOR_STUDIO_VERSION, studioBehaviorScopes } from '../behaviors/language-contract';
import {
  studioScriptClosure,
  studioScriptKind,
  studioScriptReferences,
  type StudioScriptKind,
} from '../behaviors/studio-scripts';
import { stableJson } from '../history/codec';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import { studioEventComparisonRemovalMessage } from './behavior-event-usage';
import {
  getStudioProject,
  StudioDocumentError,
  type StudioBehaviorInstance,
  type StudioCastBehaviorInstance,
  type StudioFrameBehaviorInstance,
  type StudioMovieBehaviorInstance,
  type StudioSceneBehaviorInstance,
  type StudioProjectV1,
} from './document';
import type { StudioScorePosition } from './score-runtime';

export type StudioBehaviorBinding = Omit<StudioBehaviorInstance, 'spriteId' | 'spanId'>;
export type StudioScriptScope = BehaviorStudioScope | StudioScriptKind;
type SpriteTarget = { spriteId: string } | { spanId: string };
export type StudioBehaviorTarget =
  | SpriteTarget
  | { castId: string }
  | StudioScorePosition
  | { sceneId: string }
  | { movie: true };

type SavedBinding =
  | StudioBehaviorInstance
  | StudioCastBehaviorInstance
  | StudioFrameBehaviorInstance
  | StudioSceneBehaviorInstance
  | StudioMovieBehaviorInstance;

const bindingCollections = {
  sprite: 'behaviorInstances',
  cast: 'castBehaviors',
  frame: 'frameBehaviors',
  scene: 'sceneBehaviors',
  movie: 'movieBehaviors',
} as const satisfies Record<BehaviorStudioScope, keyof StudioProjectV1>;

export function studioBehaviorTargetScope(target: StudioBehaviorTarget): BehaviorStudioScope {
  if ('castId' in target) return 'cast';
  if ('movie' in target) return 'movie';
  if ('frame' in target) return 'frame';
  if ('sceneId' in target) return 'scene';
  return 'sprite';
}

export function studioBehaviorBindingsForTarget(
  project: StudioProjectV1,
  target: StudioBehaviorTarget,
): StudioBehaviorBinding[] {
  const collection = bindingCollections[studioBehaviorTargetScope(target)];
  return project[collection]?.filter((binding) => boundToTarget(binding, target)) ?? [];
}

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

function boundToTarget(instance: SavedBinding, target: StudioBehaviorTarget): boolean {
  if ('castId' in target) return 'castId' in instance && target.castId === instance.castId;
  if ('movie' in target)
    return !('spriteId' in instance || 'sceneId' in instance || 'castId' in instance);
  if ('sceneId' in target) {
    if (!('sceneId' in instance) || target.sceneId !== instance.sceneId) return false;
    return 'frame' in target
      ? 'frame' in instance && target.frame === instance.frame
      : !('frame' in instance);
  }
  return 'spriteId' in instance && boundToSpriteTarget(instance, target);
}

function bindingById(project: StudioProjectV1, bindingId: string) {
  for (const collection of Object.values(bindingCollections)) {
    const binding = project[collection]?.find(({ id }) => id === bindingId);
    if (binding) return binding;
  }
}

function projectForBehaviors(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

function checkProgram(
  definition: BehaviorDefinition,
  scope: StudioScriptScope | undefined,
  definitions: readonly BehaviorDefinition[],
  binding?: StudioBehaviorBinding,
) {
  if (binding && studioScriptKind(definition.source))
    throw new StorageError(
      422,
      'Reference modules and parent scripts from a Behavior instead of attaching them directly.',
    );
  const compiled = compileStudioBehavior(definition.source, definition.version, scope, definitions);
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
  scope: StudioScriptScope,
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
  const updated = {
    ...library,
    definitions: previous
      ? library.definitions.map((item) => (item === previous ? next : item))
      : [...library.definitions, next],
  };
  validateBehaviorLibrary(updated);
  checkProgram(next, scope, updated.definitions);
  for (const attachmentScope of studioBehaviorScopes)
    for (const binding of project[bindingCollections[attachmentScope]] ?? [])
      if (binding.definitionId === next.id)
        checkProgram(next, attachmentScope, updated.definitions, binding);
  if (previous && JSON.stringify(previous) === JSON.stringify(next)) return graph;
  if (previous && studioScriptKind(previous.source) && previous.source !== next.source) {
    // Keep every working caller valid, including scripts using a module through another helper.
    for (const caller of library.definitions) {
      if (caller.id === next.id || caller.version !== BEHAVIOR_STUDIO_VERSION) continue;
      if (!studioScriptClosure(library.definitions, [caller.id]).has(next.id)) continue;
      if (compileStudioBehavior(caller.source, caller.version, undefined, library.definitions).ok)
        checkProgram(caller, undefined, updated.definitions);
    }
  }
  return withStudioProject(setBehaviorLibrary(graph, updated), project);
}

function withoutDefinitionAttachments(project: StudioProjectV1, definitionId: string) {
  let next = project;
  for (const collection of Object.values(bindingCollections)) {
    const bindings = project[collection];
    if (bindings?.some((item) => item.definitionId === definitionId))
      next = {
        ...next,
        [collection]: bindings.filter((item) => item.definitionId !== definitionId),
      };
  }
  return next;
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
    castBindings:
      project?.castBehaviors?.filter((item) => item.definitionId === definitionId) ?? [],
    spriteBindings:
      project?.behaviorInstances?.filter((item) => item.definitionId === definitionId) ?? [],
    frameBindings:
      project?.frameBehaviors?.filter((item) => item.definitionId === definitionId) ?? [],
    sceneBindings:
      project?.sceneBehaviors?.filter((item) => item.definitionId === definitionId) ?? [],
    movieBindings:
      project?.movieBehaviors?.filter((item) => item.definitionId === definitionId) ?? [],
  };
}

export type StudioBehaviorRemovalReview = NonNullable<
  ReturnType<typeof reviewStudioBehaviorRemoval>
>;

function scriptReferenceBlocker(graph: Graph, definitionId: string) {
  for (const definition of getBehaviorLibrary(graph).definitions) {
    if (definition.id === definitionId || definition.version !== BEHAVIOR_STUDIO_VERSION) continue;
    for (const source of [definition.source, definition.draftSource]) {
      if (!source || !studioScriptReferences(source).some(({ id }) => id === definitionId))
        continue;
      const location = source === definition.source ? 'script' : 'saved draft';
      return `Remove the reference from the ${location} “${definition.name}” before deleting this script.`;
    }
  }
}

export function studioBehaviorDefinitionRemovalBlocker(
  graph: Graph,
  project: StudioProjectV1 | undefined,
  definitionId: string,
) {
  const referenceBlocker = scriptReferenceBlocker(graph, definitionId);
  if (referenceBlocker) return referenceBlocker;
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
  const referenceBlocker = scriptReferenceBlocker(graph, definitionId);
  if (referenceBlocker)
    throw new StudioDocumentError(
      422,
      'STUDIO_BEHAVIOR_DEFINITION_IN_USE',
      `diagram.settings.behaviors.definitions.${index}`,
      referenceBlocker,
    );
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

function spriteCoordinates(project: StudioProjectV1, target: SpriteTarget) {
  if ('spriteId' in target) return { spriteId: target.spriteId };
  const span = project.spans.find(({ id }) => id === target.spanId);
  if (!span) throw new StorageError(422, 'Choose a saved Score span.');
  return { spriteId: span.spriteId, spanId: span.id };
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
  checkProgram(
    definition,
    studioBehaviorTargetScope(target),
    getBehaviorLibrary(graph).definitions,
    binding,
  );
  function checkTarget() {
    const existing = bindingById(project, id);
    if (existing && !boundToTarget(existing, target))
      throw new StorageError(409, 'This Behavior instance is already bound to another target.');
  }
  if ('spriteId' in target || 'spanId' in target) {
    const coordinates = spriteCoordinates(project, target);
    checkTarget();
    return withStudioProject(graph, {
      ...project,
      behaviorInstances: upsert(project.behaviorInstances ?? [], {
        ...configuration,
        ...coordinates,
      }),
    });
  }
  checkTarget();
  if ('castId' in target)
    return withStudioProject(graph, {
      ...project,
      castBehaviors: upsert(project.castBehaviors ?? [], {
        ...configuration,
        castId: target.castId,
      }),
    });
  if ('movie' in target)
    return withStudioProject(graph, {
      ...project,
      movieBehaviors: upsert(project.movieBehaviors ?? [], configuration),
    });
  if (!('frame' in target))
    return withStudioProject(graph, {
      ...project,
      sceneBehaviors: upsert(project.sceneBehaviors ?? [], {
        ...configuration,
        sceneId: target.sceneId,
      }),
    });
  return withStudioProject(graph, {
    ...project,
    frameBehaviors: upsert(project.frameBehaviors ?? [], {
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
    if (
      studioBehaviorBindingsForTarget(project, target).some(
        (item) => item.definitionId === original.definitionId,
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
      ? saveStudioBehaviorDefinition(graph, studioBehaviorTargetScope(target), edit.definition)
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
  const collection = bindingCollections[studioBehaviorTargetScope(target)];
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
