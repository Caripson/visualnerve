import { getBehaviorLibrary } from '../behaviors/document';
import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { studioEventComparisonRemovalMessage } from './behavior-event-usage';
import { studioMessageRecipientSource } from './behavior-references';
import {
  emptyStudioProject,
  getStudioProject,
  isStudioCastFrameContent,
  isStudioSpriteColorEditable,
  supportsStudioMatte,
  StudioDocumentError,
  validateStudioMediaVolume,
  type ScoreSpan,
  type SpriteInstance,
  type StudioGifPlayback,
  type StudioProjectV1,
  type StudioRegistrationPoint,
  type StudioSpriteInk,
  type StudioTrack,
  validateStudioGraph,
} from './document';
import { studioGifFrameCount } from './gif-time';
import { placeStudioImage, studioPlacementTransform, type StudioImagePosition } from './images';
import { readStudioStillSpanDuration } from './placement-preferences';
import type { StudioKeyframeInput } from './keyframes';
import { studioMediaFrameCount } from './media-definition';
import type { StudioChannelVisibility } from './stage-projection';

const defaultSceneFrames = 120;
const defaultSpanFrames = 30;

export type ScoreRange = Pick<
  ScoreSpan,
  'channelId' | 'firstFrame' | 'endFrame' | 'moveable' | 'castFrames' | 'sourceOffsetFrames'
>;
export type StudioStageScoreTarget = {
  sceneId?: string;
  channelId?: string;
  selectedSpriteChannelId?: string;
  frame: number;
  stillDurationFrames?: number;
  visibility?: StudioChannelVisibility;
  allowAdditionalSpan?: boolean;
  moveable?: boolean;
};
export type StudioSpanRangeEdit = { spanId: string } & ScoreRange;
export const studioSpanRangeEditLimit = 256;
export const studioSpriteOrders = ['forward', 'backward', 'front', 'back'] as const;
export type StudioSpriteOrder = (typeof studioSpriteOrders)[number];

export function withStudioProject(graph: Graph, studio: StudioProjectV1): Graph {
  const updated = {
    ...graph,
    diagram: { ...graph.diagram, settings: { ...graph.diagram.settings, studio } },
  };
  validateStudioGraph(updated);
  return updated;
}

function editableProject(graph: Graph): StudioProjectV1 {
  const studio = getStudioProject(graph);
  if (!studio) throw new StorageError(422, 'Open a supported Studio project first.');
  return studio;
}

export function ensureStudioScene(graph: Graph): Graph {
  const studio =
    graph.diagram.settings.studio === undefined ? emptyStudioProject() : editableProject(graph);
  if (studio.scenes.length) return graph;
  return addStudioScene(graph, crypto.randomUUID());
}

export function addStudioScene(graph: Graph, sceneId: string): Graph {
  const studio =
    graph.diagram.settings.studio === undefined ? emptyStudioProject() : editableProject(graph);
  const sceneNames = new Set(studio.scenes.map(({ name }) => name));
  let ordinal = studio.scenes.length + 1;
  while (sceneNames.has(`Scene ${ordinal}`)) ordinal++;
  return withStudioProject(graph, {
    ...studio,
    scenes: [
      ...studio.scenes,
      { id: sceneId, name: `Scene ${ordinal}`, frameCount: defaultSceneFrames },
    ],
    channels: [...studio.channels, { id: crypto.randomUUID(), sceneId, name: 'Channel 1' }],
  });
}

export function addStudioChannel(
  graph: Graph,
  sceneId: string,
  id: string = crypto.randomUUID(),
): Graph {
  const studio = editableProject(graph);
  const scene = studio.scenes.find(({ id }) => id === sceneId);
  if (!scene) throw new StorageError(422, 'Choose a Studio scene.');
  const sceneChannels = studio.channels.filter((channel) => channel.sceneId === sceneId);
  const names = new Set(sceneChannels.map(({ name }) => name));
  let ordinal = sceneChannels.length + 1;
  while (names.has(`Channel ${ordinal}`)) ordinal++;
  const channel = { id, sceneId, name: `Channel ${ordinal}` };
  return withStudioProject(graph, { ...studio, channels: [...studio.channels, channel] });
}

export type StudioSpriteChanges = Partial<
  Pick<
    SpriteInstance,
    'castId' | 'name' | 'transform' | 'locked' | 'opacity' | 'matte' | 'trails' | 'directToStage'
  >
> & {
  color?: string | null;
  nodeId?: string | null;
  editable?: boolean | null;
  pivot?: StudioRegistrationPoint | null;
  ink?: StudioSpriteInk | null;
  gif?: StudioGifPlayback | null;
};

export type StudioSpritePropertyValues = Pick<SpriteInstance, 'castId' | 'name' | 'opacity'> &
  Required<Omit<SpriteInstance['transform'], 'quad'>> & {
    quad: NonNullable<SpriteInstance['transform']['quad']> | null;
    locked: boolean;
    matte: boolean;
    trails: boolean;
    directToStage: boolean;
    ink: StudioSpriteInk | null;
    gif: StudioGifPlayback | null;
    color: string | null;
    nodeId: string | null;
    editable: boolean | null;
    pivot: StudioRegistrationPoint | null;
  };

