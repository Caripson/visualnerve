import type { StudioSpriteHit } from '../behaviors/language';
import type { StudioSpriteLayout } from './behavior-sprite-geometry';
import type { SpriteQuad, StudioProjectV1 } from './document';
import { isSpriteEdgeOn, spriteMatrix, type SpriteMatrix } from './sprite-registration';
import { projectQuad, quadProjection, spriteCorners } from './sprite-quad';
import {
  inkMaskAsset,
  studioInkSurface,
  studioMatte,
  type StudioMatte,
  type MatteRect,
} from './sprite-matte';

// Center and half extents in continuous Stage coordinates. Pixel rounding for
// spriteRect() would lose the separation of two parallel, oblique sprites.
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  axes: SpriteMatrix;
}
type Shape = 'rectangle' | 'ellipse' | StudioMatte;
type Region = Box | SpriteQuad;
const epsilon = 1e-8;

function boxOf({ transform, scale }: StudioSpriteLayout): Region {
  if (transform.quad) return spriteCorners(transform, scale);
  const { xPx, yPx, widthPx, heightPx } = transform;
  return {
    x: xPx + widthPx / 2,
    y: yPx + heightPx / 2,
    w: (scale * widthPx) / 2,
    h: (scale * heightPx) / 2,
    axes: spriteMatrix(transform),
  };
}

function corners(box: Region): SpriteQuad {
  if (Array.isArray(box)) return box;
  const {
    x,
    y,
    w,
    h,
    axes: { a, b, c, d },
  } = box;
  const at = (u: number, v: number) => ({ x: x + u * a + v * c, y: y + u * b + v * d });
  return [at(-w, -h), at(w, -h), at(w, h), at(-w, h)];
}

// Each edge defines an inward half-plane, including when a flip changes the
// winding. Test the farthest point for separation, the nearest for inclusion.
function halfPlanes(
  frame: SpriteQuad,
  candidate: SpriteQuad | Box,
  mode: 'inside' | 'touch' | 'overlap',
) {
  const [a, b, c] = frame;
  const sign = Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const inside = mode === 'inside';
  return frame.every((point, index) => {
    const next = frame[(index + 1) % 4];
    const nx = sign * (point.y - next.y),
      ny = sign * (next.x - point.x);
    const tolerance = epsilon * Math.hypot(nx, ny);
    const distance = ({ x, y }: { x: number; y: number }) =>
      (x - point.x) * nx + (y - point.y) * ny;
    if (!Array.isArray(candidate)) {
      // The minimum signed distance of an affine disk to this edge.
      const {
        axes: { a, b, c, d },
        w,
        h,
      } = candidate;
      return (
        distance(candidate) - Math.hypot(w * (a * nx + b * ny), h * (c * nx + d * ny)) >= -tolerance
      );
    }
    if (inside) return candidate.every((p) => distance(p) >= -tolerance);
    return candidate.some((p) =>
      mode === 'touch' ? distance(p) >= -tolerance : distance(p) > tolerance,
    );
  });
}

// A perspective view of the unit disk is still an ellipse. In coordinates p
// centered on the disk, the image is center + B p / (1 + k·p). The locus of
// q = p / (1 + k·p) satisfies |q|² <= (1 - k·q)². Its center is -k / delta
// and its radii along and across k are 1 / delta and 1 / sqrt(delta).
function asEllipse(frame: Region): Box {
  if (!Array.isArray(frame)) return frame;
  const { a, b, c, d, e, f, g, h } = quadProjection(frame);
  const denominator = 2 + g + h;
  const x = (a + c + 2 * e) / denominator,
    y = (b + d + 2 * f) / denominator;
  const kx = g / denominator,
    ky = h / denominator;
  const length = Math.hypot(kx, ky);
  const u = length ? kx / length : 1,
    v = length ? ky / length : 0;
  const delta = 1 - kx * kx - ky * ky;
  const aa = (a - x * g) / denominator,
    bb = (b - y * g) / denominator;
  const cc = (c - x * h) / denominator,
    dd = (d - y * h) / denominator;
  return {
    x: x - (kx * aa + ky * cc) / delta,
    y: y - (kx * bb + ky * dd) / delta,
    w: 1 / delta,
    h: 1 / Math.sqrt(delta),
    axes: { a: u * aa + v * cc, b: u * bb + v * dd, c: u * cc - v * aa, d: u * dd - v * bb },
  };
}

