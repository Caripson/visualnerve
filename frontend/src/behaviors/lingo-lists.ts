import { BEHAVIOR_LIMITS } from './language-contract';
import { compareStudioDates, validStudioDate, type StudioDate } from './date-values';
import {
  isGeometryType,
  validGeometry,
  type StudioPoint,
  type StudioRect,
} from './geometry-values';

export const STUDIO_COLLECTION_LIMIT = 64;
export const LINGO_LIST_DEPTH = 8;

export type LingoListType = 'list' | 'propList';
type PropertyKey = { type: 'text' | 'symbol'; value: string };
export type LingoValue =
  | { type: 'number' | 'decimal'; value: number }
  | PropertyKey
  | { type: 'boolean'; value: boolean }
  | { type: 'void'; value: 'VOID' }
  | { type: 'point'; value: StudioPoint }
  | { type: 'rect'; value: StudioRect }
  | { type: 'date'; value: StudioDate }
  | { type: LingoListType; value: LingoList };

interface Entry {
  key?: PropertyKey;
  item: LingoValue;
}

// A property can appear more than once. Keep names in sequence alongside
// values, including the distinction between text and symbol keys.
export interface LingoList {
  kind: LingoListType;
  ordered: boolean;
  entries: readonly Entry[];
}

export function isLingoListType(type: string): type is LingoListType {
  return type === 'list' || type === 'propList';
}

// Symbols use the same spelling as identifiers. Their declaration carries the
// type through JSON snapshots, so their stored name omits the display prefix.
export function validStudioSymbol(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= BEHAVIOR_LIMITS.parameterNameLength &&
    /^[\p{L}_][\p{L}\p{N}_]*$/u.test(value)
  );
}

function order(a: string | number | boolean, b: string | number | boolean) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Stable Studio ordering for unlike types. Never rely on a browser locale or
// coerce a number, symbol and string with the same spelling into one value.
const rank = {
  void: 0,
  boolean: 1,
  number: 2,
  decimal: 2,
  text: 3,
  symbol: 4,
  point: 5,
  rect: 6,
  date: 7,
  list: 8,
  propList: 9,
};

function compare(a: LingoValue, b: LingoValue): number {
  const category = rank[a.type] - rank[b.type];
  if (category) return category;
  switch (a.type) {
    case 'list':
    case 'propList': {
      const left = a.value.entries;
      const right = (b.value as LingoList).entries;
      for (let i = 0; i < Math.min(left.length, right.length); i++) {
        const key = left[i].key;
        const diff = (key && keyOrder(key, right[i].key!)) || compare(left[i].item, right[i].item);
        if (diff) return diff;
      }
      return left.length - right.length;
    }
    case 'point': {
      const right = b.value as StudioPoint;
      return order(a.value.x, right.x) || order(a.value.y, right.y);
    }
    case 'rect': {
      const right = b.value as StudioRect;
      for (const key of ['left', 'top', 'right', 'bottom'] as const) {
        const diff = order(a.value[key], right[key]);
        if (diff) return diff;
      }
      return 0;
    }
    case 'symbol':
      return order(a.value.toLowerCase(), (b.value as string).toLowerCase());
    case 'date':
      return compareStudioDates(a.value, b.value as StudioDate);
    default:
      return order(a.value, b.value as string | number | boolean);
  }
}

function keyOrder(a: PropertyKey, b: PropertyKey) {
  return order(a.value.toLowerCase(), b.value.toLowerCase());
}

function compareEntries(a: Entry, b: Entry) {
  return a.key ? keyOrder(a.key, b.key!) : compare(a.item, b.item);
}

// Check snapshots without invoking accessors. Reject inherited, hidden and
// extra members that would change the observed value on JSON round trips.
function fields<K extends string>(input: unknown, ...keys: K[]): input is Record<K, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(input)) ||
    Reflect.ownKeys(input).length !== keys.length
  )
    return false;
  return keys.every((key) => {
    const d = Object.getOwnPropertyDescriptor(input, key);
    return !!d?.enumerable && 'value' in d;
  });
}

interface Budget {
  entries: number;
  units: number;
}

function checkItem(input: unknown, budget: Budget, depth: number): input is LingoValue {
  if (!fields(input, 'type', 'value')) return false;
  const { type, value } = input;
  if (typeof type !== 'string') return false;
  if (isLingoListType(type)) return checkList(value, budget, depth + 1) && type === value.kind;
  if (isGeometryType(type)) return validGeometry(type, value);
  switch (type) {
    case 'void':
      return value === 'VOID';
    case 'number':
      return Number.isSafeInteger(value);
    case 'decimal':
      return Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'date':
      return validStudioDate(value);
    case 'symbol':
    case 'text':
      if (typeof value !== 'string' || (type === 'symbol' && !validStudioSymbol(value)))
        return false;
      budget.units += value.length;
      return budget.units <= BEHAVIOR_LIMITS.sourceLength;
    default:
      return false;
  }
}

