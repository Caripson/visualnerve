import { expect, it } from 'vitest';
import {
  compileStudioBehavior,
  createBehaviorBudget,
  runBehavior,
  type StudioMessagePayload,
} from '../src/behaviors/language';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';

const left = '11111111-2222-4333-8444-555555555555';
const right = '11111111-2222-4333-8444-555555555556';
const event = defaultStudioBehaviorTrialEvent('spriteMessage');
if (event.kind !== 'spriteMessage') throw Error('Missing message fixture');
const base = { ...event };
const compile = (source: string) => {
  const checked = compileStudioBehavior(source, 4, 'sprite');
  if (!checked.ok) throw Error(JSON.stringify(checked.error));
  return checked.program;
};
const handler = (body: string) => 'on spriteMessage\n' + body + '\nend';
const args: StudioMessagePayload[] = [
  { type: 'number', value: 0 },
  { type: 'boolean', value: false },
  { type: 'text', value: '' },
  { type: 'decimal', value: 1 },
];

it('checks positional argument types and reads all four scalars, including falsy values', () => {
  const receive = compile(
    handler(`local count as number = event.argumentCount
  if count == 4 and argumentType(count + 1) == "none" and event.payloadType == "number" then
    if numberArgument(1) == event.numberValue and booleanArgument(2) == false and textArgument(3) == "" and decimalArgument(count) == 1.0 then
      set opacity of sprite to numberArgument(1) + 10
    end if
  end if`),
  );
  expect(runBehavior(receive, {}, { ...base, args })).toMatchObject({
    ok: true,
    actions: [{ kind: 'setSpriteOpacity', percent: 10 }],
  });
  expect(runBehavior(receive, {}, base)).toEqual({ ok: true, actions: [] });
  const first = compile(
    handler(
      'if argumentType(1) == "boolean" and event.argumentCount == 1 and booleanArgument(1) == event.booleanValue then\nsignal score "ok"\nend if',
    ),
  );
  expect(runBehavior(first, {}, { ...base, payload: args[1] })).toMatchObject({
    ok: true,
    actions: [{ signal: 'ok' }],
  });
});

it('preserves existing user-defined reader names and rejects access in the wrong scope', () => {
  const own = compile(
    'function numberArgument(n as number) as number\nreturn n + 1\nend function\non spriteEntered\nset opacity of sprite to numberArgument(7)\nend',
  );
  expect(runBehavior(own, {}, defaultStudioBehaviorTrialEvent('spriteEntered'))).toMatchObject({
    ok: true,
    actions: [{ percent: 8 }],
  });
  for (const source of [
    'on spriteEntered\nset opacity of sprite to numberArgument(1)\nend',
    'function attempt() as text\nreturn textArgument(1)\nend function\n' + handler(''),
    handler('signal score textArgument(0)'),
    handler('signal score argumentType(17)'),
    handler('signal score argumentType(1.0)'),
    handler('signal score argumentType()'),
    handler('signal score argumentType(1,2)'),
    handler('send "x" to all sprite'),
    handler('send "x" to all sprites into missing'),
    'parameter result as boolean\n' + handler('send "x" to all sprites into result'),
    'property result as number = 1\n' + handler('send "x" to all sprites into result'),
    handler('send "x" to all sprites with ' + Array(17).fill('1').join(', ')),
    handler('send "x" to all sprites with 1,'),
    handler('local collection as list of number = []\nsend "x" to all sprites with 1, collection'),
  ])
    expect(compileStudioBehavior(source, 4, 'sprite'), source).toMatchObject({ ok: false });
});

it('does not coerce mismatched, absent or out-of-range arguments or commit earlier writes', () => {
  const state = { total: 10 };
  for (const expr of [
    'numberArgument(4)',
    'numberArgument(5)',
    'numberArgument(event.argumentCount + 13)',
  ]) {
    const program = compile(
      'property total as number = 0\n' + handler('set total to 42\nset total to ' + expr),
    );
    expect(runBehavior(program, {}, { ...base, args }, { state })).toMatchObject({
      ok: false,
      error: { line: 4 },
    });
    expect(state.total).toBe(10);
  }
  const receive = compile(handler(''));
  for (const bad of [
    { args: [] },
    { args: [args[0]] },
    { args, payload: args[0] },
    { args: Array(17).fill(args[0]) },
  ]) {
    expect(runBehavior(receive, {}, { ...base, ...bad })).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
  }
});

