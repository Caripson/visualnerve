import type { StudioClock } from '../studio/clock';
import { studioScoreTicksPerSecond } from '../studio/score-tempo';

/** A calendar day. Only systemDate and explicit assignments supply seconds. */
export type StudioDate = Readonly<{
  year: number;
  month: number;
  day: number;
  seconds?: number;
}>;

const monthLengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function validDay(year: number, month: number, day: number) {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return false;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const last = month === 2 && leap ? 29 : monthLengths[month - 1];
  return Number.isInteger(day) && day >= 1 && day <= last;
}

function validSeconds(seconds: number) {
  return Number.isInteger(seconds) && seconds >= 0 && seconds < 86_400;
}

/** Check the exact JSON shape without invoking getters on trial or replay data. */
export function validStudioDate(input: unknown): input is StudioDate {
  if (
    !input ||
    typeof input !== 'object' ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(input))
  )
    return false;
  const hasSeconds = Object.hasOwn(input, 'seconds');
  if (Reflect.ownKeys(input).length !== (hasSeconds ? 4 : 3)) return false;
  const read = (key: keyof StudioDate) => {
    const field = Object.getOwnPropertyDescriptor(input, key);
    return field?.enumerable ? field.value : undefined;
  };
  return (
    validDay(read('year'), read('month'), read('day')) &&
    (!hasSeconds || validSeconds(read('seconds')))
  );
}

export function studioDate(first: string | number, month?: number, day?: number): StudioDate {
  if (month === undefined && day === undefined) {
    const digits = typeof first === 'string' ? first : Number.isInteger(first) ? String(first) : '';
    if (!/^[0-9]{8}$/.test(digits))
      throw new TypeError('date requires YYYYMMDD or three integers for year, month and day.');
    first = Number(digits.slice(0, 4));
    month = Number(digits.slice(4, 6));
    day = Number(digits.slice(6));
  }
  if (typeof first !== 'number' || month === undefined || day === undefined)
    throw new TypeError('Expected a year, month and day as integers.');
  if (!validDay(first, month, day))
    throw new TypeError('Choose a valid calendar date in years 1 through 9999.');
  return { year: first, month, day };
}

export function setDatePart(date: StudioDate, part: keyof StudioDate, value: number): StudioDate {
  if (part === 'seconds' && !validSeconds(value))
    throw new TypeError('Date seconds must be an integer from 0 to 86399.');
  const next = { ...date, [part]: value === 0 ? 0 : value };
  if (!validStudioDate(next))
    throw new TypeError('Choose a valid calendar date in years 1 through 9999.');
  return next;
}

export function dateOperationType(
  left: string,
  operator: string,
  right: string,
): 'date' | 'number' | undefined {
  if (left === 'date' && operator === '-' && right === 'date') return 'number';
  if (left === 'date' && (operator === '+' || operator === '-') && right === 'number')
    return 'date';
  if (left === 'number' && operator === '+' && right === 'date') return 'date';
}

const dayMs = 86_400_000;

// Use UTC for integral calendar arithmetic, independent of DST. setUTCFullYear
// keeps years 1–99 intact where Date.UTC would add 1900.
function dayNumber(date: StudioDate) {
  return new Date(0).setUTCFullYear(date.year, date.month - 1, date.day) / dayMs;
}

export function compareStudioDates(a: StudioDate, b: StudioDate): number {
  return dayNumber(a) - dayNumber(b);
}

export function dateOperation(
  left: unknown,
  operator: string,
  right: unknown,
): StudioDate | number {
  const a = validStudioDate(left);
  const b = validStudioDate(right);
  const resultType = dateOperationType(a ? 'date' : 'number', operator, b ? 'date' : 'number');
  if (resultType === 'number' && a && b) return compareStudioDates(left, right);
  const date = a ? left : b ? right : undefined;
  const days = a ? right : left;
  if (!resultType || !date || typeof days !== 'number' || !Number.isSafeInteger(days))
    throw new TypeError('Dates support whole-day offsets or subtraction of two dates.');
  const shifted = new Date((dayNumber(date) + (operator === '+' ? days : -days)) * dayMs);
  const result = studioDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
  return date.seconds === undefined ? result : { ...result, seconds: date.seconds };
}

/** Use the same captured instant as "the date", with a fixed Gregorian calendar
 * and 00–23 wall hours even in locales whose formatted date uses other conventions. */
export function studioSystemDateReader({
  epochMs,
  timeZone,
}: StudioClock): (tick: number) => StudioDate {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
    minute: 'numeric',
    second: 'numeric',
  });
  let last: { second: number; date: StudioDate } | undefined;
  return (tick) => {
    if (!Number.isSafeInteger(tick) || tick < 0)
      throw new RangeError('A date needs a nonnegative Studio tick.');
    const ms = epochMs + Math.floor(tick / (studioScoreTicksPerSecond / 1000));
    const second = Math.floor(ms / 1000);
    if (second === last?.second) return last.date;
    const parts = Object.fromEntries(
      formatter.formatToParts(ms).map(({ type, value }) => [type, value]),
    );
    const date = studioDate(
      parts.era === 'AD' ? Number(parts.year) : 0,
      Number(parts.month),
      Number(parts.day),
    );
    const seconds = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
    last = { second, date: Object.freeze(setDatePart(date, 'seconds', seconds)) };
    return last.date;
  };
}
