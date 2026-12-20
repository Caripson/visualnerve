import { Deflate } from 'pako';
import { crc32 } from '../model/crc32';
import type { StudioAssetV1 } from './document';
import { decodeRgbaPng, pngLimits } from './matte-png';

/** Straight, row-major RGBA. Each edit mutates just its draft and reports a change. */
export interface StudioBitmap {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}
export interface BitmapPoint {
  x: number;
  y: number;
}
export interface BitmapRect extends BitmapPoint {
  width: number;
  height: number;
}
export type BitmapColor = string;
export type BitmapFilter = 'invert' | 'grayscale' | 'flip-horizontal' | 'flip-vertical';
export type BitmapPattern = 'checker' | 'stripes' | 'dots';

const coordinateLimit = 1_000_000;
const maxSize = 256;

function checkDimensions(width: number, height: number) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > pngLimits.sidePixels ||
    height > pngLimits.sidePixels ||
    width * height > pngLimits.decodedPixels
  )
    throw new RangeError(
      'Choose an image with 1–4096 pixels per side and at most 16 million pixels.',
    );
}

export function validateBitmap({ width, height, data }: StudioBitmap) {
  checkDimensions(width, height);
  if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4)
    throw new RangeError('Expected four RGBA bytes per bitmap pixel.');
}

// Use explicit byte order for packed colors, even on unaligned views.
function pixels(image: StudioBitmap) {
  validateBitmap(image);
  const { data } = image;
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function checkPoint({ x, y }: BitmapPoint) {
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    Math.abs(x) > coordinateLimit ||
    Math.abs(y) > coordinateLimit
  )
    throw new RangeError('Use whole pixel coordinates within ±1,000,000.');
}
function checkRect(rect: BitmapRect) {
  checkPoint(rect);
  const { width, height } = rect;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > coordinateLimit * 2 + 1 ||
    height > coordinateLimit * 2 + 1
  )
    throw new RangeError('Use positive whole pixel sizes up to 2,000,001.');
}
function checkSize(size: number) {
  if (!Number.isInteger(size) || size < 1 || size > maxSize)
    throw new RangeError('Choose a size from 1 through 256 pixels.');
}

function colorValue(color: BitmapColor) {
  if (typeof color !== 'string' || !/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(color))
    throw new TypeError('Use a color in #RRGGBB or #RRGGBBAA format.');
  return Number.parseInt(color.slice(1) + (color.length === 7 ? 'ff' : ''), 16);
}

function clip(image: StudioBitmap, selection?: BitmapRect) {
  if (!selection) return { left: 0, top: 0, right: image.width, bottom: image.height };
  checkRect(selection);
  return {
    left: Math.max(0, selection.x),
    top: Math.max(0, selection.y),
    right: Math.min(image.width, selection.x + selection.width),
    bottom: Math.min(image.height, selection.y + selection.height),
  };
}

function write(view: DataView, index: number, color: number) {
  if (view.getUint32(index * 4) === color) return false;
  view.setUint32(index * 4, color);
  return true;
}

export function createBitmap(
  width: number,
  height: number,
  color: BitmapColor = '#00000000',
): StudioBitmap {
  checkDimensions(width, height);
  const value = colorValue(color);
  const data = new Uint8ClampedArray(width * height * 4);
  if (value) {
    const view = new DataView(data.buffer);
    for (let i = 0; i < data.length; i += 4) view.setUint32(i, value);
  }
  return { width, height, data };
}

export function cloneBitmap(image: StudioBitmap): StudioBitmap {
  pixels(image);
  return { width: image.width, height: image.height, data: image.data.slice() };
}

export function decodeBitmapPng(asset: StudioAssetV1): StudioBitmap {
  return { width: asset.widthPx, height: asset.heightPx, data: decodeRgbaPng(asset) };
}

export class BitmapSizeError extends RangeError {}

export function encodeBitmapPng(image: StudioBitmap): Uint8Array<ArrayBuffer> {
  return encodePng(image, pngLimits.assetBytes);
}

/** A transient composite can exceed the encoded asset limit when two
 * independently compressed PNGs are combined. Never store this in Cast. */
export function encodeInkPng(image: StudioBitmap): Uint8Array<ArrayBuffer> {
  return encodePng(image);
}

