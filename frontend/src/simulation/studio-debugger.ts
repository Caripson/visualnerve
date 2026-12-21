import {
  studioBreakpointLimit,
  studioWatchLimit,
  studioWatchLength,
  type BehaviorDebugHook,
  type StudioBreakpoint,
  type StudioDebugAction,
  type StudioDebugPause,
} from '../behaviors/debug-types';
import { studioDebugEventFields } from '../behaviors/language';
import type { StudioDebugObserver } from '../studio/behavior-runtime';
import type { StudioReplayHistory } from './studio-replay';
import type { StudioReplayCheckpoint, StudioWorkerRun } from './studio-worker';

interface Interruption {
  evaluate: Parameters<BehaviorDebugHook>[2];
  at: StudioReplayCheckpoint;
  visit: number;
  depth: number;
  pause: StudioDebugPause;
  operation: (run: StudioWorkerRun) => unknown;
}

// Use a private sentinel so the interpreter never reports a breakpoint as a script failure.
const interrupted = Symbol('Studio statement breakpoint');

/** A run may be interrupted inside a nested expression, before the Score, simulation and
 * script all agree on a boundary. Never commit or publish that partial state. Recreate
 * the preceding scheduler checkpoint, then repeat the exact unfinished operation up
 * to the interrupted statement. Only the completed operation enters the journal. */
export class StudioScriptDebugger {
  private breakpoints = new Map<string, Set<number>>();
  private nextId = 0;
  private untilDepth?: number;
  private held?: Interruption;
  private restoring?: ReturnType<StudioReplayHistory['restore']>;

  get pause() {
    return this.held?.pause;
  }
  get enabled() {
    return this.breakpoints.size > 0 || this.untilDepth !== undefined || !!this.held;
  }

  configure(run: StudioWorkerRun, points: readonly StudioBreakpoint[]) {
    this.breakpoints.clear();
    for (const { sourceId, source, line } of points.slice(0, studioBreakpointLimit)) {
      if (!Number.isSafeInteger(line) || line < 1 || !run.matchesDebugSource(sourceId, source))
        continue;
      const lines = this.breakpoints.get(sourceId) ?? new Set<number>();
      lines.add(line);
      this.breakpoints.set(sourceId, lines);
    }
  }

  watch(pauseId: number, frameIndex: number, expressions: readonly string[]) {
    const held = this.held;
    if (
      !held ||
      this.restoring ||
      held.pause.pauseId !== pauseId ||
      !Number.isInteger(frameIndex) ||
      !held.pause.frames[frameIndex] ||
      expressions.length > studioWatchLimit ||
      expressions.some(
        (expression) => typeof expression !== 'string' || expression.length > studioWatchLength,
      )
    )
      return false;
    const values = expressions.map((expression) => held.evaluate(frameIndex, expression));
    held.pause = { ...held.pause, watches: { frameIndex, values } };
    return true;
  }

  reset() {
    this.restoring?.candidate.dispose();
    this.restoring = undefined;
    this.held = undefined;
    this.untilDepth = undefined;
  }

  run<T>(
    run: StudioWorkerRun,
    history: StudioReplayHistory,
    operation: (live: StudioWorkerRun) => T,
    previous?: Interruption,
  ): T | undefined {
    if (!history.available || (!previous && !this.enabled)) return operation(run);
    const at = run.replayCheckpoint();
    let visit = 0;
    let skip = previous?.visit ?? 0;
    const observer: StudioDebugObserver =
      ({ definitionId, instanceId }, event) =>
      (position, inspect, evaluate) => {
        const { line, depth } = position;
        const sourceId = position.sourceId ?? definitionId;
        visit++;
        if (skip) {
          if (--skip === 0 && previous) {
            const prior = previous.pause;
            const frame = prior.frames[0];
            if (
              definitionId !== prior.definitionId ||
              instanceId !== prior.instanceId ||
              event.kind !== prior.event ||
              event.tick !== prior.tick ||
              event.frame !== prior.frame ||
              event.arrivalOrdinal !== prior.arrivalOrdinal ||
              previous.depth !== depth ||
              (frame.sourceId ?? prior.definitionId) !== sourceId ||
              frame.line !== line ||
              frame.column !== position.column
            )
              throw new Error('The previous script stop could not be reproduced.');
            // The next watch evaluator can retain its hook. Break the chain of prior runtimes.
            previous = undefined;
          }
          return;
        }
        const hit = this.breakpoints.get(sourceId)?.has(line);
        if (!hit && (this.untilDepth === undefined || depth > this.untilDepth)) return;
        const pause: StudioDebugPause = {
          pauseId: ++this.nextId,
          reason: hit ? 'breakpoint' : 'step',
          definitionId,
          instanceId,
          event: event.kind,
          tick: event.tick,
          frame: event.frame,
          arrivalOrdinal: event.arrivalOrdinal,
          eventFields: studioDebugEventFields(event),
          frames: inspect(),
        };
        this.held = { at, visit, depth, pause, operation, evaluate };
        this.untilDepth = undefined;
        throw interrupted;
      };
    run.setDebugObserver(observer);
    try {
      const result = operation(run);
      if (skip) throw new Error('The script ended before its previous stop.');
      return result;
    } catch (error) {
      if (error !== interrupted) throw error;
      return undefined;
    } finally {
      run.setDebugObserver();
    }
  }

  /** Restoring can take several worker turns on long movies. Reset/dispose invalidates the cursor. */
  resume(
    run: StudioWorkerRun,
    history: StudioReplayHistory,
    pauseId: number,
    action: StudioDebugAction,
  ) {
    const held = this.held;
    if (!held || held.pause.pauseId !== pauseId || this.restoring) return;
    if (action === 'cancel') this.breakpoints.clear();
    this.untilDepth =
      action === 'into'
        ? Infinity
        : action === 'over'
          ? held.depth
          : action === 'out'
            ? Math.max(0, held.depth - 1)
            : undefined;
    const cursor = (this.restoring = history.restore(run, held.at));
    return (): StudioWorkerRun | undefined => {
      if (this.restoring !== cursor || !cursor.advance()) return;
      this.held = undefined;
      this.run(cursor.candidate, history, held.operation, held);
      this.restoring = undefined;
      return cursor.candidate;
    };
  }
}
