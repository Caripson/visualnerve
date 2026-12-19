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