/** Choose the shorter deltas along each row or column. */
function encodePng(image: StudioBitmap, maximumBytes?: number): Uint8Array<ArrayBuffer> {
  validateBitmap(image);
  const { width, height, data } = image;
  const stride = width * 4;
  const sub = new Uint8Array(stride + 1);
  const up = new Uint8Array(stride + 1);
  sub[0] = 1;
  up[0] = 2;
  return writePng(width, height, maximumBytes, (y) => {
    let horizontal = 0,
      vertical = 0;
    for (let i = 0, at = y * stride; i < stride; i++, at++) {
      const left = i >= 4 ? data[at - 4] : 0;
      const above = y > 0 ? data[at - stride] : 0;
      const a = (data[at] - left) & 255;
      const b = (data[at] - above) & 255;
      sub[i + 1] = a;
      up[i + 1] = b;
      horizontal += Math.min(a, 256 - a);
      vertical += Math.min(b, 256 - b);
    }
    return vertical < horizontal ? up : sub;
  });
}

export function encodeIndexedBitmapPng(
  width: number,
  height: number,
  depth: 1 | 2 | 4 | 8,
  indices: Uint8Array,
  palette: Uint8Array,
  alpha: Uint8Array,
) {
  checkDimensions(width, height);
  const count = palette.length / 3;
  if (
    ![1, 2, 4, 8].includes(depth) ||
    indices.length !== width * height ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 1 << depth ||
    alpha.length !== count
  )
    throw new RangeError('Invalid indexed bitmap or palette.');
  // PNG starts each row on a byte boundary, most significant pixel first.
  const row = new Uint8Array(1 + Math.ceil((width * depth) / 8));
  let end = alpha.length;
  while (end && alpha[end - 1] === 255) end--;
  return writePng(
    width,
    height,
    pngLimits.assetBytes,
    (y) => {
      row.fill(0);
      for (let x = 0; x < width; x++) {
        const index = indices[y * width + x];
        if (index >= count) throw new RangeError('Invalid PNG palette index.');
        const bit = x * depth;
        row[1 + (bit >> 3)] |= index << (8 - depth - (bit & 7));
      }
      return row;
    },
    { depth, palette, alpha: alpha.subarray(0, end) },
  );
}

/** Feed one scanline at a time so a large original never needs a second
 * full-size filtered buffer. Count every chunk against the asset budget. */
function writePng(
  width: number,
  height: number,
  maximumBytes: number | undefined,
  row: (y: number) => Uint8Array,
  indexed?: { depth: number; palette: Uint8Array; alpha: Uint8Array },
) {
  const compressed: Uint8Array[] = [];
  // Signature, IHDR, one IDAT header and CRC, and IEND.
  let length = 8 + 25 + 12 + 12;
  if (indexed) {
    length += 12 + indexed.palette.length;
    if (indexed.alpha.length) length += 12 + indexed.alpha.length;
  }
  const stream = new Deflate({ level: 6 });
  stream.onData = (block) => {
    length += block.byteLength;
    if (maximumBytes !== undefined && length > maximumBytes)
      throw new BitmapSizeError('PNG exceeds 2 MiB. Crop the image or simplify the artwork.');
    compressed.push(block instanceof Uint8Array ? block : new Uint8Array(block));
  };
  for (let y = 0; y < height; y++) {
    if (!stream.push(row(y), y === height - 1) || stream.err)
      throw new Error('Could not compress the PNG image.');
  }
  const bytes = new Uint8Array(length);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  let at = 8;
  function chunk(name: string, blocks: Uint8Array[]) {
    const start = at;
    at += 4;
    for (let i = 0; i < 4; i++) bytes[at++] = name.charCodeAt(i);
    for (const block of blocks) {
      bytes.set(block, at);
      at += block.length;
    }
    view.setUint32(start, at - start - 8);
    view.setUint32(at, crc32(bytes.subarray(start + 4, at)));
    at += 4;
  }
  const header = new Uint8Array(13);
  const dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, width);
  dimensions.setUint32(4, height);
  header[8] = indexed?.depth ?? 8;
  header[9] = indexed ? 3 : 6;
  chunk('IHDR', [header]);
  if (indexed) {
    chunk('PLTE', [indexed.palette]);
    if (indexed.alpha.length) chunk('tRNS', [indexed.alpha]);
  }
  chunk('IDAT', compressed);
  chunk('IEND', []);
  return bytes;
}

export function getPixel(image: StudioBitmap, point: BitmapPoint): BitmapColor {
  const view = pixels(image);
  checkPoint(point);
  const { x, y } = point;
  if (x < 0 || y < 0 || x >= image.width || y >= image.height)
    throw new RangeError('Choose a pixel inside the image.');
  return (
    '#' +
    view
      .getUint32((y * image.width + x) * 4)
      .toString(16)
      .padStart(8, '0')
  );
}

