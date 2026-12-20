import { crc32 } from '../model/crc32';
import type { StudioAssetV1 } from './document';
import { validatedIndexedPalette } from './matte-png';

function readTable(asset: StudioAssetV1) {
  const palette = validatedIndexedPalette(asset);
  if (!palette) return;
  const colors: string[] = [];
  for (let i = 0; i < palette.length; i += 3) {
    const rgb = (palette[i] << 16) | (palette[i + 1] << 8) | palette[i + 2];
    colors.push('#' + rgb.toString(16).padStart(6, '0'));
  }
  // Align to base64 triplets around the PLTE name, payload and CRC. Keep at
  // most 780 bytes, never the temporary IDAT or inflated scanline buffers.
  const start = Math.floor((palette.byteOffset - 4) / 3) * 3;
  const end = Math.ceil((palette.byteOffset + palette.length + 4) / 3) * 3;
  return {
    colors: Object.freeze(colors),
    bytes: new Uint8Array(palette.buffer, start, end - start).slice(),
    offset: palette.byteOffset - start,
    from: (start / 3) * 4,
    to: (end / 3) * 4,
    variants: new Map<string, StudioAssetV1>(),
  };
}

const tables = new WeakMap<
  StudioAssetV1,
  { source: StudioAssetV1; table: ReturnType<typeof readTable> }
>();
const originals = new WeakMap<StudioAssetV1, StudioAssetV1>();

function tableFor(asset: StudioAssetV1) {
  if (asset.mime !== 'image/png') return;
  const cached = tables.get(asset);
  const source = cached?.source;
  if (
    source &&
    source.data === asset.data &&
    source.byteLength === asset.byteLength &&
    source.widthPx === asset.widthPx &&
    source.heightPx === asset.heightPx &&
    source.encoding === asset.encoding &&
    source.id === asset.id &&
    source.sha256 === asset.sha256
  )
    return cached.table;
  const table = readTable(asset);
  tables.set(asset, { source: { ...asset }, table });
  return table;
}

/** Source slot order, including repeated RGB entries with different alpha. */
export function indexedPngColors(asset: StudioAssetV1): readonly string[] | undefined {
  return tableFor(asset)?.colors;
}

/** Matte, color keys and mask coverage refer to the unmodified Cast artwork. */
export function originalPng(asset: StudioAssetV1): StudioAssetV1 {
  return originals.get(asset) ?? asset;
}

export function projectIndexedPng(
  asset: StudioAssetV1,
  indices: readonly number[],
  movieColors: readonly string[],
): StudioAssetV1 {
  const table = tableFor(asset);
  if (!table) return asset;
  const { colors, bytes, offset, from, to, variants } = table;
  const mapped = colors.map((rgb, i) => movieColors[indices[i]]?.toLowerCase() ?? rgb);
  if (mapped.every((rgb, i) => rgb === colors[i])) return asset;
  const key = mapped.join('');
  const cached = variants.get(key);
  if (cached) return cached;

  const chunk = bytes.slice();
  let at = offset;
  for (const color of mapped) {
    const rgb = Number.parseInt(color.slice(1), 16);
    chunk[at++] = rgb >>> 16;
    chunk[at++] = rgb >>> 8;
    chunk[at++] = rgb;
  }
  new DataView(chunk.buffer).setUint32(at, crc32(chunk.subarray(offset - 4, at)));
  const replacement = btoa(String.fromCharCode(...chunk));
  // SVG exports share resources between both sides of a transition. A
  // presentation-only ID must distinguish their palettes and the raw source.
  const projected = {
    ...asset,
    id: asset.id + '/PLTE/' + replacement,
    data: asset.data.slice(0, from) + replacement + asset.data.slice(to),
  };
  originals.set(projected, asset);
  // Bound retained frames during fades and cycles on large images.
  if (variants.size >= 4) variants.delete(variants.keys().next().value!);
  variants.set(key, projected);
  return projected;
}
