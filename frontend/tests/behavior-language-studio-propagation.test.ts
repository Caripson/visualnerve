import { expect, it } from 'vitest';
import { BEHAVIOR_LIMITS, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { behaviorCompletions } from '../src/behaviors/source-tools';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  parseStudioBehaviorTrialEvent,
} from '../src/studio/behavior-diagnostics';

const delivery = defaultStudioBehaviorTrialEvent('castMessage');
const source = {
  version: 4,
  source: `property hits as number = 0
on castMessage
  repeat 3
    if event.message == "test-message" then
      set hits to hits + 1
      pass
      set hits to 40
    end if
    set hits to 41
  end repeat
  set hits to 42
end`,
};

it('exits nested blocks immediately on pass but allows writes after stopEvent', () => {
  const request = { scope: 'cast' as const, source, event: delivery };
  expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
    ok: true,
    properties: { hits: 1 },
    effects: [],
    propagation: 'pass',
  });
  const test = (statement: string) =>
    evaluateStudioBehaviorTrial({
      ...request,
      source: { version: 4, source: source.source.replace('pass', statement) },
    });
  expect(test('stopEvent')).toMatchObject({
    ok: true,
    properties: { hits: 42 },
    propagation: 'stopEvent',
  });
  expect(test('stopEvent\n      pass')).toMatchObject({
    ok: true,
    properties: { hits: 1 },
    propagation: 'stopEvent',
  });
  expect(test('stopEvent\n      set hits to numberArgument(1)')).toMatchObject({
    ok: false,
    stage: 'evaluate',
  });
  expect(
    evaluateStudioBehaviorTrial({ ...request, event: { ...delivery, message: 'next' } }),
  ).not.toHaveProperty('propagation');
});

it('exposes the original placement, Cast member and typed arguments at every forwarded level', () => {
  for (const scope of ['cast', 'frame', 'movie'] as const) {
    const kind = `${scope}Message` as const;
    const event = {
      ...delivery,
      kind,
      args: [
        { type: 'number', value: 25 },
        { type: 'text', value: 'test-cast' },
      ],
    };
    const source = `on ${kind}
  if event.castId == textArgument(2) and event.argumentCount == 2 then
    set opacity of sprite to numberArgument(1)
    signal score event.senderBindingId
    pass
  end if
end`;
    const result = evaluateStudioBehaviorTrial({ scope, source: { source, version: 4 }, event });
    expect(result).toMatchObject({
      ok: true,
      event,
      propagation: 'pass',
      effects: [
        { kind: 'setSpriteOpacity', spriteId: 'test-sprite', percent: 25 },
        { kind: 'signalScore', signal: 'sending-binding' },
      ],
    });
    expect(parseStudioBehaviorTrialEvent({ ...event, castId: '' }, scope)).toMatchObject({
      ok: false,
      path: 'event.castId',
    });
    expect(
      parseStudioBehaviorTrialEvent({ ...event, payload: event.args[0] }, scope),
    ).toMatchObject({ ok: false });
    expect(compileStudioBehavior(source, 4, 'sprite')).toMatchObject({ ok: false });
    const prefix = `on ${kind}\n  `;
    expect(behaviorCompletions(prefix, 4, prefix.length, scope).map(({ label }) => label)).toEqual(
      expect.arrayContaining(['pass', 'stopEvent']),
    );
  }
});

it('keeps message control statements local to Studio message handlers and keeps older names legal', () => {
  for (const command of ['pass', 'stopEvent']) {
    for (const source of [
      `on spriteActivated\n  ${command}\nend`,
      `function test() as number\n  ${command}\n  return 3\nend function\non spriteMessage\nend`,
      `on spriteMessage\n  ${command} true\nend`,
    ])
      expect(compileStudioBehavior(source, 4, 'sprite')).toMatchObject({ ok: false });
    expect(
      compileStudioBehavior(
        `property ${command} as boolean = false\non spriteMessage\n  set ${command} to true\nend`,
        4,
        'sprite',
      ),
    ).toMatchObject({ ok: true });
  }
});

it('rejects an oversized Cast listener snapshot before committing a directed send result', () => {
  const checked = compileStudioBehavior(
    `parameter target as text
property heard as boolean = false
on spriteActivated
  send "ping" to sprite target into heard
end`,
    4,
    'sprite',
  );
  if (!checked.ok) throw Error(checked.error.message);
  const ids = Array.from(
    { length: BEHAVIOR_LIMITS.spriteMessageListeners + 1 },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  );
  const result = runBehavior(
    checked.program,
    { target: ids[0] },
    defaultStudioBehaviorTrialEvent('spriteActivated'),
    { spriteMessageListeners: () => ids },
  );
  expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 4 } });
  expect(result).not.toHaveProperty('actions');
});
