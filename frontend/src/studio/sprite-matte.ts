import type { StudioAssetV1 } from './document';
import { decodeMattePng } from './matte-png';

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

function compress(asset: StudioAssetV1): StudioMatte {
  const pixels = decodeMattePng(asset);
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
  if ('error' in result || !result.ink.length) return 'M0 0Z';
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
