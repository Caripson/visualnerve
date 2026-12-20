import type {
  BehaviorAction,
  BehaviorLocation,
  StudioTimerAction,
  StudioTimeoutActivity,
} from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import {
  changedTimer,
  isNamedTimerAction,
  ticksPerMs,
  type StudioTimerSnapshot,
} from '../behaviors/timer-objects';
export type { StudioTimerSnapshot } from '../behaviors/timer-objects';

interface Deadline {
  periodMs: number;
  dueTick: number;
  /** One-based ordinal of the next callback. */
  iteration: number;
}

export interface StudioInactivitySnapshot extends Deadline {
  activity: StudioTimeoutActivity;
}

interface TimerSource extends BehaviorLocation {
  instanceId: string;
  definitionId: string;
  name: string;
}

type Schedule<T = StudioTimerSnapshot | StudioInactivitySnapshot> = {
  sequence: number;
  source: TimerSource;
  timer: T;
};

export function isStudioTimerAction(effect: BehaviorAction): effect is StudioTimerAction {
  return (
    isNamedTimerAction(effect) || effect.kind === 'setTimeout' || effect.kind === 'cancelTimeout'
  );
}

function compare(left: Schedule, right: Schedule) {
  return left.timer.dueTick - right.timer.dueTick || left.sequence - right.sequence;
}

/** Run-local deadlines measured only in Studio ticks. Timers never schedule host callbacks. */
export class StudioTimers {
  private readonly named = new Map<string, Schedule<StudioTimerSnapshot>>();
  private inactivity?: Schedule<StudioInactivitySnapshot>;
  private sequence = 0;
  private firings = 0;
  private earliest?: Schedule;

  apply(effect: StudioTimerAction, tick: number, source: TimerSource, senderSpriteId: string) {
    this.earliest = undefined;
    switch (effect.kind) {
      case 'startTimer':
      case 'setTimerPeriod':
      case 'setTimerHandler': {
        const { name } = effect;
        const previous = this.named.get(name);
        const timer = changedTimer(
          effect,
          previous?.timer,
          this.named.size,
          tick,
          source.instanceId,
          senderSpriteId,
        );
        if (effect.kind === 'startTimer') {
          // A replacement is a new registration, also for the one-based list in scripts.
          if (previous) this.named.delete(name);
          this.named.set(name, { sequence: ++this.sequence, source, timer });
          return `Timer “${name}” ${previous ? 'replaced' : 'started'}, due at tick ${timer.dueTick}.`;
        }
        previous!.timer = timer;
        return effect.kind === 'setTimerHandler'
          ? `Timer “${name}” now calls “${timer.handler}”.`
          : `Timer “${name}” period changed to ${timer.periodMs} ms, due at tick ${timer.dueTick}.`;
      }
      case 'cancelTimer':
        return this.named.delete(effect.name)
          ? `Timer “${effect.name}” cancelled.`
          : `Timer “${effect.name}” was not active.`;
      case 'setTimeout': {
        const { activity, periodMs } = effect;
        const dueTick = tick + periodMs * ticksPerMs;
        this.inactivity = {
          sequence: ++this.sequence,
          source,
          timer: { activity, periodMs, dueTick, iteration: 1 },
        };
        return `Inactivity timeout set to ${periodMs} ms (${activity}), due at tick ${dueTick}.`;
      }
      case 'cancelTimeout':
        this.inactivity = undefined;
        return 'Inactivity timeout cancelled.';
    }
  }

  registered(): StudioTimerSnapshot[] {
    return Array.from(this.named.values(), ({ timer }) => ({ ...timer }));
  }

  some(predicate: (timer: Readonly<StudioTimerSnapshot>) => boolean) {
    for (const { timer } of this.named.values()) if (predicate(timer)) return true;
    return false;
  }

  instances() {
    const targets: { instance: string; senderBindingId: string }[] = [];
    const seen = new Set<string>();
    for (const {
      timer: { instance, senderBindingId },
    } of this.named.values()) {
      if (!instance) continue;
      const key = senderBindingId + ':' + instance;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ instance, senderBindingId });
    }
    return targets;
  }

  acceptsActivity(input: 'keyboard' | 'pointer') {
    const activity = this.inactivity?.timer.activity;
    return activity === 'both' || activity === input;
  }

  activity(input: 'keyboard' | 'pointer', tick: number) {
    const timer = this.inactivity?.timer;
    if (!timer || !this.acceptsActivity(input)) return;
    timer.dueTick = tick + timer.periodMs * ticksPerMs;
    this.earliest = undefined;
  }

  defer(elapsedTicks: number) {
    for (const { timer } of this.named.values()) timer.dueTick += elapsedTicks;
    if (this.inactivity) this.inactivity.timer.dueTick += elapsedTicks;
  }

  stop() {
    for (const [name, { timer }] of this.named) if (!timer.persistent) this.named.delete(name);
    this.inactivity = undefined;
    this.earliest = undefined;
  }

  nextTick() {
    if (!this.named.size && !this.inactivity) return;
    if (!this.earliest) {
      this.earliest = this.inactivity;
      for (const item of this.named.values())
        if (!this.earliest || compare(item, this.earliest) < 0) this.earliest = item;
    }
    return this.earliest?.timer.dueTick;
  }

  /** Consume just one deadline so its handler can edit or cancel later callbacks at this tick. */
  takeDue(tick: number) {
    if ((this.nextTick() ?? Infinity) > tick) return;
    const current = this.earliest!;
    const { source, timer } = current;
    if (this.firings >= BEHAVIOR_LIMITS.studioTimerFirings)
      return { source, timer, exhausted: true };
    this.firings++;
    this.earliest = undefined;
    if ('name' in timer && !timer.repeating) this.named.delete(timer.name);
    else
      current.timer = {
        ...timer,
        iteration: timer.iteration + 1,
        dueTick: timer.dueTick + timer.periodMs * ticksPerMs,
      };
    return { source, timer, exhausted: false };
  }

  snapshot() {
    return {
      ...(this.named.size > 0 && {
        timers: [...this.named.values()].sort(compare).map(({ timer }) => ({ ...timer })),
      }),
      ...(this.inactivity && { inactivity: { ...this.inactivity.timer } }),
    };
  }

  replayProjection() {
    if (!this.sequence) return;
    return structuredClone({
      sequence: this.sequence,
      firings: this.firings,
      named: [...this.named.values()],
      inactivity: this.inactivity,
    });
  }
}
