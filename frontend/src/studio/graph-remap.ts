import {
  behaviorReferenceParameters,
  getBehaviorLibrary,
  remapBehaviorParameters,
  setBehaviorLibrary,
} from '../behaviors/document';
import type { Graph } from '../model/types';
import {
  mapStudioBehaviorReference,
  remapStudioBehaviorDefinitionReferences,
  StudioBehaviorReferenceRemapError,
  studioBehaviorReferenceParameters,
} from './behavior-reference-remap';
import { studioScopedPrograms } from './behavior-references';
import {
  createStudioIdMap,
  readStudioRemapSource,
  StudioDocumentError,
  studioCollections,
  studioIdentityCollections,
  validateStudioProject,
  type StudioIdMap,
  type StudioProjectV1,
} from './document';

type ReferenceMaps = Parameters<typeof remapStudioBehaviorDefinitionReferences>[1];

function remapStudioBehaviors(
  graph: Graph,
  studio: StudioProjectV1,
  nodeIds: ReadonlyMap<string, string>,
  referenceMaps: ReferenceMaps,
): Graph {
  const library = getBehaviorLibrary(graph);
  if (!library.definitions.length) return graph;
  const definitions = new Map(library.definitions.map((definition) => [definition.id, definition]));
  for (const [scope, instances] of [
    ['sprite', studio.behaviorInstances],
    ['frame', studio.frameBehaviors],
  ] as const) {
    if (!instances?.length) continue;
    const programs = studioScopedPrograms(instances, library.definitions, scope);
    const targetParameters = new Map(
      [...programs].map(([id, program]) => [id, studioBehaviorReferenceParameters(program)]),
    );
    for (const [index, instance] of instances.entries()) {
      const { definitionId } = instance;
      const definition = definitions.get(definitionId)!;
      instance.parameters = remapBehaviorParameters(
        instance.parameters,
        behaviorReferenceParameters(definition),
        nodeIds,
      );
      const program = programs.get(definitionId);
      if (!program) continue;
      const updates = new Map<string, string>();
      for (const [collection, names] of targetParameters.get(definitionId) ?? []) {
        for (const name of names) {
          const parameter = program.parameters.find((item) => item.name === name)!;
          const target = Object.hasOwn(instance.parameters, name)
            ? instance.parameters[name]
            : parameter.defaultValue;
          if (typeof target !== 'string') continue;
          try {
            const mapped = mapStudioBehaviorReference(referenceMaps, collection, target, parameter);
            if (mapped === target) continue;
            const previous = updates.get(name);
            if (previous !== undefined && previous !== mapped)
              throw new StudioBehaviorReferenceRemapError(
                parameter,
                `Use a separate parameter for each target instead of sharing “${name}”.`,
              );
            updates.set(name, mapped);
          } catch (error) {
            if (!(error instanceof StudioBehaviorReferenceRemapError)) throw error;
            throw new StudioDocumentError(
              409,
              'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
              `diagram.settings.studio.${scope === 'sprite' ? 'behaviorInstances' : 'frameBehaviors'}.${index}.parameters.${name}`,
              `“${definition.name}” (${error.line}:${error.column}): ${error.message}`,
            );
          }
        }
      }
      for (const [name, mapped] of updates) instance.parameters[name] = mapped;
    }
  }

  const copiedDefinitions = library.definitions.map((definition, index) => {
    try {
      return remapStudioBehaviorDefinitionReferences(definition, referenceMaps);
    } catch (error) {
      if (!(error instanceof StudioBehaviorReferenceRemapError)) throw error;
      throw new StudioDocumentError(
        409,
        'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        `diagram.settings.behaviors.definitions.${index}.${error.field}`,
        `“${definition.name}” (${error.line}:${error.column}): ${error.message}`,
      );
    }
  });
  return copiedDefinitions.some((definition, index) => definition !== library.definitions[index])
    ? setBehaviorLibrary(graph, { ...library, definitions: copiedDefinitions })
    : graph;
}