export function studioSpriteCastMemberChoices(project: StudioProjectV1, sprite: SpriteInstance) {
  const ink = sprite.ink;
  if (ink && ink.kind !== 'blend') {
    const png = new Set(project.assets.filter((a) => a.mime === 'image/png').map((a) => a.id));
    return project.cast.filter(
      ({ content, id }) =>
        content.kind === 'asset' &&
        png.has(content.assetId) &&
        (ink.kind !== 'mask' || id !== ink.castId),
    );
  }
  const videoIds = new Set(
    project.mediaAssets?.filter(({ kind }) => kind === 'video').map(({ id }) => id),
  );
  const spans = project.spans.filter(({ spriteId }) => spriteId === sprite.id);
  if (spans.some((span) => span.castFrames?.length))
    return project.cast.filter(({ content }) => isStudioCastFrameContent(content));
  const hasVideoVolume = spans.some(({ mediaVolume }) => mediaVolume !== undefined);
  const hasSourceOffset = spans.some((span) => span.sourceOffsetFrames);
  const spanIds = new Set(spans.map(({ id }) => id));
  const hasColor =
    sprite.color !== undefined ||
    project.propertyBindings?.some(
      ({ spriteId, target }) => spriteId === sprite.id && target.kind === 'color',
    ) ||
    project.tracks?.some(({ spanId, property }) => spanIds.has(spanId) && property === 'color');

  return project.cast.filter(({ content }) =>
    content.kind === 'media'
      ? !sprite.trails && videoIds.has(content.assetId)
      : content.kind !== 'palette' &&
        !hasVideoVolume &&
        (!sprite.trails || content.kind !== 'animatedGif') &&
        (content.kind !== 'panorama' || (!sprite.trails && !sprite.transform.quad)) &&
        (!hasSourceOffset || content.kind === 'filmLoop' || content.kind === 'animatedGif') &&
        (content.kind !== 'chartNode' || !!sprite.nodeId) &&
        (!hasColor || isStudioSpriteColorEditable(content)),
  );
}

export function applyStudioSpriteChanges(
  graph: Graph,
  project: StudioProjectV1,
  current: SpriteInstance,
  { color, nodeId, editable, pivot, ink, gif, ...changes }: StudioSpriteChanges,
): SpriteInstance {
  if (current.locked && (changes.transform || pivot !== undefined) && changes.locked !== false)
    throw new StorageError(422, 'Unlock the sprite before changing its geometry.');
  const updated = { ...current, ...changes };
  if (
    updated.directToStage !== undefined &&
    project.cast.find(({ id }) => id === updated.castId)?.content.kind !== 'vector'
  ) {
    if (changes.directToStage !== undefined)
      throw new StorageError(422, 'Only vector sprites support Direct to Stage per placement.');
    delete updated.directToStage;
  }
  if (changes.trails === false) delete updated.trails;
  if (changes.matte && ink)
    throw new StorageError(422, 'Choose either Matte or another Ink effect.');
  if (changes.matte || ink === null) delete updated.ink;
  else if (ink !== undefined) {
    updated.ink = { ...ink };
    if (updated.matte) delete updated.matte;
  }
  if (pivot === null) delete updated.pivot;
  else if (pivot !== undefined) updated.pivot = { ...pivot };
  if (
    updated.castId !== current.castId &&
    current.matte !== undefined &&
    changes.matte === undefined
  ) {
    const content = project.cast.find(({ id }) => id === updated.castId)?.content;
    const asset =
      content?.kind === 'asset'
        ? project.assets.find(({ id }) => id === content.assetId)
        : undefined;
    if (!content || !supportsStudioMatte(content, asset)) delete updated.matte;
  }
  if (updated.castId !== current.castId) delete updated.filmLoop;
  if (updated.castId !== current.castId || gif === null) delete updated.gif;
  if (gif != null) updated.gif = { ...gif };
  if (updated.castId !== current.castId || editable === null) delete updated.editable;
  if (editable !== undefined && editable !== null) {
    if (project.cast.find(({ id }) => id === updated.castId)?.content.kind !== 'text')
      throw new StorageError(422, 'Only text sprites support playback editing.');
    updated.editable = editable;
  }
  if (nodeId === null) {
    if (project.cast.find(({ id }) => id === updated.castId)?.content.kind === 'chartNode')
      throw new StorageError(422, 'Chart artwork needs a linked Chart node. Choose another node.');
    delete updated.nodeId;
  } else if (nodeId !== undefined) updated.nodeId = nodeId;
  if (color === null) delete updated.color;
  else if (color !== undefined) {
    const member = project.cast.find(({ id }) => id === updated.castId);
    if (!member || !isStudioSpriteColorEditable(member.content))
      throw new StorageError(422, 'Only shapes, images and videos can have a sprite color.');
    updated.color = color;
  }
  if (
    updated.castId !== current.castId &&
    !studioSpriteCastMemberChoices(project, updated).some(({ id }) => id === updated.castId)
  )
    throw new StorageError(
      422,
      'Choose a Cast member compatible with this sprite’s saved properties.',
    );
  if (updated.castId !== current.castId || (current.editable !== undefined && editable === null)) {
    const blocker = studioEventComparisonRemovalMessage(graph, project, {
      ...project,
      sprites: project.sprites.map((sprite) => (sprite === current ? updated : sprite)),
    });
    if (blocker) throw new StorageError(422, blocker);
  }
  return updated;
}

