import type { StudioSpriteHit } from '../behaviors/language';
import type { StudioSpriteLayout } from './behavior-sprite-geometry';
import type { StudioProjectV1 } from './document';
import { spriteRotation } from './sprite-registration';
import { studioMatte, type StudioMatte, type MatteRect } from './sprite-matte';

// Center and half extents in continuous Stage coordinates. Pixel rounding for
// spriteRect() would lose the separation of two parallel, oblique sprites.
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  cos: number;
  sin: number;
}
type Shape = 'rectangle' | 'ellipse' | StudioMatte;
const epsilon = 1e-8;

function boxOf({ transform, scale }: StudioSpriteLayout): Box {
  const { xPx, yPx, widthPx, heightPx, rotationRad } = transform;
  return {
    x: xPx + widthPx / 2,
    y: yPx + heightPx / 2,
    w: (scale * widthPx) / 2,
    h: (scale * heightPx) / 2,
    ...spriteRotation(rotationRad),
  };
}

function local(a: Box, b: Box): Box {
  const dx = a.x - b.x,
    dy = a.y - b.y;
  return {
    x: dx * b.cos + dy * b.sin,
    y: dy * b.cos - dx * b.sin,
    w: a.w,
    h: a.h,
    cos: a.cos * b.cos + a.sin * b.sin,
    sin: a.sin * b.cos - a.cos * b.sin,
  };
}

// Closed edges for intersection. For containment, ink may touch a hole but
// must not extend into its interior.
function boxes(a: Box, b: Box, strict: boolean) {
  const { x, y, cos: c, sin: s } = local(a, b);
  const u = Math.abs(c),
    v = Math.abs(s);
  const margin = Math.min(
    b.w + a.w * u + a.h * v - Math.abs(x),
    b.h + a.w * v + a.h * u - Math.abs(y),
    a.w + b.w * u + b.h * v - Math.abs(x * c + y * s),
    a.h + b.w * v + b.h * u - Math.abs(y * c - x * s),
  );
  return strict ? margin > epsilon : margin >= -epsilon;
}

function inBox(a: Box, ellipse: boolean, b: Box) {
  const { x, y, cos: c, sin: s } = local(a, b);
  const reach = ellipse ? Math.hypot : (x: number, y: number) => Math.abs(x) + Math.abs(y);
  return (
    Math.abs(x) + reach(a.w * c, a.h * s) <= b.w + epsilon &&
    Math.abs(y) + reach(a.h * c, a.w * s) <= b.h + epsilon
  );
}

function againstEllipse(rect: Box, ellipse: Box, mode: 'inside' | 'touch' | 'overlap') {
  // Normalize into the unit circle. A convex quad is inside exactly when
  // all corners are inside. A contact can also occur along an edge.
  const { x, y, w, h, cos: c, sin: s } = local(rect, ellipse);
  if (mode !== 'inside' && Math.abs(x * c + y * s) <= w && Math.abs(y * c - x * s) <= h)
    return true;
  const corners = [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([u, v]) => ({
    x: (x + c * u - s * v) / ellipse.w,
    y: (y + s * u + c * v) / ellipse.h,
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
  const { x, y, cos: c, sin: s } = local(a, b);
  const u = (c * a.w) / b.w,
    v = (-s * a.h) / b.w,
    r = (s * a.w) / b.h,
    t = (c * a.h) / b.h;
  const xx = u * u + v * v,
    yy = r * r + t * t,
    xy = u * r + v * t;
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const cx = Math.abs((x / b.w) * cos + (y / b.h) * sin);
  const cy = Math.abs((y / b.h) * cos - (x / b.w) * sin);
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
    x: box.x + dx * box.cos - dy * box.sin,
    y: box.y + dy * box.cos + dx * box.sin,
    w: (right - left) * w,
    h: (bottom - top) * h,
    cos: box.cos,
    sin: box.sin,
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
