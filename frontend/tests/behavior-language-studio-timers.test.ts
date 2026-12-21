import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';
import {
  studioMessageTargetParameters,
  validateStudioMessageTargets,
} from '../src/studio/behavior-references';

const target = 'f7f9cbad-d99b-4b45-9aa4-c039b755fff0';
const entered = defaultStudioBehaviorTrialEvent('movieStarted');
function programFor(source: string) {
  const result = compileStudioBehavior(source, 4, 'movie');
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}
const movie = (body: string) => 'on movieStarted\n  ' + body + '\nend';
it('exposes proposed inactivity changes in source order without writing to the captured state', () => {
  const timeoutState = Object.freeze({
    timeoutLength: 60,
    timeoutLapsed: 15,
    timeoutMouse: true,
    timeoutKeyDown: true,
    timeoutScript: '',
    timeoutPlay: false,
    pauseState: false,
  });
  const program = programFor(`function age() as number
  return the timeoutLapsed
end function
on startMovie
  put age()
  set the timeoutLength to 10 * 60
  the timeoutLapsed = 20
  the timeoutPlay = TRUE
  pause
  put the timeoutLength
  put age()
  put the timeoutPlay and the pauseState
  continue
  set timeout to 101 ms using pointer
  put the timeoutLength
  put age()
  put the timeoutMouse and not the timeoutKeyDown
  put the pauseState
end`);
  const result = runBehavior(program, {}, entered, { timeoutState });
  if (!result.ok) throw Error(JSON.stringify(result.error));
  expect(result.output?.map((row) => row.text)).toEqual([
    '15',
    '600',
    '20',
    'true',
    '7',
    '0',
    'true',
    'false',
  ]);
  expect(
    runBehavior(program, {}, entered, { timeoutState: { ...timeoutState, timeoutLapsed: -1 } }),
  ).toMatchObject({ ok: false, error: { code: 'type' } });
});

it.each([
  'the timeoutLength = 0',
  'the timeoutLength = 5184001',
  'the timeoutLapsed = -1',
  'set the timeoutLapsed to 1.5',
  'the timeoutPlay = 1',
  'the timeoutScript = " "',
  'the timeoutScript = 2',
  'the pauseState = true',
  'set timeout to 5 ms using none',
])('rejects invalid inactivity property syntax (%s)', (line) => {
  expect(compileStudioBehavior(movie(line), 4, 'movie')).toMatchObject({ ok: false });
});

it('points the reserved timeOut name to EMPTY for both literals and expressions', () => {
  const diagnostic = { ok: false, error: { message: expect.stringContaining('EMPTY') } };
  expect(compileStudioBehavior(movie('the timeoutScript = "timeOut"'), 4, 'movie')).toMatchObject(
    diagnostic,
  );
  const program = programFor(movie('the timeoutScript = concat("time", "Out")'));
  expect(runBehavior(program, {}, entered)).toMatchObject(diagnostic);
});

it('checks computed timeout values and respects existing variables without the property prefix', () => {
  const program = programFor(`property timeoutLength as number = 0
on startMovie
  set timeoutLength to 1
  put timeoutLength
  put the timeoutLength
  the timeoutLapsed = timeoutLength - 2
end`);
  expect(runBehavior(program, {}, entered)).toMatchObject({
    ok: false,
    error: { code: 'type', line: 6 },
  });
  const valid = programFor(
    movie('timeoutKeyDown = "saved"\n  put timeoutKeyDown\n  put the timeoutKeyDown'),
  );
  expect(runBehavior(valid, {}, entered)).toMatchObject({
    ok: true,
    output: [{ text: 'saved' }, { text: 'true' }],
  });
});