export function updateStudioSprite(graph: Graph, id: string, changes: StudioSpriteChanges): Graph {
  const studio = editableProject(graph);
  const current = studio.sprites.find((sprite) => sprite.id === id);
  if (!current) throw new StorageError(422, 'Choose a sprite in this project.');
  const updated = applyStudioSpriteChanges(graph, studio, current, changes);
  if (JSON.stringify(updated) === JSON.stringify(current)) return graph;
  const sprites = studio.sprites.map((sprite) => (sprite === current ? updated : sprite));
  return withStudioProject(graph, { ...studio, sprites });
}

export const studioSpriteGroupLimit = 256;
export type StudioSpriteGroupChanges = Partial<Pick<SpriteInstance, 'locked' | 'opacity'>>;

/** Edit authored sprite values together while leaving every placement and driver intact. */
export function updateStudioSpriteGroup(
  graph: Graph,
  spriteIds: readonly string[],
  { locked, opacity }: StudioSpriteGroupChanges,
): Graph {
  const project = editableProject(graph);
  const ids = new Set(spriteIds);
  if (ids.size !== spriteIds.length || ids.size < 2 || ids.size > studioSpriteGroupLimit)
    throw new StorageError(422, `Select 2–${studioSpriteGroupLimit} distinct sprites.`);
  const selected = project.sprites.filter(({ id }) => ids.has(id));
  if (selected.length !== ids.size)
    throw new StorageError(409, 'One or more selected sprites are gone. Select them again.');

  if (opacity !== undefined) {
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1)
      throw new StorageError(422, 'Enter an opacity from 0 to 1.');
    const opacitySpans = new Set(
      project.tracks?.filter(({ property }) => property === 'opacity').map(({ spanId }) => spanId),
    );
    const animated = new Set(
      project.spans.filter(({ id }) => opacitySpans.has(id)).map(({ spriteId }) => spriteId),
    );
    const bound = new Set(
      project.propertyBindings
        ?.filter(({ target }) => target.kind === 'opacity')
        .map(({ spriteId }) => spriteId),
    );
    for (const { id, name } of selected) {
      if (animated.has(id))
        throw new StorageError(422, `“${name}” has opacity keyframes in Score.`);
      if (bound.has(id)) throw new StorageError(422, `“${name}” has a saved opacity binding.`);
    }
  }

  let changed = false;
  const sprites = project.sprites.map((sprite) => {
    if (!ids.has(sprite.id)) return sprite;
    const nextOpacity = opacity ?? sprite.opacity;
    const nextLocked = locked ?? !!sprite.locked;
    if (nextOpacity === sprite.opacity && nextLocked === !!sprite.locked) return sprite;
    changed = true;
    return { ...sprite, opacity: nextOpacity, ...(locked === undefined ? {} : { locked }) };
  });
  return changed ? withStudioProject(graph, { ...project, sprites }) : graph;
}

function spriteLayerDestination(index: number, count: number, order: StudioSpriteOrder) {
  const last = count - 1;
  return {
    forward: Math.min(last, index + 1),
    backward: Math.max(0, index - 1),
    front: last,
    back: 0,
  }[order];
}

export function reviewStudioSpriteLayerRange(
  project: StudioProjectV1,
  spriteId: string,
  order: StudioSpriteOrder,
): string[] | undefined {
  const index = project.sprites.findIndex(({ id }) => id === spriteId);
  if (index < 0) return;
  const destination = spriteLayerDestination(index, project.sprites.length, order);
  return project.sprites
    .slice(Math.min(index, destination), Math.max(index, destination) + 1)
    .map(({ id }) => id);
}

export function reorderStudioSprite(
  graph: Graph,
  spriteId: string,
  order: StudioSpriteOrder,
): Graph {
  const project = editableProject(graph);
  const index = project.sprites.findIndex(({ id }) => id === spriteId);
  if (index < 0) throw new StorageError(422, 'Choose a sprite in this project.');
  const destination = spriteLayerDestination(index, project.sprites.length, order);
  if (destination === index) return graph;

  const sprites = [...project.sprites];
  const [sprite] = sprites.splice(index, 1);
  sprites.splice(destination, 0, sprite);
  return withStudioProject(graph, { ...project, sprites });
}

