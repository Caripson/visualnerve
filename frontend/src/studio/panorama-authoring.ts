import { StorageError } from '../model/errors';
import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  getStudioProject,
  studioCastImageIds,
  validateStudioCastContent,
  type StudioPanorama,
} from './document';
import { attachAsset, removeUnusedStudioAssets, type PreparedStudioImage } from './images';

export interface PreparedStudioPanorama {
  name: string;
  content: StudioPanorama;
  /** Pending originals only. Existing nodes may keep their saved asset IDs. */
  images: { assetId: string; original: PreparedStudioImage }[];
}

/** Resolve the entire tour in one edit. Check the project's byte limit after
 * deduplicating new originals and releasing replaced, unreferenced images. */
export function applyStudioPanorama(
  graph: Graph,
  prepared: PreparedStudioPanorama,
  castId: string = crypto.randomUUID(),
  replace = false,
) {
  const project =
    graph.diagram.settings.studio === undefined ? emptyStudioProject() : getStudioProject(graph);
  if (!project) throw new StorageError(409, 'Open an editable Studio project.');
  const index = project.cast.findIndex(({ id }) => id === castId);
  const previous = project.cast[index]?.content;
  if (replace ? previous?.kind !== 'panorama' : previous !== undefined)
    throw new StorageError(409, 'The Cast changed. Review the saved panorama.');

  const { name, images } = prepared;
  const content = structuredClone(prepared.content);
  const used = new Set(studioCastImageIds(content));
  const remap = new Map<string, string>();
  let assets = project.assets;
  for (const { assetId, original } of images) {
    if (
      !assetId ||
      !used.has(assetId) ||
      remap.has(assetId) ||
      project.assets.some((a) => a.id === assetId)
    )
      throw new StorageError(
        422,
        'Give each imported panorama image a distinct reference and use it in a node.',
      );
    const attached = attachAsset(assets, original);
    assets = attached.assets;
    remap.set(assetId, attached.asset.id);
  }
  for (const node of content.nodes) node.assetId = remap.get(node.assetId) ?? node.assetId;
  validateStudioCastContent(content, 'panorama');
  const cast = [...project.cast];
  const member = { id: castId, name, content };
  if (previous) {
    cast[index] = member;
    assets = removeUnusedStudioAssets(assets, cast, studioCastImageIds(previous));
  } else cast.push(member);
  return { graph: withStudioProject(graph, { ...project, assets, cast }), castId };
}
