import { expect, it, vi } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import {
  STUDIO_COLLECTION_LIMIT,
  isStudioListCommand,
  runStudioBuiltin,
  runStudioListCommand,
  studioBuiltinType,
  studioListCommandArgs,
  studioListItems,
  studioReservedBuiltinNames,
  studioValueText,
  validCollection,
  validStudioSymbol,
  type StudioValue,
  type StudioValueType,
} from '../src/behaviors/studio-values';

function read(name: string, type: StudioValueType, ...args: StudioValue[]) {
  return runStudioBuiltin(name, args, () => {}, type);
}

function edit(name: string, list: StudioValue, ...args: StudioValue[]) {
  return runStudioListCommand(name, 'list of number', list, args, () => {});
}

it('distinguishes symbol names from strings with the same spelling', () => {
  const name = '_Örebro42';
  expect(read('symbol', 'text', name)).toBe(name);
  expect(read('symbolP', 'symbol', name)).toBe(true);
  expect(read('symbolP', 'text', name)).toBe(false);
  expect(read('stringP', 'symbol', name)).toBe(false);
  expect(read('string', 'symbol', name)).toBe(name);
  expect(studioValueText(name, 'symbol')).toBe('#_Örebro42');
  expect(studioValueText([name, 'Blue'], 'list of symbol')).toBe('[#_Örebro42,#Blue]');
  expect(studioValueText({ z: name, a: 'Blue' }, 'map of symbol')).toBe(
    '{"a":#Blue,"z":#_Örebro42}',
  );
  expect(read('get', 'map of symbol', { z: name }, 'z')).toBe(name);
  expect(read('getPos', 'list of symbol', [name], '_öREBRO42')).toBe(1);
  expect(read('getPos', 'list of text', [name], '_öREBRO42')).toBe(0);
  expect(studioBuiltinType('getAt', ['list of symbol', 'number'])).toBe('symbol');
  expect(() => studioBuiltinType('getOne', ['list of symbol', 'text'])).toThrow(TypeError);
  expect(() => studioBuiltinType('getPos', ['list of text', 'symbol'])).toThrow(TypeError);
  expect(() => studioBuiltinType('ilk', ['text', 'text'])).toThrow(TypeError);
  for (const added of [
    'symbol',
    'symbolP',
    'ilk',
    'getLast',
    'getAt',
    'getPos',
    'getOne',
    'duplicate',
    'findPosNear',
  ])
    expect(studioReservedBuiltinNames).not.toContain(added);
});

it('checks the same identifier constraints in symbols, lists, maps and sorted snapshots', () => {
  const limit = 'a'.repeat(BEHAVIOR_LIMITS.parameterNameLength);
  expect(validStudioSymbol(limit)).toBe(true);
  for (const invalid of ['', '1bad', 'two words', '#name', 'x.y', 'a\n', '🙂', limit + 'a']) {
    expect(validStudioSymbol(invalid)).toBe(false);
    expect(() => read('symbol', 'text', invalid)).toThrow(TypeError);
    expect(validCollection('list of symbol', [invalid])).toBe(false);
    expect(validCollection('map of symbol', { x: invalid })).toBe(false);
    expect(validCollection('list of symbol', { sorted: [invalid] })).toBe(false);
  }
});

it('matches the declared ilk and broader list and number categories', () => {
  for (const [type, value, kind, alias] of [
    ['number', 7, 'integer', 'number'],
    ['decimal', 7, 'float', 'number'],
    ['text', 'done', 'string'],
    ['symbol', 'done', 'symbol'],
    ['boolean', true, 'boolean'],
    ['list of number', [], 'list', 'linearList'],
    ['map of number', { x: 2, y: 3 }, 'propList', 'list'],
    ['point', { x: 2, y: 3 }, 'point', 'list'],
    ['rect', { left: 0, top: 1, right: 50, bottom: 75 }, 'rect', 'list'],
  ] as const) {
    expect(read('ilk', type, value)).toBe(kind);
    expect(read('ilk', type, value, kind.toUpperCase())).toBe(true);
    if (alias) expect(read('ilk', type, value, alias)).toBe(true);
    expect(read('ilk', type, value, 'void')).toBe(false);
  }
  expect(read('ilk', 'map of text', {}, 'linearList')).toBe(false);
  expect(read('ilk', 'point', { x: 2, y: 3 }, 'propList')).toBe(false);
  expect(read('ilk', 'number', 7, 'float')).toBe(false);
});