/** Remove span-owned tracks and Behaviors even when a containing object is removed. */
export function filterStudioSpans(
  project: StudioProjectV1,
  keep: (span: ScoreSpan) => boolean,
): StudioProjectV1 {
  const spans = project.spans.filter(keep);
  if (spans.length === project.spans.length) return project;
  const retained = new Set(spans.map(({ id }) => id));
  return {
    ...project,
    spans,
    ...(project.tracks
      ? { tracks: project.tracks.filter(({ spanId }) => retained.has(spanId)) }
      : {}),
    ...(project.behaviorInstances
      ? {
          behaviorInstances: project.behaviorInstances.filter(
            ({ spanId }) => spanId === undefined || retained.has(spanId),
          ),
        }
      : {}),
  };
}

export function removeStudioSprite(graph: Graph, spriteId: string): Graph {
  if (!Object.hasOwn(graph.diagram.settings, 'studio')) return graph;
  const project = editableProject(graph);
  const index = project.sprites.findIndex(({ id }) => id === spriteId);
  if (index < 0) return graph;
  const sender = studioMessageRecipientSource(
    project,
    getBehaviorLibrary(graph).definitions,
    spriteId,
  );
  const sprites = project.sprites.filter(({ id }) => id !== spriteId);
  const { propertyBindings, ...remainingProject } = filterStudioSpans(
    project,
    (span) => span.spriteId !== spriteId,
  );
  const retainedBindings = propertyBindings?.filter((binding) => binding.spriteId !== spriteId);
  const updated = {
    ...remainingProject,
    sprites,
    ...(retainedBindings?.length ? { propertyBindings: retainedBindings } : {}),
    ...(remainingProject.behaviorInstances
      ? {
          behaviorInstances: remainingProject.behaviorInstances.filter(
            (binding) => binding.spriteId !== spriteId,
          ),
        }
      : {}),
  };
  const recipientMessage =
    sender &&
    (sender.role === 'message recipient'
      ? `“${sender.name}” sends messages to this sprite. Choose a different recipient or remove the Behavior attachment first.`
      : `“${sender.name}” uses this sprite for ${sender.role === 'timer target' ? 'a timer' : 'movement or geometry'}. Choose a different sprite or remove the Behavior attachment first.`);
  const eventMessage = studioEventComparisonRemovalMessage(graph, project, updated);
  if (recipientMessage || eventMessage)
    throw new StudioDocumentError(
      422,
      'STUDIO_SPRITE_IN_USE',
      `diagram.settings.studio.sprites.${index}`,
      [recipientMessage, eventMessage].filter(Boolean).join(' '),
    );
  return withStudioProject(graph, updated);
}

export function placeStudioMember(
  graph: Graph,
  castId: string,
  position: StudioImagePosition,
  placement: Partial<
    Pick<
      SpriteInstance,
      'id' | 'name' | 'nodeId' | 'matte' | 'ink' | 'trails' | 'pivot' | 'gif' | 'directToStage'
    >
  > = {},
) {
  const studio = editableProject(graph);
  const cast = studio.cast.find(({ id }) => id === castId);
  if (!cast) throw new StorageError(422, 'Choose a member from this project’s Cast.');
  if (cast.content.kind === 'palette')
    throw new StorageError(422, 'Choose this palette in the Palette channel in Score.');
  if (placement.gif && cast.content.kind !== 'animatedGif')
    throw new StorageError(422, 'Only animated GIF sprites have GIF playback settings.');
  if (placement.directToStage !== undefined && cast.content.kind !== 'vector')
    throw new StorageError(422, 'Only vector sprites support Direct to Stage per placement.');
  if (cast.content.kind === 'asset') return placeStudioImage(graph, castId, position, placement);
  const mediaId = cast.content.kind === 'media' ? cast.content.assetId : undefined;
  const media = studio.mediaAssets?.find(({ id }) => id === mediaId);
  if (media?.kind === 'audio') throw new StorageError(422, 'Place audio on its Score track.');
  const reference = studio.sprites.find((sprite) => sprite.castId === castId);
  const intrinsicSize = 'intrinsicSize' in cast.content ? cast.content.intrinsicSize : undefined;
  let size =
    cast.content.kind === 'filmLoop'
      ? cast.content.bounds
      : (intrinsicSize ?? reference?.transform);
  if (cast.content.kind === 'panorama') size = cast.content;
  if (cast.content.kind === 'animatedGif') {
    const first = cast.content.frames[0].assetId;
    size = studio.assets.find(({ id }) => id === first);
  }
  if (media) {
    const scale = Math.min(1, 480 / Math.max(media.widthPx, media.heightPx));
    size = { widthPx: media.widthPx * scale, heightPx: media.heightPx * scale };
  }
  const nodeId =
    placement.nodeId ?? (cast.content.kind === 'chartNode' ? reference?.nodeId : undefined);
  if (cast.content.kind === 'chartNode' && !nodeId)
    throw new StorageError(422, 'Choose a Cast member with a Chart node to show.');
  const sprite: SpriteInstance = {
    id: placement.id ?? crypto.randomUUID(),
    castId,
    name: placement.name ?? cast.name,
    ...(placement.matte === undefined ? {} : { matte: placement.matte }),
    ...(placement.directToStage !== undefined && { directToStage: placement.directToStage }),
    ...(placement.trails && { trails: true }),
    ...(placement.ink && { ink: { ...placement.ink } }),
    ...(placement.gif && { gif: { ...placement.gif } }),
    ...(placement.pivot === undefined ? {} : { pivot: { ...placement.pivot } }),
    ...(nodeId === undefined ? {} : { nodeId }),
    transform: studioPlacementTransform(
      position,
      position.widthPx ?? size?.widthPx ?? 180,
      position.heightPx ?? size?.heightPx ?? 80,
    ),
    opacity: 1,
  };
  return {
    graph: withStudioProject(graph, { ...studio, sprites: [...studio.sprites, sprite] }),
    spriteId: sprite.id,
  };
}

