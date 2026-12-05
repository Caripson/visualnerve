export const studioStillSpanDurationPreference = 'studio-still-span-duration';

export function readStudioStillSpanDuration(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
