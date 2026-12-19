import { expect, it, vi } from 'vitest';
import {
  geometryOperation,
  geometryOperationType,
  runStudioBuiltin,
  sameGeometry,
  studioBuiltinType,
  validGeometry,
  type StudioValue,
} from '../src/behaviors/studio-values';
import { point, rect } from '../src/behaviors/geometry-values';

function run(name: string, ...args: StudioValue[]) {
  return runStudioBuiltin(name, args, () => {});
}

it('keeps values distinct from numeric maps at compile time and validates plain snapshot data without invoking getters', () => {
  expect(studioBuiltinType('map', ['point', 'rect', 'rect'])).toBe('point');
  expect(studioBuiltinType('map', ['rect', 'rect', 'rect'])).toBe('rect');
  expect(() => studioBuiltinType('map', ['map of number', 'rect', 'rect'])).toThrow(TypeError);
  const read = vi.fn(() => 1);
  const getter = Object.defineProperty({ y: 1 }, 'x', { enumerable: true, get: read });
  for (const invalid of [
    getter,
    Object.create({ x: 1, y: 1 }),
    [1, 2],
    { x: 0, y: 0, [Symbol()]: 0 },
    { x: 1.5, y: 0 },
    { x: 0, y: Infinity },
    { x: Number.MAX_SAFE_INTEGER + 1, y: 2 },
  ]) {
    expect(validGeometry('point', invalid)).toBe(false);
  }
  expect(read).not.toHaveBeenCalled();
  expect(validGeometry('rect', { left: 2, top: 2, right: 3, bottom: 1 })).toBe(false);
  expect(validGeometry('rect', JSON.parse(JSON.stringify(rect(2, 2, 2, 2))))).toBe(true);
  expect(() => run('rect', 3, 2, 1, 1)).toThrow(RangeError);
  expect(() => run('point', Number.NaN, 3)).toThrow(TypeError);
});

it('constructs, compares, formats and reads coordinates without mutating either argument', () => {
  const a = Object.freeze(point(-2, -5));
  const b = Object.freeze(point(10, 11));
  const box = run('rect', a, b);
  expect(sameGeometry(box, run('rect', -2, -5, 10, 11))).toBe(true);
  expect(sameGeometry(a, run('point', -2, -5))).toBe(true);
  expect(sameGeometry(a, b)).toBe(false);
  expect(sameGeometry(a, box)).toBe(false);
  expect(run('asText', box)).toBe('rect(-2, -5, 10, 11)');
  expect(run('asText', a)).toBe('point(-2, -5)');
  expect(['left', 'top', 'right', 'bottom', 'width', 'height'].map((k) => run(k, box))).toEqual([
    -2, -5, 10, 11, 12, 16,
  ]);
  expect([run('locH', a), run('locV', b)]).toEqual([-2, 11]);
  expect(run('offset', box, 5, -4)).toEqual(rect(3, -9, 15, 7));
  expect(geometryOperation(a, '-', b)).toEqual(point(-12, -16));
  expect(geometryOperation(2, '*', a)).toEqual(point(-4, -10));
  expect(geometryOperation(point(-3, 3), '/', -2)).toEqual(point(2, -2));
  expect(geometryOperationType('point', '*', 'point')).toBeUndefined();
  expect(() => geometryOperation(a, '/', 0)).toThrow(/zero/);
});

it('uses half-open point containment, positive intersections and the enclosing rectangle', () => {
  const a = rect(-20, 5, 20, 25),
    b = rect(10, 15, 30, 30),
    zero = rect(0, 0, 0, 0);
  expect(run('inside', point(-20, 5), a)).toBe(true);
  expect(run('inside', point(-20, 25), a)).toBe(false);
  expect(run('inside', point(20, 5), a)).toBe(false);
  expect(run('inside', a, a)).toBe(true);
  expect(run('inside', b, a)).toBe(false);
  expect(run('inside', rect(0, 6, 0, 6), a)).toBe(false);
  expect(run('intersect', a, b)).toEqual(rect(10, 15, 20, 25));
  expect(run('intersect', a, rect(20, 5, 21, 6))).toEqual(zero);
  expect(run('intersect', a, rect(30, 40, 50, 60))).toEqual(zero);
  expect(run('union', a, b)).toEqual(rect(-20, 5, 30, 30));
  expect(run('union', zero, b)).toEqual(b);
  expect(run('union', b, zero)).toEqual(b);
});

it('maps both edges of an object between offset surfaces, extrapolates and rounds once at the destination', () => {
  const a = rect(10, 20, 14, 24),
    b = rect(-1, -1, 1, 5);
  expect(run('map', point(11, 21), a, b)).toEqual(point(-1, 1));
  expect(run('map', point(13, 24), a, b)).toEqual(point(1, 5));
  expect(run('map', rect(8, 18, 14, 26), a, b)).toEqual(rect(-2, -4, 1, 8));
  expect(run('map', a, a, b)).toEqual(b);
  expect(() => run('map', a, rect(0, 2, 0, 5), b)).toThrow(/source/);
  const limit = Number.MAX_SAFE_INTEGER;
  const full = rect(-limit, 0, limit, 10);
  expect(run('map', point(1, 4), full, full)).toEqual(point(1, 4));
  expect(() => run('map', point(limit, 4), a, full)).toThrow(/safe integer/);
  expect(() => run('width', full)).toThrow(/safe integer/);
  expect(() => run('offset', full, -1, 2)).toThrow(/safe integer/);
  expect(() => geometryOperation(point(limit, 1), '+', 1)).toThrow(/safe integer/);
});