// Invert both basis vectors. Projecting on the axes directly would assume
// a right angle and put skewed corners and PNG samples in the wrong place.
function local(box: Box, frame: Box) {
  const dx = box.x - frame.x,
    dy = box.y - frame.y;
  const { a, b, c, d } = frame.axes;
  const m = box.axes;
  const det = a * d - b * c;
  return {
    x: (d * dx - c * dy) / det,
    y: (a * dy - b * dx) / det,
    a: (d * m.a - c * m.b) / det,
    b: (a * m.b - b * m.a) / det,
    c: (d * m.c - c * m.d) / det,
    d: (a * m.d - b * m.c) / det,
  };
}

// Separating axes are the normals of both parallelograms' four edge
// directions. The original columns have unit length, even after skew.
function overlaps(box: Box, frame: Box, strict: boolean) {
  const m = box.axes;
  const { a, b, c, d } = frame.axes;
  const det = Math.abs(a * d - b * c);
  const dx = box.x - frame.x,
    dy = box.y - frame.y;
  const margin = Math.min(
    frame.w * det +
      box.w * Math.abs(d * m.a - c * m.b) +
      box.h * Math.abs(d * m.c - c * m.d) -
      Math.abs(d * dx - c * dy),
    frame.h * det +
      box.w * Math.abs(a * m.b - b * m.a) +
      box.h * Math.abs(a * m.d - b * m.c) -
      Math.abs(a * dy - b * dx),
  );
  return strict ? margin > epsilon : margin >= -epsilon;
}

// Closed edges for intersection. For containment, ink may touch a hole but
// must not extend into its interior.
function boxes(a: Region, b: Region, strict: boolean) {
  if (Array.isArray(a) || Array.isArray(b)) {
    const left = corners(a),
      right = corners(b);
    const mode = strict ? 'overlap' : 'touch';
    return halfPlanes(left, right, mode) && halfPlanes(right, left, mode);
  }
  return overlaps(a, b, strict) && overlaps(b, a, strict);
}

function inBox(box: Region, ellipse: boolean, frame: Region) {
  if (Array.isArray(box) || Array.isArray(frame))
    return halfPlanes(corners(frame), ellipse ? box : corners(box), 'inside');
  const { x, y, a, b, c, d } = local(box, frame);
  const reach = ellipse ? Math.hypot : (x: number, y: number) => Math.abs(x) + Math.abs(y);
  return (
    Math.abs(x) + reach(box.w * a, box.h * c) <= frame.w + epsilon &&
    Math.abs(y) + reach(box.h * d, box.w * b) <= frame.h + epsilon
  );
}

function againstEllipse(rect: Region, ellipse: Box, mode: 'inside' | 'touch' | 'overlap') {
  // Normalize into the unit circle. A convex quad is inside exactly when
  // all corners are inside. A contact can also occur along an edge.
  const points = corners(rect);
  if (mode !== 'inside' && halfPlanes(points, { ...ellipse, w: 0, h: 0 }, 'inside')) return true;
  const { a, b, c, d } = ellipse.axes;
  const det = a * d - b * c;
  const unit = points.map((p) => {
    const u = p.x - ellipse.x,
      v = p.y - ellipse.y;
    return { x: (u * d - v * c) / (det * ellipse.w), y: (v * a - u * b) / (det * ellipse.h) };
  });
  if (mode === 'inside') return unit.every((p) => Math.hypot(p.x, p.y) <= 1 + epsilon);
  return unit.some((p, i) => {
    const q = unit[(i + 1) % 4],
      dx = q.x - p.x,
      dy = q.y - p.y;
    const t = Math.max(0, Math.min(1, -(p.x * dx + p.y * dy) / (dx * dx + dy * dy)));
    const distance = Math.hypot(p.x + t * dx, p.y + t * dy);
    return mode === 'touch' ? distance <= 1 + epsilon : distance < 1 - epsilon;
  });
}

