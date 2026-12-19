import { isStudioSpriteGeometry, type StudioSpriteGeometry } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioRect } from '../behaviors/geometry-values';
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

/** Invert the centered scale and rotation used by Stage. The requested rectangle
 * describes the outside edges, not the unrotated Cast artwork. */
export function fitStudioSpriteRect(layout: StudioSpriteLayout, bitmap: boolean, area: StudioRect) {
  const { transform, scale } = layout;
  const { rotationRad } = transform;
  const cos = Math.abs(Math.cos(rotationRad));
  const sin = Math.abs(Math.sin(rotationRad));
  const width = (area.right - area.left) / scale;
  const height = (area.bottom - area.top) / scale;
  const det = cos * cos - sin * sin;
  let widthPx: number, heightPx: number;
  if (Math.abs(det) < 1e-10) {
    // At 45 degrees only a square bounding box is possible. Keep the aspect ratio.
    if (width !== height) throw new RangeError('This rotation requires a square Stage rectangle.');
    const ratio = width / (cos * transform.widthPx + sin * transform.heightPx);
    widthPx = transform.widthPx * ratio;
    heightPx = transform.heightPx * ratio;
  } else {
    widthPx = (width * cos - height * sin) / det;
    heightPx = (height * cos - width * sin) / det;
  }
  const max = 2 * BEHAVIOR_LIMITS.studioPointerCoordinate;
  if (!(widthPx > 0 && heightPx > 0 && widthPx <= max && heightPx <= max))
    throw new RangeError('The rectangle cannot be fitted at this rotation and scale.');
  const xPx = (area.left + area.right - widthPx) / 2;
  const yPx = (area.top + area.bottom - heightPx) / 2;
  const resized = { scale, transform: { ...transform, xPx, yPx, widthPx, heightPx } };
  const current = measureStudioSprite(resized, bitmap);
  if (
    !current ||
    current.geometry.left !== area.left ||
    current.geometry.top !== area.top ||
    current.geometry.right !== area.right ||
    current.geometry.bottom !== area.bottom
  )
    throw new RangeError('The sprite rectangle exceeds the supported Stage geometry.');
  return { layout: resized, current };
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