it('evaluates ordered timer commands with scalar expressions and typed event fields', () => {
  const program = programFor(`parameter recipient as text
parameter timeout as number
property period as number = 1
on movieStarted
  set period to period + 1
  start timer concat("pr", "int") every period * 25 ms to sprite recipient persistent
  start timer "single" after 1 ms
  set timeout to timeout ms using pointer
end
on timer
  if event.persistent and event.repeating and event.dueTick == event.tick and event.iteration == 1 then
    set period of timer event.timerName to event.periodMs + 10 ms
    signal score event.senderBindingId
  end if
end
on timeOut
  if event.activity == "pointer" then
    cancel timeout
    cancel timer "print"
  end if
end`);
  const parameters = { recipient: target, timeout: 86400000 };
  expect(runBehavior(program, parameters, entered)).toMatchObject({
    ok: true,
    state: { period: 2 },
    actions: [
      {
        kind: 'startTimer',
        name: 'print',
        periodMs: 50,
        repeating: true,
        persistent: true,
        spriteId: target,
        line: 6,
        column: 3,
      },
      { kind: 'startTimer', name: 'single', periodMs: 1, repeating: false, persistent: false },
      { kind: 'setTimeout', activity: 'pointer', periodMs: 86400000 },
    ],
  });
  const pulse = defaultStudioBehaviorTrialEvent('timer');
  if (pulse.kind !== 'timer') throw Error('Expected timer');
  expect(
    runBehavior(program, parameters, {
      ...pulse,
      timerName: 'print',
      persistent: true,
      repeating: true,
      senderBindingId: 'source',
    }),
  ).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setTimerPeriod', name: 'print', periodMs: 1010 },
      { kind: 'signalScore', signal: 'source' },
    ],
  });
  const idle = defaultStudioBehaviorTrialEvent('timeOut');
  if (idle.kind !== 'timeOut') throw Error('Expected timeout');
  expect(runBehavior(program, parameters, { ...idle, activity: 'pointer' })).toMatchObject({
    ok: true,
    actions: [{ kind: 'cancelTimeout' }, { kind: 'cancelTimer', name: 'print' }],
  });
  expect([...studioMessageTargetParameters(program)]).toEqual(['recipient']);
  expect(validateStudioMessageTargets(program, parameters, new Set([target]))).toBeUndefined();
  expect(validateStudioMessageTargets(program, parameters, new Set())).toMatchObject({
    name: 'recipient',
    diagnostic: { code: 'binding', line: 1 },
  });
  expect(runBehavior(program, { ...parameters, recipient: 'missing' }, entered)).toMatchObject({
    ok: false,
    error: { code: 'type', line: 6 },
  });
});

it('treats the timer vocabulary as contextual and keeps existing variable names writable', () => {
  const program = programFor(`property timer as text = "pulse"
property timeout as number = 0
on movieStarted
  set timeout to 100
  set timeout to timeout ms
  start timer timer after timeout ms
  cancel timer timer
end`);
  expect(runBehavior(program, {}, entered)).toMatchObject({
    ok: true,
    state: { timeout: 100 },
    actions: [
      { kind: 'setTimeout', periodMs: 100, activity: 'both' },
      { kind: 'startTimer', name: 'pulse', periodMs: 100 },
      { kind: 'cancelTimer', name: 'pulse' },
    ],
  });
  expect(
    compileStudioBehavior('parameter timeout as number\n' + movie('set timeout to 1'), 4, 'movie'),
  ).toMatchObject({ ok: false, error: { code: 'context' } });
});

it('rejects invalid timer syntax, durations, targets, versions and handler scopes', () => {
  for (const statement of [
    'start timer "" after 1 ms',
    'start timer "a" after 0 ms',
    'start timer "a" every 2.5 ms',
    'start timer "a" every 86400001 ms',
    'start timer "a" after 2 seconds',
    'start timer "a" after 2 ms to sprite "id"',
    'start timer true every 2 ms',
    'set period of timer "a" to -1 ms',
    'set timeout to 0 ms',
    'set timeout to 2 ms using touch',
    'cancel timeout "a"',
    'cancel timer 4',
    'start timer "a" every 1 ms persistent persistent',
    'set timeout to 20',
    'set timeout to true ms',
  ])
    expect(compileStudioBehavior(movie(statement), 4, 'movie'), statement).toMatchObject({
      ok: false,
    });
  for (const [kind, scope] of [
    ['timer', 'sprite'],
    ['timeOut', 'scene'],
    ['spriteTimer', 'movie'],
  ] as const)
    expect(compileStudioBehavior('on ' + kind + '\nend', 4, scope)).toMatchObject({ ok: false });
  expect(compileBehavior('on run\n start timer "a" every 1 ms\nend', 3)).toMatchObject({
    ok: false,
  });
});

