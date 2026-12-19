import { isStudioSpriteGeometry, type StudioSpriteGeometry } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { SpriteInstance } from './document';

export interface StudioSpriteLayout {
  transform: SpriteInstance['transform'];
  scale: number;
}

interface Point {
  xPx: number;
  yPx: number;
}

// Canonicalize negative zero for traces, JSON replay and saved trials.
const pixel = (value: number) => Math.round(value) + 0;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** CSS and frame export scale and rotate around the center of the unscaled box.
 * Bitmap registration is that center. Other members register at their local top left. */
export function measureStudioSprite(layout: StudioSpriteLayout, bitmap: boolean, override?: Point) {
  const { transform, scale } = layout;
  const { widthPx, heightPx, rotationRad } = transform;
  const { xPx, yPx } = override ?? transform;
  const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;
  if (
    ![xPx, yPx, widthPx, heightPx, rotationRad, scale].every(Number.isFinite) ||
    widthPx <= 0 ||
    heightPx <= 0 ||
    scale <= 0 ||
    Math.abs(xPx) > limit ||
    Math.abs(yPx) > limit
  )
    return;
  const cx = xPx + widthPx / 2;
  const cy = yPx + heightPx / 2;
  const a = (widthPx * scale) / 2;
  const b = (heightPx * scale) / 2;
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  const halfWidth = Math.abs(a * cos) + Math.abs(b * sin);
  const halfHeight = Math.abs(a * sin) + Math.abs(b * cos);
  const offsetX = bitmap ? widthPx / 2 : widthPx / 2 - a * cos + b * sin;
  const offsetY = bitmap ? heightPx / 2 : heightPx / 2 - b * cos - a * sin;
  const geometry = {
    x: pixel(xPx + offsetX),
    y: pixel(yPx + offsetY),
    left: pixel(cx - halfWidth),
    right: pixel(cx + halfWidth),
    top: pixel(cy - halfHeight),
    bottom: pixel(cy + halfHeight),
  };
  if (!isStudioSpriteGeometry(geometry)) return;
  return { xPx, yPx, offsetX, offsetY, geometry };
}

/** Convert requested registration coordinates back to Stage transform offsets.
 * Never round the untouched axis, including for odd-sized bitmaps. */
export function moveStudioSprite(
  current: NonNullable<ReturnType<typeof measureStudioSprite>>,
  { x, y }: { x?: number; y?: number },
  constraint?: StudioSpriteGeometry,
): Point {
  const previousX = current.xPx + current.offsetX;
  const previousY = current.yPx + current.offsetY;
  x ??= previousX;
  y ??= previousY;
  if (constraint) {
    x = clamp(x, constraint.left, constraint.right);
    y = clamp(y, constraint.top, constraint.bottom);
  }
  return {
    xPx: x === previousX ? current.xPx : x - current.offsetX,
    yPx: y === previousY ? current.yPx : y - current.offsetY,
  };
}