export function setPixel(
  image: StudioBitmap,
  point: BitmapPoint,
  color: BitmapColor,
  selection?: BitmapRect,
) {
  const view = pixels(image);
  checkPoint(point);
  const value = colorValue(color);
  const { left, top, right, bottom } = clip(image, selection);
  const { x, y } = point;
  return (
    x >= left && x < right && y >= top && y < bottom && write(view, y * image.width + x, value)
  );
}

export function cropBitmap(image: StudioBitmap, rect: BitmapRect): StudioBitmap {
  pixels(image);
  checkRect(rect);
  const { x, y, width, height } = rect;
  if (x < 0 || y < 0 || x + width > image.width || y + height > image.height)
    throw new RangeError('Crop within the original image.');
  const result = createBitmap(width, height);
  for (let line = 0; line < height; line++) {
    const start = ((y + line) * image.width + x) * 4;
    result.data.set(image.data.subarray(start, start + width * 4), line * width * 4);
  }
  return result;
}

/** Stamp a circular brush along the major axis. Merge its overlapping row
 * spans so a long, wide stroke writes each covered pixel only once. */
export function paintLine(
  image: StudioBitmap,
  from: BitmapPoint,
  to: BitmapPoint,
  color: BitmapColor,
  size = 1,
  selection?: BitmapRect,
) {
  const view = pixels(image);
  checkPoint(from);
  checkPoint(to);
  checkSize(size);
  const value = colorValue(color);
  const { left, top, right, bottom } = clip(image, selection);
  const steep = Math.abs(to.y - from.y) > Math.abs(to.x - from.x);
  const u = steep ? 'y' : 'x',
    v = steep ? 'x' : 'y';
  if (from[u] > to[u]) [from, to] = [to, from];
  const steps = to[u] - from[u] || 1;
  const rise = to[v] - from[v];
  // Even diameters are centered between pixels, shifted half a pixel right and down.
  const bias = (size - 1) % 2;
  const radius = size / 2;
  const low = Math.ceil((bias - size) / 2),
    high = low + size - 1;
  const first = Math.max(from[u], (steep ? top : left) - high);
  const last = Math.min(to[u], (steep ? bottom : right) - 1 - low);
  const y0 = Math.max(top, Math.min(from.y, to.y) + low);
  const y1 = Math.min(bottom, Math.max(from.y, to.y) + high + 1);
  if (first > last || left >= right || y1 <= y0) return false;
  const starts = new Int32Array(y1 - y0).fill(right),
    ends = new Int32Array(y1 - y0).fill(left - 1);
  for (let dy = low; dy <= high; dy++) {
    const half = Math.sqrt(radius * radius - (dy - bias / 2) ** 2);
    const x0 = Math.ceil(bias / 2 - half),
      x1 = Math.floor(bias / 2 + half);
    for (let step = first; step <= last; step++) {
      // Divide last. Precomputing the slope can push a half pixel below its tie.
      const minor = from[v] + Math.round(((step - from[u]) * rise) / steps);
      const x = steep ? minor : step;
      const row = (steep ? step : minor) + dy - y0;
      if (row < 0 || row >= starts.length) continue;
      if (x + x0 < starts[row]) starts[row] = x + x0;
      if (x + x1 > ends[row]) ends[row] = x + x1;
    }
  }
  let changed = false;
  for (let row = 0; row < starts.length; row++) {
    const start = Math.max(left, starts[row]),
      end = Math.min(right - 1, ends[row]);
    const offset = (row + y0) * image.width;
    for (let x = start; x <= end; x++) if (write(view, offset + x, value)) changed = true;
  }
  return changed;
}

/** Four-connected fill. Mark each horizontal run as soon as it is discovered,
 * using the replacement color itself as the visited flag. */
