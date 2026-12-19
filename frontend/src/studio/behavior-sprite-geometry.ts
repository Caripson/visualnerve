import { isStudioSpriteGeometry, type StudioSpriteGeometry } from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import type { StudioRect } from '../behaviors/geometry-values';
import type { SpriteInstance, SpriteQuad, StudioRegistrationPoint } from './document';
import { isSpriteEdgeOn, registrationShift, spriteMatrix } from './sprite-registration';
import { spriteQuadBounds } from './sprite-quad';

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
  const w = (widthPx * scale) / 2;
  const h = (heightPx * scale) / 2;
  const { a, b, c, d } = spriteMatrix(transform);
  const halfWidth = Math.abs(w * a) + Math.abs(h * c);
  const halfHeight = Math.abs(w * b) + Math.abs(h * d);
  // An unpinned shape reports the first corner. A bitmap or explicit pivot
  // keeps its registered location as corners move around it.
  const first = transform.quad?.[0];
  const u = first ? (2 * first.x - 1) * w : -w;
  const v = first ? (2 * first.y - 1) * h : -h;
  const offsetX = bitmap ? widthPx / 2 : pivot ? widthPx * pivot.x : widthPx / 2 + u * a + v * c;
  const offsetY = bitmap ? heightPx / 2 : pivot ? heightPx * pivot.y : heightPx / 2 + v * d + u * b;
  const bounds =
    transform.quad &&
    spriteQuadBounds(
      {
        ...transform,
        xPx: xPx + (shift?.xPx ?? 0),
        yPx: yPx + (shift?.yPx ?? 0),
      },
      scale,
    );
  const geometry = {
    x: pixel(xPx + offsetX),
    y: pixel(yPx + offsetY),
    left: pixel(bounds?.left ?? cx - halfWidth),
    right: pixel(bounds?.right ?? cx + halfWidth),
    top: pixel(bounds?.top ?? cy - halfHeight),
    bottom: pixel(bounds?.bottom ?? cy + halfHeight),
  };
  if (!isStudioSpriteGeometry(geometry)) return;
  return { xPx, yPx, offsetX, offsetY, geometry };
}

// For t = width / (width + height), the axis-aligned extents of four
// projected corners are piecewise linear in t (at fixed width + height).
// An extreme corner can only switch where two projections coincide.
// Solve within each interval and favor the original ratio when ambiguous.
function fitQuad(
  transform: SpriteInstance['transform'],
  quad: SpriteQuad,
  width: number,
  height: number,
) {
  const { a, b, c, d } = spriteMatrix(transform);
  const original = transform.widthPx / (transform.widthPx + transform.heightPx);
  const cuts = [0, original, 1];
  for (let i = 0; i < quad.length; i++) {
    for (let j = 0; j < i; j++) {
      const dx = quad[i].x - quad[j].x,
        dy = quad[i].y - quad[j].y;
      for (const t of [(c * dy) / (c * dy - a * dx), (d * dy) / (d * dy - b * dx)]) {
        if (t > 0 && t < 1) cuts.push(t);
      }
    }
  }
  function extent(t: number) {
    const bounds = spriteQuadBounds({ ...transform, xPx: 0, yPx: 0, widthPx: t, heightPx: 1 - t });
    const x = bounds.right - bounds.left,
      y = bounds.bottom - bounds.top;
    return { t, x, y, error: x * height - y * width };
  }
  let best: ReturnType<typeof extent> | undefined;
  function consider(e: ReturnType<typeof extent>) {
    if (e.t <= 0 || e.t >= 1 || Math.abs(e.error) > 1e-9 * Math.max(e.x * height, e.y * width))
      return;
    if (!best || Math.abs(e.t - original) < Math.abs(best.t - original)) best = e;
  }
  cuts.sort((x, y) => x - y);
  let previous = extent(0);
  for (const cut of cuts.slice(1)) {
    const next = extent(cut);
    consider(next);
    if (previous.error * next.error < 0)
      consider(
        extent(previous.t + ((cut - previous.t) * previous.error) / (previous.error - next.error)),
      );
    previous = next;
  }
  if (!best) throw new RangeError('The rectangle cannot be fitted with these four corners.');
  const size = width / best.x;
  return { widthPx: best.t * size, heightPx: (1 - best.t) * size };
}

/** Fit the projected corners, then undo the registration shift at the new
 * size. Without perspective the two unsigned axis projections suffice. */
export function fitStudioSpriteRect(layout: StudioSpriteLayout, bitmap: boolean, area: StudioRect) {
  const { transform, scale } = layout;
  if (isSpriteEdgeOn(transform))
    throw new RangeError('An edge-on sprite cannot be fitted to a Stage rectangle.');
  const matrix = spriteMatrix(transform);
  const a = Math.abs(matrix.a),
    b = Math.abs(matrix.b);
  const c = Math.abs(matrix.c),
    d = Math.abs(matrix.d);
  const width = (area.right - area.left) / scale;
  const height = (area.bottom - area.top) / scale;
  const det = a * d - b * c;
  let widthPx: number, heightPx: number;
  if (transform.quad) {
    ({ widthPx, heightPx } = fitQuad(transform, transform.quad, width, height));
  } else if (Math.abs(det) < 1e-10) {
    // Mirrored axes have the same absolute projection. Keep the aspect
    // ratio if the requested bounds are achievable with a uniform resize.
    const ratio = width / (a * transform.widthPx + c * transform.heightPx);
    widthPx = transform.widthPx * ratio;
    heightPx = transform.heightPx * ratio;
    if (Math.abs(height - (b * widthPx + d * heightPx)) > 1e-9 * Math.max(width, height))
      throw new RangeError(
        Math.abs(a - b) < 1e-10
          ? 'This rotation requires a square Stage rectangle.'
          : 'The rectangle cannot be fitted at this rotation and skew.',
      );
  } else {
    widthPx = (width * d - height * c) / det;
    heightPx = (height * a - width * b) / det;
  }
  const max = 2 * BEHAVIOR_LIMITS.studioPointerCoordinate;
  if (!(widthPx > 0 && heightPx > 0 && widthPx <= max && heightPx <= max))
    throw new RangeError('The rectangle cannot be fitted at this rotation and scale.');
  const shift =
    layout.pivot &&
    registrationShift({ ...transform, widthPx, heightPx }, scale, { bitmap, point: layout.pivot });
  const bounds =
    transform.quad && spriteQuadBounds({ ...transform, widthPx, heightPx, xPx: 0, yPx: 0 }, scale);
  const xPx =
    (bounds ? area.left - bounds.left : (area.left + area.right - widthPx) / 2) - (shift?.xPx ?? 0);
  const yPx =
    (bounds ? area.top - bounds.top : (area.top + area.bottom - heightPx) / 2) - (shift?.yPx ?? 0);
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
