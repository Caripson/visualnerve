import {
  behaviorReferenceParameters,
  getBehaviorLibrary,
  remapBehaviorParameters,
  setBehaviorLibrary,
} from '../behaviors/document';
import { compileStudioBehavior } from '../behaviors/language';
import type { Graph } from '../model/types';
import {
  remapStudioBehaviorDefinitionReferences,
  remapStudioBehaviorParameter,
  StudioBehaviorReferenceRemapError,
  studioBehaviorParameterUses,
} from './behavior-reference-remap';
import { studioBehaviorBindingGroups, studioScopedPrograms } from './behavior-references';
import { remapFilmLoopCast, remapSpriteCast } from './cast-reference-remap';
import {
  createStudioIdMap,
  getStudioProject,
  readStudioRemapSource,
  StudioDocumentError,
  studioCastImageReferences,
  studioCastMediaReferences,
  studioCollections,
  studioIdentityCollections,
  validateStudioProject,
  type StudioIdMap,
  type StudioProjectV1,
} from './document';

type ReferenceMaps = Parameters<typeof remapStudioBehaviorDefinitionReferences>[1];

/** These authored references can outlive a removed Chart node or connection. */
export function danglingStudioChartReferences(graph: Graph) {
  const project = getStudioProject(graph);
  if (
    !project ||
    (!project.propertyBindings?.length &&
      !project.exploreControls?.length &&
      !project.explainSteps?.length)
  )
    return;
  const nodes = new Set<string>();
  const edges = new Set<string>();
  for (const { source } of project.propertyBindings ?? [])
    if (source.kind === 'work') nodes.add(source.nodeId);
  for (const { target } of project.exploreControls ?? []) {
    if (target.kind === 'edge-enabled') edges.add(target.edgeId);
    else nodes.add(target.nodeId);
  }
  for (const step of project.explainSteps ?? []) {
    for (const id of step.nodeIds) nodes.add(id);
    for (const id of step.edgeIds) edges.add(id);
  }
  for (const { id } of graph.nodes) nodes.delete(id);
  for (const { id } of graph.edges) edges.delete(id);
  if (nodes.size || edges.size) return { nodes: [...nodes], edges: [...edges] };
}

