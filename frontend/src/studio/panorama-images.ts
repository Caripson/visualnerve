import { studioAssetLimits, type StudioPanoramaNode } from './document';
import { prepareStudioImage } from './images';
import type { PreparedStudioPanorama } from './panorama-authoring';

/** IDs belong to the imported tour. Keep sparse node and hotspot IDs intact. */
export function nextPanoramaId(items: readonly { id: number }[]) {
  const ids = new Set(items.map(({ id }) => id));
  let id = 1;
  while (ids.has(id)) id++;
  return id;
}

export async function appendPanoramaViews(
  files: File[],
  draft: PreparedStudioPanorama | undefined,
  signal: AbortSignal,
): Promise<PreparedStudioPanorama> {
  if (!files.length) throw new Error('Choose a panorama image.');
  if (files.some((file) => /\.mov$/i.test(file.name) || file.type === 'video/quicktime')) {
    if (files.length > 1 || draft) throw new Error('Open one QuickTime VR file in a new panorama.');
    const { prepareStudioPanorama } = await import('./panorama-import');
    return prepareStudioPanorama(files[0], signal);
  }
  const nodes: StudioPanoramaNode[] = [...(draft?.content.nodes ?? [])];
  if (files.length + nodes.length > 32) throw new Error('Use up to 32 panorama views.');
  const images = [...(draft?.images ?? [])];
  const byHash = new Map(images.map(({ original }) => [original.sha256, original]));
  let bytes = [...byHash.values()].reduce((sum, image) => sum + image.byteLength, 0);
  for (const file of files) {
    const source = await prepareStudioImage(file, signal);
    if (source.mime === 'image/webp' || source.widthPx !== source.heightPx * 2)
      throw new Error(`${file.name} must be a 2:1 PNG or JPEG panorama.`);
    const existing = byHash.get(source.sha256);
    if (!existing) {
      bytes += source.byteLength;
      if (bytes > studioAssetLimits.projectBytes)
        throw new Error('Use up to 8 MiB of distinct images in the project.');
      byHash.set(source.sha256, source);
    }
    const assetId = crypto.randomUUID();
    images.push({ assetId, original: existing ?? source });
    const id = nextPanoramaId(nodes);
    nodes.push({
      id,
      assetId,
      name: file.name.replace(/\.[^.]*$/, '').trim() || 'View ' + id,
      pan: 0,
      tilt: 0,
      fieldOfView: 60,
      hotspots: [],
    });
  }
  return {
    name: draft?.name ?? nodes[0].name,
    content: draft
      ? { ...draft.content, nodes }
      : {
          kind: 'panorama',
          widthPx: 640,
          heightPx: 360,
          startNodeId: nodes[0].id,
          nodes,
        },
    images,
  };
}