// In a unit-circle frame, rotate the other ellipse to its principal axes.
// Extremizing squared radial distance in the favorable quadrant reduces to
// maximizing -d*z² + 2*p*z + 2*q*sqrt(1-z²) on [0,1]. Its derivative is
// monotone, including the circle case. No polygon sampling at tangency.
function ellipses(a: Box, b: Box) {
  const m = local(a, b);
  const u = (m.a * a.w) / b.w,
    v = (m.c * a.h) / b.w,
    r = (m.b * a.w) / b.h,
    t = (m.d * a.h) / b.h;
  const xx = u * u + v * v,
    yy = r * r + t * t,
    xy = u * r + v * t;
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const cx = Math.abs((m.x / b.w) * cos + (m.y / b.h) * sin);
  const cy = Math.abs((m.y / b.h) * cos - (m.x / b.w) * sin);
  const major = Math.hypot(u * cos + r * sin, v * cos + t * sin);
  const minor = Math.hypot(u * sin - r * cos, v * sin - t * cos);
  const d = Math.max(0, major * major - minor * minor);
  function radial(max: boolean) {
    const p = max ? minor * cy : major * cx,
      q = max ? major * cx : minor * cy;
    let low = 0,
      high = Math.PI / 2;
    for (let i = 0; i < 55; i++) {
      const m = (low + high) / 2,
        z = Math.sin(m);
      if ((p - d * z) * Math.cos(m) > q * z) low = m;
      else high = m;
    }
    const a = Math.sin(low),
      b = Math.cos(low);
    return max
      ? Math.hypot(cx + major * b, cy + minor * a)
      : Math.hypot(cx - major * a, cy - minor * b);
  }
  return {
    intersects: Math.hypot(cx / major, cy / minor) <= 1 || radial(false) <= 1 + epsilon,
    within: radial(true) <= 1 + epsilon,
  };
}

function piece(box: Region, mask: StudioMatte, { left, top, right, bottom }: MatteRect): Region {
  if (Array.isArray(box)) {
    const at = (x: number, y: number) =>
      projectQuad(box, { x: x / mask.width, y: y / mask.height });
    return [at(left, top), at(right, top), at(right, bottom), at(left, bottom)];
  }
  const w = box.w / mask.width,
    h = box.h / mask.height;
  const dx = (left + right) * w - box.w,
    dy = (top + bottom) * h - box.h;
  return {
    x: box.x + dx * box.axes.a + dy * box.axes.c,
    y: box.y + dx * box.axes.b + dy * box.axes.d,
    w: (right - left) * w,
    h: (bottom - top) * h,
    axes: box.axes,
  };
}

interface Branch extends MatteRect {
  children?: Branch[];
}
const trees = new WeakMap<MatteRect[], Branch | undefined>();
function tree(parts: MatteRect[]): Branch | undefined {
  if (!parts.length) return;
  if (trees.has(parts)) return trees.get(parts);
  function split(items: MatteRect[]): Branch {
    if (items.length === 1) return items[0];
    const bounds: Branch = { left: Infinity, top: Infinity, right: 0, bottom: 0 };
    for (const item of items) {
      bounds.left = Math.min(bounds.left, item.left);
      bounds.top = Math.min(bounds.top, item.top);
      bounds.right = Math.max(bounds.right, item.right);
      bounds.bottom = Math.max(bounds.bottom, item.bottom);
    }
    const axis = bounds.right - bounds.left > bounds.bottom - bounds.top ? 'left' : 'top';
    items.sort((a, b) => a[axis] - b[axis]);
    const mid = items.length >> 1;
    bounds.children = [split(items.slice(0, mid)), split(items.slice(mid))];
    return bounds;
  }
  const root = split([...parts]);
  trees.set(parts, root);
  return root;
}

