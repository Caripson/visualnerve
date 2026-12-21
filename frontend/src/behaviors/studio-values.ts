import { SeededRandom } from '../simulation/random';
import { BEHAVIOR_LIMITS } from './language-contract';
import { studioDate, validStudioDate } from './date-values';
import { readChunk, textOffset } from './text-chunks';
import {
  buildList,
  readList,
  editList,
  chargeList,
  validLingoValue,
  validLingoList,
  isLingoListType,
  validStudioSymbol,
  STUDIO_COLLECTION_LIMIT,
  type LingoValue,
  type LingoList,
  type LingoListType,
} from './lingo-lists';
import {
  isGeometryType,
  validGeometry,
  point,
  rect,
  inside,
  intersect,
  union,
  offset,
  mapGeometry,
  type GeometryType,
  type StudioPoint,
  type StudioRect,
} from './geometry-values';

export {
  studioDate,
  validStudioDate,
  compareStudioDates,
  dateOperationType,
  dateOperation,
  setDatePart,
  type StudioDate,
} from './date-values';

export {
  isLingoListType,
  validLingoList,
  isLingoList,
  validStudioSymbol,
  STUDIO_COLLECTION_LIMIT,
  LINGO_LIST_DEPTH,
  type LingoValue,
  type LingoList,
  type LingoListType,
} from './lingo-lists';

export {
  isGeometryType,
  validGeometry,
  geometryOperationType,
  geometryOperation,
  sameGeometry,
  type GeometryType,
  type StudioPoint,
  type StudioRect,
} from './geometry-values';

const scalarTypes = ['number', 'text', 'boolean', 'decimal', 'symbol'] as const;
export type StudioScalar = (typeof scalarTypes)[number];
export type CollectionType = `list of ${StudioScalar}` | `map of ${StudioScalar}`;
export type StudioValueType = StudioScalar | CollectionType | GeometryType | 'date' | LingoListType;
type ScalarValue = string | number | boolean;
type StudioList = readonly ScalarValue[];
// A list sorted by the sort command remembers how to handle future add commands.
// An ordinary array can have the same ordering without this behavior.
type SortedStudioList = { readonly sorted: StudioList };
type StudioMap = Readonly<Record<string, ScalarValue>>;
export type CollectionValue = StudioList | SortedStudioList | StudioMap;
export type StudioValue = ScalarValue | CollectionValue | LingoList;

const collections = scalarTypes.map((scalar) => ({
  scalar,
  list: `list of ${scalar}` as const,
  map: `map of ${scalar}` as const,
}));

export function isCollectionType(type: string): type is CollectionType {
  return collections.some(({ list, map }) => type === list || type === map);
}

function validScalar(type: StudioScalar, value: unknown): value is ScalarValue {
  switch (type) {
    case 'number':
      return Number.isSafeInteger(value);
    case 'decimal':
      return Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string' && value.length <= BEHAVIOR_LIMITS.sourceLength;
    case 'symbol':
      return validStudioSymbol(value);
  }
}

function compareItems(a: ScalarValue, b: ScalarValue, type: StudioValueType) {
  if (type === 'list of symbol') {
    a = (a as string).toLowerCase();
    b = (b as string).toLowerCase();
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedItems(value: unknown): StudioList | undefined {
  if (
    !value ||
    typeof value !== 'object' ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value)) ||
    Reflect.ownKeys(value).length !== 1
  )
    return;
  const field = Object.getOwnPropertyDescriptor(value, 'sorted');
  if (field?.enumerable && Array.isArray(field.value)) return field.value;
}

/** Callers validate the declared list type before reading any elements. */
export function studioListItems(value: StudioValue): StudioList {
  if (Array.isArray(value)) return value;
  const sorted = sortedItems(value);
  if (!sorted) throw new TypeError('Expected a linear list.');
  return sorted;
}

