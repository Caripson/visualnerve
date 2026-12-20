import { assertExportActive, waitForExport, type ExportGuard } from '../export/guard';
import type {
  SpriteQuad,
  StudioAssetV1,
  StudioBackdropInkKind,
  StudioStageFrame,
} from './document';
import { compositeInkSource } from './ink-composite';
import { decodeRgbaPng } from './matte-png';
import type { StageQuadPlacement } from './stage-quad-export';

export interface StageInkLayer {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
}

export interface InkWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Bitmap {
  type: 'bitmap';
  id: string;
  placement: StageQuadPlacement;
  asset: StudioAssetV1;
  ink: StudioBackdropInkKind;
  color: string;
  opacity: number;
}

interface Ordinary<T> {
  type: 'ordinary';
  artwork: T;
  corners: SpriteQuad;
  image?: { asset: StudioAssetV1; opacity: number };
}
export type InkEntry<T> =
  | Ordinary<T>
  | Bitmap
  | { type: 'erase'; corners: SpriteQuad }
  | { type: 'trail'; id: string; seed?: StageInkLayer; layers: InkEntry<T>[] }
  | { type: 'film'; id: string; clip: SpriteQuad; opacity: number; layers: InkEntry<T>[] };

function crop(corners: SpriteQuad, frame: InkWindow): InkWindow {
  const xs = corners.map((p) => p.x),
    ys = corners.map((p) => p.y);
  const x = Math.max(frame.x, Math.floor(Math.min(...xs)));
  const y = Math.max(frame.y, Math.floor(Math.min(...ys)));
  return {
    x,
    y,
    width: Math.min(frame.x + frame.width, Math.ceil(Math.max(...xs))) - x,
    height: Math.min(frame.y + frame.height, Math.ceil(Math.max(...ys))) - y,
  };
}

function visible(rect: InkWindow) {
  return rect.width > 0 && rect.height > 0;
}

function areaOf<T>(entry: InkEntry<T>, frame: InkWindow): InkWindow {
  if (entry.type === 'bitmap') return crop(entry.placement.corners, frame);
  if (entry.type === 'film') return crop(entry.clip, frame);
  if (entry.type !== 'trail') return crop(entry.corners, frame);
  // An eraser can only remove old pixels. Never allocate a larger canvas
  // just because an erase quad extends beyond the edge of a stamp.
  const { seed } = entry;
  let x = seed?.x ?? frame.x + frame.width;
  let y = seed?.y ?? frame.y + frame.height;
  let right = seed ? seed.x + seed.canvas.width : frame.x;
  let bottom = seed ? seed.y + seed.canvas.height : frame.y;
  for (const mark of entry.layers) {
    if (mark.type === 'erase') continue;
    const area = areaOf(mark, frame);
    if (!visible(area)) continue;
    x = Math.min(x, area.x);
    y = Math.min(y, area.y);
    right = Math.max(right, area.x + area.width);
    bottom = Math.max(bottom, area.y + area.height);
  }
  return { x, y, width: right - x, height: bottom - y };
}

function allocate({ x, y, width, height }: InkWindow): StageInkLayer {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, x, y };
}

function release(layer: StageInkLayer) {
  layer.canvas.width = layer.canvas.height = 0;
}

function context(layer: StageInkLayer) {
  const ctx = layer.canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not allocate the Stage Ink surface.');
  return ctx;
}

// Keep decoded originals available between frames, without retaining a closed
// project. Editing in Paint may change the bytes behind an existing Cast ID.
const originals = new WeakMap<
  StudioAssetV1,
  { source: StudioAssetV1; pixels: Uint8ClampedArray }
>();
const recent: { asset: WeakRef<StudioAssetV1>; size: number }[] = [];
let bytes = 0;
function pixelsFor(asset: StudioAssetV1) {
  const cached = originals.get(asset);
  if (
    cached &&
    cached.source.data === asset.data &&
    cached.source.widthPx === asset.widthPx &&
    cached.source.heightPx === asset.heightPx
  )
    return cached.pixels;
  const pixels = decodeRgbaPng(asset);
  const size = pixels.byteLength;
  if (size <= 64 * 1024 * 1024) {
    bytes += size;
    while (recent.length >= 128 || bytes > 64 * 1024 * 1024) {
      const removed = recent.shift()!;
      bytes -= removed.size;
      const expired = removed.asset.deref();
      if (expired) originals.delete(expired);
    }
    recent.push({ asset: new WeakRef(asset), size });
    originals.set(asset, { source: { ...asset }, pixels });
  }
  return pixels;
}

