import { unzlibSync } from 'fflate';
import { crc32 } from '../model/crc32';
import type { StudioAssetV1 } from './document';
import { studioImageOrientation } from './image-orientation';

const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const channels = [1, 0, 3, 1, 2, 0, 4];
// Mirror studioAssetLimits here. The project validator itself depends on the matte decoder.
export const pngLimits = {
  assetBytes: 2 * 1024 * 1024,
  sidePixels: 4096,
  decodedPixels: 16_000_000,
} as const;

function pngBytes(asset: StudioAssetV1) {
  const { mime, encoding, data, byteLength, widthPx, heightPx } = asset;
  if (mime !== 'image/png' || encoding !== 'base64') throw new Error('Choose a PNG image.');
  if (
    !Number.isInteger(byteLength) ||
    byteLength < 45 ||
    byteLength > pngLimits.assetBytes ||
    typeof data !== 'string' ||
    data.length !== 4 * Math.ceil(byteLength / 3)
  )
    throw new Error('Choose a valid PNG of at most 2 MiB.');
  if (
    !Number.isInteger(widthPx) ||
    !Number.isInteger(heightPx) ||
    widthPx < 1 ||
    heightPx < 1 ||
    widthPx > pngLimits.sidePixels ||
    heightPx > pngLimits.sidePixels ||
    widthPx * heightPx > pngLimits.decodedPixels
  )
    throw new Error(
      'Invalid PNG dimensions. Studio supports up to 4096 pixels per side and 16 million pixels.',
    );
  let decoded: string;
  try {
    decoded = atob(data);
  } catch {
    throw new Error('Invalid PNG base64 encoding.');
  }
  if (decoded.length !== byteLength || btoa(decoded) !== data)
    throw new Error('Invalid base64 or PNG byte length.');
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  if (signature.some((v, i) => bytes[i] !== v)) throw new Error('Invalid PNG signature.');
  return bytes;
}

// Sample original colors, keeping the display orientation used at import.
function parsePng(asset: StudioAssetV1) {
  const bytes = pngBytes(asset);
  const orientation = studioImageOrientation(bytes, 'png');
  const width = orientation >= 5 ? asset.heightPx : asset.widthPx;
  const height = orientation >= 5 ? asset.widthPx : asset.heightPx;
  const view = new DataView(bytes.buffer);
  const compressed = new Uint8Array(bytes.length);
  let length = 0,
    ended = false,
    seenImage = false,
    afterImage = false;
  let palette: Uint8Array | undefined;
  let transparent: Uint8Array | undefined;
  let depth = 0,
    color = 0,
    interlaced = false;
  for (let at = 8; at < bytes.length; ) {
    if (at + 12 > bytes.length) throw new Error('Truncated PNG chunk.');
    const size = view.getUint32(at);
    const start = at + 8,
      end = start + size;
    if (end + 4 > bytes.length) throw new Error('Truncated PNG chunk data.');
    const name = String.fromCharCode(...bytes.subarray(at + 4, start));
    if (!/^[a-zA-Z]{4}$/.test(name) || crc32(bytes.subarray(at + 4, end)) !== view.getUint32(end))
      throw new Error('Invalid PNG chunk name or checksum.');
    if (at === 8 && name !== 'IHDR') throw new Error('Missing PNG header.');
    if (seenImage && name !== 'IDAT') afterImage = true;
    const data = bytes.subarray(start, end);
    switch (name) {
      case 'IHDR':
        if (
          at !== 8 ||
          size !== 13 ||
          view.getUint32(start) !== width ||
          view.getUint32(start + 4) !== height
        )
          throw new Error('Invalid PNG header or mismatched dimensions.');
        depth = data[8];
        color = data[9];
        if (
          !channels[color] ||
          ![1, 2, 4, 8, 16].includes(depth) ||
          (color === 3 ? depth === 16 : color !== 0 && depth < 8) ||
          data[10] !== 0 ||
          data[11] !== 0 ||
          data[12] > 1
        )
          throw new Error('Unsupported PNG format or sample depth.');
        interlaced = data[12] === 1;
        break;
      case 'acTL':
      case 'fcTL':
      case 'fdAT':
        throw new Error('Choose a still image. Animated PNG images are unsupported.');
      case 'PLTE':
        if (
          palette ||
          transparent ||
          seenImage ||
          color === 0 ||
          color === 4 ||
          !size ||
          size % 3 ||
          size > 768 ||
          (color === 3 && size > 3 * (1 << depth))
        )
          throw new Error('Invalid PNG palette.');
        palette = data;
        break;
      case 'tRNS':
        if (
          transparent ||
          seenImage ||
          !size ||
          !(color === 3
            ? palette && size <= palette.length / 3
            : color === 0
              ? size === 2
              : color === 2 && size === 6)
        )
          throw new Error('Invalid PNG transparency.');
        if (color !== 3)
          for (let offset = start; offset < end; offset += 2)
            if (view.getUint16(offset) >= 1 << depth)
              throw new Error('Invalid PNG transparent sample.');
        transparent = data;
        break;
      case 'IDAT':
        if (afterImage || (color === 3 && !palette))
          throw new Error('Invalid PNG image data or missing palette.');
        seenImage = true;
        compressed.set(data, length);
        length += size;
        break;
      case 'IEND':
        if (size || end + 4 !== bytes.length) throw new Error('Invalid PNG end chunk.');
        ended = true;
        break;
      default:
        if (name[0] === name[0].toUpperCase()) throw new Error('Unsupported critical PNG chunk.');
    }
    at = end + 4;
  }
  if (!ended || length < 6) throw new Error('Incomplete PNG image data.');
  return {
    width,
    height,
    orientation,
    color,
    depth,
    interlaced,
    palette,
    transparent,
    compressed: compressed.subarray(0, length),
  };
}

