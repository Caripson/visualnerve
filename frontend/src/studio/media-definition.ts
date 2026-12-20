import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

export const studioMediaMimes = ['audio/wav', 'video/mp4', 'video/webm'] as const;
export type StudioMediaMime = (typeof studioMediaMimes)[number];

export const studioMediaLimits = {
  assetBytes: 8 * 1024 * 1024,
  projectBytes: 16 * 1024 * 1024,
  sidePixels: 4096,
  decodedPixels: 16_000_000,
  cueTimeMs: 604_800_000,
} as const;

/** A Cast member owns its cues even when multiple members share the same bytes. */
export interface StudioMediaCuePoint {
  name: string;
  timeMs: number;
}

export type StudioMediaMetadata = { durationMs: number } & (
  | { kind: 'audio'; mime: 'audio/wav' }
  | { kind: 'video'; mime: 'video/mp4' | 'video/webm'; widthPx: number; heightPx: number }
);

export type StudioMediaAssetFields = StudioMediaMetadata & {
  formatVersion: 1;
  encoding: 'base64';
  data: string;
  byteLength: number;
  sha256: string;
};

export type StudioMediaAssetV1 = StudioMediaAssetFields & { id: string };

/** Video decoders can round the duration and MP4 display size of identical originals differently. */
export function studioMediaMetadataMatches(
  left: StudioMediaMetadata,
  right: StudioMediaMetadata,
): boolean {
  if (left.mime !== right.mime) return false;
  if (left.kind === 'audio') return left.durationMs === right.durationMs;
  const dimensionTolerance = left.mime === 'video/mp4' ? 1 : 0;
  return (
    right.kind === 'video' &&
    Math.abs(left.durationMs - right.durationMs) <= 50 &&
    Math.abs(left.widthPx - right.widthPx) + Math.abs(left.heightPx - right.heightPx) <=
      dimensionTolerance
  );
}

export function studioMediaFrameCount({
  durationMs,
}: Pick<StudioMediaAssetV1, 'durationMs'>): number {
  return Math.ceil(((durationMs / 1000) * studioScoreTicksPerSecond) / studioScoreFrameTicks);
}

export function studioMediaBlob(asset: Pick<StudioMediaAssetV1, 'data' | 'mime'>): Blob {
  const decoded = atob(asset.data);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  return new Blob([bytes], { type: asset.mime });
}
