export type StudioPoint = Readonly<{ x: number; y: number }>;
export type StudioRect = Readonly<{ left: number; top: number; right: number; bottom: number }>;
export type GeometryType = 'point' | 'rect';

export function isGeometryType(type: string): type is GeometryType {
  return type === 'point' || type === 'rect';
}

const fields = { point: ['x', 'y'], rect: ['left', 'top', 'right', 'bottom'] } as const;

export function validGeometry<T extends GeometryType>(
  type: T,
  value: unknown,
): value is T extends 'point' ? StudioPoint : StudioRect {
  if (
    !value ||
    typeof value !== 'object' ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value)) ||
    Reflect.ownKeys(value).length !== fields[type].length
  )
    return false;
  for (const key of fields[type]) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Number.isSafeInteger(field.value)) return false;
  }
  if (type === 'point') return true;
  const { left, top, right, bottom } = value as StudioRect;
  return left <= right && top <= bottom;
}

function integer(n: number) {
  if (!Number.isSafeInteger(n)) throw new RangeError('Geometry exceeded the safe integer range.');
  return n + 0;
}

export function point(x: number, y: number): StudioPoint {
  return { x: integer(x), y: integer(y) };
}

export function rect(left: number, top: number, right: number, bottom: number): StudioRect {
  if (left > right || top > bottom)
    throw new RangeError('A rectangle must have left <= right and top <= bottom.');
  return { left: integer(left), top: integer(top), right: integer(right), bottom: integer(bottom) };
}

export function sameGeometry(a: unknown, b: unknown): boolean {
  if (validGeometry('point', a) && validGeometry('point', b)) return a.x === b.x && a.y === b.y;
  return (
    validGeometry('rect', a) &&
    validGeometry('rect', b) &&
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  );
}

export function geometryOperationType(
  left: string,
  operator: string,
  right: string,
): GeometryType | undefined {
  if (left === 'point' && right === 'point' && ['+', '-'].includes(operator)) return 'point';
  if (left === 'point' && right === 'number' && ['+', '-', '*', '/'].includes(operator))
    return 'point';
  if (left === 'number' && right === 'point' && ['+', '*'].includes(operator)) return 'point';
}

// Round once, symmetrically across zero, even when intermediate products exceed 2^53.
function divide(n: bigint, d: bigint): number {
  if (d === 0n) throw new RangeError('Division by zero.');
  if (d < 0n) return divide(-n, -d);
  return integer(Number((n + (n < 0n ? -(d / 2n) : d / 2n)) / d));
}

export function geometryOperation(left: unknown, operator: string, right: unknown): StudioPoint {
  const a = validGeometry('point', left) ? left : undefined;
  const b = validGeometry('point', right) ? right : undefined;
  if (
    !geometryOperationType(a ? 'point' : 'number', operator, b ? 'point' : 'number') ||
    (!a && !Number.isSafeInteger(left)) ||
    (!b && !Number.isSafeInteger(right))
  )
    throw new TypeError('Invalid point arithmetic.');
  const component = (key: 'x' | 'y') => {
    const x = a ? a[key] : (left as number);
    const y = b ? b[key] : (right as number);
    switch (operator) {
      case '+':
        return x + y;
      case '-':
        return x - y;
      case '*':
        return x * y;
      default:
        return divide(BigInt(x), BigInt(y));
    }
  };
  return point(component('x'), component('y'));
}

const empty = (r: StudioRect) => r.left === r.right || r.top === r.bottom;

export function inside(value: StudioPoint | StudioRect, bounds: StudioRect) {
  if ('x' in value)
    return (
      value.x >= bounds.left &&
      value.x < bounds.right &&
      value.y >= bounds.top &&
      value.y < bounds.bottom
    );
  return (
    !empty(value) &&
    value.left >= bounds.left &&
    value.top >= bounds.top &&
    value.right <= bounds.right &&
    value.bottom <= bounds.bottom
  );
}

export function intersect(a: StudioRect, b: StudioRect) {
  const left = Math.max(a.left, b.left),
    top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right),
    bottom = Math.min(a.bottom, b.bottom);
  return left >= right || top >= bottom ? rect(0, 0, 0, 0) : rect(left, top, right, bottom);
}

export function union(a: StudioRect, b: StudioRect) {
  if (empty(a)) return empty(b) ? rect(0, 0, 0, 0) : b;
  if (empty(b)) return a;
  return rect(
    Math.min(a.left, b.left),
    Math.min(a.top, b.top),
    Math.max(a.right, b.right),
    Math.max(a.bottom, b.bottom),
  );
}

export function offset(a: StudioRect, dx: number, dy: number) {
  return rect(a.left + dx, a.top + dy, a.right + dx, a.bottom + dy);
}

export function mapGeometry(
  value: StudioPoint | StudioRect,
  source: StudioRect,
  target: StudioRect,
) {
  if (empty(source))
    throw new RangeError('map requires a source rectangle with positive width and height.');
  function axis(n: number, start: 'left' | 'top', end: 'right' | 'bottom') {
    const extent = BigInt(source[end]) - BigInt(source[start]);
    const distance = BigInt(n) - BigInt(source[start]);
    const size = BigInt(target[end]) - BigInt(target[start]);
    return divide(BigInt(target[start]) * extent + distance * size, extent);
  }
  const x = (n: number) => axis(n, 'left', 'right');
  const y = (n: number) => axis(n, 'top', 'bottom');
  return 'x' in value
    ? point(x(value.x), y(value.y))
    : rect(x(value.left), y(value.top), x(value.right), y(value.bottom));
}