/** Native objects on graph are already rewritten. Populate reusable Studio maps only after validation. */
export function remapStudioGraph(
  graph: Graph,
  nodeIds: ReadonlyMap<string, string>,
  {
    clone = false,
    idMap,
    edgeIds,
    relatedIds = [],
  }: {
    clone?: boolean;
    idMap?: StudioIdMap;
    edgeIds?: ReadonlyMap<string, string>;
    relatedIds?: readonly ReadonlyMap<string, string>[];
  } = {},
): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const changes = (ids: ReadonlyMap<string, string>) => [...ids].some(([from, to]) => from !== to);
  const remapping =
    clone ||
    changes(nodeIds) ||
    (!!edgeIds && changes(edgeIds)) ||
    (!!idMap && studioIdentityCollections.some((key) => changes(idMap[key])));
  const project = readStudioRemapSource(graph, remapping, relatedIds.some(changes));
  if (!project) return graph;
  const maps = createStudioIdMap();
  const remap = (key: keyof StudioIdMap, id: string) => {
    const previous = maps[key].get(id) ?? idMap?.[key].get(id);
    if (previous !== undefined) return previous;
    if (!clone) return id;
    const next = crypto.randomUUID();
    maps[key].set(id, next);
    return next;
  };

  const studio = structuredClone(project);
  for (const key of studioCollections)
    for (const item of studio[key] ?? []) item.id = remap(key, item.id);
  if (studio.physics) studio.physics.id = remap('physics', studio.physics.id);
  for (const body of studio.bodies ?? []) body.collider.id = remap('colliders', body.collider.id);
  for (const scenario of studio.physicsScenarios ?? [])
    scenario.initialBodyIds = scenario.initialBodyIds.map((id) => remap('bodies', id));
  for (const member of studio.cast) {
    if (member.content.kind === 'asset')
      member.content.assetId = remap('assets', member.content.assetId);
    if (member.content.kind === 'media')
      member.content.assetId = remap('mediaAssets', member.content.assetId);
    if (member.content.kind === 'button')
      member.content.action.markerId = remap('markers', member.content.action.markerId);
  }
  for (const instance of studio.sprites) {
    instance.castId = remap('cast', instance.castId);
    if (instance.bodyId !== undefined) instance.bodyId = remap('bodies', instance.bodyId);
    if (instance.nodeId !== undefined)
      instance.nodeId = nodeIds.get(instance.nodeId) ?? instance.nodeId;
  }
  for (const row of studio.channels) row.sceneId = remap('scenes', row.sceneId);
  for (const item of studio.spans) {
    item.channelId = remap('channels', item.channelId);
    item.spriteId = remap('sprites', item.spriteId);
  }
  for (const item of studio.tracks ?? []) {
    item.spanId = remap('spans', item.spanId);
    for (const keyframe of item.keyframes) keyframe.id = remap('keyframes', keyframe.id);
  }
  for (const item of studio.markers ?? []) item.sceneId = remap('scenes', item.sceneId);
  for (const point of studio.tempoPoints ?? []) point.sceneId = remap('scenes', point.sceneId);
  for (const point of studio.transitionPoints ?? []) point.sceneId = remap('scenes', point.sceneId);
  for (const clip of studio.audioClips ?? []) {
    clip.sceneId = remap('scenes', clip.sceneId);
    clip.castId = remap('cast', clip.castId);
  }
  for (const item of studio.cues ?? []) {
    item.sceneId = remap('scenes', item.sceneId);
    if (item.action.markerId !== undefined)
      item.action.markerId = remap('markers', item.action.markerId);
  }
  for (const binding of studio.chartBindings ?? []) {
    binding.nodeId = nodeIds.get(binding.nodeId) ?? binding.nodeId;
    binding.action.markerId = remap('markers', binding.action.markerId);
  }
  for (const binding of studio.propertyBindings ?? []) {
    binding.spriteId = remap('sprites', binding.spriteId);
    if (binding.source.kind === 'work')
      binding.source.nodeId = nodeIds.get(binding.source.nodeId) ?? binding.source.nodeId;
    else binding.source.bodyId = remap('bodies', binding.source.bodyId);
  }
  for (const step of studio.explainSteps ?? []) {
    step.nodeIds = step.nodeIds.map((id) => nodeIds.get(id) ?? id);
    step.edgeIds = step.edgeIds.map((id) => edgeIds?.get(id) ?? id);
    if (step.exploreControlIds)
      step.exploreControlIds = step.exploreControlIds.map((id) => remap('exploreControls', id));
    if (step.score) {
      step.score.markerId = remap('markers', step.score.markerId);
      if (typeof step.score.physicsScenarioId === 'string')
        step.score.physicsScenarioId = remap('physicsScenarios', step.score.physicsScenarioId);
    }
  }
  for (const { target } of studio.exploreControls ?? []) {
    if (target.kind === 'edge-enabled')
      target.edgeId = edgeIds?.get(target.edgeId) ?? target.edgeId;
    else target.nodeId = nodeIds.get(target.nodeId) ?? target.nodeId;
  }
  for (const instance of studio.behaviorInstances ?? []) {
    instance.spriteId = remap('sprites', instance.spriteId);
    if (instance.spanId !== undefined) instance.spanId = remap('spans', instance.spanId);
  }
  for (const instance of studio.frameBehaviors ?? [])
    instance.sceneId = remap('scenes', instance.sceneId);
  const referenceMap = (...keys: (keyof StudioIdMap)[]) =>
    new Map(keys.flatMap((key) => [...(idMap?.[key] ?? []), ...maps[key]]));
  const updated = remapStudioBehaviors(graph, studio, nodeIds, {
    bodies: referenceMap('bodies'),
    exploreControls: referenceMap('exploreControls'),
    colliders: referenceMap('colliders'),
    markers: referenceMap('markers'),
    sprites: referenceMap('sprites'),
    scenes: referenceMap('scenes'),
    spans: referenceMap('spans'),
    behaviorInstances: referenceMap('behaviorInstances'),
    frameBehaviors: referenceMap('frameBehaviors'),
  });
  validateStudioProject(studio, updated);
  if (idMap)
    for (const key of studioIdentityCollections)
      for (const [from, to] of maps[key]) idMap[key].set(from, to);

  return {
    ...updated,
    diagram: { ...updated.diagram, settings: { ...updated.diagram.settings, studio } },
  };
}
