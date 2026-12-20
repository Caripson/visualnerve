import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { placeStudioMember, withStudioProject } from './authoring';
import { studioEventComparisonRemovalMessage } from './behavior-event-usage';
import {
  emptyStudioProject,
  getStudioProject,
  isStudioCastFrameContent,
  studioCastImageIds,
  studioCastMediaIds,
  supportsStudioMatte,
  studioFilmLoopCastIds,
  validateStudioCastContent,
  type CastContent,
  type CastMember,
  type SpriteInstance,
  type StudioProjectV1,
} from './document';
import { removeStudioCastMatte, removeUnusedStudioAssets } from './images';
import { removeUnusedStudioMediaAssets } from './media-assets';
import { createMediaWaitResolver } from './score-media-waits';
import { alignRegisteredBodies } from './sprite-registration';

type StudioCastOriginalReference = Extract<
  CastContent,
  { kind: 'asset' | 'media' | 'animatedGif' | 'panorama' }
>;

export interface StudioCastOriginalBatch {
  source: () => StudioProjectV1 | undefined;
  releasedOriginals: StudioCastOriginalReference[];
}

function releaseStudioCastOriginals(
  project: StudioProjectV1,
  originals: readonly StudioCastOriginalReference[],
): StudioProjectV1 {
  const assets = removeUnusedStudioAssets(
    project.assets,
    project.cast,
    originals.flatMap(studioCastImageIds),
  );
  const mediaAssets =
    project.mediaAssets &&
    removeUnusedStudioMediaAssets(
      project.mediaAssets,
      project.cast,
      originals.flatMap(studioCastMediaIds),
    );
  if (assets === project.assets && mediaAssets === project.mediaAssets) return project;
  return { ...project, assets, ...(mediaAssets ? { mediaAssets } : {}) };
}

export function pruneReleasedStudioCastOriginals(
  graph: Graph,
  originals: readonly StudioCastOriginalReference[],
): Graph {
  if (!originals.length) return graph;
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const next = releaseStudioCastOriginals(project, originals);
  return next === project ? graph : withStudioProject(graph, next);
}

function castMember(graph: Graph, id: string) {
  const project = getStudioProject(graph);
  const member = project?.cast.find((item) => item.id === id);
  if (!project || !member) throw new StorageError(422, 'Choose a member from this project’s Cast.');
  return { project, member };
}

function requireUnusedPalette(project: StudioProjectV1, id: string) {
  if (project.paletteCastId === id || project.palettePoints?.some((point) => point.castId === id))
    throw new StorageError(422, 'Remove this palette from the Palette channel in Score first.');
}

