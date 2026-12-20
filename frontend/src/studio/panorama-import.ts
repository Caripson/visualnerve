import { StorageError } from '../model/errors';
import { studioAssetLimits } from './document';
import { prepareStudioImage } from './images';
import type { PreparedStudioPanorama } from './panorama-authoring';
import { readQtvr } from './qtvr';

/** Convert once on import. The project keeps verified images and authored links only. */
export async function prepareStudioPanorama(
  file: File,
  signal?: AbortSignal,
): Promise<PreparedStudioPanorama> {
  signal?.throwIfAborted();
  if (file.size > studioAssetLimits.projectBytes)
    throw new StorageError(413, 'Choose a QuickTime VR file up to 8 MiB.');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal?.throwIfAborted();
    const movie = await readQtvr(bytes, signal);
    const images: PreparedStudioPanorama['images'] = [];
    const nodes = [];
    const unique = new Set<string>();
    let total = 0;
    for (const { bytes, mime, width, height, ...node } of movie.nodes) {
      signal?.throwIfAborted();
      const original = await prepareStudioImage(
        new File([bytes], node.name, { type: mime }),
        signal,
      );
      if (
        original.mime !== mime ||
        original.widthPx !== width ||
        original.heightPx !== height ||
        width !== 2 * height
      )
        throw new StorageError(422, 'The panorama image does not match the view dimensions.');
      if (!unique.has(original.sha256)) {
        total += original.byteLength;
        if (total > studioAssetLimits.projectBytes)
          throw new StorageError(
            413,
            'The extracted views exceed the Studio image budget of 8 MiB.',
          );
        unique.add(original.sha256);
      }
      const assetId = crypto.randomUUID();
      images.push({ assetId, original });
      nodes.push({ ...node, assetId });
    }
    return {
      name: file.name.replace(/\.mov$/i, '').trim() || 'Panorama',
      content: {
        kind: 'panorama',
        widthPx: 640,
        heightPx: 360,
        startNodeId: movie.startNodeId,
        nodes,
      },
      images,
    };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof StorageError) throw error;
    throw new StorageError(
      422,
      error instanceof Error ? error.message : 'Cannot read this QuickTime VR movie.',
    );
  }
}
