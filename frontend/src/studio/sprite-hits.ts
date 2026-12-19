import type { StudioSpriteHit } from '../behaviors/language';
import type { StudioSpriteLayout } from './behavior-sprite-geometry';
import type { StudioProjectV1 } from './document';
import { isSpriteEdgeOn, spriteMatrix, type SpriteMatrix } from './sprite-registration';
import { studioMatte, type StudioMatte, type MatteRect } from './sprite-matte';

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
const epsilon = 1e-8;

function boxOf({ transform, scale }: StudioSpriteLayout): Box {
  const { xPx, yPx, widthPx, heightPx } = transform;
  return {
    x: xPx + widthPx / 2,
    y: yPx + heightPx / 2,
    w: (scale * widthPx) / 2,
    h: (scale * heightPx) / 2,
    axes: spriteMatrix(transform),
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
function boxes(a: Box, b: Box, strict: boolean) {
  return overlaps(a, b, strict) && overlaps(b, a, strict);
}

function inBox(box: Box, ellipse: boolean, frame: Box) {
  const { x, y, a, b, c, d } = local(box, frame);
  const reach = ellipse ? Math.hypot : (x: number, y: number) => Math.abs(x) + Math.abs(y);
  return (
    Math.abs(x) + reach(box.w * a, box.h * c) <= frame.w + epsilon &&
    Math.abs(y) + reach(box.h * d, box.w * b) <= frame.h + epsilon
  );
}

function againstEllipse(rect: Box, ellipse: Box, mode: 'inside' | 'touch' | 'overlap') {
  // Normalize into the unit circle. A convex quad is inside exactly when
  // all corners are inside. A contact can also occur along an edge.
  const { w, h } = rect;
  if (mode !== 'inside') {
    const center = local(ellipse, rect);
    if (Math.abs(center.x) <= w && Math.abs(center.y) <= h) return true;
  }
  const { x, y, a, b, c, d } = local(rect, ellipse);
  const corners = [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([u, v]) => ({
    x: (x + a * u + c * v) / ellipse.w,
    y: (y + b * u + d * v) / ellipse.h,
  }));
  if (mode === 'inside') return corners.every((p) => Math.hypot(p.x, p.y) <= 1 + epsilon);
  return corners.some((p, i) => {
    const q = corners[(i + 1) % 4],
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

function piece(box: Box, mask: StudioMatte, { left, top, right, bottom }: MatteRect): Box {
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

function compare(a: Box, first: Shape, b: Box, second: Shape) {
  const miss = { intersects: false, within: false };
  if (!boxes(a, b, false)) return miss;
  if (first === 'ellipse' && second === 'ellipse') return ellipses(a, b);
  if (
    (typeof first === 'object' && !first.ink.length) ||
    (typeof second === 'object' && !second.ink.length)
  )
    return miss;
  let intersects = false,
    within = true;
  const ellipse = first === 'ellipse';
  let remaining = 400_000;
  function check(part: Box) {
    const hit = (box: Box, strict: boolean) =>
      ellipse ? againstEllipse(box, part, strict ? 'overlap' : 'touch') : boxes(part, box, strict);
    if (second === 'ellipse') {
      intersects ||= againstEllipse(part, b, 'touch');
      within &&= againstEllipse(part, b, 'inside');
    } else {
      within &&= inBox(part, ellipse, b);
      if (second === 'rectangle') intersects ||= hit(b, false);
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
  const matteSprites = new Map(project.sprites.filter((s) => s.matte).map((s) => [s.id, s.castId]));
  const members = matteSprites.size && new Map(project.cast.map((m) => [m.id, m.content]));
  const assets = matteSprites.size && new Map(project.assets.map((a) => [a.id, a]));
  // Matte is a placement setting. Its outline belongs to the sampled member,
  // which may change repeatedly while that same placement remains on Stage.
  function shape(id: string): Shape | undefined {
    const saved = matteSprites.get(id);
    if (!saved || !members || !assets) return;
    const member = members.get(activeCast?.(id) ?? saved);
    if (member?.kind === 'shape') return member.shape;
    if (member?.kind === 'asset') {
      const asset = assets.get(member.assetId);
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
