import { BEHAVIOR_LIMITS, studioTimeoutProperties } from './language-contract';
import type { StudioTimeoutActivity } from './language';
import { studioScoreTicksPerSecond } from '../studio/score-tempo';

export const inactivityTick = studioScoreTicksPerSecond / 60;
export const timeoutLimit = (BEHAVIOR_LIMITS.studioTimerPeriodMs * 60) / 1000;
export type TimeoutProperty = keyof typeof studioTimeoutProperties;

type TimeoutTypes = { number: number; boolean: boolean; text: string };
export type StudioTimeoutState = {
  [K in TimeoutProperty]: TimeoutTypes[(typeof studioTimeoutProperties)[K]];
};

export function defaultStudioTimeoutState(): StudioTimeoutState {
  return {
    timeoutLength: 10_800,
    timeoutLapsed: 0,
    timeoutKeyDown: true,
    timeoutMouse: true,
    timeoutPlay: false,
    timeoutScript: '',
    pauseState: false,
  };
}

export function timeoutActivity(state: StudioTimeoutState): StudioTimeoutActivity {
  if (state.timeoutKeyDown) return state.timeoutMouse ? 'both' : 'keyboard';
  return state.timeoutMouse ? 'pointer' : 'none';
}

export function timeoutFromMilliseconds(periodMs: number, activity: StudioTimeoutActivity) {
  return {
    timeoutLapsed: 0,
    timeoutLength: Math.ceil((periodMs * 60) / 1000),
    timeoutKeyDown: activity === 'keyboard' || activity === 'both',
    timeoutMouse: activity === 'pointer' || activity === 'both',
  };
}

export function isTimeoutValue(property: TimeoutProperty, value: unknown): boolean {
  if (property === 'timeoutScript')
    return (
      typeof value === 'string' &&
      (value === '' ||
        (value.length <= BEHAVIOR_LIMITS.messageLength && !!value.trim() && !/\p{Cc}/u.test(value)))
    );
  if (property === 'timeoutLength' || property === 'timeoutLapsed')
    return (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= (property === 'timeoutLength' ? 1 : 0) &&
      value <= timeoutLimit
    );
  return typeof value === 'boolean';
}

export function isStudioTimeoutState(value: unknown): value is StudioTimeoutState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(studioTimeoutProperties) as TimeoutProperty[];
  return (
    Object.keys(value).length === keys.length &&
    keys.every(
      (key) =>
        Object.hasOwn(value, key) && isTimeoutValue(key, (value as Record<string, unknown>)[key]),
    )
  );
}