export function floodFill(
  image: StudioBitmap,
  point: BitmapPoint,
  color: BitmapColor,
  selection?: BitmapRect,
) {
  const view = pixels(image);
  checkPoint(point);
  const value = colorValue(color);
  const { left, top, right, bottom } = clip(image, selection);
  const { x, y } = point,
    { width } = image;
  if (x < left || x >= right || y < top || y >= bottom) return false;
  const old = view.getUint32((y * width + x) * 4);
  if (old === value) return false;
  let pending: number[] = [];
  let frontier: number[] = [];
  const matches = (index: number) => view.getUint32(index * 4) === old;
  function mark(row: number, start: number) {
    const offset = row * width;
    while (start > left && matches(offset + start - 1)) start--;
    let end = start;
    while (end < right && matches(offset + end)) {
      view.setUint32((offset + end) * 4, value);
      end++;
    }
    pending.push(row, start, end);
    return end;
  }
  mark(y, x);
  // Process breadth-first so alternating solid and perforated rows don't
  // leave millions of already painted runs waiting on a depth-first stack.
  while (pending.length) {
    [frontier, pending] = [pending, frontier];
    for (let i = 0; i < frontier.length; i += 3) {
      const row = frontier[i],
        start = frontier[i + 1],
        end = frontier[i + 2];
      for (let next = row - 1; next <= row + 1; next += 2) {
        if (next < top || next >= bottom) continue;
        for (let pos = start; pos < end; )
          pos = matches(next * width + pos) ? mark(next, pos) : pos + 1;
      }
    }
    frontier.length = 0;
  }
  return true;
}

function mix(first: number, last: number, t: number) {
  if (t <= 0) return first;
  if (t >= 1) return last;
  const r = first >>> 24,
    g = (first >>> 16) & 255,
    b = (first >>> 8) & 255,
    a = first & 255;
  return (
    Math.round(r + ((last >>> 24) - r) * t) * 0x1000000 +
    Math.round(g + (((last >>> 16) & 255) - g) * t) * 0x10000 +
    Math.round(b + (((last >>> 8) & 255) - b) * t) * 0x100 +
    Math.round(a + ((last & 255) - a) * t)
  );
}

function maskedColor(target: number, source: number, coverage: number) {
  // Blend premultiplied samples and divide by their combined opacity only once.
  // Hidden colors must not darken a partially covered translucent edge.
  const a = (target & 255) * (255 - coverage);
  const b = (source & 255) * coverage;
  const sum = a + b;
  if (!sum) return mix(target, source, coverage / 255);
  const r = Math.round(((target >>> 24) * a + (source >>> 24) * b) / sum);
  const g = Math.round((((target >>> 16) & 255) * a + ((source >>> 16) & 255) * b) / sum);
  const blue = Math.round((((target >>> 8) & 255) * a + ((source >>> 8) & 255) * b) / sum);
  return r * 0x1000000 + g * 0x10000 + blue * 0x100 + Math.round(sum / 255);
}

/** Copy straight RGBA, taking the mask's alpha as replacement coverage.
 * Snapshots allow copying a rectangle across overlapping source pixels. */
export function copyBitmap(
  target: StudioBitmap,
  source: StudioBitmap,
  at: BitmapPoint,
  mask?: StudioBitmap,
  selection?: BitmapRect,
) {
  const view = pixels(target);
  checkPoint(at);
  const clipped = clip(target, selection);
  const { width, height } = source;
  if (mask && (mask.width !== width || mask.height !== height))
    throw new RangeError('The mask must have the same dimensions as the source image.');
  const read = (bitmap: StudioBitmap) =>
    pixels(bitmap.data.buffer === target.data.buffer ? cloneBitmap(bitmap) : bitmap);
  const input = read(source);
  const coverage = mask && read(mask);
  const left = Math.max(clipped.left, at.x),
    right = Math.min(clipped.right, at.x + width);
  const top = Math.max(clipped.top, at.y),
    bottom = Math.min(clipped.bottom, at.y + height);
  let changed = false;
  for (let y = top; y < bottom; y++) {
    let from = (y - at.y) * width + left - at.x;
    let to = y * target.width + left;
    for (let x = left; x < right; x++, from++, to++) {
      const alpha = coverage?.getUint8(from * 4 + 3) ?? 255;
      if (!alpha) continue;
      const color = input.getUint32(from * 4);
      const result = alpha === 255 ? color : maskedColor(view.getUint32(to * 4), color, alpha);
      if (write(view, to, result)) changed = true;
    }
  }
  return changed;
}

function fill(
  image: StudioBitmap,
  selection: BitmapRect | undefined,
  paint: (x: number, y: number) => number,
) {
  const view = pixels(image);
  const { left, top, right, bottom } = clip(image, selection);
  let changed = false;
  for (let y = top; y < bottom; y++)
    for (let x = left, index = y * image.width + x; x < right; x++, index++)
      if (write(view, index, paint(x, y))) changed = true;
  return changed;
}