function saveCastMember(
  graph: Graph,
  project: StudioProjectV1,
  member: CastMember,
  deferredReleases?: StudioCastOriginalReference[],
): Graph {
  const index = project.cast.findIndex(({ id }) => id === member.id);
  validateStudioCastContent(
    member.content,
    `diagram.settings.studio.cast.${index < 0 ? project.cast.length : index}.content`,
  );
  const previous = project.cast[index];
  if (previous?.content.kind === 'palette' && member.content.kind !== 'palette')
    requireUnusedPalette(project, member.id);
  if (
    previous?.name === member.name &&
    JSON.stringify(previous.content) === JSON.stringify(member.content)
  )
    return graph;
  const cast = [...project.cast];
  if (index < 0) cast.push(structuredClone(member));
  else cast[index] = structuredClone(member);
  const next = alignRegisteredBodies(project, { ...project, cast }, member.id);
  const original = previous?.content;
  // The cue editor moves one point at a time, possibly across other points.
  // Match by source time since names can be empty or repeated.
  if (
    project.cues?.length &&
    original?.kind === 'media' &&
    member.content.kind === 'media' &&
    original.assetId === member.content.assetId &&
    original.cuePoints?.length &&
    original.cuePoints.length === member.content.cuePoints?.length
  ) {
    const before = new Set(original.cuePoints.map((p) => p.timeMs));
    const after = new Set(member.content.cuePoints.map((p) => p.timeMs));
    const removed = [...before].filter((ms) => !after.has(ms));
    if (removed.length === 1) {
      const cuePointMs = [...after].find((ms) => !before.has(ms))!;
      const resolve = createMediaWaitResolver(project);
      next.cues = project.cues.map((cue) => {
        const { action } = cue;
        if (
          action.kind !== 'waitMedia' ||
          action.cuePointMs !== removed[0] ||
          resolve(cue, action)?.castId !== member.id
        )
          return cue;
        return { ...cue, action: { ...action, cuePointMs } };
      });
    }
  }
  if (original && isStudioCastFrameContent(original)) {
    const content = member.content;
    const asset =
      content.kind === 'asset'
        ? project.assets.find(({ id }) => id === content.assetId)
        : undefined;
    if (!supportsStudioMatte(content, asset))
      next.sprites = removeStudioCastMatte(project.sprites, member.id, project.spans);
  }
  if (
    original?.kind === 'text' &&
    (member.content.kind !== 'text' || member.content.editable !== original.editable)
  ) {
    // Changing the shared field setting resets playback editing on all its placements.
    next.sprites = project.sprites.map((sprite) => {
      if (sprite.castId !== member.id || sprite.editable === undefined) return sprite;
      const { editable, ...inherited } = sprite;
      return inherited;
    });
    const blocker = studioEventComparisonRemovalMessage(graph, project, next);
    if (blocker) throw new StorageError(422, blocker);
  }
  if (
    original?.kind === 'animatedGif' ||
    original?.kind === 'panorama' ||
    original?.kind === 'media' ||
    (original?.kind === 'asset' &&
      (member.content.kind !== original.kind || member.content.assetId !== original.assetId))
  ) {
    if (!deferredReleases)
      return withStudioProject(graph, releaseStudioCastOriginals(next, [original]));
    deferredReleases.push(original);
  }
  return withStudioProject(graph, next);
}

export function upsertStudioCastMember(
  graph: Graph,
  member: CastMember,
  batch?: StudioCastOriginalBatch,
): Graph {
  let project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const { content } = member;
  // Replacement and removal can release an original before a later action reuses it.
  if (batch && content.kind !== 'media') {
    let assets = project.assets;
    for (const id of new Set(studioCastImageIds(content)))
      assets = reuseBatchOriginal(assets, id, () => batch.source()?.assets);
    if (assets !== project.assets) project = { ...project, assets };
  } else if (batch && content.kind === 'media') {
    const current = project.mediaAssets ?? [];
    let mediaAssets = current;
    for (const id of new Set(studioCastMediaIds(content)))
      mediaAssets = reuseBatchOriginal(mediaAssets, id, () => batch.source()?.mediaAssets);
    if (mediaAssets !== current) project = { ...project, mediaAssets };
  }
  return saveCastMember(graph, project, member, batch?.releasedOriginals);
}

function reuseBatchOriginal<T extends { id: string }>(
  current: T[],
  assetId: string,
  readSaved: () => T[] | undefined,
): T[] {
  if (current.some(({ id }) => id === assetId)) return current;
  const saved = readSaved();
  const original = saved?.find(({ id }) => id === assetId);
  if (!saved || !original) return current;

  const byId = new Map(current.map((asset) => [asset.id, asset]));
  byId.set(assetId, original);
  const next: T[] = [];
  for (const { id } of saved) {
    const retained = byId.get(id);
    if (retained) {
      next.push(retained);
      byId.delete(id);
    }
  }
  return [...next, ...byId.values()];
}

export function updateStudioCastContent(graph: Graph, id: string, content: CastContent): Graph {
  const { project, member } = castMember(graph, id);
  return saveCastMember(graph, project, { ...member, content });
}

