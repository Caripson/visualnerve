import { studioScoreTicksPerSecond } from './score-tempo';

/** Private playback origin. The saved project and published Player contain no clock sample. */
export interface StudioClock {
  readonly epochMs: number;
  readonly locale: string;
  readonly timeZone: string;
}

export type StudioClockKind = 'date' | 'time';
export type StudioClockFormat = 'short' | 'long' | 'abbreviated';
export type StudioClockReader = (
  tick: number,
  kind: StudioClockKind,
  format: StudioClockFormat,
) => string;

export function captureStudioClock(): StudioClock {
  const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  return { epochMs: Date.now(), locale, timeZone };
}

const dateLimitMs = 8_640_000_000_000_000;
const maxRunMs = 315_360_000_000;
const ticksPerMs = studioScoreTicksPerSecond / 1000;

/** Validate diagnostic input before it can select a formatter or fall back to host defaults. */
export function isStudioClock(value: unknown, tick = 0): value is StudioClock {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Reflect.ownKeys(value).length !== 3 || Object.keys(value).length !== 3) return false;
  const epochMs = Object.getOwnPropertyDescriptor(value, 'epochMs')?.value;
  const locale = Object.getOwnPropertyDescriptor(value, 'locale')?.value;
  const timeZone = Object.getOwnPropertyDescriptor(value, 'timeZone')?.value;
  if (
    !Number.isSafeInteger(tick) ||
    tick < 0 ||
    !Number.isSafeInteger(epochMs) ||
    epochMs < -dateLimitMs ||
    epochMs > dateLimitMs - Math.max(maxRunMs, Math.floor(tick / ticksPerMs)) ||
    typeof locale !== 'string' ||
    locale.length > 128 ||
    typeof timeZone !== 'string' ||
    timeZone.length > 64 ||
    !/^[A-Za-z][A-Za-z0-9._+\/-]*$/.test(timeZone)
  )
    return false;
  try {
    if (!Intl.DateTimeFormat.supportedLocalesOf(locale).length) return false;
    new Intl.DateTimeFormat(locale, { timeZone });
    return true;
  } catch {
    return false;
  }
}

const styles: Record<StudioClockKind, Record<StudioClockFormat, Intl.DateTimeFormatOptions>> = {
  date: {
    short: { dateStyle: 'short' },
    long: { dateStyle: 'full' },
    abbreviated: { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
  },
  time: {
    short: { timeStyle: 'short' },
    long: { timeStyle: 'medium' },
    abbreviated: { timeStyle: 'short' },
  },
};

/** Only the Studio tick advances the captured instant, even across a pause or replay. */
export function studioClockReader({ epochMs, locale, timeZone }: StudioClock): StudioClockReader {
  const formats = new Map<Intl.DateTimeFormatOptions, Intl.DateTimeFormat>();
  return (tick, kind, format) => {
    const style = styles[kind][format];
    let formatter = formats.get(style);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(locale, { ...style, timeZone });
      formats.set(style, formatter);
    }
    return formatter.format(epochMs + Math.floor(tick / ticksPerMs));
  };
}
