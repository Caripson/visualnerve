import { studioScoreTicksPerSecond } from '../studio/score-tempo';
import type { BehaviorAction, StudioTimerAction } from './language';
import { BEHAVIOR_LIMITS, type studioTimerReaders } from './language-contract';

export const ticksPerMs = studioScoreTicksPerSecond / 1000;

export interface StudioTimerSnapshot {
  name: string;
  periodMs: number;
  dueTick: number;
  /** One-based ordinal of the next callback. */
  iteration: number;
  repeating: boolean;
  persistent: boolean;
  spriteId?: string;
  instance?: string;
  handler?: string;
  senderBindingId: string;
  senderSpriteId: string;
}

type NamedChange = Extract<StudioTimerAction, { name: string }>;

export function isNamedTimerAction(effect: BehaviorAction): effect is NamedChange {
  return (
    effect.kind === 'startTimer' ||
    effect.kind === 'cancelTimer' ||
    effect.kind === 'setTimerPeriod' ||
    effect.kind === 'setTimerHandler'
  );
}

/** The live scheduler and the isolated view within a handler must agree, even
 * when updates and reads are interleaved before any effect is committed. */
export function changedTimer(
  effect: Exclude<NamedChange, { kind: 'cancelTimer' }>,
  previous: StudioTimerSnapshot | undefined,
  size: number,
  tick: number,
  senderBindingId: string,
  senderSpriteId: string,
): StudioTimerSnapshot {
  if (effect.kind === 'startTimer') {
    if (!previous && size >= BEHAVIOR_LIMITS.studioTimers)
      throw new Error(`Studio allows up to ${BEHAVIOR_LIMITS.studioTimers} active named timers.`);
    const { name, periodMs, repeating, persistent, spriteId, instance, handler } = effect;
    return {
      name,
      periodMs,
      repeating,
      persistent,
      ...(spriteId !== undefined && { spriteId }),
      ...(instance !== undefined && { instance }),
      ...(handler !== undefined && { handler }),
      senderBindingId,
      senderSpriteId,
      dueTick: tick + periodMs * ticksPerMs,
      iteration: 1,
    };
  }
  if (!previous) throw new Error(`Timer “${effect.name}” is not active.`);
  if (effect.kind === 'setTimerHandler') return { ...previous, handler: effect.handler };
  return { ...previous, periodMs: effect.periodMs, dueTick: tick + effect.periodMs * ticksPerMs };
}

export function timerRemainingMs(dueTick: number, tick: number) {
  return Math.max(0, Math.ceil((dueTick - tick) / ticksPerMs));
}

export function readTimer(
  timers: ReadonlyMap<string, StudioTimerSnapshot>,
  reader: keyof typeof studioTimerReaders,
  key: string | number,
  tick: number,
) {
  if (reader === 'timerCount') return timers.size;
  if (reader === 'timerName') {
    const name = Array.from(timers.keys())[Number(key) - 1];
    if (name === undefined) throw new Error(`No active timer at position ${key}.`);
    return name;
  }
  const timer = timers.get(String(key));
  if (reader === 'timerActive') return timer !== undefined;
  if (!timer) throw new Error(`Timer “${key}” is not active.`);
  switch (reader) {
    case 'timerPeriodMs':
      return timer.periodMs;
    case 'timerDueTick':
      return timer.dueTick;
    case 'timerIteration':
      return timer.iteration;
    case 'timerRemainingMs':
      return timerRemainingMs(timer.dueTick, tick);
    case 'timerTarget':
      return timer.instance ?? timer.spriteId ?? '';
    case 'timerTargetKind':
      return timer.instance ? 'instance' : timer.spriteId ? 'sprite' : 'movie';
    case 'timerBindingId':
      return timer.senderBindingId;
    case 'timerHandler':
      return timer.handler ?? (timer.spriteId ? 'spriteTimer' : 'timer');
    case 'timerPersistent':
      return timer.persistent;
    case 'timerRepeating':
      return timer.repeating;
  }
}
