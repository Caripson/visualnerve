import { isStudioSpriteGeometry, type StudioSpriteGeometry } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioRect } from '../behaviors/geometry-values';
import type { SpriteInstance, StudioRegistrationPoint } from './document';
import { registrationShift, spriteRotation } from './sprite-registration';

export interface StudioSpriteLayout {
  transform: SpriteInstance['transform'];
  scale: number;
  pivot?: StudioRegistrationPoint;
}

interface Point {
  xPx: number;
  yPx: number;
}

// Canonicalize negative zero for traces, JSON replay and saved trials.
const pixel = (value: number) => Math.round(value) + 0;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Measure the visible edges, but keep position overrides in the saved coordinate
 * system so a subsequent rotation or scale still pivots around the same point. */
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
  const { pivot } = layout;
  const shift = pivot && registrationShift(transform, scale, { point: pivot, bitmap });
  const cx = xPx + widthPx / 2 + (shift?.xPx ?? 0);
  const cy = yPx + heightPx / 2 + (shift?.yPx ?? 0);
  const a = (widthPx * scale) / 2;
  const b = (heightPx * scale) / 2;
  const { cos, sin } = spriteRotation(rotationRad);
  const halfWidth = Math.abs(a * cos) + Math.abs(b * sin);
  const halfHeight = Math.abs(a * sin) + Math.abs(b * cos);
  const offsetX = bitmap
    ? widthPx / 2
    : pivot
      ? widthPx * pivot.x
      : widthPx / 2 - a * cos + b * sin;
  const offsetY = bitmap
    ? heightPx / 2
    : pivot
      ? heightPx * pivot.y
      : heightPx / 2 - b * cos - a * sin;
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
  const rotation = spriteRotation(rotationRad);
  const cos = Math.abs(rotation.cos);
  const sin = Math.abs(rotation.sin);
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
  const shift =
    layout.pivot &&
    registrationShift({ widthPx, heightPx, rotationRad }, scale, { bitmap, point: layout.pivot });
  const xPx = (area.left + area.right - widthPx) / 2 - (shift?.xPx ?? 0);
  const yPx = (area.top + area.bottom - heightPx) / 2 - (shift?.yPx ?? 0);
  const resized = { ...layout, transform: { ...transform, xPx, yPx, widthPx, heightPx } };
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
