import type { StudioAssetV1 } from './document';
import { decodeBitmapPng, encodeBitmapPng, type StudioBitmap } from './bitmap';
import { prepareStudioImage } from './images';

/** Keep straight alpha and hidden RGB intact on a PNG round trip. JPEG and
 * WebP use the same validated, EXIF-oriented browser decode as image import. */
export async function readPaintBitmap(
  asset: StudioAssetV1,
  signal?: AbortSignal,
): Promise<StudioBitmap> {
  signal?.throwIfAborted();
  if (asset.mime === 'image/png') return decodeBitmapPng(asset);
  const bytes = Uint8Array.from(atob(asset.data), (char) => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: asset.mime }));
  try {
    signal?.throwIfAborted();
    const { width, height } = image;
    if (width !== asset.widthPx || height !== asset.heightPx)
      throw new Error('The Cast image dimensions have changed. Reopen the original.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not read the Cast image.');
    context.drawImage(image, 0, 0);
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  } finally {
    image.close();
  }
}

export function preparePaintBitmap(bitmap: StudioBitmap, name: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return prepareStudioImage(
    new File([encodeBitmapPng(bitmap)], name, { type: 'image/png' }),
    signal,
  );
}