function isKey(value: LingoValue): value is PropertyKey {
  return value.type === 'symbol' || value.type === 'text';
}

function checkList(input: unknown, budget: Budget, depth: number): input is LingoList {
  if (depth > LINGO_LIST_DEPTH || !fields(input, 'kind', 'ordered', 'entries')) return false;
  const { kind, ordered, entries } = input;
  if (
    typeof kind !== 'string' ||
    !isLingoListType(kind) ||
    typeof ordered !== 'boolean' ||
    !Array.isArray(entries) ||
    Object.getPrototypeOf(entries) !== Array.prototype
  )
    return false;
  // Charge every occurrence in the tree. The entry and depth limits also
  // stop cyclic and repeated subgraphs before cloning or formatting.
  budget.entries += entries.length;
  if (
    budget.entries > STUDIO_COLLECTION_LIMIT ||
    Reflect.ownKeys(entries).length !== entries.length + 1
  )
    return false;
  let previous: Entry | undefined;
  for (let i = 0; i < entries.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(entries, i);
    if (!slot?.enumerable || !('value' in slot)) return false;
    const entry: unknown = slot.value;
    if (kind === 'propList') {
      if (
        !fields(entry, 'key', 'item') ||
        !checkItem(entry.key, budget, depth) ||
        !isKey(entry.key)
      )
        return false;
    } else if (!fields(entry, 'item')) return false;
    if (!checkItem(entry.item, budget, depth)) return false;
    const checked = entry as Entry;
    if (ordered && previous && compareEntries(previous, checked) > 0) return false;
    previous = checked;
  }
  return true;
}

export function isLingoList(value: unknown): value is LingoList {
  return checkList(value, { entries: 0, units: 0 }, 1);
}

export function validLingoList(type: LingoListType, input: unknown): input is LingoList {
  return isLingoList(input) && input.kind === type;
}

export function validLingoValue(input: unknown): input is LingoValue {
  return checkItem(input, { entries: 0, units: 0 }, 0);
}

function keyOf(input: LingoValue): PropertyKey {
  if (!isKey(input)) throw new TypeError('Expected a symbol or text property name.');
  return input;
}

function checked(kind: LingoListType, ordered: boolean, entries: Entry[]): LingoList {
  const value = { kind, ordered, entries };
  if (!isLingoList(value))
    throw new RangeError(
      `A list can have at most ${STUDIO_COLLECTION_LIMIT} total entries, ${LINGO_LIST_DEPTH} levels and ${BEHAVIOR_LIMITS.sourceLength} text units.`,
    );
  return value;
}

export function buildList(kind: LingoListType, items: readonly LingoValue[]): LingoList {
  if (kind === 'propList' && items.length % 2)
    throw new TypeError('Expected a value after each property.');
  const entries: Entry[] = [];
  for (let i = 0; i < items.length; i++) {
    if (kind === 'propList') entries.push({ key: keyOf(items[i]), item: items[++i] });
    else entries.push({ item: items[i] });
  }
  return checked(kind, false, entries);
}

function requirePropertyList(list: LingoList) {
  if (list.kind !== 'propList') throw new TypeError('Expected a property list.');
}

function keyIndex(list: LingoList, property: LingoValue) {
  requirePropertyList(list);
  const key = keyOf(property);
  return list.entries.findIndex((entry) => keyOrder(key, entry.key!) === 0);
}

function valueIndex(list: LingoList, item: LingoValue) {
  return list.entries.findIndex((entry) => compare(entry.item, item) === 0);
}

function position(item: LingoValue) {
  if (item.type !== 'number' || item.value < 1)
    throw new TypeError('Expected a positive integer list position.');
  return item.value - 1;
}

function checkArity(name: string, args: readonly LingoValue[], count: number) {
  if (args.length !== count)
    throw new TypeError(`Expected ${count} arguments after the list in ${name}.`);
}

function asNumber(value: number): LingoValue {
  return { type: 'number', value };
}

const absent: LingoValue = Object.freeze({ type: 'void', value: 'VOID' });

export function chargeList(list: LingoList, step: () => void) {
  for (const entry of list.entries) {
    step();
    if (entry.item.type === 'list' || entry.item.type === 'propList')
      chargeList(entry.item.value, step);
  }
}