// Read straight PNG components at pixel centers. Interpolating or premultiplying
// before applying XOR could flip every bit of an otherwise solid color.
function sample(
  {
    placement: {
      matrix: { a, b, c, d, e, f, g, h, z },
    },
    asset,
    opacity,
    color,
  }: Bitmap,
  pixels: Uint8ClampedArray,
  x0: number,
  y0: number,
  image: ImageData,
) {
  const { width, height, data } = image;
  const tint = color ? parseInt(color.slice(1), 16) : 0xffffff;
  const r = tint >> 16,
    green = (tint >> 8) & 255,
    blue = tint & 255;
  let index = 0;
  for (let row = 0; row < height; row++) {
    const y = y0 + row + 0.5;
    const yx = b - y * g,
      yy = d - y * h;
    for (let col = 0; col < width; col++, index += 4) {
      const x = x0 + col + 0.5;
      const xx = a - x * g,
        xy = c - x * h;
      const det = xx * yy - xy * yx;
      const u = ((x * z - e) * yy - (y * z - f) * xy) / det;
      const v = ((y * z - f) * xx - (x * z - e) * yx) / det;
      if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) continue;
      const i =
        (Math.floor(v * asset.heightPx) * asset.widthPx + Math.floor(u * asset.widthPx)) * 4;
      data[index] = (pixels[i] * r) / 255;
      data[index + 1] = (pixels[i + 1] * green) / 255;
      data[index + 2] = (pixels[i + 2] * blue) / 255;
      data[index + 3] = Math.round(pixels[i + 3] * opacity);
    }
  }
}

async function drawBitmap(
  item: Bitmap,
  layer: StageInkLayer,
  backdrop: StageInkLayer | undefined,
  background: string,
  guard?: ExportGuard,
) {
  const pixels = pixelsFor(item.asset);
  const { canvas, x, y } = layer;
  const { width, height } = canvas;
  const ctx = context(layer);
  const below = backdrop && context(backdrop);
  const band = Math.floor(262144 / width);
  // A solid backdrop needs neither a second canvas nor a readback.
  const solid =
    !below && background !== 'transparent'
      ? new Uint8ClampedArray(width * Math.min(height, band) * 4)
      : undefined;
  if (solid) {
    const rgba = parseInt(background.slice(1), 16);
    solid.set([rgba >> 16, (rgba >> 8) & 255, rgba & 255, 255]);
    const values = new Uint32Array(solid.buffer);
    values.fill(values[0]);
  }
  for (let row = 0; row < height; row += band) {
    if (row && row % (band * 4) === 0)
      await waitForExport(new Promise<void>((done) => setTimeout(done, 0)), guard);
    assertExportActive(guard);
    const image = ctx.createImageData(width, Math.min(height - row, band));
    sample(item, pixels, x, y + row, image);
    const colors =
      below && backdrop
        ? below.getImageData(x - backdrop.x, y + row - backdrop.y, width, image.height).data
        : solid?.subarray(0, image.data.length);
    if (colors) compositeInkSource(item.ink, image.data, colors);
    ctx.putImageData(image, 0, row);
  }
}

// Common case during playback: an animated Ink sprite above a static image.
// Decode the original directly, avoiding a large nested SVG on every frame.
// Neither cache holds the project's bytes after its asset is released.
const images = new WeakMap<StudioAssetV1, { data: string; image: WeakRef<HTMLImageElement> }>();
async function paintOriginal<T>(
  target: StageInkLayer,
  { asset, opacity }: NonNullable<Ordinary<T>['image']>,
  [tl, tr, , bl]: SpriteQuad,
  guard?: ExportGuard,
) {
  const cached = images.get(asset);
  let image = cached?.data === asset.data ? cached.image.deref() : undefined;
  if (!image) {
    image = new Image();
    image.src = 'data:image/png;base64,' + asset.data;
    await waitForExport(image.decode(), guard);
    images.set(asset, { data: asset.data, image: new WeakRef(image) });
  }
  const w = image.naturalWidth,
    h = image.naturalHeight;
  const ctx = context(target);
  ctx.save();
  try {
    ctx.globalAlpha = opacity;
    ctx.setTransform(
      (tr.x - tl.x) / w,
      (tr.y - tl.y) / w,
      (bl.x - tl.x) / h,
      (bl.y - tl.y) / h,
      tl.x - target.x,
      tl.y - target.y,
    );
    ctx.drawImage(image, 0, 0);
  } finally {
    ctx.restore();
  }
}

