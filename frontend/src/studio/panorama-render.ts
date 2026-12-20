import type { StudioAssetV1 } from './document';
import { panoramaLens, radians, type PanoramaView } from './panorama';

// A panorama can be placed many times. Share the decoded texture for each
// live original, without pinning its bytes after its last sprite disappears.
const textures = new WeakMap<StudioAssetV1, WeakRef<ImageData>>();
const pendingTextures = new WeakMap<StudioAssetV1, Promise<ImageData>>();
export function panoramaTexture(asset: StudioAssetV1) {
  const texture = textures.get(asset)?.deref();
  if (texture) return Promise.resolve(texture);
  let pending = pendingTextures.get(asset);
  if (!pending) {
    pending = decode(asset)
      .then((img) => {
        textures.set(asset, new WeakRef(img));
        return img;
      })
      .finally(() => pendingTextures.delete(asset));
    pendingTextures.set(asset, pending);
  }
  return pending;
}
async function decode(asset: StudioAssetV1) {
  if (asset.mime !== 'image/jpeg' && asset.mime !== 'image/png')
    throw new Error('Unsupported panorama image.');
  const img = new Image();
  img.src = 'data:' + asset.mime + ';base64,' + asset.data;
  await img.decode();
  if (img.naturalWidth !== asset.widthPx || img.naturalHeight !== asset.heightPx)
    throw new Error('Panorama image dimensions changed.');
  const scratch = document.createElement('canvas');
  scratch.width = asset.widthPx;
  scratch.height = asset.heightPx;
  try {
    const ctx = scratch.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw panoramas.');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, asset.widthPx, asset.heightPx);
  } finally {
    scratch.width = scratch.height = 0;
  }
}

// Bilinear sampling in the equirectangular texture, wrapping across its
// horizontal seam and clamping at the poles. Pixel centers are half-integers.
export function renderPanorama(texture: ImageData, view: PanoramaView, out: ImageData) {
  const { width: w, height: h, data } = texture;
  const { width, height, data: result } = out;
  const { sin, cos, focal, cx, cy } = panoramaLens(view, out);
  const mid = (view.pan / 360 + 0.5) * w - 0.5;
  const longitude = w / (360 * radians),
    latitude = h / (180 * radians);
  let offset = 0;
  for (let j = 0; j < height; j++) {
    const up = cy - j - 0.5;
    const y = focal * sin + up * cos,
      z = focal * cos - up * sin;
    for (let i = 0; i < width; i++) {
      const x = i + 0.5 - cx;
      const u = mid + longitude * Math.atan2(x, z);
      const v = Math.max(
        0,
        Math.min(h - 1, h / 2 - 0.5 - latitude * Math.atan2(y, Math.sqrt(x * x + z * z))),
      );
      const ix = Math.floor(u),
        iy = Math.floor(v),
        fx = u - ix,
        fy = v - iy;
      const a = 4 * (iy * w + ((ix + w) % w)),
        b = 4 * (iy * w + ((ix + 1 + w) % w)),
        d = iy < h - 1 ? 4 * w : 0;
      const wa = (1 - fx) * (1 - fy),
        wb = fx * (1 - fy),
        wc = (1 - fx) * fy,
        wd = fx * fy;
      // Interpolate coverage first so transparent PNG edges retain their hue.
      const aa = wa * data[a + 3],
        ab = wb * data[b + 3],
        ac = wc * data[a + d + 3],
        ad = wd * data[b + d + 3];
      const alpha = aa + ab + ac + ad;
      for (let k = 0; k < 3; k++)
        result[offset++] = alpha
          ? (aa * data[a + k] + ab * data[b + k] + ac * data[a + d + k] + ad * data[b + d + k]) /
            alpha
          : 0;
      result[offset++] = alpha;
    }
  }
}

export function paintPanorama(
  canvas: HTMLCanvasElement,
  texture: ImageData,
  view: PanoramaView,
  w: number,
  h: number,
  maxEdge = 2048,
) {
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw panoramas.');
  const pixels = ctx.createImageData(width, height);
  renderPanorama(texture, view, pixels);
  ctx.putImageData(pixels, 0, 0);
}

export async function panoramaPng(
  asset: StudioAssetV1,
  view: PanoramaView,
  width: number,
  height: number,
) {
  const canvas = document.createElement('canvas');
  try {
    paintPanorama(canvas, await panoramaTexture(asset), view, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    canvas.width = canvas.height = 0;
  }
}