export function addStudioSpan(
  graph: Graph,
  spriteId: string,
  channelId: string,
  firstFrame?: number,
  stillDurationFrames?: number,
) {
  const studio = editableProject(graph);
  const channel = studio.channels.find(({ id }) => id === channelId);
  const scene = studio.scenes.find(({ id }) => id === channel?.sceneId);
  if (!scene) throw new StorageError(422, 'Choose a Score channel.');
  const sprite = studio.sprites.find(({ id }) => id === spriteId);
  const length = spriteSpanDuration(studio, sprite, stillDurationFrames) ?? defaultSpanFrames;
  const visibleChannels = new Set(
    studio.channels.filter(({ sceneId }) => sceneId === scene.id).map(({ id }) => id),
  );
  const intervals = studio.spans
    .filter(
      (span) =>
        span.channelId === channelId ||
        (span.spriteId === spriteId && visibleChannels.has(span.channelId)),
    )
    .sort((a, b) => a.firstFrame - b.firstFrame);
  let start = firstFrame ?? 0;
  let end = scene.frameCount;
  if (firstFrame === undefined) {
    for (const interval of intervals) {
      if (start + length <= interval.firstFrame) break;
      start = Math.max(start, interval.endFrame);
    }
  } else {
    if (!Number.isSafeInteger(start) || start < 0 || start >= scene.frameCount)
      throw new StorageError(422, 'Choose a frame within the Score scene.');
    for (const interval of intervals) {
      if (interval.endFrame <= start) continue;
      if (interval.firstFrame <= start)
        throw new StorageError(
          422,
          `Score frame ${start} is occupied by a span on this channel or sprite.`,
        );
      end = interval.firstFrame;
      break;
    }
  }
  const span: ScoreSpan = {
    id: crypto.randomUUID(),
    spriteId,
    channelId,
    firstFrame: start,
    endFrame: Math.min(end, start + length),
  };
  return {
    graph: withStudioProject(graph, { ...studio, spans: [...studio.spans, span] }),
    spanId: span.id,
  };
}

function spriteSpanDuration(
  studio: StudioProjectV1,
  sprite?: SpriteInstance,
  stillDurationFrames?: number,
) {
  const member = studio.cast.find(({ id }) => id === sprite?.castId);
  if (member?.content.kind === 'filmLoop') return member.content.source.scene.frameCount;
  if (member?.content.kind === 'animatedGif')
    return studioGifFrameCount(member.content, sprite?.gif);
  const assetId = member?.content.kind === 'media' ? member.content.assetId : undefined;
  const media = studio.mediaAssets?.find(({ id }) => id === assetId);
  return media?.kind === 'video'
    ? studioMediaFrameCount(media)
    : readStudioStillSpanDuration(stillDurationFrames);
}

