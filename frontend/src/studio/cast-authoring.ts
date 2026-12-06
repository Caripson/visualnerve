import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { placeStudioMember, withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioCastContent,
  type CastContent,
  type CastMember,
  type SpriteInstance,
  type StudioProjectV1,
} from './document';
import { removeUnusedStudioAsset } from './images';
import { removeUnusedStudioMediaAsset } from './media-assets';

export type StudioCastOriginalReference = Extract<CastContent, { kind: 'asset' | 'media' }>;

function releaseStudioCastOriginals(
  project: StudioProjectV1,
  originals: readonly StudioCastOriginalReference[],
): StudioProjectV1 {
  let { assets, mediaAssets } = project;
  for (const { kind, assetId } of originals) {
    if (kind === 'asset' && assets.some(({ id }) => id === assetId))
      assets = removeUnusedStudioAsset(assets, project.cast, assetId);
    if (kind === 'media' && mediaAssets?.some(({ id }) => id === assetId))
      mediaAssets = removeUnusedStudioMediaAsset(mediaAssets, project.cast, assetId);
  }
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
  if (
    previous?.name === member.name &&
    JSON.stringify(previous.content) === JSON.stringify(member.content)
  )
    return graph;
  const cast = [...project.cast];
  if (index < 0) cast.push(structuredClone(member));
  else cast[index] = structuredClone(member);
  const next = { ...project, cast };
  const original = previous?.content;
  if (
    (original?.kind === 'asset' || original?.kind === 'media') &&
    (member.content.kind !== original.kind || member.content.assetId !== original.assetId)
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
  deferredReleases?: StudioCastOriginalReference[],
): Graph {
  const project = getStudioProject(graph);
  if (!project) throw new StorageError(422, 'Open a supported Studio project first.');
  return saveCastMember(graph, project, member, deferredReleases);
}

export function updateStudioCastContent(graph: Graph, id: string, content: CastContent): Graph {
  const { project, member } = castMember(graph, id);
  return saveCastMember(graph, project, { ...member, content });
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
  if (project.sprites.some(({ castId }) => castId === id))
    throw new StorageError(422, 'Remove the sprites that use this Cast member before deleting it.');
  if (project.audioClips?.some(({ castId }) => castId === id))
    throw new StorageError(
      422,
      'Remove the Score clips that use this Cast member before deleting it.',
    );

  const cast = project.cast.filter((item) => item !== member);
  const assets =
    member.content.kind === 'asset'
      ? removeUnusedStudioAsset(project.assets, cast, member.content.assetId)
      : project.assets;
  const mediaAssets =
    member.content.kind === 'media'
      ? removeUnusedStudioMediaAsset(project.mediaAssets ?? [], cast, member.content.assetId)
      : project.mediaAssets;
  return withStudioProject(graph, {
    ...project,
    cast,
    assets,
    ...(mediaAssets ? { mediaAssets } : {}),
  });
}
