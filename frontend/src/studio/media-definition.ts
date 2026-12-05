import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';

export const studioMediaMimes = ['audio/wav', 'video/mp4', 'video/webm'] as const;
export type StudioMediaMime = (typeof studioMediaMimes)[number];

export const studioMediaLimits = {
  assetBytes: 8 * 1024 * 1024,
  projectBytes: 16 * 1024 * 1024,
  sidePixels: 4096,
  decodedPixels: 16_000_000,
} as const;

export type StudioMediaAssetFields = {
  formatVersion: 1;
  encoding: 'base64';
  data: string;
  byteLength: number;
  sha256: string;
  durationMs: number;
} & (
  | { kind: 'audio'; mime: 'audio/wav' }
  | { kind: 'video'; mime: 'video/mp4' | 'video/webm'; widthPx: number; heightPx: number }
);

export type StudioMediaAssetV1 = StudioMediaAssetFields & { id: string };

type MediaDuration = Pick<StudioMediaAssetFields, 'kind' | 'durationMs'>;

/** Video engines can report slightly different endpoints for the same encoded timeline. */
export function studioMediaDurationMatches(left: MediaDuration, right: MediaDuration): boolean {
  if (left.kind !== right.kind) return false;
  const toleranceMs = left.kind === 'video' ? 50 : 0;
  return Math.abs(left.durationMs - right.durationMs) <= toleranceMs;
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
