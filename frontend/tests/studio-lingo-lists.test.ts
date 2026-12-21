import { expect, it, vi } from 'vitest';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import {
  editLingoList,
  isCollectionType,
  isLingoList,
  isLingoListType,
  LINGO_LIST_DEPTH,
  makeLingoList,
  readLingoList,
  runStudioBuiltin,
  STUDIO_COLLECTION_LIMIT,
  studioBuiltinType,
  studioValueText,
  validLingoList,
  type LingoList,
  type LingoValue,
  type StudioValue,
} from '../src/behaviors/studio-values';

type Input = { type: string; value: StudioValue };
const number = (value: number): LingoValue => ({ type: 'number', value });
const symbol = (value: string): LingoValue => ({ type: 'symbol', value });
const text = (value: string): LingoValue => ({ type: 'text', value });
const absent: LingoValue = { type: 'void', value: 'VOID' };
const list = (...items: Input[]) => makeLingoList('list', items);
const props = (...items: Input[]) => makeLingoList('propList', items);
const nested = (value: LingoList): LingoValue => ({ type: value.kind, value });
const show = (value: LingoList) => studioValueText(value, value.kind);
function read(name: string, input: LingoList, ...args: Input[]) {
  return readLingoList(name, input, args, () => {});
}
function edit(name: string, input: LingoList, ...args: Input[]) {
  return editLingoList(name, input, args, () => {});
}

it('keeps properties ordered, with one-based access by position, key or value', () => {
  const data = props(symbol('name'), text('Johan'), symbol('score'), number(100));
  expect(show(data)).toBe('[#name:"Johan",#score:100]');
  expect(show(props())).toBe('[:]');
  expect(show(list())).toBe('[]');
  expect(read('count', data)).toEqual(number(2));
  expect(read('getAt', data, number(1))).toEqual(text('Johan'));
  expect(read('getLast', data)).toEqual(number(100));
  expect(read('getProp', data, text('SCORE'))).toEqual(number(100));
  expect(read('getPropAt', data, number(2))).toEqual(symbol('score'));
  expect(read('getOne', data, number(100))).toEqual(symbol('score'));
  expect(read('getPos', data, number(100))).toEqual(number(2));
  expect(read('findPos', data, symbol('Score'))).toEqual(number(2));
  expect(read('getOne', data, text('100'))).toEqual(number(0));
  expect(read('findPos', data, symbol('unknown'))).toEqual(absent);
  expect(read('getaProp', data, symbol('unknown'))).toEqual(absent);
  expect(() => read('getProp', data, text('unknown'))).toThrow(TypeError);
  expect(() => read('getPropAt', data, number(3))).toThrow(TypeError);
  expect(() => read('getAt', data, number(0))).toThrow(TypeError);
});

it('preserves spelling and first-match semantics when names occur more than once', () => {
  const original = props(text('Name'), text('one'), symbol('name'), text('two'));
  const added = edit('addProp', original, symbol('NAME'), text('three'));
  const changed = edit('setProp', added, symbol('name'), text('changed'));
  expect(show(changed)).toBe('["Name":"changed",#name:"two",#NAME:"three"]');
  expect(read('getProp', changed, symbol('NAME'))).toEqual(text('changed'));
  const removed = edit('deleteProp', changed, text('nAme'));
  expect(show(removed)).toBe('[#name:"two",#NAME:"three"]');
  expect(edit('deleteProp', removed, text('unknown'))).toEqual(removed);
  expect(() => edit('setProp', original, symbol('missing'), number(1))).toThrow(TypeError);
  const extended = edit('setaProp', original, text('__proto__'), number(1));
  expect(read('getProp', extended, symbol('__proto__'))).toEqual(number(1));
  expect(show(edit('setaProp', extended, symbol('__proto__'), number(2)))).toBe(
    '["Name":"one",#name:"two","__proto__":2]',
  );
  expect(show(original)).toBe('["Name":"one",#name:"two"]');
});

