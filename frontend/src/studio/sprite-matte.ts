import type { StudioAssetV1, StudioSpriteInk, CastMember } from './document';
import { indexedPngColors, originalPng } from './indexed-png';
import { isStudioBackdropInk } from './ink-modes';
import { decodeMattePng, decodeRgbaPng } from './matte-png';

export interface MatteRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StudioMatte {
  width: number;
  height: number;
  ink: MatteRect[];
  holes: MatteRect[];
}

// Merge equal horizontal runs on successive scanlines. The bounded, disjoint
// pieces drive the CSS and SVG clips as well as both directions of hit tests.
export const mattePieceLimit = 8192;

function compress(asset: StudioAssetV1, pixels = decodeMattePng(asset)): StudioMatte {
  const { widthPx: width, heightPx: height } = asset;
  const ink: MatteRect[] = [],
    holes: MatteRect[] = [];
  const previous = new Map<number, MatteRect>();
  const row = new Map<number, MatteRect>();
  for (let top = 0; top < height; top++) {
    for (let left = 0; left < width; ) {
      const offset = top * width;
      const filled = pixels[offset + left];
      let right = left + 1;
      while (right < width && pixels[offset + right] === filled) right++;
      const key = left * 2 + filled;
      const last = previous.get(key);
      if (last && last.right === right) {
        last.bottom++;
        row.set(key, last);
      } else {
        if (ink.length + holes.length >= mattePieceLimit)
          throw new Error(
            'Matte needs a simpler outline. Reduce the PNG dimensions or use fewer separate regions.',
          );
        const part = { left, top, right, bottom: top + 1 };
        (filled ? ink : holes).push(part);
        row.set(key, part);
      }
      left = right;
    }
    previous.clear();
    for (const [key, value] of row) previous.set(key, value);
    row.clear();
  }
  return { width, height, ink, holes };
}

type Decoded = StudioMatte | { error: string };
const cache = new WeakMap<
  StudioAssetV1,
  { data: string; width: number; height: number; byteLength: number; result: Decoded }
>();
function read(asset: StudioAssetV1): Decoded {
  asset = originalPng(asset);
  if (asset.mime !== 'image/png' || asset.encoding !== 'base64')
    return { error: 'Choose a PNG for Matte.' };
  const known = cache.get(asset);
  if (
    known &&
    known.data === asset.data &&
    known.byteLength === asset.byteLength &&
    known.width === asset.widthPx &&
    known.height === asset.heightPx
  )
    return known.result;
  let result: Decoded;
  try {
    result = compress(asset);
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Cannot read this PNG for Matte.' };
  }
  cache.set(asset, {
    data: asset.data,
    byteLength: asset.byteLength,
    width: asset.widthPx,
    height: asset.heightPx,
    result,
  });
  return result;
}

export function studioMatteError(asset: StudioAssetV1): string | undefined {
  const result = read(asset);
  return 'error' in result ? result.error : undefined;
}

export function studioMatte(asset: StudioAssetV1): StudioMatte {
  const result = read(asset);
  if ('error' in result) throw new Error(result.error);
  return result;
}

const paths = new WeakMap<StudioMatte, { widthPx: number; heightPx: number; path: string }>();
export function studioMattePath(asset: StudioAssetV1, widthPx: number, heightPx: number): string {
  const result = read(asset);
  return 'error' in result ? 'M0 0Z' : matteClipPath(result, widthPx, heightPx);
}

export function matteClipPath(result: StudioMatte, widthPx: number, heightPx: number) {
  if (!result.ink.length) return 'M0 0Z';
  const known = paths.get(result);
  if (known && known.widthPx === widthPx && known.heightPx === heightPx) return known.path;
  const x = (value: number) => (value * widthPx) / result.width;
  const y = (value: number) => (value * heightPx) / result.height;
  const path = result.ink
    .map(
      ({ left, top, right, bottom }) =>
        `M${x(left)} ${y(top)}H${x(right)}V${y(bottom)}H${x(left)}Z`,
    )
    .join('');
  paths.set(result, { widthPx, heightPx, path });
  return path;
}