export function placeStudioSpriteAtPlayhead(
  graph: Graph,
  spriteId: string,
  target: StudioStageScoreTarget,
  ids?: { spanId: string; newChannelId?: string },
) {
  const prepared = ensureStudioScene(graph);
  const studio = editableProject(prepared);
  const scene = target.sceneId
    ? studio.scenes.find(({ id }) => id === target.sceneId)
    : studio.scenes[0];
  if (!scene) throw new StorageError(422, 'Choose a Score scene for this sprite.');
  const sprite = studio.sprites.find(({ id }) => id === spriteId);
  if (!sprite) throw new StorageError(422, 'Choose a sprite in this project.');
  const hasPlacement = studio.spans.some((span) => span.spriteId === spriteId);
  if (hasPlacement && !target.allowAdditionalSpan)
    throw new StorageError(422, 'This sprite already has a placement in Score.');
  const { frame } = target;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= scene.frameCount)
    throw new StorageError(422, 'Choose a frame within the Score scene.');
  const sceneChannels = studio.channels.filter(({ sceneId }) => sceneId === scene.id);
  const active = studio.spans.filter(
    ({ firstFrame, endFrame }) => firstFrame <= frame && frame < endFrame,
  );
  const spriteSceneChannels = hasPlacement ? new Set(sceneChannels.map(({ id }) => id)) : undefined;
  const isSameSpriteInScene = ({ spriteId: id, channelId }: ScoreSpan) =>
    id === spriteId && spriteSceneChannels?.has(channelId);
  if (hasPlacement && active.some(isSameSpriteInScene))
    throw new StorageError(422, `This sprite already has a placement at Score frame ${frame}.`);
  const occupied = new Set(active.map(({ channelId }) => channelId));
  const available = sceneChannels.filter(
    ({ id }) => !occupied.has(id) && !target.visibility?.hiddenChannelIds.has(id),
  );
  const channel =
    available.find(({ id }) => id === target.channelId) ??
    available.find(({ id }) => id === target.visibility?.soloChannelId) ??
    available.find(({ id }) => id === target.selectedSpriteChannelId) ??
    available[0];
  const channelId = channel?.id ?? ids?.newChannelId ?? crypto.randomUUID();
  const channels = channel
    ? studio.channels
    : [...studio.channels, { id: channelId, sceneId: scene.id, name: sprite.name }];
  const duration = spriteSpanDuration(
    studio,
    sprite,
    target.stillDurationFrames ?? (hasPlacement ? defaultSpanFrames : undefined),
  );
  const endFrame = studio.spans.reduce(
    (end, item) =>
      item.firstFrame > frame && (item.channelId === channelId || isSameSpriteInScene(item))
        ? Math.min(end, item.firstFrame)
        : end,
    duration === undefined ? scene.frameCount : Math.min(scene.frameCount, frame + duration),
  );
  const span: ScoreSpan = {
    id: ids?.spanId ?? crypto.randomUUID(),
    spriteId,
    channelId,
    firstFrame: frame,
    endFrame,
    ...(target.moveable !== undefined && { moveable: target.moveable }),
  };
  let sprites = studio.sprites;
  if (channel && !hasPlacement) {
    const higherChannels = new Set(
      sceneChannels.slice(sceneChannels.indexOf(channel) + 1).map(({ id }) => id),
    );
    const foreground = new Set(
      active
        .filter(({ channelId }) => higherChannels.has(channelId))
        .map(({ spriteId }) => spriteId),
    );
    const before = sprites.findIndex(({ id }) => foreground.has(id));
    const index = sprites.indexOf(sprite);
    if (before >= 0 && before < index) {
      sprites = [...sprites];
      sprites.splice(index, 1);
      sprites.splice(before, 0, sprite);
    }
  }
  return {
    graph: withStudioProject(prepared, {
      ...studio,
      sprites,
      channels,
      spans: [...studio.spans, span],
    }),
    spanId: span.id,
    channelId,
    sceneId: scene.id,
  };
}

export function updateStudioSpan(graph: Graph, spanId: string, range: ScoreRange): Graph {
  const studio = editableProject(graph);
  if (!studio.spans.some(({ id }) => id === spanId))
    throw new StorageError(422, 'Choose a span in this Score.');
  return replaceStudioSpanRanges(graph, studio, new Map([[spanId, range]]));
}

export function updateStudioSpanVolume(graph: Graph, spanId: string, mediaVolume: number): Graph {
  const studio = editableProject(graph);
  const span = studio.spans.find(({ id }) => id === spanId);
  if (!span) throw new StorageError(422, 'Choose a video span in this Score.');
  validateStudioMediaVolume(mediaVolume, 'diagram.settings.studio.spans.mediaVolume');
  if (span.mediaVolume === mediaVolume) return graph;
  return withStudioProject(graph, {
    ...studio,
    spans: studio.spans.map((item) => (item === span ? { ...span, mediaVolume } : item)),
  });
}

function replaceStudioSpanRanges(
  graph: Graph,
  studio: StudioProjectV1,
  ranges: ReadonlyMap<string, ScoreRange>,
): Graph {
  let changed = false;
  const shifts = new Map<string, number>();
  const spans = studio.spans.map((span) => {
    const range = ranges.get(span.id);
    if (!range) return span;
    const { channelId, firstFrame, endFrame, moveable, castFrames, sourceOffsetFrames } = range;
    if (
      span.channelId === channelId &&
      span.firstFrame === firstFrame &&
      span.endFrame === endFrame &&
      (sourceOffsetFrames === undefined || sourceOffsetFrames === span.sourceOffsetFrames) &&
      (castFrames === undefined || castFrames === span.castFrames) &&
      (moveable === undefined || moveable === span.moveable)
    )
      return span;
    changed = true;
    const updated = {
      ...span,
      channelId,
      firstFrame,
      endFrame,
      ...(castFrames !== undefined && { castFrames }),
      ...(moveable !== undefined && { moveable }),
    };
    if (sourceOffsetFrames === 0) delete updated.sourceOffsetFrames;
    else if (sourceOffsetFrames !== undefined) updated.sourceOffsetFrames = sourceOffsetFrames;
    const delta = firstFrame - span.firstFrame;
    if (
      delta &&
      delta === endFrame - span.endFrame &&
      (span.sourceOffsetFrames ?? 0) === (updated.sourceOffsetFrames ?? 0)
    )
      shifts.set(span.id, delta);
    return updated;
  });
  return changed
    ? withStudioProject(graph, shiftMediaWaits({ ...studio, spans }, 'video', shifts))
    : graph;
}

