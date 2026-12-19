import { describe, expect, it, vi } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import {
  STUDIO_COLLECTION_LIMIT,
  isCollectionType,
  runStudioBuiltin,
  studioBuiltinType,
  validCollection,
  type StudioValue,
} from '../src/behaviors/studio-values';

function run(name: string, ...args: StudioValue[]) {
  return runStudioBuiltin(name, args, () => {});
}

describe('Visual Nerve Script built-in functions', () => {
  it('resolves collection types from declarations, including empty collection arguments', () => {
    expect(isCollectionType('map of text')).toBe(true);
    expect(isCollectionType('list of list of number')).toBe(false);
    expect(studioBuiltinType('at', ['list of decimal', 'number'])).toBe('decimal');
    expect(studioBuiltinType('get', ['map of boolean', 'text'])).toBe('boolean');
    expect(studioBuiltinType('keys', ['map of number'])).toBe('list of text');
    expect(studioBuiltinType('upper', ['text'])).toBe('text');
    expect(studioBuiltinType('round', ['decimal'])).toBe('number');
    expect(studioBuiltinType('min', ['decimal', 'decimal'])).toBe('decimal');
    expect(studioBuiltinType('constructor', [])).toBeUndefined();
    expect(() => studioBuiltinType('put', ['map of boolean', 'text', 'number'])).toThrow(TypeError);
    expect(() => studioBuiltinType('append', ['list of number', 'decimal'])).toThrow(TypeError);
    expect(() => studioBuiltinType('max', ['number'])).toThrow(TypeError);
    expect(() => run('toString')).toThrow(TypeError);
  });

  it('uses one-based positions and stable numeric or code-unit ordering without mutating the list', () => {
    const original = Object.freeze([20, 1, 3]);
    const sorted = run('sorted', run('append', original, -1));
    expect(original).toEqual([20, 1, 3]);
    expect(sorted).toEqual([-1, 1, 3, 20]);
    expect(run('at', sorted, 1)).toBe(-1);
    expect(run('at', sorted, run('count', sorted))).toBe(20);
    expect(run('sorted', ['ä', 'a', 'Z'])).toEqual(['Z', 'a', 'ä']);
    expect(run('sorted', [true, false])).toEqual([false, true]);
    expect(() => run('at', sorted, 0)).toThrow(RangeError);
    expect(() => run('at', sorted, 5)).toThrow(RangeError);
    expect(() => run('at', [], 1)).toThrow(RangeError);
  });

  it('treats unusual map keys as ordinary data and never reads inherited properties', () => {
    const initial = Object.freeze({ a: 10 });
    const map = run('put', run('put', initial, '__proto__', 2), 'constructor', 3);
    expect(run('count', initial)).toBe(1);
    expect(run('count', map)).toBe(3);
    expect(run('keys', map)).toEqual(['__proto__', 'a', 'constructor']);
    expect(run('has', map, 'toString')).toBe(false);
    expect(() => run('get', map, 'toString')).toThrow(RangeError);
    expect(run('get', JSON.parse(JSON.stringify(map)), '__proto__')).toBe(2);
    expect(run('get', run('put', map, 'constructor', 4), 'constructor')).toBe(4);
    expect(run('get', map, 'constructor')).toBe(3);
  });

  it('validates captured collections and their aggregate text and item limits', () => {
    const text = 'x'.repeat(BEHAVIOR_LIMITS.sourceLength);
    const full = Array.from({ length: STUDIO_COLLECTION_LIMIT }, (_, i) => i);
    expect(validCollection('map of number', structuredClone({ one: 1 }))).toBe(true);
    expect(validCollection('list of number', full)).toBe(true);
    expect(validCollection('list of number', [2.5])).toBe(false);
    expect(validCollection('list of decimal', [2.5])).toBe(true);
    expect(validCollection('map of decimal', { value: Infinity })).toBe(false);
    expect(validCollection('list of text', Array(2))).toBe(false);
    expect(validCollection('map of number', [1])).toBe(false);
    expect(validCollection('map of number', { nested: [1] })).toBe(false);
    const hidden = Object.defineProperty({}, 'hidden', { value: 1 });
    expect(validCollection('map of number', hidden)).toBe(false);
    const getter = vi.fn(() => 'sensitive');
    const accessor = Object.defineProperty({}, 'field', { get: getter, enumerable: true });
    expect(validCollection('map of text', accessor)).toBe(false);
    expect(getter).not.toHaveBeenCalled();
    expect(validCollection('list of text', [text, 'y'])).toBe(false);
    expect(() => run('put', {}, 'key', text)).toThrow(RangeError);
    expect(() => run('append', full, 1)).toThrow(RangeError);
    expect(() => run('sorted', [1, 'two'])).toThrow(TypeError);
  });

  it('charges deterministic element costs and propagates the interpreter budget failure', () => {
    const step = vi.fn();
    const list = [20, 3, 1];
    runStudioBuiltin('sorted', [list], step);
    expect(step).toHaveBeenCalledTimes(3);
    const failure = new Error('test budget exhausted');
    expect(() =>
      runStudioBuiltin('append', [list, 10], () => {
        throw failure;
      }),
    ).toThrow(failure);
    expect(list).toEqual([20, 3, 1]);
  });

  it('bounds string results after concatenation and Unicode case expansion', () => {
    expect(run('concat', run('lower', 'TEST'), run('asText', 12))).toBe('test12');
    expect(run('count', '📐')).toBe(2);
    expect(run('upper', 'straße')).toBe('STRASSE');
    const text = 'ß'.repeat(BEHAVIOR_LIMITS.sourceLength);
    expect(() => run('upper', text)).toThrow(RangeError);
    expect(() => run('concat', text, 'x')).toThrow(RangeError);
  });

  it('keeps math results in range and samples from an explicit seed independently of call order', () => {
    expect(run('abs', -12.5)).toBe(12.5);
    expect(run('round', 12.5)).toBe(13);
    expect(run('min', 5, 6)).toBe(5);
    expect(run('max', -2, 1)).toBe(1);
    expect(() => run('round', 1e20)).toThrow(RangeError);
    expect(() => run('sample', 0, 0)).toThrow(RangeError);
    const draws = [0, -5, 42, 789].map((seed) => run('sample', seed, 10));
    expect(new Set(draws).size).toBeGreaterThan(1);
    expect(draws.every((draw) => typeof draw === 'number' && draw >= 1 && draw <= 10)).toBe(true);
    expect(run('sample', 42, 10)).toBe(draws[2]);
    expect(run('sample', 42, 1)).toBe(1);
  });
});