/** Snapshot values must round-trip through JSON, including maps with arbitrary text keys. */
export function validCollection(type: CollectionType, input: unknown): input is CollectionValue {
  if (!input || typeof input !== 'object') return false;
  const sorted = type.startsWith('list') && !Array.isArray(input) ? sortedItems(input) : undefined;
  const value = sorted ?? input;
  const isList = Array.isArray(value);
  const entry = collections.find(({ list, map }) => (isList ? list : map) === type);
  if (!entry) return false;
  if (!isList && ![null, Object.prototype].includes(Object.getPrototypeOf(value))) return false;
  const keys = Reflect.ownKeys(value);
  if (isList && (keys.pop() !== 'length' || keys.length !== value.length)) return false;
  if (keys.length > STUDIO_COLLECTION_LIMIT) return false;
  let textLength = 0;
  let previous: ScalarValue | undefined;
  for (const [index, key] of keys.entries()) {
    if (typeof key !== 'string' || (isList && key !== String(index))) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable) return false;
    const item = descriptor.value;
    if (!validScalar(entry.scalar, item)) return false;
    if (sorted && previous !== undefined && compareItems(previous, item, type) > 0) return false;
    previous = item;
    if (!isList) textLength += key.length;
    if (typeof item === 'string') textLength += item.length;
    if (textLength > BEHAVIOR_LIMITS.sourceLength) return false;
  }
  return true;
}

type ListInput = { type: string; value: StudioValue };

// Normalize homogeneous lists once, at the boundary. Runtime positions in a
// mixed list carry their own type, even for integral decimals and symbols.
export function lingoListValue(input: ListInput): LingoValue {
  if (validLingoValue(input)) return input;
  const type = Object.getOwnPropertyDescriptor(input, 'type')?.value;
  const value = Object.getOwnPropertyDescriptor(input, 'value')?.value;
  const collection = collections.find(({ list }) => list === type);
  if (collection && validCollection(collection.list, value)) {
    const items = studioListItems(value);
    if (Object.getPrototypeOf(items) !== Array.prototype)
      throw new TypeError('Expected a plain list.');
    return {
      type: 'list',
      value: {
        kind: 'list',
        ordered: !Array.isArray(value),
        entries: items.map((item) => ({
          item: { type: collection.scalar, value: item } as LingoValue,
        })),
      },
    };
  }
  throw new TypeError('Expected a scalar, geometry, date, list, property list or VOID.');
}

export function makeLingoList(kind: LingoListType, args: readonly ListInput[]): LingoList {
  if (args.length > STUDIO_COLLECTION_LIMIT * (kind === 'propList' ? 2 : 1))
    throw new RangeError(`A list can have at most ${STUDIO_COLLECTION_LIMIT} total entries.`);
  return buildList(kind, args.map(lingoListValue));
}

export function readLingoList(
  name: string,
  list: LingoList,
  args: readonly ListInput[],
  step: () => void,
): LingoValue {
  return readList(name, list, args.map(lingoListValue), step);
}

export function editLingoList(
  name: string,
  list: LingoList,
  args: readonly ListInput[],
  step: () => void,
): LingoList {
  return editList(name, list, args.map(lingoListValue), step);
}

export const studioIlkNames = [
  'integer',
  'float',
  'number',
  'boolean',
  'string',
  'symbol',
  'list',
  'linearList',
  'propList',
  'point',
  'rect',
  'date',
  'void',
] as const;

function ilk(type: StudioValueType): (typeof studioIlkNames)[number] {
  if (isCollectionType(type)) return type.startsWith('list') ? 'list' : 'propList';
  switch (type) {
    case 'number':
      return 'integer';
    case 'decimal':
      return 'float';
    case 'text':
      return 'string';
    default:
      return type;
  }
}

function hasIlk(type: StudioValueType, name: string) {
  const expected = name.toLowerCase();
  switch (expected) {
    case 'number':
      return type === 'number' || type === 'decimal';
    case 'linearlist':
      return type.startsWith('list');
    case 'list':
      return isCollectionType(type) || isGeometryType(type) || isLingoListType(type);
    default:
      return ilk(type).toLowerCase() === expected;
  }
}

export const studioListCommands = [
  'add',
  'append',
  'addAt',
  'setAt',
  'deleteAt',
  'deleteOne',
  'sort',
] as const;
export type StudioListCommand = (typeof studioListCommands)[number];

export function isStudioListCommand(name: string): name is StudioListCommand {
  return studioListCommands.some((command) => name === command);
}

export function studioListCommandArgs(
  name: StudioListCommand,
  type: CollectionType,
): readonly StudioScalar[] {
  const entry = collections.find(({ list }) => list === type);
  if (!entry) throw new TypeError('Expected a linear list.');
  switch (name) {
    case 'sort':
      return [];
    case 'addAt':
    case 'setAt':
      return ['number', entry.scalar];
    case 'deleteAt':
      return ['number'];
    case 'add':
    case 'append':
    case 'deleteOne':
      return [entry.scalar];
  }
}

