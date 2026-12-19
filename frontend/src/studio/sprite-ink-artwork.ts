import type { CastMember, SpriteInstance, StudioAssetV1 } from './document';
import { isStudioBackdropInk } from './ink-modes';
import { encodeInkPng } from './bitmap';
import { inkMaskAsset, studioInkPixels, studioInkSurface } from './sprite-matte';

// Validation and VNS need only the contour. Encode a PNG lazily when Stage
// or a frame export actually draws the image. Share across placements while
// the asset is live without retaining the images of a closed workspace.
type Surface = ReturnType<typeof studioInkSurface>;
const rendered = new WeakMap<Surface, string>();
const queue: { owner: WeakRef<Surface>; length: number }[] = [];
const maxCharacters = 32 * 1024 * 1024;
let characters = 0;

export function studioInkArtwork(
  { ink }: SpriteInstance,
  asset: StudioAssetV1,
  cast: ReadonlyMap<string, CastMember>,
  assets: ReadonlyMap<string, StudioAssetV1>,
) {
  if (!ink || ink.kind === 'blend' || isStudioBackdropInk(ink)) return;
  const mask = inkMaskAsset(ink, cast, assets);
  const surface = studioInkSurface(asset, ink, mask);
  let png = rendered.get(surface);
  if (png === undefined) {
    const data = studioInkPixels(asset, ink, mask);
    const bytes = encodeInkPng({ width: asset.widthPx, height: asset.heightPx, data });
    const blocks: string[] = [];
    for (let i = 0; i < bytes.length; i += 8192)
      blocks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    png = btoa(blocks.join(''));
    if (png.length <= maxCharacters) {
      characters += png.length;
      while (characters > maxCharacters || queue.length >= 128) {
        const { owner, length } = queue.shift()!;
        const expired = owner.deref();
        if (expired) rendered.delete(expired);
        characters -= length;
      }
      queue.push({ owner: new WeakRef(surface), length: png.length });
      rendered.set(surface, png);
    }
  }
  return { png, outline: surface.outline };
}

// Multiplication on straight color channels keeps the original alpha at
// soft mask edges. Overlaying a second tinted layer would thicken the edge.
export function inkTintMatrix(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) / 255);
  return [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0].join(' ');
}