export type StudioPixelInk = Exclude<StudioSpriteInk, { kind: 'blend' }>;

export function inkMaskAsset(
  ink: StudioPixelInk,
  cast: ReadonlyMap<string, CastMember>,
  assets: ReadonlyMap<string, StudioAssetV1>,
) {
  if (ink.kind !== 'mask') return;
  const member = cast.get(ink.castId);
  return member?.content.kind === 'asset' ? assets.get(member.content.assetId) : undefined;
}

// Studio maps source bytes through the sprite's two color controls before
// applying any animated tint. These modes never sample the Stage backdrop.
function mapInkColors(
  pixels: Uint8ClampedArray,
  ink: Extract<StudioPixelInk, { kind: 'darken' | 'lighten' }>,
) {
  function channel(offset: number) {
    const foreground = Number.parseInt(ink.foreground.slice(offset, offset + 2), 16);
    const background = Number.parseInt(ink.background.slice(offset, offset + 2), 16);
    const table = new Uint8ClampedArray(256);
    for (let s = 0; s < 256; s++)
      table[s] = Math.round(
        ink.kind === 'darken'
          ? foreground + (s * (background - foreground)) / 255
          : foreground + 255 - ((255 - s) * background) / 255,
      );
    return table;
  }
  const red = channel(1),
    green = channel(3),
    blue = channel(5);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = red[pixels[i]];
    pixels[i + 1] = green[pixels[i + 1]];
    pixels[i + 2] = blue[pixels[i + 2]];
  }
}

// Key and mask coverage always use the source artwork so that the painted
// surface and its pointer contour agree through a palette fade or cycle.
export function studioInkPixels(asset: StudioAssetV1, ink: StudioPixelInk, mask?: StudioAssetV1) {
  if (isStudioBackdropInk(ink)) throw new Error('This Ink needs a projected Stage backdrop.');
  const source = originalPng(asset);
  const hidden =
    source !== asset && ink.kind === 'backgroundTransparent'
      ? indexedPngColors(source)?.map((rgb) => rgb === ink.color.toLowerCase())
      : undefined;
  const pixels = decodeRgbaPng(asset, hidden);
  if (ink.kind === 'notCopy') {
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] ^= 255;
      pixels[i + 1] ^= 255;
      pixels[i + 2] ^= 255;
    }
  } else if (ink.kind === 'darken' || ink.kind === 'lighten') {
    mapInkColors(pixels, ink);
  } else if (ink.kind === 'backgroundTransparent' && !hidden) {
    const key = Number.parseInt(ink.color.slice(1), 16);
    for (let i = 0; i < pixels.length; i += 4) {
      if (((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]) === key) pixels[i + 3] = 0;
    }
  } else if (ink.kind === 'mask') {
    if (!mask) throw new Error('Choose a PNG Cast member for Mask ink.');
    const coverage = decodeRgbaPng(originalPng(mask));
    const { widthPx: w, heightPx: h } = asset;
    const { widthPx: mw, heightPx: mh } = mask;
    // Sample at pixel centers so an independently sized mask follows every
    // exposure. Integer coefficients avoid ambiguity at half opacity.
    for (let y = 0; y < h; y++) {
      const row = Math.floor(((y + 0.5) * mh) / h) * mw;
      for (let x = 0; x < w; x++) {
        const from = (row + Math.floor(((x + 0.5) * mw) / w)) * 4;
        const to = (y * w + x) * 4 + 3;
        const r = coverage[from],
          g = coverage[from + 1],
          b = coverage[from + 2];
        // Studio uses the mask's color differences for tint. A gray mask
        // leaves RGB unchanged. Both modes use the same coverage for hits.
        if (ink.colorMode === 'rgb') {
          const base = 255 - Math.max(r, g, b);
          pixels[to - 3] = Math.round((pixels[to - 3] * (base + r)) / 255);
          pixels[to - 2] = Math.round((pixels[to - 2] * (base + g)) / 255);
          pixels[to - 1] = Math.round((pixels[to - 1] * (base + b)) / 255);
        }
        const luminance = 2126 * r + 7152 * g + 722 * b;
        pixels[to] = Math.round(
          (pixels[to] * coverage[from + 3] * (2550000 - luminance)) / (255 * 2550000),
        );
      }
    }
  }
  return pixels;
}