it('reads one-based positions, first matches, numeric ranges and independent copies', () => {
  const list = Object.freeze([12, 4, 12, 22]);
  expect(read('getAt', 'list of number', list, 2)).toBe(4);
  expect(read('getLast', 'list of number', list)).toBe(22);
  for (const fn of ['getPos', 'getOne']) {
    expect(read(fn, 'list of number', list, 12)).toBe(1);
    expect(read(fn, 'list of number', list, 99)).toBe(0);
  }
  expect(read('min', 'list of number', list)).toBe(4);
  expect(read('max', 'list of decimal', [1.25, 4.5, 2])).toBe(4.5);
  expect(studioBuiltinType('max', ['list of decimal'])).toBe('decimal');
  const copy = read('duplicate', 'list of number', list);
  expect(copy).toEqual(list);
  expect(copy).not.toBe(list);
  for (const position of [-1, 0, 5])
    expect(() => read('getAt', 'list of number', list, position)).toThrow(TypeError);
  for (const fn of ['getLast', 'min', 'max'])
    expect(() => read(fn, 'list of number', [])).toThrow(RangeError);
});

it('compares text with the same code-unit ordering for pairs and lists', () => {
  const words = Object.freeze(['blue', 'green', 'Red']);
  expect(read('min', 'list of text', words)).toBe('Red');
  expect(read('max', 'list of text', words)).toBe('green');
  expect(read('min', 'text', '10', '2')).toBe('10');
  expect(read('max', 'text', 'a', 'Z')).toBe('a');
  expect(read('min', 'list of text', { sorted: ['', 'blue'] })).toBe('');
  expect(studioBuiltinType('min', ['list of text'])).toBe('text');
  expect(studioBuiltinType('max', ['text', 'text'])).toBe('text');
  expect(() => studioBuiltinType('max', ['text', 'number'])).toThrow(TypeError);
  expect(() => studioBuiltinType('min', ['list of symbol'])).toThrow(TypeError);
  expect(() => read('min', 'list of text', [])).toThrow(RangeError);
});

it('keeps sort behavior across snapshots, copies and deletions until a positional write', () => {
  const original = Object.freeze([5, 1, 4, 4]);
  const sorted = edit('sort', original);
  expect(original).toEqual([5, 1, 4, 4]);
  expect(sorted).toEqual({ sorted: [1, 4, 4, 5] });
  const restored = JSON.parse(JSON.stringify(sorted));
  const copy = read('duplicate', 'list of number', restored);
  expect(studioListItems(copy)).not.toBe(restored.sorted);
  expect(read('count', 'list of number', copy)).toBe(4);
  expect(read('getAt', 'list of number', copy, 4)).toBe(5);
  expect(read('at', 'list of number', copy, 1)).toBe(1);
  expect(read('string', 'list of number', copy)).toBe('[1,4,4,5]');
  expect(read('findPosNear', 'list of number', copy, 0)).toBe(1);
  expect(read('findPosNear', 'list of number', copy, 4)).toBe(2);
  expect(read('findPosNear', 'list of number', copy, 7)).toBe(5);
  expect(read('findPosNear', 'list of number', edit('sort', []), 7)).toBe(1);
  expect(() => read('findPosNear', 'list of number', [1, 4, 4, 5], 4)).toThrow(TypeError);
  const shorter = edit('deleteOne', edit('deleteAt', copy, 4), 4);
  expect(shorter).toEqual({ sorted: [1, 4] });
  expect(edit('add', shorter, 2)).toEqual({ sorted: [1, 2, 4] });
  expect(edit('add', [1, 4], 2)).toEqual([1, 4, 2]);
  expect(edit('append', shorter, 2)).toEqual([1, 4, 2]);
  expect(edit('add', edit('append', shorter, 5), 2)).toEqual([1, 4, 5, 2]);
  expect(edit('add', edit('addAt', shorter, 2, 3), 2)).toEqual([1, 3, 4, 2]);
  expect(edit('add', edit('setAt', shorter, 2, 3), 2)).toEqual([1, 3, 2]);
  expect(copy).toEqual(restored);
  expect(read('sorted', 'list of number', copy)).toEqual([1, 4, 4, 5]);
  expect(read('append', 'list of number', copy, 0)).toEqual([1, 4, 4, 5, 0]);
});

it('sorts symbols without changing their spelling and formats sorted decimals with movie precision', () => {
  const sorted = runStudioListCommand(
    'sort',
    'list of symbol',
    ['river', 'Raja', 'Nile'],
    [],
    () => {},
  );
  expect(studioValueText(sorted, 'list of symbol')).toBe('[#Nile,#Raja,#river]');
  expect(read('findPosNear', 'list of symbol', sorted, 'Ni')).toBe(1);
  expect(read('findPosNear', 'list of symbol', sorted, 'Pharaoh')).toBe(2);
  expect(runStudioListCommand('deleteOne', 'list of symbol', sorted, ['RAJA'], () => {})).toEqual({
    sorted: ['Nile', 'river'],
  });
  expect(studioValueText({ sorted: [1, 2.5] }, 'list of decimal', () => 2)).toBe('[1.00,2.50]');
});