function compare(a: Region, first: Shape, b: Region, second: Shape) {
  const miss = { intersects: false, within: false };
  if (!boxes(a, b, false)) return miss;
  const ellipse = first === 'ellipse' && asEllipse(a);
  const targetEllipse = second === 'ellipse' && asEllipse(b);
  if (ellipse && targetEllipse) return ellipses(ellipse, targetEllipse);
  if (
    (typeof first === 'object' && !first.ink.length) ||
    (typeof second === 'object' && !second.ink.length)
  )
    return miss;
  let intersects = false,
    within = true;
  let remaining = 400_000;
  function check(part: Region) {
    const hit = (box: Region, strict: boolean) =>
      ellipse
        ? againstEllipse(box, ellipse, strict ? 'overlap' : 'touch')
        : boxes(part, box, strict);
    if (targetEllipse) {
      intersects ||= againstEllipse(part, targetEllipse, 'touch');
      within &&= againstEllipse(part, targetEllipse, 'inside');
    } else {
      within &&= inBox(ellipse || part, !!ellipse, b);
      if (typeof second === 'string') intersects ||= hit(b, false);
      else {
        const touches = (node: Branch | undefined, strict: boolean): boolean => {
          if (!node) return false;
          if (--remaining < 0)
            throw new RangeError(
              'This Matte comparison is too complex. Simplify the PNG outlines.',
            );
          if (!hit(piece(b, second, node), strict)) return false;
          return !node.children || node.children.some((child) => touches(child, strict));
        };
        intersects ||= touches(tree(second.ink), false);
        within &&= !touches(tree(second.holes), true);
      }
    }
  }
  if (typeof first === 'object') {
    for (const rectangle of first.ink) {
      check(piece(a, first, rectangle));
      if (intersects && !within) break;
    }
  } else check(a);
  return { intersects, within: intersects && within };
}

export function createSpriteHitTest(
  project: Pick<StudioProjectV1, 'sprites' | 'assets' | 'cast'>,
  activeCast?: (spriteId: string) => string | undefined,
) {
  const matteSprites = new Map(
    project.sprites
      .filter((s) => s.matte || s.ink?.kind === 'mask' || s.ink?.kind === 'backgroundTransparent')
      .map((s) => [s.id, s]),
  );
  const members = matteSprites.size && new Map(project.cast.map((m) => [m.id, m]));
  const assets = matteSprites.size && new Map(project.assets.map((a) => [a.id, a]));
  // Matte is a placement setting. Its outline belongs to the sampled member,
  // which may change repeatedly while that same placement remains on Stage.
  function shape(id: string): Shape | undefined {
    const saved = matteSprites.get(id);
    if (!saved || !members || !assets) return;
    const member = members.get(activeCast?.(id) ?? saved.castId)?.content;
    if (member?.kind === 'shape') return member.shape;
    if (member?.kind === 'asset') {
      const asset = assets.get(member.assetId);
      if (asset && saved.ink && saved.ink.kind !== 'blend')
        return studioInkSurface(asset, saved.ink, inkMaskAsset(saved.ink, members, assets)).outline;
      if (asset) return studioMatte(asset);
    }
  }
  return (
    firstId: string,
    first: StudioSpriteLayout,
    secondId: string,
    second: StudioSpriteLayout,
  ): StudioSpriteHit => {
    if (isSpriteEdgeOn(first.transform) || isSpriteEdgeOn(second.transform))
      return {
        firstId,
        secondId,
        intersects: false,
        within: false,
        matte: matteSprites.has(firstId) && matteSprites.has(secondId),
      };
    const a = shape(firstId),
      b = shape(secondId);
    const matte = !!a && !!b;
    const result = compare(
      boxOf(first),
      matte ? a : 'rectangle',
      boxOf(second),
      matte ? b : 'rectangle',
    );
    return { firstId, secondId, ...result, matte };
  };
}
