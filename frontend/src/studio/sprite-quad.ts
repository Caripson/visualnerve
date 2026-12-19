import type { SpriteInstance, SpriteQuad, StudioVectorPoint as Point } from './document';
import { spriteMatrix } from './sprite-registration';

type Transform = SpriteInstance['transform'];
export const unitQuad: SpriteQuad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

function area(p: Point, q: Point, r: Point) {
  return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
}

/** Homogeneous map from the unit square. Weights at each corner are
 * proportional to the area of the opposite triangle. A strict convex quad
 * guarantees a common sign, even after a reflection in Stage coordinates. */
export function quadProjection([tl, tr, br, bl]: SpriteQuad) {
  const denominator = area(tr, br, bl);
  const right = area(tl, br, bl) / denominator;
  const bottom = area(tl, tr, br) / denominator;
  return {
    a: right * tr.x - tl.x,
    b: right * tr.y - tl.y,
    c: bottom * bl.x - tl.x,
    d: bottom * bl.y - tl.y,
    e: tl.x,
    f: tl.y,
    g: right - 1,
    h: bottom - 1,
  };
}

export function projectQuad(quad: SpriteQuad, { x, y }: Point): Point {
  const { a, b, c, d, e, f, g, h } = quadProjection(quad);
  const w = g * x + h * y + 1;
  return { x: (a * x + c * y + e) / w, y: (b * x + d * y + f) / w };
}

export function inverseQuad(quad: SpriteQuad, { x, y }: Point): Point | undefined {
  const { a, b, c, d, e, f, g, h } = quadProjection(quad);
  const xx = a - x * g,
    xy = c - x * h,
    yx = b - y * g,
    yy = d - y * h;
  const det = xx * yy - xy * yx;
  if (!det || !Number.isFinite(det)) return;
  return { x: ((x - e) * yy - (y - f) * xy) / det, y: ((y - f) * xx - (x - e) * yx) / det };
}

/** The registered transform already includes the common pin offset.
 * Corner edits only deform the surface inside this coordinate system. */
export function spriteCorners(transform: Transform, scale = 1): SpriteQuad {
  const { widthPx, heightPx, xPx, yPx, quad = unitQuad } = transform;
  const { a, b, c, d } = spriteMatrix(transform, scale);
  const corner = ({ x, y }: Point) => {
    const dx = (x - 0.5) * widthPx,
      dy = (y - 0.5) * heightPx;
    return { x: xPx + widthPx / 2 + a * dx + c * dy, y: yPx + heightPx / 2 + b * dx + d * dy };
  };
  return [corner(quad[0]), corner(quad[1]), corner(quad[2]), corner(quad[3])];
}

export function spriteQuadBounds(transform: Transform, scale = 1) {
  const corners = spriteCorners(transform, scale);
  const xs = corners.map((p) => p.x),
    ys = corners.map((p) => p.y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

/** CSS transforms take input and output relative to the box center.
 * Compose perspective and the existing affine axes before normalizing w. */
export function quadMatrix3d(transform: Transform, scale: number) {
  const { widthPx: w, heightPx: h, quad = unitQuad } = transform;
  const { a, b, c, d, e, f, g, h: v } = quadProjection(quad);
  const m = spriteMatrix(transform, scale);
  const column = (u: number, t: number, weight: number, divisor: number) => {
    const dx = ((u - weight / 2) * w) / divisor,
      dy = ((t - weight / 2) * h) / divisor;
    return [m.a * dx + m.c * dy, m.b * dx + m.d * dy, 0, weight / divisor];
  };
  const x = column(a, b, g, w),
    y = column(c, d, v, h);
  const origin = column(e + (a + c) / 2, f + (b + d) / 2, 1 + (g + v) / 2, 1);
  return 'matrix3d(' + [...x, ...y, 0, 0, 1, 0, ...origin].join(', ') + ')';
}

/** Change exactly one destination point by a Stage-space delta. The other
 * three points are retained verbatim, including across nested resizes. */
export function offsetSpriteCorner(
  transform: Transform,
  scale: number,
  index: number,
  delta: Point,
): SpriteQuad | undefined {
  const m = spriteMatrix(transform, scale);
  const det = m.a * m.d - m.b * m.c;
  if (!det || !Number.isFinite(det) || !Number.isInteger(index) || index < 0 || index >= 4) return;
  const quad: SpriteQuad = [...(transform.quad ?? unitQuad)];
  quad[index] = {
    x: quad[index].x + (delta.x * m.d - delta.y * m.c) / det / transform.widthPx,
    y: quad[index].y + (delta.y * m.a - delta.x * m.b) / det / transform.heightPx,
  };
  return quad;
}
