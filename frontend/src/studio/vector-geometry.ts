import type {
  StudioVectorPath as Path,
  StudioVectorPoint as Point,
  StudioVectorVertex as Vertex,
} from './document';

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function subtract(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y };
}

function dot(a: Point, b: Point) {
  return a.x * b.x + a.y * b.y;
}

function control(vertex: Vertex, handle?: Point): Point {
  return handle ? { x: vertex.x + handle.x, y: vertex.y + handle.y } : vertex;
}

function curved(a: Vertex, b: Vertex) {
  return !!(a.out?.x || a.out?.y || b.in?.x || b.in?.y);
}

function segmentCount(path: Path) {
  const count = path.vertices.length;
  return count < 2 ? 0 : path.closed ? count : count - 1;
}

/** de Casteljau subdivision leaves both adjacent curves unchanged. A plain
 * line uses distance along the segment as its parameter, not cubic timing. */
export function splitVectorSegment(path: Path, index: number, t: number): Path {
  if (!Number.isInteger(index) || index < 0 || index >= segmentCount(path) || !(t > 0 && t < 1))
    return path;
  const vertices = path.vertices.slice();
  const next = (index + 1) % vertices.length;
  const a = vertices[index],
    b = vertices[next];
  let inserted: Vertex;
  if (!curved(a, b)) inserted = lerp(a, b, t);
  else {
    const p = control(a, a.out),
      q = control(b, b.in);
    const ap = lerp(a, p, t),
      pq = lerp(p, q, t),
      qb = lerp(q, b, t);
    const left = lerp(ap, pq, t),
      right = lerp(pq, qb, t);
    const middle = lerp(left, right, t);
    if (a.out) vertices[index] = { ...a, out: subtract(ap, a) };
    if (b.in) vertices[next] = { ...b, in: subtract(qb, b) };
    inserted = { ...middle, in: subtract(left, middle), out: subtract(right, middle) };
  }
  vertices.splice(index + 1, 0, inserted);
  return { ...path, vertices };
}

/** Isolate sign changes of a polynomial in Bernstein form on [0,1].
 * Its derivative has one lower degree and partitions it into monotone
 * intervals. This finds every local minimum, including on self-crossing
 * cubics, without assuming that a fixed number of samples are sufficient. */
function roots(values: number[]): number[] {
  if (values.every((n) => n >= 0) || values.every((n) => n <= 0)) return [];
  const degree = values.length - 1;
  if (degree === 1) return [values[0] / (values[0] - values[1])];
  // The positive factor 'degree' has no effect on the derivative's roots.
  const boundaries = roots(values.slice(1).map((value, i) => value - values[i]));
  boundaries.push(1);
  const scratch = new Array<number>(values.length);
  function evaluate(t: number) {
    for (let i = 0; i < degree; i++) scratch[i] = (1 - t) * values[i] + t * values[i + 1];
    for (let n = degree - 1; n > 0; n--)
      for (let i = 0; i < n; i++) scratch[i] = (1 - t) * scratch[i] + t * scratch[i + 1];
    return scratch[0];
  }
  const result: number[] = [];
  let start = 0,
    from = values[0];
  for (const end of boundaries) {
    const to = evaluate(end);
    if (to === 0 && end < 1) result.push(end);
    if ((from < 0 && to > 0) || (from > 0 && to < 0)) {
      let lo = start,
        hi = end;
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        const value = evaluate(mid);
        if (value === 0) {
          lo = hi = mid;
          break;
        }
        if (Math.sign(value) === Math.sign(from)) lo = mid;
        else hi = mid;
      }
      result.push((lo + hi) / 2);
    }
    start = end;
    from = to;
  }
  return result;
}

const choose2 = [1, 2, 1],
  choose3 = [1, 3, 3, 1],
  choose5 = [1, 5, 10, 10, 5, 1];