it('supports insertion, replacement and deletion without mutating the caller', () => {
  const list = Object.freeze([3, 2, 4, 5, 6, 7]);
  expect(edit('addAt', list, 4, 8)).toEqual([3, 2, 4, 8, 5, 6, 7]);
  expect(edit('setAt', list, 4, 8)).toEqual([3, 2, 4, 8, 6, 7]);
  expect(edit('deleteAt', list, 1)).toEqual([2, 4, 5, 6, 7]);
  expect(edit('deleteOne', [2, 4, 2], 2)).toEqual([4, 2]);
  expect(edit('deleteOne', list, 0)).toEqual(list);
  for (const operation of ['setAt', 'addAt']) {
    expect(edit(operation, [1], 4, 8)).toEqual([1, 0, 0, 8]);
    expect(runStudioListCommand(operation, 'list of boolean', [], [2, true], () => {})).toEqual([
      false,
      true,
    ]);
    expect(runStudioListCommand(operation, 'list of text', [], [2, 'yes'], () => {})).toEqual([
      '',
      'yes',
    ]);
    expect(() =>
      runStudioListCommand(operation, 'list of symbol', [], [2, 'yes'], () => {}),
    ).toThrow(RangeError);
  }
  expect(studioListCommandArgs('setAt', 'list of symbol')).toEqual(['number', 'symbol']);
  expect(isStudioListCommand('constructor')).toBe(false);
  expect(() => edit('constructor', [])).toThrow(TypeError);
  expect(() => edit('add', list, 1.9)).toThrow(TypeError);
  expect(() => edit('sort', list, 1)).toThrow(TypeError);
  expect(() => runStudioListCommand('add', 'map of number', {}, [1], () => {})).toThrow(TypeError);
  expect(() => edit('deleteAt', list, 7)).toThrow(RangeError);
  expect(() => edit('setAt', list, 0, 1)).toThrow(RangeError);
  expect(() => edit('addAt', list, Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
  expect(() => edit('add', Array(STUDIO_COLLECTION_LIMIT).fill(1), 5)).toThrow(RangeError);
  expect(() =>
    runStudioListCommand(
      'append',
      'list of text',
      ['x'.repeat(BEHAVIOR_LIMITS.sourceLength)],
      ['y'],
      () => {},
    ),
  ).toThrow(RangeError);
});

it('checks sorted wrappers without invoking accessors or mistaking ordinary maps for lists', () => {
  const getter = vi.fn(() => [1, 2]);
  const accessor = Object.defineProperty({}, 'sorted', { get: getter, enumerable: true });
  for (const input of [
    accessor,
    { sorted: [3, 2] },
    { sorted: 1 },
    { sorted: [1], other: 1 },
    { sorted: Array(1) },
    { sorted: [Infinity] },
    { sorted: [1, 'x'] },
    { sorted: Array(STUDIO_COLLECTION_LIMIT + 1).fill(1) },
    Object.create({ sorted: [1, 2] }),
  ])
    expect(validCollection('list of number', input)).toBe(false);
  expect(getter).not.toHaveBeenCalled();
  expect(validCollection('list of number', { sorted: [] })).toBe(true);
  expect(validCollection('map of number', { sorted: [1] })).toBe(false);
  expect(validCollection('map of number', { sorted: 1 })).toBe(true);
  expect(read('get', 'map of number', { sorted: 1 }, 'sorted')).toBe(1);
});

it('charges work by element, counting typed padding and propagating budget failures', () => {
  const values = { sorted: [1, 2, 3] };
  for (const [name, args] of [
    ['duplicate', []],
    ['getOne', [1]],
    ['min', []],
    ['string', []],
  ] as const) {
    const step = vi.fn();
    runStudioBuiltin(name, [values, ...args], step, 'list of number');
    expect(step).toHaveBeenCalledTimes(3);
  }
  const step = vi.fn();
  runStudioListCommand('setAt', 'list of number', values, [6, 9], step);
  expect(step).toHaveBeenCalledTimes(5);
  const error = new Error('test budget exhausted');
  expect(() =>
    runStudioListCommand('add', 'list of number', values, [2], () => {
      throw error;
    }),
  ).toThrow(error);
  expect(values.sorted).toEqual([1, 2, 3]);
});
