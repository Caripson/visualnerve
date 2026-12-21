import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  initialStudioInputState,
  runBehavior,
} from '../src/behaviors/language';
import type { StudioClockReader } from '../src/studio/clock';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 17,
  tick: 3000,
  arrivalOrdinal: 1,
} as const;

function compile(body: string, declarations = '') {
  const built = compileStudioBehavior(`${declarations}on frameEntered\n  ${body}\nend`, 4, 'frame');
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

function output(...values: (string | number)[]) {
  return values.map((value) => ({ text: String(value) }));
}

it('floors sixtieths and milliseconds independently of raw event ticks and the Score frame', () => {
  const code = compile(`put the frame
  put event.tick
  put the ticks
  put the timer
  put the milliseconds`);
  for (const [tick, sixtieths, ms] of [
    [0, 0, 0],
    [2, 0, 0],
    [3, 0, 1],
    [49, 0, 16],
    [50, 1, 16],
    [2999, 59, 999],
    [3000, 60, 1000],
  ])
    expect(runBehavior(code, {}, { ...frame, tick })).toMatchObject({
      ok: true,
      output: output(17, tick, sixtieths, sixtieths, ms),
    });
});

it('passes the current event tick and normalized date and time spellings to the supplied clock', () => {
  const clock: StudioClockReader = (tick, kind, format) => `${tick} ${kind} ${format}`;
  for (const kind of ['time', 'date']) {
    const code = compile(`put the ${kind}
  put the short ${kind}
  put the long ${kind}
  startTimer
  put the abbreviated ${kind}
  put the abbrev ${kind}
  put the abbr ${kind}`);
    const formats = ['short', 'short', 'long', 'abbreviated', 'abbreviated', 'abbreviated'];
    expect(runBehavior(code, {}, frame, { clock })).toMatchObject({
      ok: true,
      output: output(...formats.map((format) => `3000 ${kind} ${format}`)),
    });
  }
});

it('resets elapsed time and all four input ages immediately while keeping the original input', () => {
  const reads = `put the timer
  put lastClickTicks()
  put lastRollTicks()
  put lastKeyTicks()
  put lastEventTicks()`;
  const code = compile(`${reads}
  startTimer
  ${reads}
  put the ticks
  put the milliseconds`);
  const inputState = Object.freeze({
    ...initialStudioInputState(),
    clickTick: 17,
    rollTick: 2300,
    keyTick: 2800,
  });
  // The earlier reset was between two 60 Hz ticks. Subtract first, then round down.
  const options = Object.freeze({ inputState, timerStartTick: 101 });
  const result = runBehavior(code, {}, frame, options);
  expect(result).toMatchObject({
    ok: true,
    actions: [{ kind: 'resetElapsedTimer', line: 7, column: 3 }],
    output: output(57, 2899, 700, 200, 200, 0, 0, 0, 0, 0, 60, 1000),
  });
  expect(runBehavior(code, {}, frame, options)).toEqual(result);
});

it('keeps elapsed time and named timer registration independent in both directions', () => {
  const code = compile(`start timer "pulse" every 250 ms
  put the timer
  put timerDueTick("pulse")
  startTimer
  put timerCount()
  put timerDueTick("pulse")
  put timerRemainingMs("pulse")
  cancel timer "pulse"
  put timerCount()
  put the timer`);
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'startTimer', name: 'pulse', periodMs: 250 },
      { kind: 'resetElapsedTimer' },
      { kind: 'cancelTimer', name: 'pulse' },
    ],
    output: output(60, 3750, 1, 3750, 250, 0, 0),
  });
});

it('only reads clocks on executed paths and discards a reset if a later read fails', () => {
  const onReadTimer = vi.fn();
  const skipped = compile(`if false and the timer > 0 then
    put the time
  end if
  put the ticks`);
  expect(runBehavior(skipped, {}, frame, { onReadTimer })).toMatchObject({
    ok: true,
    output: output(60),
  });
  expect(onReadTimer).not.toHaveBeenCalled();
  const inputOnly = compile('put lastEventTicks()');
  expect(runBehavior(inputOnly, {}, frame, { onReadTimer }).ok).toBe(true);
  expect(onReadTimer).toHaveBeenCalled();
  const result = runBehavior(
    compile('startTimer\n  put the timer\n  put the long date'),
    {},
    frame,
  );
  expect(result).toMatchObject({ ok: false, error: { code: 'binding', line: 4, column: 7 } });
  expect(result).not.toHaveProperty('actions');
  expect(result).not.toHaveProperty('output');
});

it('requires a timer origin within the current run', () => {
  const code = compile('put the timer');
  for (const timerStartTick of [-1, 0.1, NaN, Infinity, frame.tick + 1])
    expect(runBehavior(code, {}, frame, { timerStartTick })).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
  expect(runBehavior(code, {}, frame, { timerStartTick: frame.tick })).toMatchObject({
    ok: true,
    output: output(0),
  });
});

it('keeps existing clock names usable in helpers, locals, parameters and adjacent coordinates', () => {
  const code = compile(
    `local the as number = 2
  local timer as number = 4
  local startTimer as number = 5
  apply impulse the timer to body "ball"
  put startTimer
  put startTimer()
  put time
  put ticks()`,
    `parameter time as text
function startTimer() as number
  return 6
end function
function ticks() as number
  return the ticks
end function
`,
  );
  expect(runBehavior(code, { time: 'ready' }, frame)).toMatchObject({
    ok: true,
    actions: [{ kind: 'physics', command: { x: 2, y: 4 } }],
    output: output(5, 6, 'ready', 60),
  });
});

it('promotes mixed arithmetic to decimal and rejects invalid division and remainders', () => {
  const code = compile(`put float(the ticks) / 60
  put the milliseconds / 1000.0
  put floatP(the timer / 60.0)
  put 30 / float(2) / 2
  put 3 + 2.0
  put 3.0 - 2
  put 3 * 2.0
  put floatP(1.0 + 2.0)`);
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    output: output(1, 1, 'true', 7.5, 5, 1, 6, 'true'),
  });
  for (const expression of [
    '3 + false',
    '3.0 - true',
    '3 * "2"',
    '3.0 % 2',
    '3 / true',
    'the date / 2',
  ])
    expect(
      compileStudioBehavior(`on frameEntered\n  put ${expression}\nend`),
      expression,
    ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
  expect(runBehavior(compile('put 3.0 / 0'), {}, frame)).toMatchObject({
    ok: false,
    error: { code: 'type', line: 2 },
  });
});

it('rejects invalid properties, modifiers, argument lists and reset contexts', () => {
  for (const line of [
    'put the',
    'put the long',
    'put the month',
    'put the long frame',
    'put the short timer',
    'put the abbreviated milliseconds',
    'put the "date"',
    'put the date()',
    'put the long short time',
    'startTimer 5',
    'startTimer()',
    'set the timer to 0',
    'local value as text = the ticks',
    'local value as number = the time',
  ])
    expect(compileStudioBehavior(`on frameEntered\n  ${line}\nend`), line).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
  expect(
    compileStudioBehavior('module\nfunction f() as number\n  startTimer\n  return 0\nend function'),
  ).toMatchObject({ ok: false, error: { code: 'context', line: 3 } });
  for (const version of [1, 2, 3]) {
    for (const line of ['rename event.target to the date', 'startTimer'])
      expect(compileBehavior(`on connectionAdded\n  ${line}\nend`, version)).toMatchObject({
        ok: false,
        error: { line: 2 },
      });
  }
});