/** A straight placement move preserves the wait's source position. A trim
 * leaves its Score frame fixed and validation checks the new source range. */
export function shiftMediaWaits(
  studio: StudioProjectV1,
  target: 'audio' | 'video',
  shifts: ReadonlyMap<string, number>,
): StudioProjectV1 {
  if (!shifts.size || !studio.cues) return studio;
  return {
    ...studio,
    cues: studio.cues.map((cue) => {
      const { action } = cue;
      if (action.kind !== 'waitMedia' || action.target !== target) return cue;
      const delta = shifts.get(action.targetId);
      return delta ? { ...cue, frame: cue.frame + delta } : cue;
    }),
  };
}

export function updateStudioSpanRanges(
  graph: Graph,
  sceneId: string,
  edits: readonly StudioSpanRangeEdit[],
  path = 'spanRanges',
): Graph {
  const studio = editableProject(graph);
  const { ranges } = readStudioSpanRangeGroup(studio, sceneId, edits, path);
  return replaceStudioSpanRanges(graph, studio, ranges);
}

interface CheckedSpanRange extends ScoreRange {
  span: ScoreSpan;
  editIndex: number;
}

function invalidSpanRange(path: string, message: string): never {
  throw new StudioDocumentError(422, 'STUDIO_INVALID_INPUT', path, message);
}

function readStudioSpanRangeGroup(
  studio: StudioProjectV1,
  sceneId: string,
  edits: readonly StudioSpanRangeEdit[],
  path: string,
) {
  const scene = studio.scenes.find(({ id }) => id === sceneId);
  if (!scene) invalidSpanRange(`${path}.sceneId`, 'Choose a scene in this Score.');
  if (edits.length < 1 || edits.length > studioSpanRangeEditLimit)
    invalidSpanRange(`${path}.edits`, `Provide 1–${studioSpanRangeEditLimit} span range edits.`);

  const channels = new Set(
    studio.channels.filter((channel) => channel.sceneId === sceneId).map(({ id }) => id),
  );
  const spans = new Map(
    studio.spans.filter(({ channelId }) => channels.has(channelId)).map((span) => [span.id, span]),
  );
  const ranges = new Map<string, CheckedSpanRange>();
  for (const [editIndex, edit] of edits.entries()) {
    const { spanId, channelId, firstFrame, endFrame, moveable } = edit;
    const span = spans.get(spanId);
    const editPath = `${path}.edits.${editIndex}`;
    if (!span) invalidSpanRange(`${editPath}.spanId`, 'Choose a span in this scene.');
    if (ranges.has(spanId))
      invalidSpanRange(`${editPath}.spanId`, 'Edit each span once per group.');
    if (!channels.has(channelId))
      invalidSpanRange(`${editPath}.channelId`, 'Choose a destination channel in this scene.');
    ranges.set(spanId, {
      span,
      editIndex,
      channelId,
      firstFrame,
      endFrame,
      moveable,
      castFrames: edit.castFrames,
      sourceOffsetFrames: edit.sourceOffsetFrames,
    });
  }
  return { scene, ranges };
}

function scaleStudioSpanTrack(
  track: StudioTrack,
  range: CheckedSpanRange,
  path: string,
): StudioTrack {
  const oldLastFrame = range.span.endFrame - range.span.firstFrame - 1;
  const newLastFrame = range.endFrame - range.firstFrame - 1;
  if (oldLastFrame === 0 || oldLastFrame === newLastFrame) return track;
  const oldExtent = BigInt(oldLastFrame);
  const newExtent = BigInt(newLastFrame);
  const frames = new Set<number>();
  const keyframes = track.keyframes.map((keyframe) => {
    // Double the numerator and denominator to round half up without floating-point loss.
    const frame = Number((2n * BigInt(keyframe.frame) * newExtent + oldExtent) / (2n * oldExtent));
    if (frames.has(frame))
      throw new StudioDocumentError(
        422,
        'STUDIO_KEYFRAME_COLLISION',
        `${path}.edits.${range.editIndex}`,
        `Scaling would move multiple ${track.property} keyframes to frame ${range.firstFrame + frame}. Choose a longer range.`,
      );
    frames.add(frame);
    return frame === keyframe.frame ? keyframe : { ...keyframe, frame };
  });
  return { ...track, keyframes };
}