// Normal layers share the export renderer, including text, vectors, decoded
// video, perspective, masks and nested artwork. A batch is an isolated SVG.
async function paintBatch(svg: string, target: StageInkLayer, guard?: ExportGuard) {
  assertExportActive(guard);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = url;
    await waitForExport(image.decode(), guard);
    context(target).drawImage(image, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function maskLayer(
  layer: StageInkLayer,
  clip: SpriteQuad,
  operation: 'destination-in' | 'destination-out',
  opacity: number,
) {
  const ctx = context(layer);
  ctx.save();
  ctx.globalCompositeOperation = operation;
  ctx.globalAlpha = opacity;
  ctx.beginPath();
  for (const p of clip) ctx.lineTo(p.x - layer.x, p.y - layer.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Return only the affected foreground pixels. The editor keeps its native
 * layers and hit regions. Export can likewise leave other artwork as vectors. */
export async function renderInkStack<T>(
  frame: StudioStageFrame,
  entries: InkEntry<T>[],
  renderOrdinary: (layers: T[], region: InkWindow) => Promise<string>,
  guard?: ExportGuard,
  backgroundClip?: InkWindow,
) {
  const clipped = frame.background !== 'transparent' && backgroundClip;
  const results = new Map<string, StageInkLayer>();
  // Bound retained output to one maximum Stage (or many smaller overlays).
  let remaining = 8192 * 8192;
  const viewport = { x: 0, y: 0, width: frame.widthPx, height: frame.heightPx };
  let lastYield = performance.now();
  // Cached PNG draws and short Ink readbacks can otherwise occupy a long
  // chain of microtasks, blocking the very event that cancels a stale frame.
  const yieldToStage = async () => {
    await waitForExport(new Promise<void>((done) => setTimeout(done, 0)), guard);
    lastYield = performance.now();
  };

  // Composite a stack once from back to front. Temporary storage only covers
  // the union of bitmap rectangles that will actually sample earlier sprites.
  let scratch: StageInkLayer | undefined;
  async function draw(
    entries: InkEntry<T>[],
    region: InkWindow,
    group?: StageInkLayer,
    trail?: { backdrop?: StageInkLayer },
  ) {
    let last = group ? entries.length : -1;
    let target = group;
    let bounds = region;
    if (!group) {
      let x = region.width,
        y = region.height,
        right = 0,
        bottom = 0;
      for (const [index, entry] of entries.entries()) {
        const samplesStage =
          entry.type === 'trail'
            ? entry.layers.some((mark) => mark.type === 'bitmap')
            : entry.type === 'bitmap' && (index > 0 || clipped);
        if (!samplesStage) continue;
        const area = areaOf(entry, region);
        if (!visible(area)) continue;
        last = index;
        x = Math.min(x, area.x);
        y = Math.min(y, area.y);
        right = Math.max(right, area.x + area.width);
        bottom = Math.max(bottom, area.y + area.height);
      }
      if (last >= 0) {
        bounds = { x, y, width: right - x, height: bottom - y };
        target = scratch = allocate(bounds);
        if (frame.background !== 'transparent') {
          const ctx = context(target);
          ctx.fillStyle = frame.background;
          const fill = clipped || bounds;
          ctx.fillRect(fill.x - bounds.x, fill.y - bounds.y, fill.width, fill.height);
        }
      }
    }
    const pending: Ordinary<T>[] = [];
    const flush = async () => {
      if (!pending.length || !target) return;
      if (pending.length === 1 && pending[0].image)
        await paintOriginal(target, pending[0].image, pending[0].corners, guard);
      else
        await paintBatch(
          await renderOrdinary(
            pending.map((entry) => entry.artwork),
            bounds,
          ),
          target,
          guard,
        );
      pending.length = 0;
    };
    for (const [index, entry] of entries.entries()) {
      assertExportActive(guard);
      if (group && index && performance.now() - lastYield >= 16) await yieldToStage();
      if (entry.type === 'ordinary') {
        if (target && index < last && visible(crop(entry.corners, bounds))) {
          // Use the same sampling for a plain PNG whether this is a full
          // history replay or a single new stamp over an existing canvas.
          if (trail && entry.image) {
            await flush();
            await paintOriginal(target, entry.image, entry.corners, guard);
          } else {
            pending.push(entry);
            if (trail && pending.length === 256) await flush();
          }
        }
        continue;
      }
      const area = areaOf(entry, region);
      if (!visible(area)) continue;
      if (entry.type === 'erase') {
        await flush();
        if (group) maskLayer(group, entry.corners, 'destination-out', 1);
        continue;
      }
      if (!group && (remaining -= area.width * area.height) < 0)
        throw new Error(
          'These Ink layers exceed the Stage pixel budget. Reduce the frame size or the number of overlapping sprites.',
        );
      await flush();
      const layer = allocate(area);
      try {
        if (entry.type === 'trail') {
          const { seed } = entry;
          if (seed) context(layer).drawImage(seed.canvas, seed.x - area.x, seed.y - area.y);
          await draw(entry.layers, area, layer, { backdrop: target });
        } else if (entry.type === 'film') {
          await draw(entry.layers, area, layer);
          maskLayer(layer, entry.clip, 'destination-in', entry.opacity);
        } else {
          // A trail's backdrop-dependent stamp reads the Stage plus the
          // surviving earlier marks. Reuse its destination as the readback
          // surface: drawBitmap replaces each band after sampling it.
          let below = index || clipped ? target : undefined;
          if (group && trail?.backdrop) {
            const ctx = context(layer);
            for (const under of [trail.backdrop, group])
              ctx.drawImage(under.canvas, under.x - area.x, under.y - area.y);
            below = layer;
          }
          await drawBitmap(entry, layer, below, group ? 'transparent' : frame.background, guard);
        }
        if (target && index < last)
          context(target).drawImage(layer.canvas, area.x - target.x, area.y - target.y);
        if (!group) results.set(entry.id, layer);
      } finally {
        if (group || results.get(entry.id) !== layer) release(layer);
      }
    }
    await flush();
  }
  try {
    await draw(entries, viewport);
    assertExportActive(guard);
    return results;
  } catch (error) {
    for (const layer of results.values()) release(layer);
    throw error;
  } finally {
    if (scratch) release(scratch);
  }
}
