import {
  cropBitmap,
  encodeBitmapPng,
  encodeIndexedBitmapPng,
  validateBitmap,
  type StudioBitmap,
} from './bitmap';
import { studioPaletteLimit } from './score-palettes';

export type BitmapConversion = {
  depth: 1 | 2 | 4 | 8 | 'rgba';
  dither: boolean;
  trimWhite: boolean;
};

type Bounds = { left: number; top: number; width: number; height: number };
type Color = { index: number; r: number; g: number; b: number };

function artwork({ width, height, data }: StudioBitmap): Bounds | undefined {
  // White is unchanged by byte order. Transparent white and off-white are artwork.
  const pixels = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let left = width,
    right = 0,
    top = height,
    bottom = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let x = 0;
    while (x < width && pixels.getUint32(4 * (row + x)) === 0xffffffff) x++;
    if (x === width) continue;
    left = Math.min(left, x);
    top = Math.min(top, y);
    bottom = y + 1;
    x = width;
    while (x > right && pixels.getUint32(4 * (row + x - 1)) === 0xffffffff) x--;
    right = x;
  }
  return top === height ? undefined : { left, top, width: right - left, height: bottom - top };
}

function readPalette(palette: readonly string[] | undefined, limit: number) {
  if (!Array.isArray(palette) || palette.length < 2 || palette.length > studioPaletteLimit)
    throw new RangeError('Choose a movie palette with 2 to 256 colors.');
  const colors: Color[] = [];
  const exact = new Map<number, Color>();
  for (const [index, hex] of palette.entries()) {
    if (typeof hex !== 'string' || !/^#[\da-f]{6}$/i.test(hex))
      throw new TypeError('Use movie palette colors in #RRGGBB format.');
    const value = Number.parseInt(hex.slice(1), 16);
    if (exact.has(value)) throw new RangeError('Use distinct movie palette colors.');
    const color = { index, r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
    exact.set(value, color);
    if (index < limit) colors.push(color);
  }
  return { colors, exact };
}

// Cache a short list of possible nearest colors for each visited 16×16×16
// RGB cube. Drop a color only if even its nearest point in the cube is
// farther than another color's farthest point. Keep movie order for ties.
function colorSearch(colors: Color[]) {
  const cubes: Color[][] = [];
  function candidates(r: number, g: number, b: number) {
    const centerR = (r & 240) + 8,
      centerG = (g & 240) + 8,
      centerB = (b & 240) + 8;
    let upper = Infinity;
    const lower = colors.map((color) => {
      const dr = Math.abs(centerR - color.r);
      const dg = Math.abs(centerG - color.g);
      const db = Math.abs(centerB - color.b);
      upper = Math.min(upper, (dr + 8) ** 2 + (dg + 8) ** 2 + (db + 8) ** 2);
      return Math.max(0, dr - 8) ** 2 + Math.max(0, dg - 8) ** 2 + Math.max(0, db - 8) ** 2;
    });
    return colors.filter((_, i) => lower[i] <= upper);
  }
  return (r: number, g: number, b: number) => {
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const list = colors.length <= 16 ? colors : (cubes[key] ??= candidates(r, g, b));
    let best = Infinity,
      match = list[0];
    for (const color of list) {
      const distance = (r - color.r) ** 2 + (g - color.g) ** 2 + (b - color.b) ** 2;
      if (distance < best) {
        best = distance;
        match = color;
      }
    }
    return match;
  };
}

function clamp(value: number) {
  return Math.max(0, Math.min(255, value));
}

// Two rows of premultiplied Floyd–Steinberg errors. The spare columns
// absorb errors at the edges. Mirroring each row avoids a directional bias.
function diffusion(width: number) {
  let row = new Float64Array((width + 2) * 3);
  let next = new Float64Array(row.length);
  return {
    advance() {
      [row, next] = [next, row];
      next.fill(0);
    },
    adjust(at: number, value: number, alpha: number) {
      return clamp(value + row[at] / alpha);
    },
    spread(at: number, step: number, error: number) {
      row[at + step] += (error * 7) / 16;
      next[at - step] += (error * 3) / 16;
      next[at] += (error * 5) / 16;
      next[at + step] += error / 16;
    },
  };
}

function quantize(
  source: StudioBitmap,
  area: Bounds,
  depth: 1 | 2 | 4 | 8,
  dither: boolean,
  palette?: readonly string[],
) {
  const { width, height, top, left } = area;
  const { data } = source;
  const limit = 1 << depth;
  const { colors, exact } = readPalette(palette, limit);
  const nearest = colorSearch(colors);
  const errors = dither ? diffusion(width) : undefined;
  const indices = new Uint8Array(width * height);
  // One file slot per distinct (movie slot, opacity) pair. All invisible
  // pixels share a single transparent slot and never carry color error.
  const lookup = new Int16Array(colors.length * 256).fill(-1);
  const used: { color: Color; alpha: number; slot: number }[] = [];
  for (let y = 0; y < height; y++) {
    const step = dither && y % 2 ? -1 : 1;
    const line = ((top + y) * source.width + left) * 4;
    for (let x = step === 1 ? 0 : width - 1; x >= 0 && x < width; x += step) {
      const at = line + 4 * x;
      const alpha = data[at + 3];
      let color = colors[0];
      if (alpha) {
        const r = data[at],
          g = data[at + 1],
          b = data[at + 2];
        const same = exact.get((r << 16) | (g << 8) | b);
        if (same && same.index < limit) color = same;
        else if (!errors) color = nearest(r, g, b);
        else {
          const i = (x + 1) * 3;
          const red = errors.adjust(i, r, alpha);
          const green = errors.adjust(i + 1, g, alpha);
          const blue = errors.adjust(i + 2, b, alpha);
          color = nearest(red, green, blue);
          errors.spread(i, 3 * step, (red - color.r) * alpha);
          errors.spread(i + 1, 3 * step, (green - color.g) * alpha);
          errors.spread(i + 2, 3 * step, (blue - color.b) * alpha);
        }
      }
      const key = color.index * 256 + alpha;
      if (lookup[key] < 0) {
        if (used.length === limit)
          throw new RangeError(
            'The colors and opacity levels need more PNG slots. Choose a higher bit depth or RGBA.',
          );
        lookup[key] = used.length;
        used.push({ color, alpha, slot: used.length });
      }
      indices[y * width + x] = lookup[key];
    }
    errors?.advance();
  }
  // Compact in movie order regardless of the serpentine visit order.
  used.sort((a, b) => a.color.index - b.color.index || b.alpha - a.alpha);
  const slots = new Uint8Array(used.length);
  const table = new Uint8Array(used.length * 3);
  const alpha = new Uint8Array(used.length);
  const paletteIndices = used.map((entry, i) => {
    slots[entry.slot] = i;
    const { r, g, b, index } = entry.color;
    table.set([r, g, b], 3 * i);
    alpha[i] = entry.alpha;
    return index;
  });
  for (let i = 0; i < indices.length; i++) indices[i] = slots[indices[i]];
  return {
    bytes: encodeIndexedBitmapPng(width, height, depth, indices, table, alpha),
    paletteIndices,
  };
}

/** Crop only margins that stay white for the entire animation. Empty frames
 * must keep their place without pinning the crop to the full canvas. */
export function convertBitmapSequence(
  frames: readonly StudioBitmap[],
  options: BitmapConversion,
  palette?: readonly string[],
) {
  const first = frames[0];
  let shared: Bounds | undefined;
  if (
    options.trimWhite &&
    first &&
    frames.every((f) => f.width === first.width && f.height === first.height)
  ) {
    let left = first.width,
      top = first.height,
      right = 0,
      bottom = 0;
    for (const frame of frames) {
      validateBitmap(frame);
      const box = artwork(frame);
      if (!box) continue;
      left = Math.min(left, box.left);
      top = Math.min(top, box.top);
      right = Math.max(right, box.left + box.width);
      bottom = Math.max(bottom, box.top + box.height);
    }
    shared = right ? { left, top, width: right - left, height: bottom - top } : fullFrame(first);
  }
  return frames.map((frame) => convertBitmap(frame, options, palette, shared));
}

function fullFrame({ width, height }: StudioBitmap) {
  return { left: 0, top: 0, width, height };
}

export function convertBitmap(
  source: StudioBitmap,
  options: BitmapConversion,
  palette?: readonly string[],
  crop?: Bounds,
): Bounds & { bytes: Uint8Array<ArrayBuffer>; paletteIndices?: number[] } {
  validateBitmap(source);
  const { depth, dither, trimWhite } = options;
  if (typeof dither !== 'boolean' || typeof trimWhite !== 'boolean')
    throw new TypeError('Specify whether to dither and trim white margins.');
  if (depth !== 'rgba' && ![1, 2, 4, 8].includes(depth))
    throw new RangeError('Choose a 1, 2, 4 or 8-bit indexed PNG or RGBA.');
  if (depth === 'rgba' && dither) throw new RangeError('Dithering needs an indexed color depth.');
  const area = crop ?? (trimWhite ? artwork(source) : undefined) ?? fullFrame(source);
  if (depth !== 'rgba') return { ...area, ...quantize(source, area, depth, dither, palette) };
  const { left: x, top: y, width, height } = area;
  const image =
    width === source.width && height === source.height
      ? source
      : cropBitmap(source, { x, y, width, height });
  return { ...area, bytes: encodeBitmapPng(image) };
}