/** Interior extrema of squared distance solve (B(t)-point) · B'(t) = 0.
 * Multiply the cubic and quadratic directly in their Bernstein bases. */
function distanceExtrema(points: Point[], point: Point) {
  const derivative = points.slice(1).map((p, i) => subtract(p, points[i]));
  const coefficients = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const delta = subtract(points[i], point);
    for (let j = 0; j < 3; j++)
      coefficients[i + j] += choose3[i] * choose2[j] * dot(delta, derivative[j]);
  }
  return roots(coefficients.map((value, i) => value / choose5[i]));
}

export function nearestVectorSegment(
  path: Path,
  point: Point,
): { index: number; t: number; distance: number } | undefined {
  const count = segmentCount(path);
  let nearest: { index: number; t: number; distance: number } | undefined;
  let best = Infinity;
  function consider(index: number, t: number, position: Point) {
    const delta = subtract(point, position);
    const squared = dot(delta, delta);
    if (squared >= best || !Number.isFinite(squared)) return;
    best = squared;
    nearest = { index, t, distance: Math.sqrt(squared) };
  }
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  for (let index = 0; index < count && best !== 0; index++) {
    const a = path.vertices[index],
      b = path.vertices[(index + 1) % path.vertices.length];
    if (!curved(a, b)) {
      const v = subtract(b, a),
        length2 = dot(v, v);
      const t = length2 ? Math.max(0, Math.min(1, dot(subtract(point, a), v) / length2)) : 0;
      consider(index, t, lerp(a, b, t));
      continue;
    }
    consider(index, 0, a);
    consider(index, 1, b);
    const p = control(a, a.out),
      q = control(b, b.in);
    // A Bézier cannot leave the box enclosing its four controls.
    const dx = Math.max(
      0,
      Math.min(a.x, p.x, q.x, b.x) - point.x,
      point.x - Math.max(a.x, p.x, q.x, b.x),
    );
    const dy = Math.max(
      0,
      Math.min(a.y, p.y, q.y, b.y) - point.y,
      point.y - Math.max(a.y, p.y, q.y, b.y),
    );
    if (dx * dx + dy * dy >= best) continue;
    for (const t of distanceExtrema([a, p, q, b], point)) {
      const middle = lerp(p, q, t);
      const left = lerp(lerp(a, p, t), middle, t);
      const right = lerp(middle, lerp(q, b, t), t);
      consider(index, t, lerp(left, right, t));
    }
  }
  return nearest;
}

export function moveVectorHandle(
  vertex: Vertex,
  which: 'in' | 'out',
  offset: Point,
  independent: boolean,
): Vertex {
  const next = { ...vertex };
  const length = Math.hypot(offset.x, offset.y);
  if (!length) {
    delete next[which];
    return next;
  }
  next[which] = { x: offset.x, y: offset.y };
  if (!independent) {
    const other = which === 'in' ? 'out' : 'in';
    const handle = vertex[other];
    const radius = handle && Math.hypot(handle.x, handle.y);
    const mirror = (n: number) => (radius === undefined ? -n : (-n / length) * radius) || 0;
    next[other] = { x: mirror(offset.x), y: mirror(offset.y) };
  }
  return next;
}

/** Preserve radius while snapping direction to the nearest eighth turn. */
export function constrainVectorPoint(base: Point, point: Point): Point {
  const { x, y } = subtract(point, base);
  if (Math.abs(x) === Math.abs(y)) return { x: point.x, y: point.y };
  const r = Math.hypot(x, y);
  const threshold = Math.SQRT2 - 1;
  if (Math.abs(y) <= Math.abs(x) * threshold) return { x: base.x + Math.sign(x) * r, y: base.y };
  if (Math.abs(x) <= Math.abs(y) * threshold) return { x: base.x, y: base.y + Math.sign(y) * r };
  const diagonal = r / Math.SQRT2;
  return { x: base.x + Math.sign(x) * diagonal, y: base.y + Math.sign(y) * diagonal };
}