/** Endpoints are pixel centers in image space, independent of the selection. */
export function fillGradient(
  image: StudioBitmap,
  from: BitmapPoint,
  to: BitmapPoint,
  firstColor: BitmapColor,
  lastColor: BitmapColor,
  selection?: BitmapRect,
) {
  checkPoint(from);
  checkPoint(to);
  const first = colorValue(firstColor),
    last = colorValue(lastColor);
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy || 1;
  return fill(image, selection, (x, y) =>
    mix(first, last, ((x - from.x) * dx + (y - from.y) * dy) / lengthSquared),
  );
}

export function fillPattern(
  image: StudioBitmap,
  pattern: BitmapPattern,
  firstColor: BitmapColor,
  lastColor: BitmapColor,
  size = 8,
  selection?: BitmapRect,
) {
  checkSize(size);
  const first = colorValue(firstColor),
    last = colorValue(lastColor);
  switch (pattern) {
    case 'checker':
      return fill(image, selection, (x, y) =>
        (Math.floor(x / size) + Math.floor(y / size)) % 2 === 0 ? first : last,
      );
    case 'stripes':
      return fill(image, selection, (x, y) =>
        Math.floor((x + y) / size) % 2 === 0 ? first : last,
      );
    case 'dots': {
      const period = 2 * size,
        center = (size - 1) / 2;
      return fill(image, selection, (x, y) => {
        const dx = (x % period) - center,
          dy = (y % period) - center;
        return dx * dx + dy * dy <= (size * size) / 4 ? first : last;
      });
    }
    default:
      throw new TypeError('Choose a checker, stripes or dots pattern.');
  }
}

/** Rasterize at pixel centers. Outlines stay inside the supplied rectangle. */
export function paintShape(
  image: StudioBitmap,
  shape: 'rectangle' | 'ellipse',
  rect: BitmapRect,
  color: BitmapColor,
  filled: boolean,
  size = 1,
  selection?: BitmapRect,
) {
  const view = pixels(image);
  const value = colorValue(color);
  if (shape !== 'rectangle' && shape !== 'ellipse')
    throw new TypeError('Choose a rectangle or ellipse.');
  checkRect(rect);
  checkSize(size);
  const clipRect = clip(image, selection);
  const left = Math.max(clipRect.left, rect.x),
    right = Math.min(clipRect.right, rect.x + rect.width);
  const top = Math.max(clipRect.top, rect.y),
    bottom = Math.min(clipRect.bottom, rect.y + rect.height);
  const inside = (x: number, y: number, inset: number) => {
    const w = rect.width - 2 * inset,
      h = rect.height - 2 * inset;
    if (w <= 0 || h <= 0) return false;
    const dx = Math.abs((x - rect.x) * 2 + 1 - rect.width);
    const dy = Math.abs((y - rect.y) * 2 + 1 - rect.height);
    return shape === 'rectangle' ? dx < w && dy < h : (dx / w) ** 2 + (dy / h) ** 2 <= 1;
  };
  let changed = false;
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      if (!inside(x, y, 0) || (!filled && inside(x, y, size))) continue;
      if (write(view, y * image.width + x, value)) changed = true;
    }
  return changed;
}

export function filterBitmap(image: StudioBitmap, filter: BitmapFilter, selection?: BitmapRect) {
  const view = pixels(image);
  const { left, top, right, bottom } = clip(image, selection);
  let changed = false;
  if (filter === 'flip-horizontal' || filter === 'flip-vertical') {
    const horizontal = filter === 'flip-horizontal';
    const endX = horizontal ? Math.floor((right + left) / 2) : right;
    const endY = horizontal ? bottom : Math.floor((bottom + top) / 2);
    for (let y = top; y < endY; y++)
      for (let x = left; x < endX; x++) {
        const a = (y * image.width + x) * 4;
        const b = horizontal
          ? (y * image.width + right + left - 1 - x) * 4
          : ((bottom + top - 1 - y) * image.width + x) * 4;
        const first = view.getUint32(a),
          last = view.getUint32(b);
        if (first === last) continue;
        view.setUint32(a, last);
        view.setUint32(b, first);
        changed = true;
      }
    return changed;
  }
  if (filter !== 'invert' && filter !== 'grayscale') throw new TypeError('Choose a bitmap filter.');
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++) {
      const i = y * image.width + x;
      const color = view.getUint32(i * 4);
      if (filter === 'invert') view.setUint32(i * 4, color ^ 0xffffff00);
      else {
        const gray = Math.round(
          ((color >>> 24) * 299 + ((color >>> 16) & 255) * 587 + ((color >>> 8) & 255) * 114) /
            1000,
        );
        if (!write(view, i, gray * 0x01010100 + (color & 255))) continue;
      }
      changed = true;
    }
  return changed;
}