it('rejects dynamic invalid names or periods without returning earlier timer proposals or state writes', () => {
  const program = programFor(`parameter value as number
parameter label as text
property seen as number = 0
on movieStarted
  set seen to 1
  start timer "first" every 1 ms
  set period of timer label to value ms
end`);
  for (const args of [
    { value: 0, label: 'first' },
    { value: 86400001, label: 'first' },
    { value: 10, label: ' ' },
    { value: 5, label: 'x'.repeat(81) },
  ]) {
    const result = runBehavior(program, args, entered);
    expect(result).toMatchObject({ ok: false, error: { line: 7 } });
    expect(result).not.toHaveProperty('actions');
    expect(result).not.toHaveProperty('state');
  }
});

it('validates timer lookup signatures, positions, names and child receivers before running', () => {
  for (const statement of [
    'start timer "a" every 10 ms handler " "',
    'start timer "a" every 10 ms handler 123',
    'start timer "a" after 1 ms to instance missing handler "fire"',
    'set handler of timer "a" to ""',
    'set handler of timer "a" to 0',
    'cancel timer timerName("1")',
    'cancel timer timerName(0)',
    'cancel timer timerName(129)',
    'signal score timerHandler("")',
    'local value as number = timerCount("a")',
    'local value as number = timerDueTick(123)',
    'local value as boolean = timerRemainingMs("a")',
  ])
    expect(compileStudioBehavior(movie(statement), 4, 'movie').ok, statement).toBe(false);
  const defs = [
    {
      id: 'clock',
      version: 4,
      source: 'parent\nfunction fire() as number\n return 1\nend function',
    },
  ];
  const imported = 'instance mine = new "clock"\n';
  expect(
    compileStudioBehavior(
      imported + movie('start timer "a" after 1 ms to instance mine'),
      4,
      'movie',
      defs,
    ),
  ).toMatchObject({ ok: false, error: { code: 'syntax' } });
  expect(
    compileStudioBehavior(
      imported +
        'on framePrepared\n start timer "a" after 1 ms to instance mine handler "fire"\nend',
      4,
      'frame',
      defs,
    ),
  ).toMatchObject({ ok: false, error: { code: 'context' } });
});

it('does not publish proposals or mutate a supplied timer when a later read fails', () => {
  const timers = [
    Object.freeze({
      name: 'first',
      periodMs: 100,
      dueTick: 300,
      repeating: true,
      persistent: false,
      iteration: 1,
      senderBindingId: 'source',
      senderSpriteId: '',
    }),
  ];
  for (const line of [
    'signal score timerName(2)',
    'signal score timerTarget("none")',
    'cancel timer "first"\n  signal score timerHandler("first")',
  ]) {
    const program = programFor(movie('set handler of timer "first" to "other"\n  ' + line));
    const result = runBehavior(program, {}, entered, { timers });
    expect(result).toMatchObject({ ok: false });
    expect(result).not.toHaveProperty('actions');
    expect(timers[0]).not.toHaveProperty('handler');
  }
});

it('exposes all 128 registration positions without truncating to the list value limit', () => {
  const timers = Array.from({ length: 128 }, (_, i) => ({
    name: 'clock' + i,
    periodMs: 50,
    dueTick: 150,
    repeating: true,
    persistent: false,
    iteration: 1,
    senderBindingId: 'source',
    senderSpriteId: '',
  }));
  const result = runBehavior(
    programFor(
      movie('cancel timer timerName(timerCount())\n  signal score timerName(timerCount())'),
    ),
    {},
    entered,
    { timers },
  );
  expect(result).toMatchObject({
    ok: true,
    actions: [
      { kind: 'cancelTimer', name: 'clock127' },
      { kind: 'signalScore', signal: 'clock126' },
    ],
  });
  expect(timers).toHaveLength(128);
});
