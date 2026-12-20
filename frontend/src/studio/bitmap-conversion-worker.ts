import { convertBitmap, type BitmapConversion } from './bitmap-conversion';
import type { StudioBitmap } from './bitmap';
import type { StudioAssetV1 } from './document';
import { BitmapSizeError, decodeBitmapPng } from './bitmap';

export type ConversionJob = {
  source: StudioBitmap | StudioAssetV1;
  options: BitmapConversion;
  palette?: readonly string[];
};
export type ConversionResult =
  | ReturnType<typeof convertBitmap>
  | { status: 413 | 422; error: string };

self.onmessage = (event: MessageEvent<ConversionJob>) => {
  try {
    const { source, options, palette } = event.data;
    const pixels = 'mime' in source ? decodeBitmapPng(source) : source;
    const result = convertBitmap(pixels, options, palette);
    self.postMessage(result, { transfer: [result.bytes.buffer] });
  } catch (issue) {
    self.postMessage({
      status: issue instanceof BitmapSizeError ? 413 : 422,
      error: issue instanceof Error ? issue.message : 'Bitmap conversion failed.',
    });
  }
};
