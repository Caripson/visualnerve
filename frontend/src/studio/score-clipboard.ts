import {
  behaviorDocumentLimits,
  getBehaviorLibrary,
  setBehaviorLibrary,
  type BehaviorDefinition,
} from '../behaviors/document';
import { compileStudioBehavior } from '../behaviors/language';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { studioSpanRangeEditLimit, withStudioProject } from './authoring';
import { namedMediaReference, studioBehaviorMediaCatalog } from './behavior-media';
import {
  remapStudioBehaviorDefinitionReferences,
  remapStudioBehaviorParameter,
  StudioBehaviorReferenceRemapError,
  studioBehaviorEventReferences,
  studioBehaviorParameterUses,
  type StudioBehaviorEventTarget,
} from './behavior-reference-remap';
import {
  studioBehaviorStatements,
  studioBehaviorTargetsBody,
  studioBehaviorTargetsExploreControl,
  studioMarkerParameters,
  studioMessageTargetParameters,
  studioScriptSelection,
  studioScopedPrograms,
} from './behavior-references';
import {
  getStudioProject,
  studioBehaviorInstances,
  StudioDocumentError,
  type ScoreChannel,
  type ScoreSpan,
  type SpriteInstance,
  type StudioBehaviorInstance,
  type StudioFrameBehaviorInstance,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import type { StudioPropertyBinding } from './property-binding-definition';

export type StudioScorePasteTarget = { sceneId: string; channelId: string; frame: number };
export type StudioScorePasteReview = StudioScorePasteTarget & { channelIds: readonly string[] };
type ReferenceMaps = Parameters<typeof remapStudioBehaviorDefinitionReferences>[1];

export interface StudioScoreClipboard {
  readonly diagramId: string;
  readonly spanCount: number;
  readonly sourceSceneId: string;
  readonly firstFrame: number;
  readonly spans: readonly { span: ScoreSpan; channelOffset: number }[];
  readonly sprites: readonly SpriteInstance[];
  readonly tracks: readonly StudioTrack[];
  readonly behaviorInstances: readonly StudioBehaviorInstance[];
  readonly propertyBindings: readonly StudioPropertyBinding[];
  readonly dependencies: readonly Dependency[];
}

function dependencyCollections(graph: Graph, studio: StudioProjectV1) {
  return {
    'Cast member': studio.cast,
    'Chart node': graph.nodes,
    'physics body': studio.bodies ?? [],
    'Work node': graph.simulation?.nodes.filter(({ type }) => type === 'work') ?? [],
    'Behavior source': getBehaviorLibrary(graph).definitions,
    'Score marker': studio.markers ?? [],
    'Explore control': studio.exploreControls ?? [],
    'referenced sprite': studio.sprites,
    'referenced scene': studio.scenes,
    'referenced span': studio.spans,
    'sender attachment': studioBehaviorInstances(studio),
    'physics collider': (studio.bodies ?? []).map(({ collider }) => collider),
  };
}

type DependencyKind = keyof ReturnType<typeof dependencyCollections>;
type Dependency = { kind: DependencyKind; id: string; source?: string };

function dependencyLookup(collections: ReturnType<typeof dependencyCollections>) {
  const indexes = new Map<DependencyKind, Set<string>>();
  return (kind: DependencyKind, id: string) => {
    let ids = indexes.get(kind);
    if (!ids) {
      ids = new Set(collections[kind].map((item) => item.id));
      indexes.set(kind, ids);
    }
    return ids.has(id);
  };
}

const eventDependencies: Record<StudioBehaviorEventTarget, DependencyKind> = {
  bodies: 'physics body',
  colliders: 'physics collider',
  cast: 'Cast member',
  sprites: 'referenced sprite',
  scenes: 'referenced scene',
  spans: 'referenced span',
  senderBindings: 'sender attachment',
};

function behaviorSourceKey({ version, source, draftSource }: BehaviorDefinition) {
  return JSON.stringify([version, source, draftSource]);
}

function studioForClipboard(graph: Graph) {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return project;
}

/** Copy only authored data. Shared originals and definitions stay in the saved project. */
export function copyStudioScoreSprites(
  graph: Graph,
  spanIds: readonly string[],
): StudioScoreClipboard {
  const studio = studioForClipboard(graph);
  const ids = new Set(spanIds);
  if (!ids.size || ids.size > studioSpanRangeEditLimit || ids.size !== spanIds.length)
    throw new StorageError(422, `Select 1–${studioSpanRangeEditLimit} different Score spans.`);
  const spans = studio.spans.filter(({ id }) => ids.has(id));
  const sourceSceneId = studio.channels.find(({ id }) => id === spans[0]?.channelId)?.sceneId;
  if (!sourceSceneId || spans.length !== ids.size)
    throw new StorageError(422, 'Choose existing Score spans to copy.');
  const sourceChannels = studio.channels.filter(({ sceneId }) => sceneId === sourceSceneId);
  const channelIndex = new Map(sourceChannels.map(({ id }, index) => [id, index]));
  const positions = spans.map((span) => {
    const channel = channelIndex.get(span.channelId);
    if (channel === undefined) throw new StorageError(422, 'Copy spans from one Score scene.');
    return { span, channel };
  });
  positions.sort((a, b) => a.span.firstFrame - b.span.firstFrame || a.channel - b.channel);
  const firstFrame = positions[0].span.firstFrame;
  const firstChannel = Math.min(...positions.map(({ channel }) => channel));
  const spriteIds = new Set(spans.map(({ spriteId }) => spriteId));
  const sprites = studio.sprites.filter(({ id }) => spriteIds.has(id));
  const behaviorInstances = (studio.behaviorInstances ?? []).filter(
    ({ spriteId, spanId }) => spriteIds.has(spriteId) && (spanId === undefined || ids.has(spanId)),
  );
  const propertyBindings = (studio.propertyBindings ?? []).filter(({ spriteId }) =>
    spriteIds.has(spriteId),
  );

  return structuredClone({
    diagramId: graph.diagram.id,
    spanCount: positions.length,
    sourceSceneId,
    firstFrame,
    spans: positions.map(({ span, channel }) => ({ span, channelOffset: channel - firstChannel })),
    sprites,
    tracks: (studio.tracks ?? []).filter(({ spanId }) => ids.has(spanId)),
    behaviorInstances,
    propertyBindings,
    dependencies: scoreClipboardDependencies(
      graph,
      studio,
      sourceSceneId,
      spans,
      sprites,
      propertyBindings,
      behaviorInstances,
    ),
  });
}

// A partial frame copy shares the exact same dependency rules as Copy Sprites.
// Internal marker and sender IDs get replaced at paste time, so moving a
// complete group via Cut does not depend on the presence of the originals.
export function scoreClipboardDependencies(
  graph: Graph,
  studio: StudioProjectV1,
  sourceSceneId: string,
  spans: readonly ScoreSpan[],
  sprites: readonly SpriteInstance[],
  propertyBindings: readonly StudioPropertyBinding[],
  behaviorInstances: readonly StudioBehaviorInstance[],
  frameBehaviors: readonly StudioFrameBehaviorInstance[] = [],
  markerIds?: ReadonlySet<string>,
  palettePoints: StudioProjectV1['palettePoints'] = [],
) {
  const spriteIds = new Set(sprites.map((s) => s.id));
  const ids = new Set(spans.map((s) => s.id));
  const collections = dependencyCollections(graph, studio);
  const available = dependencyLookup(collections);
  const dependencies = new Map<string, Dependency>();
  const remember = (kind: DependencyKind, id: string, required = true) => {
    const key = `${kind}:${id}`;
    if (dependencies.has(key)) return;
    const source =
      kind === 'Behavior source' ? collections[kind].find((item) => item.id === id) : undefined;
    if (!source && !available(kind, id)) {
      if (required) throw new StorageError(422, `The ${kind} used by these sprites is missing.`);
      return;
    }
    dependencies.set(key, { kind, id, ...(source ? { source: behaviorSourceKey(source) } : {}) });
  };
  if (palettePoints.length && studio.paletteCastId) remember('Cast member', studio.paletteCastId);
  for (const { castId } of palettePoints) remember('Cast member', castId);
  for (const span of spans)
    for (const key of span.castFrames ?? []) remember('Cast member', key.castId);
  for (const { castId, bodyId, nodeId, ink } of sprites) {
    remember('Cast member', castId);
    if (ink?.kind === 'mask') remember('Cast member', ink.castId);
    if (bodyId !== undefined) remember('physics body', bodyId);
    if (nodeId !== undefined) remember('Chart node', nodeId);
    const content = studio.cast.find(({ id }) => id === castId)?.content;
    if (content?.kind === 'button' && content.action)
      remember('Score marker', content.action.markerId);
  }
  for (const { source } of propertyBindings) {
    if (source.kind === 'work') remember('Work node', source.nodeId);
    else remember('physics body', source.bodyId);
  }
  const instances = [...behaviorInstances, ...frameBehaviors];
  const programs = new Map([
    ...studioScopedPrograms(behaviorInstances, collections['Behavior source'], 'sprite'),
    ...studioScopedPrograms(frameBehaviors, collections['Behavior source'], 'frame'),
  ]);
  for (const { id } of studioScriptSelection(
    collections['Behavior source'],
    instances.map(({ definitionId }) => definitionId),
  ))
    remember('Behavior source', id);
  let media: ReturnType<typeof studioBehaviorMediaCatalog> | undefined;
  const commandTargets = new Map(
    [...programs].map(([definitionId, program]) => {
      const actions = new Set<string>();
      for (const reference of [
        ...(program.mediaCueMembers ?? []),
        ...(program.directToStageMembers ?? []),
      ]) {
        media ??= studioBehaviorMediaCatalog(studio.cast, studio.mediaAssets);
        const { member } = namedMediaReference(media, reference);
        if (member) remember('Cast member', member.id);
      }
      for (const { body } of program.handlers)
        for (const statement of studioBehaviorStatements(body)) {
          actions.add(statement.kind);
          if (statement.kind !== 'playSound' && statement.kind !== 'queueSound') continue;
          media ??= studioBehaviorMediaCatalog(studio.cast, studio.mediaAssets);
          const sound = media.sounds.get(statement.member);
          if (sound) remember('Cast member', sound.id);
        }
      return [
        definitionId,
        {
          physics: actions.has('physics') || actions.has('physicsMembership'),
          explore: actions.has('setExploreControl'),
        },
      ];
    }),
  );
  const copiedByDomain: Partial<Record<StudioBehaviorEventTarget, ReadonlySet<string>>> = {
    sprites: spriteIds,
    scenes: new Set([sourceSceneId]),
    spans: ids,
    senderBindings: new Set(instances.map(({ id }) => id)),
  };
  const computedDomains = new Set<StudioBehaviorEventTarget>();
  for (const { definitionId, parameters } of instances) {
    const program = programs.get(definitionId);
    if (!program) continue;
    const targets = commandTargets.get(definitionId)!;
    if (targets.physics)
      for (const { id } of collections['physics body'])
        if (studioBehaviorTargetsBody(program, parameters, id)) remember('physics body', id);
    if (targets.explore)
      for (const { id } of collections['Explore control'])
        if (studioBehaviorTargetsExploreControl(program, parameters, id))
          remember('Explore control', id);
    for (const name of studioMarkerParameters(program)) {
      const value = parameters[name];
      if (typeof value === 'string' && !markerIds?.has(value)) remember('Score marker', value);
    }
    for (const name of studioMessageTargetParameters(program)) {
      const value = parameters[name];
      if (typeof value === 'string' && !spriteIds.has(value)) remember('referenced sprite', value);
    }
    const defaults = new Map(
      program.parameters.map(({ name, defaultValue }) => [name, defaultValue]),
    );
    for (const reference of studioBehaviorEventReferences(program)) {
      const { target, literals, parameters: names } = reference;
      if (reference.computed) {
        computedDomains.add(target);
        continue;
      }
      const values = [...literals]
        .map(({ value }) => value)
        .concat(
          [...names].flatMap((name) => {
            const value = Object.hasOwn(parameters, name) ? parameters[name] : defaults.get(name);
            return typeof value === 'string' ? [value] : [];
          }),
        );
      for (const value of values)
        if (!copiedByDomain[target]?.has(value)) remember(eventDependencies[target], value, false);
    }
  }
  // IDs passed through globals or shared functions can refer to any original in
  // that domain. Keep a single snapshot even when many copied handlers use it.
  for (const target of computedDomains) {
    const kind = eventDependencies[target];
    for (const { id } of collections[kind])
      if (!copiedByDomain[target]?.has(id)) remember(kind, id);
  }
  return [...dependencies.values()];
}

function allocateIds(items: readonly { id: string }[]) {
  return new Map(items.map(({ id }) => [id, crypto.randomUUID()]));
}

function behaviorRemapFailure(issue: unknown, definition: BehaviorDefinition, path: string): never {
  if (!(issue instanceof StudioBehaviorReferenceRemapError)) throw issue;
  throw new StudioDocumentError(
    409,
    'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
    path,
    `“${definition.name}”${issue.field === 'draftSource' ? ' draft' : ''} (${issue.line}:${issue.column}): ${issue.message}`,
  );
}

export function remapCopiedBehaviors(
  graph: Graph,
  bindings: readonly StudioBehaviorInstance[],
  maps: Required<Pick<ReferenceMaps, 'sprites' | 'spans' | 'behaviorInstances'>> & ReferenceMaps,
  frames: readonly StudioFrameBehaviorInstance[] = [],
) {
  const library = getBehaviorLibrary(graph);
  const additions: BehaviorDefinition[] = [];
  const used = new Set([...bindings, ...frames].map(({ definitionId }) => definitionId));
  const remaps = new Map<
    string,
    {
      definition: BehaviorDefinition;
      replacementId?: string;
      saved?: ReturnType<typeof studioBehaviorParameterUses>;
      draft?: ReturnType<typeof studioBehaviorParameterUses>;
    }
  >();
  for (const [index, definition] of library.definitions.entries()) {
    if (!used.has(definition.id)) continue;
    let replacementId: string | undefined;
    try {
      const rewritten = remapStudioBehaviorDefinitionReferences(
        definition,
        maps,
        false,
        library.definitions,
      );
      if (rewritten !== definition) {
        replacementId = crypto.randomUUID();
        const suffix = ' (copy)';
        const name = rewritten.name
          .slice(0, behaviorDocumentLimits.name - suffix.length)
          .replace(/[\uD800-\uDBFF]$/, '')
          .trimEnd();
        additions.push({ ...rewritten, id: replacementId, name: name + suffix });
      }
    } catch (issue) {
      behaviorRemapFailure(
        issue,
        definition,
        `diagram.settings.behaviors.definitions.${index}.${issue instanceof StudioBehaviorReferenceRemapError ? issue.field : 'source'}`,
      );
    }
    const { source, draftSource, version } = definition;
    const saved = compileStudioBehavior(source, version, undefined, library.definitions);
    const draft =
      draftSource === undefined || draftSource === source
        ? undefined
        : compileStudioBehavior(draftSource, version, undefined, library.definitions);
    remaps.set(definition.id, {
      definition,
      replacementId,
      saved: saved.ok ? studioBehaviorParameterUses(saved.program) : undefined,
      draft: draft?.ok ? studioBehaviorParameterUses(draft.program) : undefined,
    });
  }
  function copiedSettings(
    binding: StudioBehaviorInstance | StudioFrameBehaviorInstance,
    index: number,
  ) {
    const { definition, replacementId, saved, draft } = remaps.get(binding.definitionId)!;
    const parameters = { ...binding.parameters };
    for (const name of new Set([...(saved?.keys() ?? []), ...(draft?.keys() ?? [])])) {
      try {
        const bound = Object.hasOwn(parameters, name) ? parameters[name] : undefined;
        const next = remapStudioBehaviorParameter(bound, saved?.get(name), draft?.get(name), maps);
        if (next !== undefined) parameters[name] = next;
      } catch (issue) {
        behaviorRemapFailure(
          issue,
          definition,
          `diagram.settings.studio.${'frame' in binding ? 'frameBehaviors' : 'behaviorInstances'}.${index}.parameters.${name}`,
        );
      }
    }
    return {
      ...(replacementId === undefined ? {} : { definitionId: replacementId, enabled: false }),
      parameters,
    };
  }
  return {
    bindings: bindings.map((binding, index) => ({
      ...binding,
      id: maps.behaviorInstances.get(binding.id)!,
      spriteId: maps.sprites.get(binding.spriteId)!,
      ...(binding.spanId === undefined ? {} : { spanId: maps.spans.get(binding.spanId)! }),
      ...copiedSettings(binding, index),
    })),
    frames: frames.map((binding, index) => ({
      ...binding,
      id: maps.frameBehaviors!.get(binding.id)!,
      sceneId: maps.scenes!.get(binding.sceneId)!,
      ...copiedSettings(binding, index),
    })),
    rewrittenBehaviorCount: additions.length,
    graph: additions.length
      ? setBehaviorLibrary(graph, {
          ...library,
          definitions: [...library.definitions, ...additions],
        })
      : graph,
  };
}

function readPasteTarget(studio: StudioProjectV1, target: StudioScorePasteTarget) {
  const scene = studio.scenes.find(({ id }) => id === target.sceneId);
  const channels = studio.channels.filter(({ sceneId }) => sceneId === scene?.id);
  const firstChannel = channels.findIndex(({ id }) => id === target.channelId);
  if (!scene || firstChannel < 0)
    throw new StorageError(422, 'Choose a destination channel in this Score scene.');
  if (!Number.isSafeInteger(target.frame) || target.frame < 0 || target.frame >= scene.frameCount)
    throw new StorageError(422, 'Choose a destination frame within the Score scene.');
  return { scene, channels, firstChannel };
}

function pasteChannels(
  clipboard: StudioScoreClipboard,
  channels: readonly ScoreChannel[],
  firstChannel: number,
) {
  return clipboard.spans.map(({ channelOffset }) => {
    const channel = channels[firstChannel + channelOffset];
    if (!channel)
      throw new StorageError(
        422,
        'There are too few destination Score channels for these sprites.',
      );
    return channel;
  });
}

export function reviewStudioScorePaste(
  graph: Graph,
  clipboard: StudioScoreClipboard,
  target: StudioScorePasteTarget,
): StudioScorePasteReview {
  const { channels, firstChannel } = readPasteTarget(studioForClipboard(graph), target);
  return {
    ...target,
    channelIds: pasteChannels(clipboard, channels, firstChannel).map(({ id }) => id),
  };
}

export function pasteStudioScoreSprites(
  graph: Graph,
  clipboard: StudioScoreClipboard,
  target: StudioScorePasteTarget & { channelIds?: readonly string[] },
) {
  const studio = studioForClipboard(graph);
  if (clipboard.diagramId !== graph.diagram.id)
    throw new StorageError(422, 'Paste into the Studio project that supplied these sprites.');
  const { scene, channels, firstChannel } = readPasteTarget(studio, target);
  checkScoreClipboardDependencies(graph, studio, clipboard.dependencies);
  const destinations = pasteChannels(clipboard, channels, firstChannel);
  const { channelIds } = target;
  if (
    channelIds &&
    (channelIds.length !== destinations.length ||
      destinations.some(({ id }, index) => id !== channelIds[index]))
  )
    throw new StorageError(
      409,
      'The destination Score channels changed. Choose a new place to paste.',
    );

  const source = structuredClone(clipboard);
  const spriteIds = allocateIds(source.sprites);
  const spanIds = allocateIds(source.spans.map(({ span }) => span));
  const offset = target.frame - source.firstFrame;
  const spans = source.spans.map(({ span }, index) => {
    const channel = destinations[index];
    const firstFrame = span.firstFrame + offset;
    const endFrame = span.endFrame + offset;
    if (endFrame > scene.frameCount)
      throw new StorageError(
        422,
        'These sprite spans do not fit within the destination Score scene.',
      );
    if (
      studio.spans.some(
        (item) =>
          item.channelId === channel.id && item.firstFrame < endFrame && firstFrame < item.endFrame,
      )
    )
      throw new StorageError(422, `The copied range overlaps a span in “${channel.name}”.`);
    return {
      ...span,
      id: spanIds.get(span.id)!,
      channelId: channel.id,
      spriteId: spriteIds.get(span.spriteId)!,
      firstFrame,
      endFrame,
    };
  });

  const behaviorIds = allocateIds(source.behaviorInstances);
  const otherSenders = (instances: readonly { id: string }[] = []) =>
    new Map(instances.filter(({ id }) => behaviorIds.has(id)).map(({ id }) => [id, id]));
  const behaviorCopies = remapCopiedBehaviors(graph, source.behaviorInstances, {
    sprites: spriteIds,
    spans: spanIds,
    scenes: new Map([[source.sourceSceneId, scene.id]]),
    behaviorInstances: behaviorIds,
    frameBehaviors: otherSenders(studio.frameBehaviors),
    movieBehaviors: otherSenders(studio.movieBehaviors),
    sceneBehaviors: otherSenders(studio.sceneBehaviors),
    castBehaviors: otherSenders(studio.castBehaviors),
  });
  const tracks = source.tracks.map((track) => ({
    ...track,
    id: crypto.randomUUID(),
    spanId: spanIds.get(track.spanId)!,
    keyframes: track.keyframes.map((key) => ({ ...key, id: crypto.randomUUID() })),
  }));
  const propertyBindings = source.propertyBindings.map((binding) => ({
    ...binding,
    id: crypto.randomUUID(),
    spriteId: spriteIds.get(binding.spriteId)!,
  }));
  return {
    graph: withStudioProject(behaviorCopies.graph, {
      ...studio,
      sprites: [
        ...studio.sprites,
        ...source.sprites.map((sprite) => ({ ...sprite, id: spriteIds.get(sprite.id)! })),
      ],
      spans: [...studio.spans, ...spans],
      ...(tracks.length ? { tracks: [...(studio.tracks ?? []), ...tracks] } : {}),
      ...(behaviorCopies.bindings.length
        ? { behaviorInstances: [...(studio.behaviorInstances ?? []), ...behaviorCopies.bindings] }
        : {}),
      ...(propertyBindings.length
        ? { propertyBindings: [...(studio.propertyBindings ?? []), ...propertyBindings] }
        : {}),
    }),
    spriteId: spans[0].spriteId,
    spanId: spans[0].id,
    spanIds: spans.map(({ id }) => id),
    rewrittenBehaviorCount: behaviorCopies.rewrittenBehaviorCount,
  };
}

export function checkScoreClipboardDependencies(
  graph: Graph,
  studio: StudioProjectV1,
  dependencies: readonly Dependency[],
) {
  const collections = dependencyCollections(graph, studio);
  const available = dependencyLookup(collections);
  for (const { kind, id, source } of dependencies) {
    const retained =
      kind === 'Behavior source'
        ? collections[kind].some((item) => item.id === id && behaviorSourceKey(item) === source)
        : available(kind, id);
    if (!retained)
      throw new StudioDocumentError(
        409,
        'STUDIO_SCORE_COPY_DEPENDENCY_CHANGED',
        'diagram.settings.studio',
        `A ${kind} used by this selection changed or was removed. Copy the Score selection again.`,
      );
  }
}