function insertionIndex(list: StudioList, value: ScalarValue, type: StudioValueType) {
  const i = list.findIndex((item) => compareItems(item, value, type) >= 0);
  return i < 0 ? list.length : i;
}

/** Stage a new value so a failed handler can discard every change together. */
export function runStudioListCommand(
  name: string,
  type: CollectionType,
  values: StudioValue,
  args: readonly StudioValue[],
  step: () => void,
): StudioValue {
  if (!isStudioListCommand(name)) throw new TypeError(`Unknown list command "${name}".`);
  const expected = studioListCommandArgs(name, type);
  if (
    !validCollection(type, values) ||
    args.length !== expected.length ||
    !expected.every((arg, i) => validScalar(arg, args[i]))
  )
    throw new TypeError(`Invalid argument values for ${name}.`);
  const items = studioListItems(values);
  const [first, second] = args as readonly ScalarValue[];
  // Charge one step for each existing item, independent of host sort or search strategy.
  for (let i = 0; i < items.length; i++) step();
  const next = [...items];
  let sorted = !Array.isArray(values);
  switch (name) {
    case 'sort':
      next.sort((a, b) => compareItems(a, b, type));
      sorted = true;
      break;
    case 'add':
      if (sorted) next.splice(insertionIndex(next, first, type), 0, first);
      else next.push(first);
      break;
    case 'append':
      next.push(first);
      sorted = false;
      break;
    case 'setAt':
    case 'addAt': {
      const position = first as number;
      if (position < 1 || position > STUDIO_COLLECTION_LIMIT)
        throw new RangeError('List position is out of range.');
      // Typed blanks are zero, false or empty text. There is no blank symbol.
      if (position > items.length + 1 && type === 'list of symbol')
        throw new RangeError('A list of symbols cannot contain blank positions.');
      const blank = type === 'list of text' ? '' : type === 'list of boolean' ? false : 0;
      while (next.length < position - 1) {
        step();
        next.push(blank);
      }
      next.splice(position - 1, name === 'addAt' ? 0 : 1, second);
      sorted = false;
      break;
    }
    case 'deleteAt': {
      const position = first as number;
      if (position < 1 || position > next.length)
        throw new RangeError('List position is out of range.');
      next.splice(position - 1, 1);
      break;
    }
    case 'deleteOne': {
      const index = next.findIndex((item) => compareItems(item, first, type) === 0);
      if (index >= 0) next.splice(index, 1);
      break;
    }
  }
  if (!validCollection(type, next))
    throw new RangeError(
      `${name} exceeded the limit of ${STUDIO_COLLECTION_LIMIT} entries or ${BEHAVIOR_LIMITS.sourceLength} text characters.`,
    );
  return sorted ? { sorted: next } : next;
}

function signature(result: StudioValueType, ...args: StudioValueType[]) {
  return { result, args };
}

// Keep overloads shared by the compiler and interpreter. Empty collections have their declared type.
const originalSignatures = {
  count: [
    signature('number', 'text'),
    signature('number', 'list'),
    signature('number', 'propList'),
    ...collections.flatMap(({ list, map }) => [
      signature('number', list),
      signature('number', map),
    ]),
  ],
  append: collections.map(({ list, scalar }) => signature(list, list, scalar)),
  sorted: collections.map(({ list }) => signature(list, list)),
  at: collections.map(({ list, scalar }) => signature(scalar, list, 'number')),
  put: collections.map(({ map, scalar }) => signature(map, map, 'text', scalar)),
  get: collections.map(({ map, scalar }) => signature(scalar, map, 'text')),
  has: collections.map(({ map }) => signature('boolean', map, 'text')),
  keys: collections.map(({ map }) => signature('list of text', map)),
  concat: [signature('text', 'text', 'text')],
  lower: [signature('text', 'text')],
  upper: [signature('text', 'text')],
  asText: [
    ...scalarTypes.map((type) => signature('text', type)),
    signature('text', 'list'),
    signature('text', 'propList'),
    signature('text', 'point'),
    signature('text', 'rect'),
    signature('text', 'date'),
  ],
  min: [signature('number', 'number', 'number'), signature('decimal', 'decimal', 'decimal')],
  max: [signature('number', 'number', 'number'), signature('decimal', 'decimal', 'decimal')],
  abs: [signature('number', 'number'), signature('decimal', 'decimal')],
  round: [signature('number', 'decimal')],
  sample: [signature('number', 'number', 'number')],
};