it('sorts by property name, inserts after existing matches and keeps key order across value writes', () => {
  const bids = props(
    symbol('Castle'),
    number(600),
    symbol('Schmitz'),
    number(750),
    symbol('Anna'),
    number(230),
  );
  expect(read('max', bids)).toEqual(number(750));
  expect(read('min', bids)).toEqual(number(230));
  expect(() => read('findPosNear', bids, text('C'))).toThrow(TypeError);
  const sorted = edit('sort', bids);
  expect(read('findPosNear', sorted, text('C'))).toEqual(number(2));
  expect(read('findPosNear', sorted, text('Z'))).toEqual(number(4));
  const added = edit('addProp', sorted, text('CASTLE'), number(1));
  const changed = edit('setAt', added, number(3), number(2));
  const extended = edit('setaProp', changed, symbol('Bo'), number(3));
  expect(extended.ordered).toBe(true);
  expect(show(extended)).toBe('[#Anna:230,#Bo:3,#Castle:600,"CASTLE":2,#Schmitz:750]');
  expect(read('findPosNear', extended, text('castle'))).toEqual(number(3));
  expect(read('getProp', extended, text('castle'))).toEqual(number(600));
  expect(edit('deleteOne', extended, number(3)).ordered).toBe(true);
  expect(() => edit('setAt', extended, number(6), number(5))).toThrow(TypeError);
});

it('retains individual types, geometry and sorted metadata through snapshots and nested copies', () => {
  const mixed = list(
    { type: 'list of decimal', value: { sorted: [1, 1.5] } },
    { type: 'point', value: { x: 1, y: 2 } },
    { type: 'rect', value: { left: 1, top: 2, right: 3, bottom: 4 } },
    { type: 'boolean', value: true },
    absent,
    text('x"y'),
    symbol('Blue'),
  );
  const data = props(symbol('items'), nested(mixed));
  const snapshot = JSON.parse(JSON.stringify(data));
  expect(validLingoList('propList', snapshot)).toBe(true);
  expect(validLingoList('list', snapshot)).toBe(false);
  expect(studioValueText(snapshot, 'propList', () => 2)).toBe(
    '[#items:[[1.00,1.50],point(1, 2),rect(1, 2, 3, 4),true,VOID,"x\\"y",#Blue]]',
  );
  const copy = read('duplicate', snapshot);
  expect(copy).toEqual(nested(data));
  if (copy.type !== 'propList') throw new Error('Expected a property list.');
  expect(copy.value.entries[0].item.value).not.toBe(snapshot.entries[0].item.value);
  const first = read('getAt', mixed, number(1));
  if (first.type !== 'list') throw new Error('Expected a normalized list.');
  expect(first.value.ordered).toBe(true);
  expect(read('getAt', first.value, number(1))).toEqual({ type: 'decimal', value: 1 });
  expect(read('getPos', list(nested(data)), copy)).toEqual(number(1));
  expect(() => list({ type: 'map of text', value: { foo: 'bar' } })).toThrow(TypeError);
});

it('keeps mixed lists separate from typed collections and exposes their kinds to builtins', () => {
  for (const input of [list(number(1), text('x')), props(symbol('x'), number(1))]) {
    const { kind } = input;
    const run = (name: string, ...args: StudioValue[]) =>
      runStudioBuiltin(name, [input, ...args], () => {}, kind);
    expect(isLingoListType(kind)).toBe(true);
    expect(isCollectionType(kind)).toBe(false);
    expect(studioBuiltinType('duplicate', [kind])).toBe(kind);
    expect(run('duplicate')).toEqual(input);
    expect(run('ilk')).toBe(kind);
    expect(run('ilk', 'linearList')).toBe(kind === 'list');
    expect(run('ilk', 'list')).toBe(true);
    expect(run('listP')).toBe(true);
    expect(run('stringP')).toBe(false);
    expect(run('string')).toBe(show(input));
    expect(run('asText')).toBe(show(input));
    expect(run('count')).toBe(input.entries.length);
  }
  expect(isLingoListType('list of symbol')).toBe(false);
});

it('sorts mixed values deterministically and clears the order flag for explicit positional writes', () => {
  const data = list(
    symbol('Blue'),
    text('Blue'),
    number(4),
    text('4'),
    nested(list(number(2))),
    absent,
    number(1),
  );
  const sorted = edit('sort', data);
  expect(show(sorted)).toBe('[VOID,1,4,"4","Blue",#Blue,[2]]');
  expect(read('findPosNear', sorted, number(3))).toEqual(number(3));
  expect(read('getOne', sorted, symbol('blue'))).toEqual(number(6));
  expect(read('getPos', sorted, text('blue'))).toEqual(number(0));
  expect(show(edit('add', sorted, number(2)))).toBe('[VOID,1,2,4,"4","Blue",#Blue,[2]]');
  expect(edit('append', sorted, number(0)).ordered).toBe(false);
  expect(edit('addAt', sorted, number(2), number(0)).ordered).toBe(false);
  expect(edit('setAt', sorted, number(1), number(2)).ordered).toBe(false);
  expect(edit('deleteAt', sorted, number(1)).ordered).toBe(true);
  const extended = edit('setAt', list(), number(3), symbol('hat'));
  expect(show(extended)).toBe('[0,0,#hat]');
  expect(show(edit('deleteProp', extended, number(1)))).toBe('[0,#hat]');
  expect(read('getaProp', extended, number(3))).toEqual(symbol('hat'));
  expect(read('getaProp', extended, number(4))).toEqual(absent);
});

