import type {
  BehaviorAction,
  BehaviorLocation,
  StudioTimerAction,
  StudioTimeoutActivity,
} from '../behaviors/language';
import { BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import {
  defaultStudioTimeoutState,
  inactivityTick,
  timeoutActivity,
  timeoutFromMilliseconds,
  timeoutLimit,
  type StudioTimeoutState,
} from '../behaviors/timeout-state';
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
    isNamedTimerAction(effect) ||
    effect.kind === 'setTimeout' ||
    effect.kind === 'cancelTimeout' ||
    effect.kind === 'setTimeoutProperty'
  );
}

function compare(left: Schedule, right: Schedule) {
  return left.timer.dueTick - right.timer.dueTick || left.sequence - right.sequence;
}

/** Run-local deadlines measured only in Studio ticks. Timers never schedule host callbacks. */
export class StudioTimers {
  private readonly named = new Map<string, Schedule<StudioTimerSnapshot>>();
  private inactivity?: Schedule<StudioInactivitySnapshot>;
  // The legacy millisecond syntax and the 60 Hz properties operate on one deadline.
  // Keep the worker interval exact (one Lingo tick is 50 worker ticks).
  private settings?: StudioTimeoutState;
  private interval = 0;
  private started = 0;
  private suspendedAt?: number;
  private sequence = 0;
  private firings = 0;
  private earliest?: Schedule;

  enableMovieTimeout(source: TimerSource) {
    if (this.settings) return;
    this.settings = defaultStudioTimeoutState();
    this.interval = this.settings.timeoutLength * inactivityTick;
    this.arm(0, source);
  }

  private arm(tick: number, source: TimerSource) {
    const settings = this.settings!;
    this.started = tick - settings.timeoutLapsed * inactivityTick;
    this.suspendedAt = settings.pauseState && !settings.timeoutPlay ? tick : undefined;
    this.inactivity = {
      sequence: ++this.sequence,
      source,
      timer: {
        activity: timeoutActivity(settings),
        periodMs: Math.ceil(this.interval / ticksPerMs),
        dueTick: Math.max(tick + 1, this.started + this.interval),
        iteration: 1,
      },
    };
    this.earliest = undefined;
  }

  movieTimeout(tick: number): StudioTimeoutState | undefined {
    if (!this.settings) return;
    const elapsed = this.inactivity ? (this.suspendedAt ?? tick) - this.started : 0;
    return {
      ...this.settings,
      timeoutLapsed: Math.min(timeoutLimit, Math.max(0, Math.floor(elapsed / inactivityTick))),
    };
  }

  get timeoutHandler() {
    return this.settings?.timeoutScript || undefined;
  }

  /** A direct Score resume also releases the hold requested by script pause. */
  resumeScore(tick: number) {
    if (!this.settings?.pauseState) return;
    this.settings.pauseState = false;
    if (this.inactivity && this.suspendedAt !== undefined) {
      const elapsed = tick - this.suspendedAt;
      this.started += elapsed;
      this.inactivity.timer.dueTick = Math.max(tick + 1, this.inactivity.timer.dueTick + elapsed);
      this.earliest = undefined;
    }
    this.suspendedAt = undefined;
  }

