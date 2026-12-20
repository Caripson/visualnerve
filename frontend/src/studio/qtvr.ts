import { StorageError } from '../model/errors';
import { studioAssetLimits, type StudioPanoramaNode } from './document';
import { qtvrWorld } from './qtvr-movie';

type ConvertedNode = Omit<StudioPanoramaNode, 'assetId'> & {
  width: number;
  height: number;
  mime: 'image/jpeg' | 'image/png';
  bytes: Uint8Array<ArrayBuffer>;
};

// Standard QTVR order: front, right, back, left, up, down. For each
// longitude/latitude ray intersect the nearest cube face, then interpolate
// between pixel centres on that face. Keep +Y pointing up in world space.
export function projectQtvrCube(faces: Uint8ClampedArray[], side: number, out: Uint8ClampedArray) {
  const w = 4 * side,
    h = 2 * side;
  const sin = new Float64Array(w),
    cos = new Float64Array(w);
  for (let i = 0; i < w; i++) {
    const angle = ((i + 0.5) / w - 0.5) * Math.PI * 2;
    sin[i] = Math.sin(angle);
    cos[i] = Math.cos(angle);
  }
  let p = 0;
  for (let j = 0; j < h; j++) {
    const y = Math.tan((0.5 - (j + 0.5) / h) * Math.PI);
    for (let i = 0; i < w; i++) {
      const x = sin[i],
        z = cos[i];
      let face: number, u: number, v: number;
      if (Math.abs(y) >= Math.max(Math.abs(x), Math.abs(z))) {
        face = y > 0 ? 4 : 5;
        u = x / Math.abs(y);
        v = z / y;
      } else if (Math.abs(x) > Math.abs(z)) {
        face = x > 0 ? 1 : 3;
        u = -z / x;
        v = -y / Math.abs(x);
      } else {
        face = z > 0 ? 0 : 2;
        u = x / z;
        v = -y / Math.abs(z);
      }
      const pixels = faces[face];
      const a = Math.max(0, Math.min(side - 1, (u + 1) * side * 0.5 - 0.5));
      const b = Math.max(0, Math.min(side - 1, (v + 1) * side * 0.5 - 0.5));
      const col = Math.floor(a),
        row = Math.floor(b);
      const ix = (row * side + col) * 4,
        right = col === side - 1 ? 0 : 4,
        below = row === side - 1 ? 0 : 4 * side;
      const fx = a - col,
        fy = b - row;
      for (let k = ix; k < ix + 4; k++)
        out[p++] =
          (1 - fy) * ((1 - fx) * pixels[k] + fx * pixels[k + right]) +
          fy * ((1 - fx) * pixels[k + below] + fx * pixels[k + below + right]);
    }
  }
}

async function convertFaces(
  faces: Uint8Array[],
  side: number,
  mime: ConvertedNode['mime'],
  signal?: AbortSignal,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new StorageError(422, 'This browser cannot convert panoramic images.');
    const pixels: Uint8ClampedArray[] = [];
    for (const frame of faces) {
      signal?.throwIfAborted();
      const image = await createImageBitmap(new Blob([new Uint8Array(frame)], { type: mime }));
      try {
        signal?.throwIfAborted();
        if (image.width !== side || image.height !== side)
          throw new StorageError(422, 'A panorama face has unexpected dimensions.');
        ctx.clearRect(0, 0, side, side);
        ctx.drawImage(image, 0, 0);
        pixels.push(ctx.getImageData(0, 0, side, side).data);
      } finally {
        image.close();
      }
    }
    const width = (canvas.width = side * 4),
      height = (canvas.height = side * 2);
    const output = ctx.createImageData(width, height);
    projectQtvrCube(pixels, side, output.data);
    ctx.putImageData(output, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.94));
    signal?.throwIfAborted();
    if (!blob || blob.type !== mime)
      throw new StorageError(422, 'Could not save this panorama view.');
    if (blob.size > studioAssetLimits.assetBytes)
      throw new StorageError(413, 'Each converted panorama must fit within 2 MiB.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { width, height, mime, bytes };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Convert the supported local QTVR profile once. No media handlers or
 * movie data are needed by the Stage, the worker, or the offline Player. */
export async function readQtvr(bytes: Uint8Array, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const world = qtvrWorld(bytes);
  const nodes: ConvertedNode[] = [];
  for (const { faces, ...node } of world.nodes) {
    const image = await convertFaces(
      faces,
      world.side,
      world.format === 'png' ? 'image/png' : 'image/jpeg',
      signal,
    );
    signal?.throwIfAborted();
    nodes.push({ ...node, ...image });
  }
  return { startNodeId: world.startNodeId, nodes };
}
