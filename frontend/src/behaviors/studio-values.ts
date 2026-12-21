import { SeededRandom } from '../simulation/random';
import { BEHAVIOR_LIMITS } from './language-contract';
import { readChunk, textOffset } from './text-chunks';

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
  isGeometryType,
  validGeometry,
  geometryOperationType,
  geometryOperation,
  sameGeometry,
  type GeometryType,
  type StudioPoint,
  type StudioRect,
} from './geometry-values';

const scalarTypes = ['number', 'text', 'boolean', 'decimal'] as const;
export type StudioScalar = (typeof scalarTypes)[number];
export type CollectionType = `list of ${StudioScalar}` | `map of ${StudioScalar}`;
export type StudioValueType = StudioScalar | CollectionType | GeometryType;
type ScalarValue = string | number | boolean;
type StudioList = readonly ScalarValue[];
type StudioMap = Readonly<Record<string, ScalarValue>>;
export type CollectionValue = StudioList | StudioMap;
export type StudioValue = ScalarValue | CollectionValue;

export const STUDIO_COLLECTION_LIMIT = 64;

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
  }
}

/** Snapshot values must round-trip through JSON, including maps with arbitrary text keys. */
export function validCollection(type: CollectionType, value: unknown): value is CollectionValue {
  if (!value || typeof value !== 'object') return false;
  const isList = Array.isArray(value);
  const entry = collections.find(({ list, map }) => (isList ? list : map) === type);
  if (!entry) return false;
  if (!isList && ![null, Object.prototype].includes(Object.getPrototypeOf(value))) return false;
  const keys = Reflect.ownKeys(value);
  if (isList && (keys.pop() !== 'length' || keys.length !== value.length)) return false;
  if (keys.length > STUDIO_COLLECTION_LIMIT) return false;
  let textLength = 0;
  for (const [index, key] of keys.entries()) {
    if (typeof key !== 'string' || (isList && key !== String(index))) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable) return false;
    const item = descriptor.value;
    if (!validScalar(entry.scalar, item)) return false;
    if (!isList) textLength += key.length;
    if (typeof item === 'string') textLength += item.length;
    if (textLength > BEHAVIOR_LIMITS.sourceLength) return false;
  }
  return true;
}

function signature(result: StudioValueType, ...args: StudioValueType[]) {
  return { result, args };
}

// Keep overloads shared by the compiler and interpreter. Empty collections have their declared type.
const originalSignatures = {
  count: [
    signature('number', 'text'),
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
    signature('text', 'point'),
    signature('text', 'rect'),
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
  'point',
  'rect',
  ...collections.flatMap(({ list, map }) => [list, map]),
];
const numericTypes = ['number', 'decimal'] as const;
const numericInputs = [...numericTypes, 'text'] as const;
const decimalMath = numericTypes.map((type) => signature('decimal', type));
const signatures = {
  ...originalSignatures,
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
  if (isGeometryType(type)) return validGeometry(type, value);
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
  // Charge for copied elements, independent of the JS engine's sort algorithm.
  if (
    name === 'append' ||
    name === 'sorted' ||
    name === 'put' ||
    name === 'keys' ||
    (name === 'string' && isCollectionType(firstArgType))
  ) {
    for (const _key of Object.keys(first)) step();
  }
  switch (name) {
    case 'stringP':
      return firstArgType === 'text';
    case 'listP':
      return isCollectionType(firstArgType) || isGeometryType(firstArgType);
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
      return typeof first === 'string' || Array.isArray(first)
        ? first.length
        : Object.keys(first).length;
    case 'append':
      return [...(first as StudioList), second as ScalarValue];
    case 'sorted':
      return [...(first as StudioList)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    case 'at': {
      const index = second as number;
      const list = first as StudioList;
      if (index < 1 || index > list.length) throw new RangeError('List position is out of range.');
      return list[index - 1];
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
      return studioValueText(first, firstArgType, readPrecision);
    case 'min':
      return Math.min(first as number, second as number);
    case 'max':
      return Math.max(first as number, second as number);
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
