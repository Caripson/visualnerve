import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_STUDIO_VERSION,
  compileBehavior,
  compileStudioBehavior,
  createBehaviorBudget,
  createBehaviorInstanceState,
  isStudioMessagePayload,
  runBehavior,
  type BehaviorStudioEvent,
  type BehaviorStudioScope,
} from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';

const recipient = '11111111-2222-4333-8444-555555555555';
const frame = {
  kind: 'frameEntered',
  sceneId: 'scene',
  frame: 3,
  tick: 300,
  arrivalOrdinal: 1,
} as const satisfies BehaviorStudioEvent;
const message = {
  ...frame,
  kind: 'spriteMessage',
  spriteId: recipient,
  spanId: 'active-span',
  bodyId: 'ball-body',
  message: 'Pulse',
  senderSpriteId: '',
  senderBindingId: 'frame-behavior',
} as const satisfies BehaviorStudioEvent;

const frameSender = (delay = '') =>
  `parameter recipient as text\non frameEntered\n  send "Pulse" to sprite recipient${delay}\nend`;

function program(source: string, scope: BehaviorStudioScope) {
  const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, scope);
  if (!compiled.ok) throw new Error(compiled.error.message);
  return compiled.program;
}

describe('Visual Nerve Script v4 sprite messages', () => {
  it.each([
    ['text', '""', ''],
    ['number', '-2', -2],
    ['decimal', '4.0', 4],
    ['boolean', 'false', false],
  ] as const)(
    'preserves %s data from a sender through its typed event field',
    (type, literal, value) => {
      const sent = runBehavior(
        program(frameSender(' with ' + literal), 'frame'),
        { recipient },
        frame,
      );
      if (!sent.ok || sent.actions[0].kind !== 'spriteSend')
        throw Error('Expected a sprite message');
      const payload = sent.actions[0].payload;
      expect(payload).toEqual({ type, value });
      const receiver = program(
        `on spriteMessage
  if event.payloadType == "${type}" and event.${type}Value == ${literal} then
    signal score "match"
  end if
end`,
        'sprite',
      );
      expect(runBehavior(receiver, {}, { ...message, payload })).toMatchObject({
        ok: true,
        actions: [{ kind: 'signalScore', signal: 'match' }],
      });
      expect(runBehavior(receiver, {}, message)).toEqual({ ok: true, actions: [] });
    },
  );

  it('distinguishes no data from a wrong type, and checks scalars before dispatch', () => {
    const receiver = program(
      'on spriteMessage\n  set opacity of sprite to event.numberValue\nend',
      'sprite',
    );
    for (const event of [message, { ...message, payload: { type: 'decimal', value: 1 } as const }])
      expect(runBehavior(receiver, {}, event)).toMatchObject({
        ok: false,
        error: { code: 'type', line: 2, message: expect.stringContaining('event.payloadType') },
      });
    for (const payload of [
      null,
      [],
      { type: 'number', value: 1.5 },
      { type: 'number', value: 2 ** 53 },
      { type: 'decimal', value: Infinity },
      { type: 'text', value: 'x'.repeat(16385) },
      { type: 'boolean', value: 'true' },
      { type: 'number', value: 2, extra: true },
      { type: 'none', value: 0 },
      { type: 'number' },
    ])
      expect(isStudioMessagePayload(payload)).toBe(false);
    expect(isStudioMessagePayload({ type: 'text', value: 'x'.repeat(16384) })).toBe(true);
    expect(
      compileStudioBehavior(
        'on spriteEntered\n  set opacity of sprite to event.numberValue\nend',
        4,
        'sprite',
      ),
    ).toMatchObject({ ok: false });
    expect(
      compileStudioBehavior(
        'parameter recipient as text\nproperty items as list of number = []\non spriteEntered\n send "name" to sprite recipient with items\nend',
        4,
        'sprite',
      ),
    ).toMatchObject({ ok: false, error: { code: 'type' } });
  });

  it('evaluates group arguments and delays once in source order and keeps repeated recipients', () => {
    const other = '11111111-2222-4333-8444-555555555556';
    const result = compileStudioBehavior(
      `instance counter = new "counter"
parameter first as text
parameter second as text
on frameEntered
  send "pulse" to sprites [second, first, second] with counter.bump() after counter.bump() ticks
end`,
      4,
      'frame',
      [
        {
          id: 'counter',
          version: 4,
          source: `parent
property hits as number = 0
function bump() as number
  set hits to hits + 1
  return hits
end function`,
        },
      ],
    );
    if (!result.ok) throw Error(result.error.message);
    expect(runBehavior(result.program, { first: recipient, second: other }, frame)).toMatchObject({
      ok: true,
      state: { 'counter.hits': 2 },
      actions: [other, recipient, other].map((spriteId) => ({
        kind: 'spriteSend',
        spriteId,
        delayTicks: 2,
        payload: { type: 'number', value: 1 },
      })),
    });
    expect(runBehavior(result.program, { first: 'invalid', second: other }, frame)).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
  });

  it('validates every target, and charges each recipient against action and message budgets', () => {
    const header = 'parameter recipient as text\non frameEntered\n';
    const group = (size: number) =>
      'send "pulse" to sprites [' + Array(size).fill('recipient').join(', ') + ']';
    for (const bad of [
      group(0),
      group(17),
      group(1).replace('recipient', 'event.sceneId'),
      group(1).replace(']', ',]'),
      group(1) + ' with',
    ])
      expect(compileStudioBehavior(header + bad + '\nend', 4, 'frame'), bad).toMatchObject({
        ok: false,
      });
    const full = program(header + group(16) + '\n' + group(16) + '\nend', 'frame');
    const budget = createBehaviorBudget();
    budget.chargeScoreSignals(
      Array.from({ length: 97 }, () => ({ line: 1, column: 1 })),
      frame.tick,
      0,
    );
    expect(runBehavior(full, { recipient }, frame, { budget })).toMatchObject({
      ok: false,
      error: { code: 'limit' },
    });
    const permitted = program(header + group(16) + '\n' + group(15) + '\nend', 'frame');
    expect(runBehavior(permitted, { recipient }, frame, { budget })).toMatchObject({ ok: true });
    const excessive = program(
      header + 'signal score "a"\n' + group(16) + '\n' + group(16) + '\nend',
      'frame',
    );
    expect(runBehavior(excessive, { recipient }, frame)).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 5 },
    });
  });

  it('advertises the sprite event and direct send while keeping earlier language contracts', () => {
    const registry = studioBehaviorLanguageContract();
    expect(registry.events.spriteMessage).toMatchObject({
      context: 'studio-sprite',
      syntax: 'on spriteMessage',
      fields: {
        'event.spriteId': 'text',
        'event.spanId': 'text',
        'event.bodyId': 'text',
        'event.message': 'text',
        'event.senderSpriteId': 'text',
        'event.senderBindingId': 'text',
      },
    });
    expect(registry.actions.spriteSend).toMatchObject({
      events: expect.arrayContaining(['spriteMessage', 'frameEntered']),
      arguments: { message: 'text', target: 'text' },
      optionalArguments: { delay: 'number' },
    });
    expect(registry.delayedSpriteSendTicks).toBe(259_200_000);

    for (const version of [1, 2, 3]) {
      expect(compileBehavior('on spriteMessage\nend', version)).toMatchObject({ ok: false });
      expect(
        compileBehavior(
          'parameter recipient as node\non queueChanged\n  send "Pulse" to sprite recipient\nend',
          version,
        ),
      ).toMatchObject({ ok: false });
    }
    expect(compileStudioBehavior('on spriteMessage\nend', 4, 'frame')).toMatchObject({
      ok: false,
      error: { code: 'context' },
    });
    expect(
      compileStudioBehavior('on spriteEntered\n  signal score event.message\nend', 4, 'sprite'),
    ).toMatchObject({ ok: false, error: { code: 'context' } });
  });

  it('dispatches the recipient context and sender identity to a single sprite handler', () => {
    const receiver = program(
      `parameter recipient as text
property sender as text = "unknown"
property binding as text = "unknown"
property received as text = "unknown"
on spriteMessage
  set sender to event.senderSpriteId
  set binding to event.senderBindingId
  set received to event.message
  if event.spriteId == recipient and event.spanId == "active-span" and event.bodyId == "ball-body" and event.message == "Pulse" then
    set opacity of sprite to 45
    send "Receipt" to sprite recipient after event.frame ticks
  end if
end`,
      'sprite',
    );
    expect(runBehavior(receiver, { recipient }, message)).toEqual({
      ok: true,
      actions: [
        { kind: 'setSpriteOpacity', spriteId: recipient, percent: 45, line: 10, column: 5 },
        {
          kind: 'spriteSend',
          name: 'Receipt',
          spriteId: recipient,
          delayTicks: 3,
          line: 11,
          column: 5,
        },
      ],
      state: { sender: '', binding: 'frame-behavior', received: 'Pulse' },
    });
    expect(
      runBehavior(
        receiver,
        { recipient },
        {
          ...message,
          bodyId: undefined,
          senderSpriteId: 'another-sprite',
          senderBindingId: 'sprite-behavior',
        },
      ),
    ).toEqual({
      ok: true,
      actions: [],
      state: { sender: 'another-sprite', binding: 'sprite-behavior', received: 'Pulse' },
    });
  });

  it('retains the remappable parameter and omits the delay field for immediate sends', () => {
    const immediate = program(frameSender(), 'frame');
    expect(immediate.handlers[0].body).toMatchObject([
      {
        kind: 'spriteSend',
        message: 'Pulse',
        targets: [{ kind: 'parameter', name: 'recipient', type: 'text' }],
      },
    ]);
    const expected = {
      ok: true,
      actions: [{ kind: 'spriteSend', name: 'Pulse', spriteId: recipient, line: 3, column: 3 }],
    };
    expect(runBehavior(immediate, { recipient }, frame)).toEqual(expected);
    expect(
      runBehavior(program(frameSender(' after 0 ticks'), 'frame'), { recipient }, frame),
    ).toEqual(expected);
    for (const ticks of [1, 259_200_000]) {
      expect(
        runBehavior(program(frameSender(` after ${ticks} ticks`), 'frame'), { recipient }, frame),
      ).toMatchObject({ ok: true, actions: [{ delayTicks: ticks }] });
    }
    expect(runBehavior(immediate, { recipient: 'not-an-id' }, frame)).toMatchObject({
      ok: false,
      error: { code: 'type', message: expect.stringContaining('saved sprite UUID') },
    });
    expect(runBehavior(immediate, {}, frame)).toMatchObject({
      ok: false,
      error: { code: 'binding', message: expect.stringContaining('recipient') },
    });
  });

  it('requires a printable quoted name and a text parameter with no default', () => {
    const spriteSender = (target: string, before = '') =>
      `${before}on spriteEntered\n  send "Pulse" to sprite ${target}\nend`;
    for (const source of [
      spriteSender(JSON.stringify(recipient)),
      spriteSender('recipient', `parameter recipient as text = "${recipient}"\n`),
      spriteSender('event.spriteId'),
      spriteSender('recipient', `property recipient as text = "${recipient}"\n`),
      `on spriteEntered\n  local recipient as text = "${recipient}"\n  send "Pulse" to sprite recipient\nend`,
    ]) {
      expect(compileStudioBehavior(source, 4, 'sprite')).toMatchObject({
        ok: false,
        error: { code: 'syntax', message: expect.stringContaining('required text parameter') },
      });
    }
    for (const name of ['', ' ', '\n', 'x'.repeat(BEHAVIOR_LIMITS.messageLength + 1)]) {
      expect(
        compileStudioBehavior(frameSender().replace('"Pulse"', JSON.stringify(name)), 4, 'frame'),
      ).toMatchObject({ ok: false, error: { code: 'type', line: 3, column: 8 } });
    }
  });

  it('checks literal and evaluated delays at the expression without exposing partial effects', () => {
    for (const delay of [-1, 259_200_001]) {
      expect(compileStudioBehavior(frameSender(` after ${delay} ticks`), 4, 'frame')).toMatchObject(
        {
          ok: false,
          error: { code: 'limit', line: 3, column: 42 },
        },
      );
    }
    expect(compileStudioBehavior(frameSender(' after 1'), 4, 'frame')).toMatchObject({
      ok: false,
      error: { code: 'syntax', message: 'Expected "ticks".' },
    });
    expect(compileStudioBehavior(frameSender(' after true ticks'), 4, 'frame')).toMatchObject({
      ok: false,
      error: { code: 'type', message: 'Expected a number value.' },
    });
    const source = program(
      `parameter recipient as text
parameter ticks as number
property sends as number = 0
on frameEntered
  set sends to sends + 1
  signal score "earlier proposal"
  send "Pulse" to sprite recipient after ticks + 1 ticks
end`,
      'frame',
    );
    const state = createBehaviorInstanceState(source);
    expect(runBehavior(source, { recipient, ticks: 28 }, frame, { state })).toMatchObject({
      ok: true,
      actions: [{ kind: 'signalScore' }, { delayTicks: 29 }],
      state: { sends: 1 },
    });
    for (const ticks of [-2, 259_200_000]) {
      expect(runBehavior(source, { recipient, ticks }, frame, { state })).toEqual({
        ok: false,
        error: {
          code: 'limit',
          line: 7,
          column: 42,
          message: expect.stringContaining('Sprite message delay in ticks'),
        },
      });
    }
    expect(state).toEqual({ sends: 0 });
  });

  it('shares the Score message budget atomically and charges each proposal in source order', () => {
    const budget = createBehaviorBudget();
    const send = program(frameSender(), 'frame');
    const mixed = program(
      frameSender().replace('  send', '  signal score "first"\n  send'),
      'frame',
    );
    budget.chargeScoreSignals(
      Array.from({ length: BEHAVIOR_LIMITS.messagesPerTime - 1 }, () => ({ line: 1, column: 1 })),
      frame.tick,
      0,
    );
    expect(runBehavior(mixed, { recipient }, frame, { budget })).toEqual({
      ok: false,
      error: {
        code: 'limit',
        line: 4,
        column: 3,
        message: 'Too many messages at this Studio time.',
      },
    });
    expect(runBehavior(send, { recipient }, frame, { budget })).toMatchObject({ ok: true });
    expect(runBehavior(send, { recipient }, frame, { budget })).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 3, column: 3 },
    });
    expect(
      runBehavior(send, { recipient }, frame, { depth: BEHAVIOR_LIMITS.messageDepth }),
    ).toMatchObject({ ok: false, error: { code: 'limit', message: 'Message chain is too deep.' } });
  });
});