export function readList(
  name: string,
  list: LingoList,
  args: readonly LingoValue[],
  step: () => void,
): LingoValue {
  if (!isLingoList(list)) throw new TypeError('Expected a valid list.');
  const { entries, kind } = list;
  const [first] = args;
  checkArity(name, args, ['count', 'getLast', 'min', 'max', 'duplicate'].includes(name) ? 0 : 1);
  switch (name) {
    case 'count':
      return asNumber(entries.length);
    case 'getLast':
      return entries.at(-1)?.item ?? absent;
    case 'duplicate':
      chargeList(list, step);
      return { type: kind, value: structuredClone(list) };
    case 'getPropAt':
    case 'getAt':
    case 'at': {
      const entry = entries[position(first)];
      if (!entry) throw new TypeError('List position is out of range.');
      if (name === 'getPropAt') {
        requirePropertyList(list);
        return entry.key!;
      }
      return entry.item;
    }
  }
  // Charge the same work for hits and misses, independent of how searches
  // are implemented or where the first matching entry happens to be.
  for (const _entry of entries) step();
  switch (name) {
    case 'getProp':
    case 'getaProp':
    case 'findPos': {
      if (name === 'getaProp' && kind === 'list') {
        if (first.type !== 'number') throw new TypeError('Expected an integer list position.');
        return entries[first.value - 1]?.item ?? absent;
      }
      const index = keyIndex(list, first);
      if (index < 0) {
        if (name === 'getProp') throw new TypeError('Property does not exist.');
        return absent;
      }
      return name === 'findPos' ? asNumber(index + 1) : entries[index].item;
    }
    case 'getOne':
    case 'getPos': {
      const index = valueIndex(list, first);
      if (name === 'getOne' && kind === 'propList' && index >= 0) return entries[index].key!;
      return asNumber(index + 1);
    }
    case 'findPosNear': {
      if (!list.ordered) throw new TypeError('findPosNear requires a sorted list.');
      const needle = kind === 'propList' ? { key: keyOf(first), item: absent } : { item: first };
      const index = entries.findIndex((entry) => compareEntries(entry, needle) >= 0);
      return asNumber((index < 0 ? entries.length : index) + 1);
    }
    case 'min':
    case 'max': {
      if (!entries.length) return absent;
      let best = entries[0].item;
      for (const { item } of entries) {
        const diff = compare(item, best);
        if (name === 'min' ? diff < 0 : diff > 0) best = item;
      }
      return best;
    }
    default:
      throw new TypeError(`Unknown list reader "${name}".`);
  }
}

// Insert equal property names after earlier entries, retaining first-match lookup.
function insert(entries: Entry[], entry: Entry, ordered: boolean) {
  const pos = ordered ? entries.findIndex((other) => compareEntries(other, entry) > 0) : -1;
  if (pos === -1) entries.push(entry);
  else entries.splice(pos, 0, entry);
}

export function editList(
  name: string,
  list: LingoList,
  args: readonly LingoValue[],
  step: () => void,
): LingoList {
  if (!isLingoList(list)) throw new TypeError('Expected a valid list.');
  const pair = ['setAt', 'addAt', 'setProp', 'setaProp', 'addProp'].includes(name);
  checkArity(name, args, name === 'sort' ? 0 : pair ? 2 : 1);
  const { kind } = list;
  const [first, second] = args;
  let ordered = list.ordered;
  for (const _entry of list.entries) step();
  const entries = [...list.entries];
  switch (name) {
    case 'sort':
      entries.sort(compareEntries);
      ordered = true;
      break;
    case 'setProp':
    case 'setaProp':
    case 'addProp': {
      requirePropertyList(list);
      const key = keyOf(first);
      const index = name === 'addProp' ? -1 : keyIndex(list, key);
      if (index >= 0) entries[index] = { key: entries[index].key, item: second };
      else if (name === 'setProp') throw new TypeError('Property does not exist.');
      else insert(entries, { key, item: second }, ordered);
      break;
    }
    case 'deleteProp':
    case 'deleteAt': {
      if (kind === 'propList' && name === 'deleteProp') {
        const index = keyIndex(list, first);
        if (index !== -1) entries.splice(index, 1);
      } else {
        const index = position(first);
        if (index >= entries.length) throw new TypeError('List position is out of range.');
        entries.splice(index, 1);
      }
      break;
    }
    case 'deleteOne': {
      const index = valueIndex(list, first);
      if (index !== -1) entries.splice(index, 1);
      break;
    }
    case 'add':
    case 'append':
      if (kind !== 'list') throw new TypeError(`${name} requires a linear list.`);
      if (name === 'append') ordered = false;
      insert(entries, { item: first }, ordered);
      break;
    case 'addAt':
    case 'setAt': {
      const index = position(first);
      if (kind === 'propList') {
        if (name === 'addAt') throw new TypeError('addAt requires a linear list.');
        if (index >= entries.length) throw new TypeError('List position is out of range.');
        // Changing the value never reorders the keys.
        entries[index] = { key: entries[index].key, item: second };
        break;
      }
      if (index >= STUDIO_COLLECTION_LIMIT) throw new RangeError('List position is out of range.');
      while (entries.length < index) {
        step();
        entries.push({ item: asNumber(0) });
      }
      entries.splice(index, name === 'addAt' ? 0 : 1, { item: second });
      ordered = false;
      break;
    }
    default:
      throw new TypeError(`Unknown list command "${name}".`);
  }
  return checked(kind, ordered, entries);
}