it('refuses malformed keys, values, order markers, cyclic and accessor-based snapshots', () => {
  const data = list(number(2), number(1));
  const cyclic = { ...list(), entries: [] as { item: Input }[] };
  cyclic.entries.push({ item: { type: 'list', value: cyclic as LingoList } });
  const getter = vi.fn(() => number(1));
  const entry = Object.defineProperty({}, 'item', { get: getter, enumerable: true });
  const entries = Object.defineProperty([], 0, { get: getter, enumerable: true });
  for (const candidate of [
    { ...data, ordered: true },
    { ...data, extra: true },
    { ...data, kind: 'propList' },
    cyclic,
    { ...data, entries },
    { ...data, entries: [entry] },
    { ...data, entries: Array(1) },
    { ...data, entries: [{ item: absent, key: text('x') }] },
    { ...data, entries: [{ item: { type: 'number', value: 1.5 } }] },
    { ...data, entries: [{ item: { type: 'decimal', value: Infinity } }] },
    { ...data, entries: [{ item: { type: 'void', value: null } }] },
    { ...data, entries: [{ item: { type: 'propList', value: list() } }] },
    { ...data, entries: [{ item: symbol('a b') }] },
    { ...props(symbol('B'), number(1), symbol('A'), number(2)), ordered: true },
  ])
    expect(isLingoList(candidate)).toBe(false);
  expect(getter).not.toHaveBeenCalled();
  expect(() => props(number(1), text('value'))).toThrow(TypeError);
  expect(() => props(text('missingValue'))).toThrow(TypeError);
  expect(() => edit('add', props(), number(1))).toThrow(TypeError);
  expect(() => edit('addProp', list(), symbol('x'), number(1))).toThrow(TypeError);
});

it('bounds all levels of the tree and counts repeated entries and property names', () => {
  let nestedList = list();
  for (let i = 1; i < LINGO_LIST_DEPTH; i++) nestedList = list(nested(nestedList));
  expect(isLingoList(nestedList)).toBe(true);
  expect(() => props(text('other'), nested(nestedList))).toThrow(RangeError);
  const half = list(...Array(STUDIO_COLLECTION_LIMIT / 2 - 1).fill(number(1)));
  const full = list(nested(half), nested(half));
  expect(isLingoList(full)).toBe(true);
  expect(() => edit('add', full, number(1))).toThrow(RangeError);
  expect(() => edit('setAt', list(), number(Number.MAX_SAFE_INTEGER), number(1))).toThrow(
    RangeError,
  );
  const value = props(
    symbol('a'),
    nested(list(text('x'.repeat(BEHAVIOR_LIMITS.sourceLength - 1)))),
  );
  expect(isLingoList(value)).toBe(true);
  expect(() => props(text('b'), nested(value))).toThrow(RangeError);
});

it('charges scans and deep copies predictably and stops before publishing a failed edit', () => {
  const input = props(
    symbol('first'),
    nested(list(number(1), number(2))),
    symbol('last'),
    number(3),
  );
  const step = vi.fn();
  readLingoList('count', input, [], step);
  readLingoList('getAt', input, [number(2)], step);
  expect(step).not.toHaveBeenCalled();
  readLingoList('getProp', input, [text('first')], step);
  expect(step).toHaveBeenCalledTimes(2);
  step.mockClear();
  readLingoList('duplicate', input, [], step);
  expect(step).toHaveBeenCalledTimes(4);
  step.mockClear();
  runStudioBuiltin('string', [input], step, 'propList');
  expect(step).toHaveBeenCalledTimes(4);
  expect(() =>
    editLingoList('deleteProp', input, [symbol('first')], () => {
      throw new Error('stop');
    }),
  ).toThrow('stop');
  expect(show(input)).toBe('[#first:[1,2],#last:3]');
});
