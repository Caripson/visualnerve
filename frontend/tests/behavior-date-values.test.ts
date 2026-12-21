import { expect, it } from 'vitest';
import {
  compareStudioDates,
  dateOperation,
  dateOperationType,
  setDatePart,
  studioDate,
  studioSystemDateReader,
  validStudioDate,
} from '../src/behaviors/date-values';
import { studioScoreTicksPerSecond } from '../src/studio/score-tempo';

it('matches the Director MX date constructors and signed birthday difference', () => {
  const vacation = { year: 1998, month: 6, day: 18 };
  expect(studioDate(19980618)).toStrictEqual(vacation);
  expect(studioDate('19980618')).toStrictEqual(vacation);
  expect(studioDate(1998, 6, 18)).toStrictEqual(vacation);
  const a = studioDate(19650712);
  const b = studioDate(19450529);
  expect(dateOperation(b, '-', a)).toBe(-7349);
  expect(dateOperation(a, '-', b)).toBe(7349);
  expect(dateOperation(b, '+', 7349)).toEqual(a);
  expect(dateOperation(a, '+', -7349)).toEqual(b);
  expect(dateOperation(7349, '+', b)).toEqual(a);
});

it('checks real Gregorian days without parsing local formats or rolling over invalid dates', () => {
  for (const bad of [
    '1998-06-18',
    '6/18/1998',
    ' 19980618',
    '19980618\n',
    '00000101',
    '2024023x',
    2024029,
    100000101,
    20240229.5,
    20240001,
    20241301,
    20240431,
    20240400,
    19000229,
    NaN,
    Infinity,
  ])
    expect(() => studioDate(bad)).toThrow(TypeError);
  expect(() => studioDate('1998', 6, 18)).toThrow(TypeError);
  expect(() => studioDate(1998, 6)).toThrow(TypeError);
  expect(() => studioDate(2000, 2, 1.5)).toThrow(TypeError);
  expect(dateOperation(studioDate(19000228), '+', 1)).toEqual(studioDate(19000301));
  expect(dateOperation(studioDate(20000301), '-', 1)).toEqual(studioDate(20000229));
  expect(dateOperation(studioDate(15821004), '+', 1)).toEqual(studioDate(15821005));
});

it('keeps early years literal and enforces the calendar limits during arithmetic', () => {
  const first = studioDate('00010101');
  const last = studioDate(99991231);
  expect(first).toEqual({ year: 1, month: 1, day: 1 });
  expect(dateOperation(studioDate(99, 12, 31), '+', 1)).toEqual(studioDate(100, 1, 1));
  expect(dateOperation(last, '-', first)).toBe(3652058);
  expect(dateOperation(last, '-', 3652058)).toEqual(first);
  expect(() => dateOperation(first, '-', 1)).toThrow(TypeError);
  expect(() => dateOperation(last, '+', 1)).toThrow(TypeError);
  expect(() => dateOperation(first, '+', Number.MAX_SAFE_INTEGER)).toThrow(TypeError);
});

it('admits only addition or subtraction of whole days and date differences', () => {
  expect(dateOperationType('date', '+', 'number')).toBe('date');
  expect(dateOperationType('date', '-', 'number')).toBe('date');
  expect(dateOperationType('number', '+', 'date')).toBe('date');
  expect(dateOperationType('date', '-', 'date')).toBe('number');
  expect(dateOperationType('number', '-', 'date')).toBeUndefined();
  expect(dateOperationType('date', '+', 'decimal')).toBeUndefined();
  const date = studioDate(19980618);
  expect(() => dateOperation(1, '-', date)).toThrow(TypeError);
  expect(() => dateOperation(date, '*', 1)).toThrow(TypeError);
  expect(() => dateOperation(date, '+', date)).toThrow(TypeError);
  expect(() => dateOperation(date, '+', 0.5)).toThrow(TypeError);
  expect(() => dateOperation(date, '-', '1')).toThrow(TypeError);
  expect(() => dateOperation(19980618, '-', 1)).toThrow(TypeError);
});

