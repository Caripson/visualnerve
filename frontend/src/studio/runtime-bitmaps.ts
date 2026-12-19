import type { StudioBitmapAction, StudioBitmapOperation } from '../behaviors/language';
import {
  cloneBitmap,
  copyBitmap,
  createBitmap,
  encodeBitmapPng,
  getPixel,
  paintShape,
  setPixel,
  type StudioBitmap,
} from './bitmap';
import type { StudioProjectV1 } from './document';

export interface RuntimeBitmap {
  castId: string;
  name: string;
  width: number;
  height: number;
  pngBase64: string;
}

interface Original {
  castId: string;
  image: StudioBitmap;
  pngBase64?: string;
}

const memberLimit = 8;
const pixelLimit = 65_536;
const workPerTick = 262_144;

function encode(image: StudioBitmap) {
  const bytes = encodeBitmapPng(image);
  let data = '';
  for (let i = 0; i < bytes.length; i += 8192)
    data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(data);
}

function lookup(images: Map<string, Original>, name: string) {
  const value = images.get(name);
  if (!value) throw new Error(`Create bitmap “${name}” before using it.`);
  return value;
}

function area({ width, height }: { width: number; height: number }) {
  return width * height;
}

/** One bank per movie run. The IDs are deterministic and never enter the saved Cast. */
export class RuntimeBitmaps {
  private images = new Map<string, Original>();
  private tick = -1;
  private spent = 0;
  private ids?: string[];

  constructor(
    private readonly project?: Pick<StudioProjectV1, 'cast'> &
      Partial<Pick<StudioProjectV1, 'assets'>>,
  ) {}

  private id(index: number) {
    // Preallocate only when a movie first uses a bitmap. This is a separate
    // namespace from generated sprite IDs, even when a channel is replaced.
    if (!this.ids) {
      this.ids = [];
      const taken = new Set(this.project?.cast.map(({ id }) => id.toLowerCase()));
      for (const asset of this.project?.assets ?? []) taken.add(asset.id.toLowerCase());
      for (let i = 1; this.ids.length < memberLimit; i++) {
        const id = '00000000-0000-4000-8001-' + i.toString(16).padStart(12, '0');
        if (!taken.has(id)) this.ids.push(id);
      }
    }
    return this.ids[index];
  }
  get size() {
    return this.images.size;
  }
  castId(name: string) {
    return lookup(this.images, name).castId;
  }
  snapshot(): RuntimeBitmap[] {
    return Array.from(this.images, ([name, original]) => {
      const { castId, image } = original;
      return {
        castId,
        name,
        width: image.width,
        height: image.height,
        pngBase64: (original.pngBase64 ??= encode(image)),
      };
    });
  }

  /** Writes are visible to getPixel in this handler. Publish only after a
   * successful evaluation. Cloning on first write keeps all other images shared. */
  begin(tick: number) {
    if (this.tick !== tick) {
      this.spent = 0;
      this.tick = tick;
    }
    let next = new Map(this.images);
    let rebuilding = false;
    const charge = (pixels: number) => {
      if (rebuilding) return;
      if ((this.spent += pixels) > workPerTick)
        throw new Error(`Bitmap operations exceed ${workPerTick} pixels in one tick.`);
    };
    const apply = (op: StudioBitmapOperation) => {
      const name = op.bitmap;
      if (op.kind === 'createBitmap') {
        const prior = next.get(name);
        if (!prior && next.size >= memberLimit)
          throw new Error(`Use at most ${memberLimit} runtime bitmaps per movie.`);
        let total = area(op);
        for (const original of next.values()) if (original !== prior) total += area(original.image);
        if (total > pixelLimit)
          throw new Error(`Runtime bitmaps can contain at most ${pixelLimit} pixels in total.`);
        charge(area(op));
        next.set(name, {
          castId: prior?.castId ?? this.id(next.size),
          image: createBitmap(op.width, op.height),
        });
        return;
      }

      const original = lookup(next, name);
      if (op.kind === 'placeBitmap') return;
      if (op.kind === 'getPixel') {
        charge(1);
        return getPixel(original.image, op);
      }

      const target =
        original === this.images.get(name)
          ? { castId: original.castId, image: cloneBitmap(original.image) }
          : original;
      next.set(name, target);
      switch (op.kind) {
        case 'paintBitmap':
          charge(area(op));
          paintShape(target.image, op.shape, op, op.color, op.filled);
          break;
        case 'setPixel':
          charge(1);
          // Paint clips strokes at the border, a single pixel address must exist.
          getPixel(target.image, op);
          setPixel(target.image, op, op.color);
          break;
        case 'copyPixels': {
          const source = lookup(next, op.source).image;
          const mask = op.mask === undefined ? undefined : lookup(next, op.mask).image;
          charge(area(source));
          copyBitmap(target.image, source, op, mask);
          break;
        }
      }
    };
    return {
      apply,
      castId: (name: string) => lookup(next, name).castId,
      commit: (prefix?: readonly StudioBitmapAction[]) => {
        // If the host stopped at another effect, publish only writes that
        // reached the trace. Their work was already charged during evaluation.
        if (prefix) {
          next = new Map(this.images);
          rebuilding = true;
          for (const action of prefix) apply(action);
        }
        this.images = next;
      },
    };
  }
}