  private editTimeout(
    effect: Extract<StudioTimerAction, { kind: 'setTimeoutProperty' }>,
    tick: number,
    source: TimerSource,
  ) {
    const { property, value } = effect;
    const settings = { ...(this.settings ?? defaultStudioTimeoutState()), [property]: value };
    this.settings = settings;
    if (property === 'timeoutLength' || !this.interval)
      this.interval = settings.timeoutLength * inactivityTick;
    if (!this.inactivity) {
      // Neither continuing a paused Score nor editing a filter undoes cancel timeout.
      if (property === 'timeoutLength' || property === 'timeoutLapsed') this.arm(tick, source);
      return;
    }
    const timer = this.inactivity.timer;
    const suspend = settings.pauseState && !settings.timeoutPlay;
    const changingPause = suspend !== (this.suspendedAt !== undefined);
    // Filters and handler changes leave both ends of a frozen interval intact.
    if (property === 'timeoutLength' || property === 'timeoutLapsed' || changingPause) {
      if (this.suspendedAt !== undefined) this.started += tick - this.suspendedAt;
      this.suspendedAt = suspend ? tick : undefined;
      if (property === 'timeoutLapsed')
        this.started = tick - settings.timeoutLapsed * inactivityTick;
      // A write that exhausts the interval fires at the next boundary, never recursively.
      timer.dueTick = Math.max(tick + 1, this.started + this.interval);
      timer.periodMs = Math.ceil(this.interval / ticksPerMs);
    }
    timer.activity = timeoutActivity(settings);
    this.inactivity.source = source;
  }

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
      case 'setTimeoutProperty':
        this.editTimeout(effect, tick, source);
        return `${effect.property} · ${effect.value}`;
      case 'setTimeout': {
        const { activity, periodMs } = effect;
        this.settings = {
          ...(this.settings ?? defaultStudioTimeoutState()),
          ...timeoutFromMilliseconds(periodMs, activity),
        };
        this.interval = periodMs * ticksPerMs;
        this.started = tick;
        this.suspendedAt =
          this.settings.pauseState && !this.settings.timeoutPlay ? tick : undefined;
        const dueTick = tick + this.interval;
        this.inactivity = {
          sequence: ++this.sequence,
          source,
          timer: { activity, periodMs, dueTick, iteration: 1 },
        };
        return `Inactivity timeout set to ${periodMs} ms (${activity}), due at tick ${dueTick}.`;
      }
      case 'cancelTimeout':
        if (this.settings) this.settings.timeoutLapsed = 0;
        this.suspendedAt = undefined;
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
    this.started = tick;
    if (this.suspendedAt !== undefined) this.suspendedAt = tick;
    timer.dueTick = tick + this.interval;
    this.earliest = undefined;
  }

  defer(elapsedTicks: number) {
    for (const { timer } of this.named.values()) timer.dueTick += elapsedTicks;
    if (this.inactivity) {
      this.inactivity.timer.dueTick += elapsedTicks;
      this.started += elapsedTicks;
      if (this.suspendedAt !== undefined) this.suspendedAt += elapsedTicks;
    }
  }

  stop() {
    for (const [name, { timer }] of this.named) if (!timer.persistent) this.named.delete(name);
    this.inactivity = undefined;
    this.settings = undefined;
    this.suspendedAt = undefined;
    this.earliest = undefined;
  }

  nextTick() {
    if (!this.named.size && !this.inactivity) return;
    if (!this.earliest) {
      this.earliest = this.suspendedAt === undefined ? this.inactivity : undefined;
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
    else {
      if ('activity' in timer) this.started = timer.dueTick;
      current.timer = {
        ...timer,
        iteration: timer.iteration + 1,
        dueTick:
          timer.dueTick + ('activity' in timer ? this.interval : timer.periodMs * ticksPerMs),
      };
    }
    return { source, timer, exhausted: false };
  }

  snapshot(tick: number) {
    const timeoutState = this.movieTimeout(tick);
    const frozenTicks = this.suspendedAt === undefined ? 0 : tick - this.suspendedAt;
    return {
      ...(timeoutState && { timeoutState }),
      ...(this.named.size > 0 && {
        timers: [...this.named.values()].sort(compare).map(({ timer }) => ({ ...timer })),
      }),
      ...(this.inactivity && {
        inactivity: {
          ...this.inactivity.timer,
          dueTick: this.inactivity.timer.dueTick + frozenTicks,
        },
      }),
    };
  }

  replayProjection() {
    if (!this.sequence) return;
    return structuredClone({
      sequence: this.sequence,
      firings: this.firings,
      named: [...this.named.values()],
      inactivity: this.inactivity,
      ...(this.settings && {
        settings: this.settings,
        interval: this.interval,
        started: this.started,
        suspendedAt: this.suspendedAt,
      }),
    });
  }
}