it('assigns a boolean result for all three send forms with a single audience lookup', () => {
  const program = compile(`parameter a as text
parameter b as text
global groupHeard as boolean = false
property sent as boolean = true
on spriteActivated
  local allHeard as boolean = false
  send "pulse" to sprite a into sent
  send "pulse" to sprites [a, b] with 0, false after 7 ticks into groupHeard
  send "pulse" to all sprites with 0, false, "", 1.0 after 5 ticks into allHeard
  if allHeard then
    signal score "listeners"
  end if
end`);
  let lookups = 0;
  const run = (ids: string[]) =>
    runBehavior(
      program,
      { a: left, b: right },
      defaultStudioBehaviorTrialEvent('spriteActivated'),
      {
        spriteMessageListeners: () => {
          lookups++;
          return ids;
        },
      },
    );
  const received = run([right]);
  expect(received).toMatchObject({
    ok: true,
    listenerSpriteIds: [right],
    state: { sent: false },
    globals: { groupHeard: true },
    actions: [
      { kind: 'spriteSend', spriteId: left },
      { kind: 'spriteSend', spriteId: left, args: args.slice(0, 2), delayTicks: 7 },
      { kind: 'spriteSend', spriteId: right, args: args.slice(0, 2), delayTicks: 7 },
      { kind: 'spriteBroadcast', spriteIds: [right], args, delayTicks: 5 },
      { kind: 'signalScore', signal: 'listeners' },
    ],
  });
  expect(lookups).toBe(1);
  const empty = run([]);
  expect(empty).toMatchObject({
    ok: true,
    listenerSpriteIds: [],
    state: { sent: false },
    globals: { groupHeard: false },
  });
  if (empty.ok)
    expect(empty.actions.at(-1)).toMatchObject({ kind: 'spriteBroadcast', spriteIds: [] });
  expect(run([right, left])).toMatchObject({
    ok: true,
    listenerSpriteIds: [right, left],
    state: { sent: true },
  });
});

it('evaluates a stateful argument only once, even when nobody listens', () => {
  const compiled = compileStudioBehavior(
    'instance c = new "counter"\n' +
      handler('send "count" to all sprites with c.next(), c.next() after c.next() ticks'),
    4,
    'sprite',
    [
      {
        id: 'counter',
        version: 4,
        source:
          'parent\nproperty hits as number = 0\nfunction next() as number\nset hits to hits + 1\nreturn hits\nend function',
      },
    ],
  );
  if (!compiled.ok) throw Error(compiled.error.message);
  for (const ids of [[], [left, right]]) {
    expect(
      runBehavior(compiled.program, {}, base, { spriteMessageListeners: () => ids }),
    ).toMatchObject({
      ok: true,
      state: { 'c.hits': 3 },
      actions: [
        {
          kind: 'spriteBroadcast',
          spriteIds: ids,
          args: [
            { type: 'number', value: 1 },
            { type: 'number', value: 2 },
          ],
          delayTicks: 3,
        },
      ],
    });
  }
});

it('limits aggregate UTF-16 text and counts every recipient against the shared message budget', () => {
  const program = compile(
    'parameter label as text\n' + handler('send "count" to all sprites with label, label'),
  );
  const long = '🚀'.repeat(4096);
  const budget = createBehaviorBudget();
  const ids = Array.from({ length: 128 }, (_, i) => 'id-' + i);
  const run = (label: string, targets: string[]) =>
    runBehavior(program, { label }, base, { budget, spriteMessageListeners: () => targets });
  expect(run(long + 'x', ids)).toMatchObject({ ok: false, error: { code: 'limit' } });
  expect(run(long, ids)).toMatchObject({ ok: true });
  expect(run('', [left])).toMatchObject({ ok: false, error: { code: 'limit' } });
  expect(run('', [])).toMatchObject({ ok: true, listenerSpriteIds: [] });
});