export function saveStudioPalette(graph: Graph, member: CastMember, expected?: CastMember): Graph {
  const project = Object.hasOwn(graph.diagram.settings, 'studio')
    ? getStudioProject(graph)
    : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  if (member.content.kind !== 'palette') throw new StorageError(422, 'Choose a color palette.');
  const current = project.cast.find(({ id }) => id === member.id);
  if (
    expected
      ? current?.content.kind !== 'palette' ||
        expected.content.kind !== 'palette' ||
        expected.id !== member.id ||
        expected.name !== current.name ||
        JSON.stringify(expected.content.colors) !== JSON.stringify(current.content.colors)
      : current
  )
    throw new StorageError(409, 'The saved palette changed. Reopen it before saving.');
  return saveCastMember(graph, project, { ...member, name: member.name.trim() });
}

export function addStudioStageMember(
  graph: Graph,
  {
    name,
    content,
    position,
  }: {
    name: string;
    content: Extract<CastContent, { kind: 'text' | 'shape' | 'button' }>;
    position: Pick<SpriteInstance['transform'], 'xPx' | 'yPx' | 'widthPx' | 'heightPx'>;
  },
): { graph: Graph; castId: string; spriteId: string } {
  const project = Object.hasOwn(graph.diagram.settings, 'studio')
    ? getStudioProject(graph)
    : emptyStudioProject();
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  const castId = crypto.randomUUID();
  const { widthPx, heightPx } = position;
  const original =
    content.kind === 'shape' || Object.hasOwn(content, 'intrinsicSize')
      ? content
      : { ...content, intrinsicSize: { widthPx, heightPx } };
  const withMember = saveCastMember(graph, project, {
    id: castId,
    name: name.trim(),
    content: original,
  });
  return { ...placeStudioMember(withMember, castId, position), castId };
}

export function renameStudioCastMember(graph: Graph, id: string, name: string): Graph {
  const { project, member } = castMember(graph, id);
  const nextName = name.trim();
  if (!nextName) throw new StorageError(422, 'Enter a Cast member name.');
  if (nextName === member.name) return graph;
  return withStudioProject(graph, {
    ...project,
    cast: project.cast.map((item) => (item === member ? { ...item, name: nextName } : item)),
  });
}

export function deleteStudioCastMember(graph: Graph, id: string): Graph {
  const { project, member } = castMember(graph, id);
  if (member.content.kind === 'palette') requireUnusedPalette(project, id);
  const masked = project.sprites.find(({ ink }) => ink?.kind === 'mask' && ink.castId === id);
  if (masked)
    throw new StorageError(
      422,
      `Change the mask on “${masked.name}” in Inspector before deleting this Cast member.`,
    );
  if (project.sprites.some(({ castId }) => castId === id))
    throw new StorageError(422, 'Remove the sprites that use this Cast member before deleting it.');
  if (project.spans.some((span) => span.castFrames?.some((key) => key.castId === id)))
    throw new StorageError(
      422,
      'Replace the Score frames that use this Cast image before deleting it.',
    );
  const owner = project.cast.find(
    ({ content }) => content.kind === 'filmLoop' && studioFilmLoopCastIds(content.source).has(id),
  );
  if (owner)
    throw new StorageError(
      422,
      `Replace this member in the Film Loop “${owner.name}” before deleting it.`,
    );
  if (project.audioClips?.some(({ castId }) => castId === id))
    throw new StorageError(
      422,
      'Remove the Score clips that use this Cast member before deleting it.',
    );

  if (project.castBehaviors?.some(({ castId }) => castId === id))
    throw new StorageError(422, 'Detach the Behaviors on this Cast member before deleting it.');
  const cast = project.cast.filter((item) => item !== member);
  const blocker = studioEventComparisonRemovalMessage(graph, project, { ...project, cast });
  if (blocker) throw new StorageError(422, blocker);
  const { content } = member;
  const next = { ...project, cast };
  return withStudioProject(
    graph,
    content.kind === 'asset' ||
      content.kind === 'media' ||
      content.kind === 'animatedGif' ||
      content.kind === 'panorama'
      ? releaseStudioCastOriginals(next, [content])
      : next,
  );
}