// fflate checks the zlib header but leaves validation of the Adler-32 trailer to the caller.
function inflate(compressed: Uint8Array, expected: number) {
  let raw: Uint8Array;
  try {
    // One sentinel byte makes a truncated oversized expansion distinguishable from an exact fit.
    raw = unzlibSync(compressed, { out: new Uint8Array(expected + 1) });
  } catch {
    throw new Error('Invalid compressed PNG data.');
  }
  if (raw.length !== expected) throw new Error('Unexpected decoded PNG length.');
  let a = 1,
    b = 0;
  for (let i = 0; i < raw.length; ) {
    const end = Math.min(i + 5552, raw.length);
    for (; i < end; i++) {
      a += raw[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  if (
    b * 65536 + a !==
    new DataView(compressed.buffer, compressed.byteOffset).getUint32(compressed.length - 4)
  )
    throw new Error('Invalid PNG data checksum.');
  return raw;
}

// Each Adam7 pass has its own previous scanline. Passes are [x, y, x stride, y stride].
// https://www.w3.org/TR/png-3/#8Interlace
const adam7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];
function unfilter(
  row: Uint8Array,
  previous: Uint8Array | undefined,
  stride: number,
  filter: number,
) {
  if (!filter) return;
  if (filter > 4) throw new Error('Invalid PNG scanline filter.');
  for (let i = 0; i < row.length; i++) {
    const a = i >= stride ? row[i - stride] : 0,
      b = previous?.[i] ?? 0;
    if (filter === 1) row[i] += a;
    else if (filter === 2) row[i] += b;
    else if (filter === 3) row[i] += (a + b) >> 1;
    else {
      const c = i >= stride ? (previous?.[i - stride] ?? 0) : 0;
      const da = Math.abs(b - c),
        db = Math.abs(a - c),
        dc = Math.abs(a + b - 2 * c);
      row[i] += da <= db && da <= dc ? a : db <= dc ? b : c;
    }
  }
}

function sample(row: Uint8Array, index: number, depth: number) {
  if (depth === 8) return row[index];
  if (depth === 16) return row[index * 2] * 256 + row[index * 2 + 1];
  const bit = index * depth;
  return (row[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
}

// Map raw PNG columns and rows into row-major, display-oriented pixels.
// The signed steps also handle interlaced images without another pixel buffer.
function pixelLayout({ widthPx: w, heightPx: h }: StudioAssetV1, orientation: number) {
  switch (orientation) {
    case 2:
      return { origin: w - 1, column: -1, row: w };
    case 3:
      return { origin: w * h - 1, column: -1, row: -w };
    case 4:
      return { origin: w * (h - 1), column: 1, row: -w };
    case 5:
      return { origin: 0, column: w, row: 1 };
    case 6:
      return { origin: w - 1, column: w, row: -1 };
    case 7:
      return { origin: w * h - 1, column: -w, row: -1 };
    case 8:
      return { origin: w * (h - 1), column: -w, row: 1 };
    default:
      return { origin: 0, column: 1, row: w };
  }
}

export function decodeMattePng(asset: StudioAssetV1) {
  return decodePng(asset, 'mask');
}

export function decodeRgbaPng(asset: StudioAssetV1, transparentSlots?: readonly boolean[]) {
  return decodePng(asset, 'rgba', transparentSlots);
}

// The PLTE view points into the checked source bytes so the renderer can
// replace this single chunk without touching compressed scanlines.
export function validatedIndexedPalette(asset: StudioAssetV1) {
  return decodePng(asset, 'palette');
}

// Keep the outputs independent. A mask uses original 16-bit samples and
// one byte per pixel, while painting needs the RGB even under transparent pixels.
function decodePng(asset: StudioAssetV1, format: 'mask'): Uint8Array<ArrayBuffer>;
function decodePng(asset: StudioAssetV1, format: 'palette'): Uint8Array | undefined;
function decodePng(
  asset: StudioAssetV1,
  format: 'rgba',
  transparentSlots?: readonly boolean[],
): Uint8ClampedArray<ArrayBuffer>;
function decodePng(
  asset: StudioAssetV1,
  format: 'mask' | 'rgba' | 'palette',
  transparentSlots?: readonly boolean[],
) {
  const { width, height, orientation, color, depth, interlaced, palette, transparent, compressed } =
    parsePng(asset);
  // A truecolor PNG may have a suggested PLTE, but its pixels are not indices.
  if (format === 'palette' && color !== 3) return;
  const layout = pixelLayout(asset, orientation);
  const count = channels[color],
    bits = count * depth;
  const passes = (interlaced ? adam7 : [[0, 0, 1, 1]]).flatMap(([x, y, dx, dy]) => {
    if (x >= width || y >= height) return [];
    const columns = Math.ceil((width - x) / dx);
    return [
      {
        x,
        y,
        dx,
        dy,
        columns,
        lines: Math.ceil((height - y) / dy),
        bytes: Math.ceil((columns * bits) / 8),
      },
    ];
  });
  const expected = passes.reduce((sum, pass) => sum + (pass.bytes + 1) * pass.lines, 0);
  const raw = inflate(compressed, expected);
  const output =
    format === 'mask'
      ? new Uint8Array(width * height)
      : format === 'rgba'
        ? new Uint8ClampedArray(width * height * 4)
        : undefined;
  const max = (1 << depth) - 1;
  const key =
    transparent && color !== 3
      ? new DataView(transparent.buffer, transparent.byteOffset, transparent.length)
      : undefined;
  const red = key?.getUint16(0),
    green = color === 2 ? key?.getUint16(2) : undefined,
    blue = color === 2 ? key?.getUint16(4) : undefined;
  let at = 0;
  for (const pass of passes) {
    let previous: Uint8Array | undefined;
    for (let y = pass.y; y < height; y += pass.dy) {
      const filter = raw[at++];
      const row = raw.subarray(at, at + pass.bytes);
      at += pass.bytes;
      unfilter(row, previous, Math.ceil(bits / 8), filter);
      previous = row;
      if (!output) {
        // Validate every index once on import without allocating a pixel buffer.
        if (!palette) throw new Error('Missing PNG palette.');
        if (palette.length !== 3 * (1 << depth))
          for (let x = 0; x < pass.columns; x++)
            if (sample(row, x, depth) * 3 >= palette.length)
              throw new Error('Invalid PNG palette index.');
        continue;
      }
      const start = layout.origin + y * layout.row + pass.x * layout.column;
      const stride = pass.dx * layout.column;
      if (output instanceof Uint8ClampedArray) {
        if (color === 6 && depth === 8 && stride === 1) {
          output.set(row, start * 4);
          continue;
        }
        for (let x = 0; x < pass.columns; x++) {
          const i = x * count;
          const offset = (start + x * stride) * 4;
          const r = sample(row, i, depth);
          if (color === 3) {
            if (!palette || r * 3 >= palette.length) throw new Error('Invalid PNG palette index.');
            output[offset] = palette[r * 3];
            output[offset + 1] = palette[r * 3 + 1];
            output[offset + 2] = palette[r * 3 + 2];
            output[offset + 3] = transparentSlots?.[r] ? 0 : (transparent?.[r] ?? 255);
            continue;
          }
          const gray = color === 0 || color === 4;
          const g = gray ? r : sample(row, i + 1, depth);
          const b = gray ? r : sample(row, i + 2, depth);
          const alpha =
            color === 4 || color === 6
              ? sample(row, i + count - 1, depth)
              : r === red && (gray || (g === green && b === blue))
                ? 0
                : max;
          output[offset] = Math.round((r * 255) / max);
          output[offset + 1] = Math.round((g * 255) / max);
          output[offset + 2] = Math.round((b * 255) / max);
          output[offset + 3] = Math.round((alpha * 255) / max);
        }
        continue;
      }
      for (let x = 0; x < pass.columns; x++) {
        const i = x * count,
          r = sample(row, i, depth);
        let ink: boolean;
        if (color === 3) {
          if (!palette || r * 3 >= palette.length) throw new Error('Invalid PNG palette index.');
          ink =
            transparent?.[r] !== 0 &&
            (palette[r * 3] !== 255 || palette[r * 3 + 1] !== 255 || palette[r * 3 + 2] !== 255);
        } else if (color === 0 || color === 4) {
          ink = r !== max && r !== red && (color === 0 || sample(row, i + 1, depth) > 0);
        } else {
          const g = sample(row, i + 1, depth),
            b = sample(row, i + 2, depth);
          ink =
            (r !== max || g !== max || b !== max) &&
            (r !== red || g !== green || b !== blue) &&
            (color === 2 || sample(row, i + 3, depth) > 0);
        }
        output[start + x * stride] = ink ? 1 : 0;
      }
    }
  }
  return output ?? palette;
}