it('edits a copy and preserves wall seconds across whole-day arithmetic', () => {
  const leap = Object.freeze(studioDate(20240229));
  const night = setDatePart(leap, 'seconds', 86399);
  const midnight = setDatePart(night, 'seconds', 0);
  expect(leap).not.toHaveProperty('seconds');
  expect(night.seconds).toBe(86399);
  expect(midnight.seconds).toBe(0);
  expect(dateOperation(night, '-', leap)).toBe(0);
  expect(compareStudioDates(night, midnight)).toBe(0);
  expect(compareStudioDates(night, studioDate(20240301))).toBeLessThan(0);
  expect(dateOperation(night, '+', 1)).toStrictEqual({ ...studioDate(20240301), seconds: 86399 });
  expect(setDatePart(night, 'month', 3)).toEqual({ ...studioDate(20240329), seconds: 86399 });
  expect(setDatePart(leap, 'year', 2028)).toEqual(studioDate(20280229));
  expect(setDatePart(leap, 'day', 28)).toEqual(studioDate(20240228));
  expect(() => setDatePart(leap, 'year', 2023)).toThrow(TypeError);
  expect(() => setDatePart(leap, 'day', 30)).toThrow(TypeError);
  for (const n of [-1, 86400, 3.5, NaN])
    expect(() => setDatePart(leap, 'seconds', n)).toThrow(TypeError);
});

it('accepts only exact data records and leaves property getters untouched', () => {
  const date = studioDate(20000229);
  expect(validStudioDate(Object.assign(Object.create(null), date))).toBe(true);
  expect(validStudioDate(Object.freeze(date))).toBe(true);
  expect(validStudioDate(JSON.parse(JSON.stringify({ ...date, seconds: 0 })))).toBe(true);
  const get = () => {
    throw new Error('must not evaluate getters');
  };
  for (const bad of [
    null,
    undefined,
    [],
    {},
    Object.create(date),
    new Date(0),
    { ...date, year: 2100 },
    { ...date, day: '29' },
    { ...date, month: 2.5 },
    { ...date, seconds: undefined },
    { ...date, seconds: 86400 },
    { ...date, [Symbol()]: 0 },
    { ...date, other: 0 },
    Object.defineProperty({ ...date }, 'year', { enumerable: false }),
    Object.defineProperty({ ...date }, 'month', { enumerable: true, get }),
    Object.defineProperty({ ...date }, 'seconds', { enumerable: true, get }),
  ])
    expect(validStudioDate(bad)).toBe(false);
});

it('reads Gregorian local seconds from the captured zone and crosses midnight at the exact tick', () => {
  const clock = {
    epochMs: Date.UTC(2024, 1, 28, 18, 14, 59, 999),
    timeZone: 'Asia/Kathmandu',
    locale: 'ar-SA',
  };
  const read = studioSystemDateReader(clock);
  clock.timeZone = 'UTC';
  const ms = studioScoreTicksPerSecond / 1000;
  expect(read(ms - 1)).toEqual({ ...studioDate(20240228), seconds: 86399 });
  expect(read(ms)).toEqual({ ...studioDate(20240229), seconds: 0 });
  expect(read(ms + studioScoreTicksPerSecond)).toEqual({ ...studioDate(20240229), seconds: 1 });
  expect(read(0)).toEqual({ ...studioDate(20240228), seconds: 86399 });
  expect(() => read(-1)).toThrow(RangeError);
});

it('skips or repeats the wall hour in Stockholm without skewing date subtraction', () => {
  for (const [month, day, before, after] of [
    [3, 29, 7199, 10800],
    [10, 25, 10799, 7200],
  ]) {
    const read = studioSystemDateReader({
      epochMs: Date.UTC(2026, month - 1, day, 0, 59, 59),
      timeZone: 'Europe/Stockholm',
      locale: 'sv-SE',
    });
    const first = read(0);
    const next = read(studioScoreTicksPerSecond);
    expect(first.seconds).toBe(before);
    expect(next.seconds).toBe(after);
    expect(dateOperation(next, '-', first)).toBe(0);
    expect(read(0)).toEqual(first);
  }
});

it('rejects system dates outside the supported years even when the era changes', () => {
  const read = (iso: string) =>
    studioSystemDateReader({
      epochMs: Date.parse(iso + 'T00:00:00Z'),
      timeZone: 'UTC',
      locale: 'en-US',
    })(0);
  expect(read('0001-01-01')).toEqual({ ...studioDate('00010101'), seconds: 0 });
  expect(() => read('0000-12-31')).toThrow(TypeError);
  expect(() => read('+010000-01-01')).toThrow(TypeError);
});
