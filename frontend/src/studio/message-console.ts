import {
  runStudioMessageCommand,
  type BehaviorDiagnostic,
  type BehaviorOutput,
  type BehaviorRunOptions,
  type StudioMessageVariable,
} from '../behaviors/language';
import { BEHAVIOR_LIMITS, STUDIO_CONTINUATION_LOCAL_BYTES } from '../behaviors/language-contract';
import type { StudioSimulationView } from '../simulation/service';
import { captureStudioClock, studioClockReader } from './clock';
import { studioSystemDateReader } from '../behaviors/date-values';
import { activeScoreEffects } from './score-effects';
import { indexStudioTempoPoints, studioScoreTicksPerSecond, studioTempoFpsAt } from './score-tempo';

export const MESSAGE_COMMAND_LIMIT = 4096;

export type MessageConsoleResult =
  | {
      ok: true;
      output: readonly BehaviorOutput[];
      outputTruncated?: true;
      effects: readonly string[];
      variables: readonly string[];
    }
  | { ok: false; error: BehaviorDiagnostic };

type Preferences = Pick<
  BehaviorRunOptions,
  'randomSeed' | 'floatPrecision' | 'traceSettings' | 'itemDelimiter' | 'editShortCutsEnabled'
>;

function limit(message: string): MessageConsoleResult {
  return { ok: false, error: { code: 'limit', line: 1, column: 1, message } };
}

/** A local scratch session owned by a single open document. A command samples
 * the live projection once. It has no worker client or way to apply effects. */
export function createMessageConsole() {
  let variables: StudioMessageVariable[] = [];
  let preferences: Preferences = {};
  let timer: { runId?: string; reset?: number; tick: number } | undefined;
  let opened = performance.now();

  function reset() {
    variables = [];
    preferences = {};
    timer = undefined;
    opened = performance.now();
  }

  function execute(command: string, run?: StudioSimulationView): MessageConsoleResult {
    if (command.length > MESSAGE_COMMAND_LIMIT)
      return limit(`Use at most ${MESSAGE_COMMAND_LIMIT} characters per command.`);

    const state = run?.state;
    const score = state?.score;
    const snapshot = state?.behaviors;
    const position = score?.position ?? { sceneId: 'console', frame: 0 };
    const tick =
      state?.tick ?? Math.floor(((performance.now() - opened) * studioScoreTicksPerSecond) / 1000);
    const clock = run?.openingClock ?? captureStudioClock();
    const readClock = studioClockReader(clock);
    let readDate: ReturnType<typeof studioSystemDateReader> | undefined;
    const authoredFrameTempo = studioTempoFpsAt(
      run?.project
        ? indexStudioTempoPoints(activeScoreEffects(run.project).tempoPoints).get(position.sceneId)
        : undefined,
      position.frame,
    );
    // A movie global temporarily hides a console variable with the same name.
    // Always use the captured types. Runtime numbers alone cannot distinguish
    // an integer from a whole-valued float.
    const declarations = snapshot?.globals ? run?.globalDeclarations : undefined;
    const hidden = new Set(declarations?.map((d) => d.name));
    const visible = variables.filter(({ name }) => !hidden.has(name));
    const start =
      timer && timer.runId === run?.id && timer.reset === run?.resetRevision
        ? timer.tick
        : snapshot?.timerStartTick;
    const fields = snapshot?.fields;
    const result = runStudioMessageCommand(
      command,
      visible,
      {
        globals: snapshot?.globals,
        globalDeclarations: declarations,
        systemDate: (at) =>
          (readDate ??= studioSystemDateReader(clock))(run?.openingClock ? at : 0),
        clock: (at, kind, format) => readClock(run?.openingClock ? at : 0, kind, format),
        timerStartTick: start,
        frameTempo: score?.scriptTempoFps ?? authoredFrameTempo,
        authoredFrameTempo,
        fields: fields && { focus: fields.focus, values: fields.values },
        timers: snapshot?.timers,
        timeoutState: snapshot?.timeoutState,
        keyboard: snapshot?.keyboard,
        inputState: snapshot?.inputState,
        editShortCutsEnabled: snapshot?.editShortCutsEnabled,
        itemDelimiter: snapshot?.itemDelimiter,
        randomSeed: snapshot?.randomSeed ?? (run?.options?.seed ?? 1) >>> 0,
        floatPrecision: snapshot?.floatPrecision,
        traceSettings: snapshot?.traceSettings,
        ...preferences,
      },
      { kind: 'movieStarted', ...position, tick, arrivalOrdinal: score?.arrivalOrdinal ?? 0 },
    );
    if (!result.ok) return result;
    if (result.continuation) {
      return {
        ok: false,
        error: {
          code: 'context',
          line: result.actions.at(-1)?.line ?? 1,
          column: result.actions.at(-1)?.column ?? 1,
          message: 'Use a movie script to wait for playback.',
        },
      };
    }
    const next = result.clearedGlobals
      ? [...result.variables]
      : [...variables.filter(({ name }) => hidden.has(name)), ...result.variables];
    if (
      next.length > BEHAVIOR_LIMITS.globals ||
      new TextEncoder().encode(JSON.stringify(next)).length > STUDIO_CONTINUATION_LOCAL_BYTES
    )
      return limit(
        'Use up to 16 console variables and 64 KiB in total, including variables hidden by movie globals.',
      );

    variables = next;
    if (result.nextFloatPrecision !== undefined)
      preferences.floatPrecision = result.nextFloatPrecision;
    if (result.nextRandomSeed !== undefined) preferences.randomSeed = result.nextRandomSeed;
    if (result.nextTraceSettings) preferences.traceSettings = result.nextTraceSettings;
    const effects: string[] = [];
    for (const action of result.actions) {
      switch (action.kind) {
        case 'setEditShortCutsEnabled':
          preferences.editShortCutsEnabled = action.enabled;
          break;
        case 'setItemDelimiter':
          preferences.itemDelimiter = action.delimiter;
          break;
        case 'resetElapsedTimer':
          timer = { runId: run?.id, reset: run?.resetRevision, tick };
          break;
        case 'setFloatPrecision':
        case 'setRandomSeed':
          break;
        default:
          effects.push(`${action.kind} · Line ${action.line}:${action.column}`);
      }
    }
    return {
      ok: true,
      variables: result.variables.map(({ name }) => name),
      output: result.output ?? [],
      effects,
      ...(result.outputTruncated && { outputTruncated: true }),
    };
  }

  return { execute, reset };
}