// Keep later additions shadowable by existing VNS 4 functions and script aliases.
export const studioReservedBuiltinNames: readonly string[] = Object.keys(originalSignatures);
export const studioValueTypes: readonly StudioValueType[] = [
  ...scalarTypes,
  'list',
  'propList',
  'point',
  'rect',
  'date',
  ...collections.flatMap(({ list, map }) => [list, map]),
];
const numericTypes = ['number', 'decimal'] as const;
const numericInputs = [...numericTypes, 'text'] as const;
const decimalMath = numericTypes.map((type) => signature('decimal', type));
const extrema = [
  signature('text', 'text', 'text'),
  ...numericInputs.map((type) => signature(type, `list of ${type}`)),
];
const listPosition = collections.map(({ list, scalar }) => signature('number', list, scalar));
const signatures = {
  ...originalSignatures,
  min: [...originalSignatures.min, ...extrema],
  max: [...originalSignatures.max, ...extrema],
  getAt: originalSignatures.at,
  getLast: collections.map(({ list, scalar }) => signature(scalar, list)),
  getPos: listPosition,
  getOne: listPosition,
  findPosNear: listPosition,
  duplicate: [
    ...collections.map(({ list }) => signature(list, list)),
    signature('list', 'list'),
    signature('propList', 'propList'),
  ],
  symbol: [signature('symbol', 'text')],
  symbolP: studioValueTypes.map((type) => signature('boolean', type)),
  ilk: studioValueTypes.flatMap((type) => [
    signature('symbol', type),
    signature('boolean', type, 'symbol'),
  ]),
  float: numericInputs.map((type) => signature('decimal', type)),
  integer: numericInputs.map((type) => signature('number', type)),
  stringP: studioValueTypes.map((type) => signature('boolean', type)),
  listP: studioValueTypes.map((type) => signature('boolean', type)),
  length: [signature('number', 'text')],
  chars: [signature('text', 'text', 'number', 'number')],
  floatP: studioValueTypes.map((type) => signature('boolean', type)),
  integerP: studioValueTypes.map((type) => signature('boolean', type)),
  string: studioValueTypes.map((type) => signature('text', type)),
  sqrt: numericTypes.map((type) => signature(type, type)),
  power: numericTypes.flatMap((base) =>
    numericTypes.map((exponent) => signature('decimal', base, exponent)),
  ),
  sin: decimalMath,
  cos: decimalMath,
  tan: decimalMath,
  atan: decimalMath,
  log: decimalMath,
  exp: decimalMath,
  random: [signature('number', 'number')],
  date: [
    signature('date', 'number'),
    signature('date', 'text'),
    signature('date', 'number', 'number', 'number'),
  ],
  point: [signature('point', 'number', 'number')],
  rect: [
    signature('rect', 'number', 'number', 'number', 'number'),
    signature('rect', 'point', 'point'),
  ],
  locH: [signature('number', 'point')],
  locV: [signature('number', 'point')],
  left: [signature('number', 'rect')],
  right: [signature('number', 'rect')],
  top: [signature('number', 'rect')],
  bottom: [signature('number', 'rect')],
  width: [signature('number', 'rect')],
  height: [signature('number', 'rect')],
  inside: [signature('boolean', 'point', 'rect'), signature('boolean', 'rect', 'rect')],
  intersect: [signature('rect', 'rect', 'rect')],
  union: [signature('rect', 'rect', 'rect')],
  offset: [signature('rect', 'rect', 'number', 'number'), signature('number', 'text', 'text')],
  map: [signature('point', 'point', 'rect', 'rect'), signature('rect', 'rect', 'rect', 'rect')],
  contains: [signature('boolean', 'text', 'text')],
};

type BuiltinName = keyof typeof signatures;
export const studioBuiltinNames: readonly string[] = Object.keys(signatures);

function isBuiltin(name: string): name is BuiltinName {
  return Object.hasOwn(signatures, name);
}