interface Surface {
  outline?: StudioMatte;
}
type InkResult = Surface | { error: string };
type InkEntry = { source: StudioAssetV1; mask?: StudioAssetV1; result: InkResult };
const inkCache = new WeakMap<StudioAssetV1, Map<string, InkEntry>>();

// Never trust a reused identifier (or digest) to validate different bytes.
function sameImage(a: StudioAssetV1 | undefined, b: StudioAssetV1 | undefined) {
  return (
    a?.data === b?.data &&
    a?.widthPx === b?.widthPx &&
    a?.heightPx === b?.heightPx &&
    a?.byteLength === b?.byteLength &&
    a?.encoding === b?.encoding &&
    a?.mime === b?.mime
  );
}

// Surface identity also keys the encoded artwork, even without an outline.
function inkKey(ink: StudioPixelInk) {
  switch (ink.kind) {
    case 'mask':
      return 'mask:' + (ink.colorMode ?? 'luma') + ':' + ink.castId;
    case 'backgroundTransparent':
      return ink.color.toLowerCase();
    case 'lighten':
    case 'darken':
      return ink.kind + ink.foreground.toLowerCase() + ink.background.toLowerCase();
    default:
      return ink.kind;
  }
}

function readInk(asset: StudioAssetV1, ink: StudioPixelInk, mask?: StudioAssetV1): InkResult {
  if (mask) mask = originalPng(mask);
  const key = inkKey(ink);
  let cache = inkCache.get(asset);
  if (!cache) inkCache.set(asset, (cache = new Map()));
  const known = cache.get(key);
  if (known && sameImage(asset, known.source) && sameImage(mask, known.mask)) return known.result;
  let result: InkResult;
  try {
    const original = originalPng(asset);
    if (original !== asset) {
      // Reuse the validated contour, keeping distinct artwork cache keys.
      result = { ...readInk(original, ink, mask) };
    } else if (ink.kind !== 'mask' && ink.kind !== 'backgroundTransparent') {
      // Validate the PNG but keep the rectangular hit area.
      decodeMattePng(asset);
      result = {};
    } else {
      const rgba = studioInkPixels(asset, ink, mask);
      const visible = new Uint8Array(asset.widthPx * asset.heightPx);
      for (let i = 0; i < visible.length; i++) visible[i] = rgba[4 * i + 3] ? 1 : 0;
      result = { outline: compress(asset, visible) };
    }
  } catch (error) {
    result = { error: error instanceof Error ? error.message : 'Cannot read this PNG for Ink.' };
  }
  // Bound color-key changes on a continuously edited image. Cache only the
  // compact outline, never a pair of full-resolution decoded images.
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(key, { source: { ...asset }, mask: mask && { ...mask }, result });
  return result;
}

export function studioInkError(
  asset: StudioAssetV1,
  ink: StudioSpriteInk,
  mask?: StudioAssetV1,
): string | undefined {
  if (ink.kind === 'blend') return;
  const result = readInk(asset, ink, mask);
  return 'error' in result ? result.error : undefined;
}

export function studioInkSurface(
  asset: StudioAssetV1,
  ink: StudioPixelInk,
  mask?: StudioAssetV1,
): Surface {
  const result = readInk(asset, ink, mask);
  if ('error' in result) throw new Error(result.error);
  return result;
}
