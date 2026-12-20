import { StorageError } from '../model/errors';
import type { StudioAssetV1 } from './document';
import type { BitmapConversion } from './bitmap-conversion';
import type { ConversionJob, ConversionResult } from './bitmap-conversion-worker';
import { prepareStudioImage, type PreparedStudioImage } from './images';
import { readPaintBitmap } from './paint-images';

// Terminating this job also interrupts a large decode or a partially dithered row.
function runConversion(job: ConversionJob, signal: AbortSignal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./bitmap-conversion-worker.ts', import.meta.url), {
    type: 'module',
  });
  let cancel: () => void;
  return new Promise<Exclude<ConversionResult, { error: string }>>((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ConversionResult>) => {
      if ('error' in data) reject(new StorageError(data.status, data.error));
      else resolve(data);
    };
    worker.onerror = worker.onmessageerror = () =>
      reject(new StorageError(422, 'The image could not be converted.'));
    worker.postMessage(job, 'mime' in job.source ? [] : [job.source.data.buffer]);
  }).finally(() => {
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  });
}

/** Read the original once per preview. Only verified PNG bytes are ever persisted. */
export async function prepareConvertedImage(
  asset: StudioAssetV1,
  options: BitmapConversion,
  palette: readonly string[] | undefined,
  signal: AbortSignal,
): Promise<PreparedStudioImage> {
  signal.throwIfAborted();
  try {
    // PNG decode keeps straight alpha. JPEG/WebP need the browser's oriented image decoder.
    const source = asset.mime === 'image/png' ? asset : await readPaintBitmap(asset, signal);
    const { bytes, paletteIndices } = await runConversion({ source, options, palette }, signal);
    const original = await prepareStudioImage(
      new File([bytes], 'Converted.png', { type: 'image/png' }),
      signal,
    );
    return paletteIndices ? Object.freeze({ ...original, paletteIndices }) : original;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof StorageError) throw error;
    throw new StorageError(
      422,
      error instanceof Error ? error.message : 'Bitmap conversion failed.',
    );
  }
}
