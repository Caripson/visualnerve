import type { StudioBackdropInkKind } from './document';

// RGB bytes use 255 for white. White leaves the destination unchanged in
// the three logical inks. Their Not variants invert the source first.
const channels: Record<StudioBackdropInkKind, (source: number, backdrop: number) => number> = {
  transparent: (s, d) => s & d,
  reverse: (s, d) => (255 - s) ^ d,
  ghost: (s, d) => (255 - s) | d,
  notTransparent: (s, d) => (255 - s) & d,
  notReverse: (s, d) => s ^ d,
  notGhost: (s, d) => s | d,
  addPin: (s, d) => Math.min(255, d + s),
  add: (s, d) => (d + s) & 255,
  subtractPin: (s, d) => Math.max(0, d - s),
  subtract: (s, d) => (d - s) & 255,
  lightest: (s, d) => Math.max(s, d),
  darkest: (s, d) => Math.min(s, d),
};

// Cache 64 KiB per used mode to avoid dispatching a function for every
// component of every frame. All three channels share the same table.
const tables = new Map<StudioBackdropInkKind, Uint8Array>();
function channelTable(kind: StudioBackdropInkKind) {
  const cached = tables.get(kind);
  if (cached) return cached;
  const combine = channels[kind];
  const table = new Uint8Array(256 * 256);
  for (let s = 0; s < 256; s++) for (let d = 0; d < 256; d++) table[s * 256 + d] = combine(s, d);
  tables.set(kind, table);
  return table;
}

/**
 * Prepare straight RGBA source pixels for a normal source-over draw.
 * The backdrop alpha weights the blend only where the layers overlap.
 * Leave source alpha intact so the drawing step applies it exactly once.
 */
export function compositeInkSource(
  kind: StudioBackdropInkKind,
  source: Uint8ClampedArray,
  backdrop: Uint8ClampedArray,
): void {
  if (source.length !== backdrop.length || source.length % 4 !== 0)
    throw new RangeError('Ink requires matching RGBA pixel buffers.');
  const table = channelTable(kind);
  for (let i = 0; i < source.length; i += 4) {
    const alpha = backdrop[i + 3];
    if (!alpha) continue;
    for (let j = i; j < i + 3; j++) {
      const s = source[j];
      const mixed = table[s * 256 + backdrop[j]];
      source[j] = alpha === 255 ? mixed : Math.round((s * (255 - alpha) + mixed * alpha) / 255);
    }
  }
}