export function studioBuiltinSignatures(name: string) {
  return isBuiltin(name) ? signatures[name] : [];
}

export function studioBuiltinType(
  name: string,
  args: readonly StudioValueType[],
): StudioValueType | undefined {
  if (!isBuiltin(name)) return undefined;
  const match = signatures[name].find(
    (signature) =>
      signature.args.length === args.length && signature.args.every((type, i) => type === args[i]),
  );
  if (!match) throw new TypeError(`Invalid argument types for ${name}(${args.join(', ')}).`);
  return match.result;
}

function validValue(type: StudioValueType, value: StudioValue) {
  if (type === 'date') return validStudioDate(value);
  if (isGeometryType(type)) return validGeometry(type, value);
  if (isLingoListType(type)) return validLingoList(type, value);
  return isCollectionType(type) ? validCollection(type, value) : validScalar(type, value);
}

export function runStudioBuiltin(
  name: string,
  args: readonly StudioValue[],
  step: () => void,
  firstArgType?: string,
  random?: (limit: number) => number,
  readPrecision?: () => number | undefined,
): StudioValue {
  if (!isBuiltin(name)) throw new TypeError(`Unknown function "${name}".`);
  // The runtime representation alone cannot distinguish 7.0 from 7, or a point from a map.
  const match = signatures[name].find(
    (signature) =>
      signature.args.length === args.length &&
      (firstArgType === undefined || signature.args[0] === firstArgType) &&
      signature.args.every((type, i) => validValue(type, args[i])),
  );
  if (!match) throw new TypeError(`Invalid argument values for ${name}.`);
  const result = evaluate(name, args, step, match.args[0], random, readPrecision);
  if (!validValue(match.result, result)) {
    if (match.result === 'number') throw new RangeError(`${name} exceeded the safe integer range.`);
    if (match.result === 'decimal')
      throw new RangeError(`${name} exceeded the finite decimal range.`);
    throw new RangeError(
      `${name} exceeded the limit of ${STUDIO_COLLECTION_LIMIT} entries or ${BEHAVIOR_LIMITS.sourceLength} text characters.`,
    );
  }
  return result;
}

// At most 31 formats. Use a fixed locale, even when the playback clock uses a decimal comma.
const decimalFormats = new Map<number, Intl.NumberFormat>();
function decimalText(value: number, precision: number) {
  let format = decimalFormats.get(precision);
  if (!format) {
    format = new Intl.NumberFormat('en-US', {
      useGrouping: false,
      minimumFractionDigits: Math.max(0, precision),
      maximumFractionDigits: Math.abs(precision),
    });
    decimalFormats.set(precision, format);
  }
  const text = format.format(value);
  // Rounding a small negative decimal to zero should display the same as zero.
  return /^-0(?:\.0+)?$/.test(text) ? text.slice(1) : text;
}

export function studioValueText(
  value: StudioValue,
  type?: string,
  readPrecision?: () => number | undefined,
): string {
  if (type && isLingoListType(type)) {
    if (!validLingoList(type, value)) throw new TypeError('Expected a valid list.');
    function format(item: LingoValue): string {
      return item.type === 'text'
        ? JSON.stringify(item.value)
        : studioValueText(item.value, item.type, readPrecision);
    }
    if (!value.entries.length && type === 'propList') return '[:]';
    return (
      '[' +
      value.entries
        .map(({ key, item }) => (key ? format(key) + ':' : '') + format(item))
        .join(',') +
      ']'
    );
  }
  if (type === 'symbol') return '#' + value;
  if (type?.startsWith('list of ')) value = studioListItems(value);
  if (type === 'list of symbol')
    return '[' + (value as StudioList).map((name) => '#' + name).join(',') + ']';
  if (type === 'map of symbol') {
    const map = value as StudioMap;
    return (
      '{' +
      Object.keys(map)
        .sort()
        .map((key) => JSON.stringify(key) + ':#' + map[key])
        .join(',') +
      '}'
    );
  }
  if (type === 'decimal' || type === 'list of decimal' || type === 'map of decimal') {
    const precision = readPrecision?.();
    if (precision !== undefined) {
      if (typeof value === 'number') return decimalText(value, precision);
      if (Array.isArray(value))
        return '[' + value.map((item) => decimalText(item, precision)).join(',') + ']';
      const map = value as Readonly<Record<string, number>>;
      return (
        '{' +
        Object.keys(map)
          .sort()
          .map((key) => JSON.stringify(key) + ':' + decimalText(map[key], precision))
          .join(',') +
        '}'
      );
    }
  }
  if (type && isCollectionType(type)) return JSON.stringify(value, Object.keys(value).sort());
  if (validStudioDate(value)) return `date( ${value.year}, ${value.month}, ${value.day} )`;
  if (type === 'date') throw new TypeError('Expected a valid calendar date.');
  if (validGeometry('point', value)) return `point(${value.x}, ${value.y})`;
  if (validGeometry('rect', value))
    return `rect(${value.left}, ${value.top}, ${value.right}, ${value.bottom})`;
  return String(value);
}