function remapStudioBehaviors(
  graph: Graph,
  studio: StudioProjectV1,
  nodeIds: ReadonlyMap<string, string>,
  referenceMaps: ReferenceMaps,
  completeEventMaps: boolean,
): Graph {
  const library = getBehaviorLibrary(graph);
  if (!library.definitions.length) return graph;
  const definitions = new Map(library.definitions.map((definition) => [definition.id, definition]));
  for (const [scope, key] of studioBehaviorBindingGroups) {
    const instances = studio[key];
    if (!instances?.length) continue;
    const programs = studioScopedPrograms(instances, library.definitions, scope);
    const parameterUses = new Map(
      [...programs].map(([id, program]) => {
        const { source, draftSource, version } = definitions.get(id)!;
        const draft =
          draftSource !== undefined && draftSource !== source
            ? compileStudioBehavior(draftSource, version, scope, library.definitions)
            : undefined;
        return [
          id,
          {
            saved: studioBehaviorParameterUses(program),
            draft: draft?.ok ? studioBehaviorParameterUses(draft.program) : undefined,
          },
        ] as const;
      }),
    );
    for (const [index, instance] of instances.entries()) {
      const { definitionId } = instance;
      const definition = definitions.get(definitionId)!;
      instance.parameters = remapBehaviorParameters(
        instance.parameters,
        behaviorReferenceParameters(definition),
        nodeIds,
      );
      const uses = parameterUses.get(definitionId);
      if (!uses) continue;
      const updates = new Map<string, string>();
      for (const name of new Set([...uses.saved.keys(), ...(uses.draft?.keys() ?? [])])) {
        try {
          const value = Object.hasOwn(instance.parameters, name)
            ? instance.parameters[name]
            : undefined;
          const mapped = remapStudioBehaviorParameter(
            value,
            uses.saved.get(name),
            uses.draft?.get(name),
            referenceMaps,
            completeEventMaps,
          );
          if (mapped !== undefined) updates.set(name, mapped);
        } catch (error) {
          if (!(error instanceof StudioBehaviorReferenceRemapError)) throw error;
          const source = error.field === 'draftSource' ? ' draft' : '';
          throw new StudioDocumentError(
            409,
            'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
            `diagram.settings.studio.${key}.${index}.parameters.${name}`,
            `“${definition.name}”${source} (${error.line}:${error.column}): ${error.message}`,
          );
        }
      }
      for (const [name, mapped] of updates) instance.parameters[name] = mapped;
    }
  }

  const copiedDefinitions = library.definitions.map((definition, index) => {
    try {
      return remapStudioBehaviorDefinitionReferences(
        definition,
        referenceMaps,
        completeEventMaps,
        library.definitions,
      );
    } catch (error) {
      if (!(error instanceof StudioBehaviorReferenceRemapError)) throw error;
      const source = error.field === 'draftSource' ? ' draft' : '';
      throw new StudioDocumentError(
        409,
        'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
        `diagram.settings.behaviors.definitions.${index}.${error.field}`,
        `“${definition.name}”${source} (${error.line}:${error.column}): ${error.message}`,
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
  const remapCast = (id: string) => remap('cast', id);
  for (const key of studioCollections)
    for (const item of studio[key] ?? []) item.id = remap(key, item.id);
  if (studio.physics) studio.physics.id = remap('physics', studio.physics.id);
  for (const body of studio.bodies ?? []) body.collider.id = remap('colliders', body.collider.id);
  for (const scenario of studio.physicsScenarios ?? [])
    scenario.initialBodyIds = scenario.initialBodyIds.map((id) => remap('bodies', id));
  for (const member of studio.cast) {
    for (const reference of studioCastImageReferences(member.content))
      reference.assetId = remap('assets', reference.assetId);
    for (const reference of studioCastMediaReferences(member.content))
      reference.assetId = remap('mediaAssets', reference.assetId);
    if (member.content.kind === 'filmLoop') remapFilmLoopCast(member.content.source, remapCast);
    if (member.content.kind === 'button' && member.content.action)
      member.content.action.markerId = remap('markers', member.content.action.markerId);
  }
  for (const instance of studio.sprites) {
    remapSpriteCast(instance, remapCast);
    if (instance.bodyId !== undefined) instance.bodyId = remap('bodies', instance.bodyId);
    if (instance.nodeId !== undefined)
      instance.nodeId = nodeIds.get(instance.nodeId) ?? instance.nodeId;
  }
  for (const row of studio.channels) row.sceneId = remap('scenes', row.sceneId);
  for (const item of studio.spans) {
    item.channelId = remap('channels', item.channelId);
    item.spriteId = remap('sprites', item.spriteId);
    for (const key of item.castFrames ?? []) key.castId = remap('cast', key.castId);
  }
  for (const item of studio.tracks ?? []) {
    item.spanId = remap('spans', item.spanId);
    for (const keyframe of item.keyframes) keyframe.id = remap('keyframes', keyframe.id);
  }
  for (const item of studio.markers ?? []) item.sceneId = remap('scenes', item.sceneId);
  for (const point of studio.tempoPoints ?? []) point.sceneId = remap('scenes', point.sceneId);
  if (studio.paletteCastId !== undefined) studio.paletteCastId = remapCast(studio.paletteCastId);
  for (const point of studio.palettePoints ?? []) {
    point.sceneId = remap('scenes', point.sceneId);
    point.castId = remapCast(point.castId);
  }
  for (const point of studio.transitionPoints ?? []) {
    point.sceneId = remap('scenes', point.sceneId);
    if (point.from) point.from = { ...point.from, sceneId: remap('scenes', point.from.sceneId) };
  }
  for (const clip of studio.audioClips ?? []) {
    clip.sceneId = remap('scenes', clip.sceneId);
    clip.castId = remap('cast', clip.castId);
  }
  for (const item of studio.cues ?? []) {
    item.sceneId = remap('scenes', item.sceneId);
    if (item.action.markerId !== undefined)
      item.action.markerId = remap('markers', item.action.markerId);
    if (item.action.kind === 'waitMedia')
      item.action.targetId = remap(
        item.action.target === 'audio' ? 'audioClips' : 'spans',
        item.action.targetId,
      );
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
  for (const instance of [...(studio.frameBehaviors ?? []), ...(studio.sceneBehaviors ?? [])])
    instance.sceneId = remap('scenes', instance.sceneId);
  for (const instance of studio.castBehaviors ?? [])
    instance.castId = remap('cast', instance.castId);
  const referenceMap = (...keys: (keyof StudioIdMap)[]) =>
    new Map(keys.flatMap((key) => [...(idMap?.[key] ?? []), ...maps[key]]));
  const updated = remapStudioBehaviors(
    graph,
    studio,
    nodeIds,
    {
      bodies: referenceMap('bodies'),
      exploreControls: referenceMap('exploreControls'),
      colliders: referenceMap('colliders'),
      markers: referenceMap('markers'),
      cast: referenceMap('cast'),
      sprites: referenceMap('sprites'),
      scenes: referenceMap('scenes'),
      spans: referenceMap('spans'),
      behaviorInstances: referenceMap('behaviorInstances'),
      frameBehaviors: referenceMap('frameBehaviors'),
      movieBehaviors: referenceMap('movieBehaviors'),
      sceneBehaviors: referenceMap('sceneBehaviors'),
      castBehaviors: referenceMap('castBehaviors'),
    },
    // A clone enumerates every authored identity, including those from a supplied history map.
    clone,
  );
  validateStudioProject(studio, updated);
  if (idMap)
    for (const key of studioIdentityCollections)
      for (const [from, to] of maps[key]) idMap[key].set(from, to);

  return {
    ...updated,
    diagram: { ...updated.diagram, settings: { ...updated.diagram.settings, studio } },
  };
}
