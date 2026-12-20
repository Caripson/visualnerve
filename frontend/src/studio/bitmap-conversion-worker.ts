import { convertBitmapSequence, type BitmapConversion } from './bitmap-conversion';
import type { StudioBitmap } from './bitmap';
import type { StudioAssetV1 } from './document';
import { BitmapSizeError, decodeBitmapPng } from './bitmap';

export type ConversionJob = {
  sources: (StudioBitmap | StudioAssetV1)[];
  options: BitmapConversion;
  palette?: readonly string[];
};
export type ConversionResult =
  | ReturnType<typeof convertBitmapSequence>
  | { status: 413 | 422; error: string };

self.onmessage = (event: MessageEvent<ConversionJob>) => {
  try {
    const { sources, options, palette } = event.data;
    const pixels = sources.map((source) => ('mime' in source ? decodeBitmapPng(source) : source));
    const result = convertBitmapSequence(pixels, options, palette);
    self.postMessage(result, { transfer: result.map((frame) => frame.bytes.buffer) });
  } catch (issue) {
    self.postMessage({
      status: issue instanceof BitmapSizeError ? 413 : 422,
      error: issue instanceof Error ? issue.message : 'Bitmap conversion failed.',
    });
  }
};