function evaluate(
  name: BuiltinName,
  [first, second, third, fourth]: readonly StudioValue[],
  step: () => void,
  firstArgType: StudioValueType,
  random?: (limit: number) => number,
  readPrecision?: () => number | undefined,
): StudioValue {
  if (isLingoListType(firstArgType)) {
    const input = first as LingoList;
    if (name === 'count' || name === 'duplicate') return readList(name, input, [], step).value;
    if (name === 'string' || name === 'asText') chargeList(input, step);
  }
  const list = firstArgType.startsWith('list of ') ? studioListItems(first) : undefined;
  const sorted = !!list && !Array.isArray(first);
  // Charge for copied elements, independent of the JS engine's sort algorithm.
  if (
    name === 'append' ||
    name === 'sorted' ||
    name === 'duplicate' ||
    name === 'getOne' ||
    name === 'getPos' ||
    name === 'findPosNear' ||
    (list && (name === 'min' || name === 'max')) ||
    name === 'put' ||
    name === 'keys' ||
    (name === 'string' && isCollectionType(firstArgType))
  ) {
    for (const _key of Object.keys(list ?? first)) step();
  }
  switch (name) {
    case 'symbol':
      if (!validStudioSymbol(first)) throw new TypeError('Expected a valid symbol name.');
      return first;
    case 'symbolP':
      return firstArgType === 'symbol';
    case 'ilk':
      return second === undefined ? ilk(firstArgType) : hasIlk(firstArgType, second as string);
    case 'stringP':
      return firstArgType === 'text';
    case 'listP':
      return hasIlk(firstArgType, 'list');
    case 'length':
      return (first as string).length;
    case 'floatP':
      return firstArgType === 'decimal';
    case 'integerP':
      return firstArgType === 'number';
    case 'float':
    case 'integer': {
      // Parse the entire text, without JS coercions for empty strings or radix prefixes.
      if (
        typeof first === 'string' &&
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(first.trim())
      )
        throw new TypeError(`${name} requires numeric text.`);
      const value = Number(first);
      if (!Number.isFinite(value)) throw new TypeError(`${name} requires a finite number.`);
      if (name === 'float') return value;
      // Round halves away from zero and normalize negative zero for snapshots.
      return Math.sign(value) * Math.round(Math.abs(value)) + 0;
    }
    case 'count':
      return list?.length ?? (typeof first === 'string' ? first.length : Object.keys(first).length);
    case 'append':
      return [...list!, second as ScalarValue];
    case 'sorted':
      return [...list!].sort((a, b) => compareItems(a, b, firstArgType));
    case 'duplicate':
      return sorted ? { sorted: [...list!] } : [...list!];
    case 'findPosNear':
      if (!sorted) throw new TypeError('findPosNear requires a sorted list.');
      return insertionIndex(list!, second as ScalarValue, firstArgType) + 1;
    case 'getPos':
    case 'getOne':
      return (
        list!.findIndex((item) => compareItems(item, second as ScalarValue, firstArgType) === 0) + 1
      );
    case 'getLast':
    case 'getAt':
    case 'at': {
      const index = name === 'getLast' ? list!.length : (second as number);
      if (index < 1 || index > list!.length) {
        // A bad getAt or bracket index in value(text) is invalid viewer input.
        // Keep the existing at() range diagnostic for saved scripts.
        const ErrorType = name === 'getAt' ? TypeError : RangeError;
        throw new ErrorType('List position is out of range.');
      }
      return list![index - 1];
    }
    case 'put':
      return { ...(first as StudioMap), [second as string]: third as ScalarValue };
    case 'get':
      if (!Object.hasOwn(first as StudioMap, second as string))
        throw new RangeError('Map key does not exist.');
      return (first as StudioMap)[second as string];
    case 'has':
      return Object.hasOwn(first as StudioMap, second as string);
    case 'keys':
      return Object.keys(first).sort();
    case 'concat':
      return (first as string) + (second as string);
    case 'contains':
      return (first as string).includes(second as string);
    case 'lower':
      return (first as string).toLowerCase();
    case 'upper':
      return (first as string).toUpperCase();
    case 'date':
      return studioDate(
        first as number | string,
        second as number | undefined,
        third as number | undefined,
      );
    case 'point':
      return point(first as number, second as number);
    case 'rect':
      if (typeof first === 'number')
        return rect(first, second as number, third as number, fourth as number);
      return rect(
        (first as StudioPoint).x,
        (first as StudioPoint).y,
        (second as StudioPoint).x,
        (second as StudioPoint).y,
      );
    case 'locH':
      return (first as StudioPoint).x;
    case 'locV':
      return (first as StudioPoint).y;
    case 'left':
    case 'right':
    case 'top':
    case 'bottom':
      return (first as StudioRect)[name];
    case 'width':
      return (first as StudioRect).right - (first as StudioRect).left;
    case 'height':
      return (first as StudioRect).bottom - (first as StudioRect).top;
    case 'inside':
      return inside(first as StudioPoint | StudioRect, second as StudioRect);
    case 'intersect':
      return intersect(first as StudioRect, second as StudioRect);
    case 'union':
      return union(first as StudioRect, second as StudioRect);
    case 'chars':
      return readChunk(
        first as string,
        { kind: 'char', first: second as number, last: third as number },
        ',',
      );
    case 'offset':
      return typeof first === 'string'
        ? textOffset(first, second as string)
        : offset(first as StudioRect, second as number, third as number);
    case 'map':
      return mapGeometry(
        first as StudioPoint | StudioRect,
        second as StudioRect,
        third as StudioRect,
      );
    case 'asText':
    case 'string':
      return firstArgType === 'symbol'
        ? first
        : studioValueText(first, firstArgType, readPrecision);
    case 'min':
    case 'max': {
      const items = list ?? [first, second];
      if (!items.length) throw new RangeError(`${name} requires a nonempty list.`);
      if (typeof items[0] === 'string') {
        // Use the same code-unit order as sorted(), independent of browser locale.
        const words = items as readonly string[];
        return words.reduce((a, b) => ((name === 'min' ? a < b : a > b) ? a : b));
      }
      return Math[name](...(items as readonly number[]));
    }
    case 'abs':
      return Math.abs(first as number);
    case 'round':
      return Math.round(first as number);
    case 'sqrt': {
      const value = Math.max(0, first as number);
      const root = Math.sqrt(value);
      if (firstArgType === 'decimal') return root;
      // An integer just below the midpoint can have a floating root ending in .5.
      const lower = Math.floor(root);
      return value - lower * lower > lower ? lower + 1 : lower;
    }
    case 'power': {
      const base = first as number;
      const exponent = second as number;
      if (base === 0 && exponent < 0)
        throw new TypeError('power cannot raise zero to a negative exponent.');
      if (base < 0 && !Number.isInteger(exponent))
        throw new TypeError('power requires a whole exponent for a negative base.');
      return Math.pow(base, exponent);
    }
    case 'log':
      if ((first as number) <= 0) throw new TypeError('log requires a positive number.');
      return Math.log(first as number);
    case 'sin':
    case 'cos':
    case 'tan':
    case 'atan':
    case 'exp':
      return Math[name](first as number);
    case 'random': {
      const limit = first as number;
      if (limit < 1) throw new RangeError('The random limit must be positive.');
      if (!random) throw new TypeError('random requires a random number source.');
      const draw = random(limit);
      if (!Number.isSafeInteger(draw) || draw < 1 || draw > limit)
        throw new RangeError('random returned a value outside the requested range.');
      return draw;
    }
    case 'sample': {
      const limit = second as number;
      if (limit < 1) throw new RangeError('The sample limit must be positive.');
      const draw = new SeededRandom(first as number, 'studio.sample').next();
      return 1 + Math.floor(draw * limit);
    }
  }
}