export function scaleStudioSpanRanges(
  graph: Graph,
  sceneId: string,
  edits: readonly StudioSpanRangeEdit[],
  path = 'spanRanges',
): Graph {
  const studio = editableProject(graph);
  const { scene, ranges } = readStudioSpanRangeGroup(studio, sceneId, edits, path);
  for (const { editIndex, firstFrame, endFrame } of ranges.values()) {
    const editPath = `${path}.edits.${editIndex}`;
    if (!Number.isSafeInteger(firstFrame) || firstFrame < 0 || firstFrame >= scene.frameCount)
      invalidSpanRange(`${editPath}.firstFrame`, 'Choose a start frame within the Score scene.');
    if (!Number.isSafeInteger(endFrame) || endFrame <= firstFrame || endFrame > scene.frameCount)
      invalidSpanRange(
        `${editPath}.endFrame`,
        'Choose an end frame after the start within the Score scene.',
      );
  }
  for (const range of ranges.values()) {
    const original = range.span.castFrames;
    if (!original?.length) continue;
    // Scale exposures as half-open intervals. Rounding a boundary onto
    // either neighbour would silently discard an original.
    const before = BigInt(range.span.endFrame - range.span.firstFrame);
    const after = BigInt(range.endFrame - range.firstFrame);
    if (before === after) continue;
    let last = -1;
    range.castFrames = original.map((change) => {
      const { frame } = change;
      const shifted = Number((2n * BigInt(frame) * after + before) / (2n * before));
      if (shifted <= last || (frame > 0 && shifted === 0) || shifted >= Number(after))
        throw new StudioDocumentError(
          422,
          'STUDIO_KEYFRAME_COLLISION',
          `${path}.edits.${range.editIndex}`,
          'Scaling would hide a Cast frame. Choose a longer range.',
        );
      last = shifted;
      return { ...change, frame: shifted };
    });
  }
  if (!studio.tracks) return replaceStudioSpanRanges(graph, studio, ranges);
  const tracks = studio.tracks.map((track) => {
    const range = ranges.get(track.spanId);
    return range ? scaleStudioSpanTrack(track, range, path) : track;
  });
  return replaceStudioSpanRanges(graph, { ...studio, tracks }, ranges);
}

export function addStudioKeyframe(
  graph: Graph,
  spanId: string,
  property: StudioTrack['property'],
  input: StudioKeyframeInput,
  keyframeId: string = crypto.randomUUID(),
): Graph {
  const studio = editableProject(graph);
  const tracks = studio.tracks ?? [];
  const track = tracks.find((item) => item.spanId === spanId && item.property === property);
  const keyframe = { ...input, id: keyframeId };
  return withStudioProject(graph, {
    ...studio,
    tracks: track
      ? tracks.map((item) =>
          item === track ? { ...item, keyframes: [...item.keyframes, keyframe] } : item,
        )
      : [...tracks, { id: crypto.randomUUID(), spanId, property, keyframes: [keyframe] }],
  });
}

export function updateStudioKeyframe(
  graph: Graph,
  trackId: string,
  keyframeId: string,
  input: StudioKeyframeInput,
): Graph {
  const studio = editableProject(graph);
  const tracks = studio.tracks ?? [];
  const track = tracks.find(({ id }) => id === trackId);
  const keyframe = track?.keyframes.find(({ id }) => id === keyframeId);
  if (!track || !keyframe) throw new StorageError(422, 'Choose a keyframe on this Score track.');
  const easing = input.easing ?? keyframe.easing;
  const curvature = input.curvature === undefined ? keyframe.curvature : input.curvature;
  if (
    keyframe.frame === input.frame &&
    (keyframe.easing ?? 'linear') === (easing ?? 'linear') &&
    keyframe.curvature === curvature &&
    JSON.stringify(keyframe.value) === JSON.stringify(input.value)
  )
    return graph;
  return withStudioProject(graph, {
    ...studio,
    tracks: tracks.map((item) =>
      item === track
        ? {
            ...item,
            keyframes: item.keyframes.map((current) =>
              current === keyframe
                ? {
                    id: current.id,
                    frame: input.frame,
                    value: input.value,
                    ...(easing === undefined ? {} : { easing }),
                    ...(curvature === undefined ? {} : { curvature }),
                  }
                : current,
            ),
          }
        : item,
    ),
  });
}

export function removeStudioKeyframe(graph: Graph, trackId: string, keyframeId: string): Graph {
  const studio = editableProject(graph);
  const tracks = studio.tracks ?? [];
  const track = tracks.find(({ id }) => id === trackId);
  if (!track?.keyframes.some(({ id }) => id === keyframeId))
    throw new StorageError(422, 'Choose a keyframe on this Score track.');
  const keyframes = track.keyframes.filter(({ id }) => id !== keyframeId);
  return withStudioProject(graph, {
    ...studio,
    tracks: keyframes.length
      ? tracks.map((item) => (item === track ? { ...item, keyframes } : item))
      : tracks.filter((item) => item !== track),
  });
}
