import { expect, it, vi } from 'vitest';
import {
  editLingoList,
  isCollectionType,
  makeLingoList,
  readLingoList,
  runStudioBuiltin,
  studioBuiltinType,
  studioReservedBuiltinNames,
  studioValueText,
  validLingoList,
  type LingoValue,
  type StudioValue,
} from '../src/behaviors/studio-values';

const start = { year: 1998, month: 6, day: 18 };
const step = () => {};
const date = (day: number, seconds?: number): LingoValue => ({
  type: 'date',
  value: { ...start, day, ...(seconds === undefined ? {} : { seconds }) },
});

it('recognizes the three Lingo constructor signatures without reserving the name', () => {
  const run = (...args: StudioValue[]) => runStudioBuiltin('date', args, step);
  expect(studioReservedBuiltinNames).not.toContain('date');
  expect(studioBuiltinType('date', ['number'])).toBe('date');
  expect(studioBuiltinType('date', ['text'])).toBe('date');
  expect(studioBuiltinType('date', ['number', 'number', 'number'])).toBe('date');
  expect(run(19980618)).toEqual(start);
  expect(run('19980618')).toEqual(start);
  expect(run(1998, 6, 18)).toEqual(start);
  expect(() => studioBuiltinType('date', ['decimal'])).toThrow(TypeError);
  expect(() => runStudioBuiltin('date', [19980618], step, 'decimal')).toThrow(TypeError);
  expect(() => run()).toThrow(TypeError);
  expect(() => run(1998, 6)).toThrow(TypeError);
  expect(() => run(1998, 6, 18, 123)).toThrow(TypeError);
  expect(() => run('1998', 6, 18)).toThrow(TypeError);
  // value(text) recovers from malformed viewer dates by catching type errors.
  expect(() => run(19980229)).toThrow(TypeError);
  expect(() => run('1998-06-18')).toThrow(TypeError);
});

it('reports #date alone and formats calendar days independently of clock seconds and maps', () => {
  const value = { ...start, seconds: 123 };
  const run = (name: string, ...args: StudioValue[]) =>
    runStudioBuiltin(name, [value, ...args], step, 'date');
  expect(run('ilk')).toBe('date');
  expect(run('ilk', 'DATE')).toBe(true);
  expect(run('ilk', 'list')).toBe(false);
  for (const predicate of ['listP', 'integerP', 'floatP', 'stringP', 'symbolP'])
    expect(run(predicate)).toBe(false);
  expect(run('string')).toBe('date( 1998, 6, 18 )');
  expect(run('asText')).toBe('date( 1998, 6, 18 )');
  expect(studioValueText(start, 'date')).toBe('date( 1998, 6, 18 )');
  expect(runStudioBuiltin('string', [value], step, 'map of number')).toBe(
    '{"day":18,"month":6,"seconds":123,"year":1998}',
  );
  expect(runStudioBuiltin('ilk', [value], step, 'map of number')).toBe('propList');
  expect(isCollectionType('list of date')).toBe(false);
});

it('preserves date tags and seconds across nested property list copies and JSON', () => {
  const key: LingoValue = { type: 'symbol', value: 'due' };
  const due = date(18, 65);
  const prop = makeLingoList('propList', [key, due]);
  const values = makeLingoList('list', [{ type: 'propList', value: prop }, date(17)]);
  const snapshot = JSON.parse(JSON.stringify(values));
  expect(validLingoList('list', snapshot)).toBe(true);
  expect(studioValueText(snapshot, 'list')).toBe(
    '[[#due:date( 1998, 6, 18 )],date( 1998, 6, 17 )]',
  );
  const copy = runStudioBuiltin('duplicate', [snapshot], step, 'list');
  expect(copy).toEqual(values);
  expect(readLingoList('getProp', prop, [key], step)).toEqual(due);
  expect(readLingoList('getOne', prop, [date(18)], step)).toEqual(key);
  expect(() => makeLingoList('propList', [due, key])).toThrow(TypeError);
});

it('searches and inserts by calendar day and retains equal days in source order', () => {
  const values = makeLingoList('list', [date(19), date(18, 500), date(17), date(18, 60)]);
  const sorted = editLingoList('sort', values, [], step);
  const added = editLingoList('add', sorted, [date(18)], step);
  expect(added.entries.map(({ item }) => item)).toEqual([
    date(17),
    date(18, 500),
    date(18, 60),
    date(18),
    date(19),
  ]);
  const position = { type: 'number', value: 2 };
  expect(readLingoList('getPos', added, [date(18, 0)], step)).toEqual(position);
  expect(readLingoList('findPosNear', added, [date(18)], step)).toEqual(position);
  expect(readLingoList('max', values, [], step)).toEqual(date(19));
  expect(readLingoList('min', values, [], step)).toEqual(date(17));
  expect(validLingoList('list', { ...values, ordered: true })).toBe(false);
  expect(validLingoList('list', JSON.parse(JSON.stringify(added)))).toBe(true);
});

it('rejects invalid date objects in declared arguments and mixed lists without reading getters', () => {
  const getter = vi.fn(() => 123);
  for (const value of [
    { ...start, day: 31 },
    { ...start, seconds: 86_400 },
    { ...start, extra: 7 },
    Object.defineProperty({ ...start }, 'seconds', { enumerable: true, get: getter }),
  ]) {
    const item = { type: 'date', value };
    const list = { kind: 'list', ordered: false, entries: [{ item }] };
    expect(validLingoList('list', list)).toBe(false);
    expect(() => makeLingoList('list', [item])).toThrow(TypeError);
    expect(() => runStudioBuiltin('string', [value], step, 'date')).toThrow(TypeError);
    expect(() => studioValueText(value, 'date')).toThrow(TypeError);
  }
  expect(getter).not.toHaveBeenCalled();
});
