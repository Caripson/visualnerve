import { describe, expect, it, vi } from 'vitest';
import { panoramaTrialProject } from './studio-panorama-trial-fixture';
import { BEHAVIOR_LIMITS, isStudioPanoramaEvent } from '../src/behaviors/language-contract';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  parseStudioBehaviorTrialEvent,
  studioBehaviorTrialEventKinds,
  type StudioBehaviorTrialInput,
} from '../src/studio/behavior-diagnostics';

const marker = '00000000-0000-4000-8000-000000000022';
const sprite: StudioBehaviorTrialInput['source'] = {
  version: 4,
  source: `parameter amount as number = 25
parameter marker as text
property visits as number = 0
on spriteActivated
  set visits to visits + 1
  if event.input == "keyboard" then
    set opacity of sprite to amount + visits
    go to marker marker
  end if
end`,
};

describe('isolated Studio Behavior diagnostics', () => {
  it('ends a trial at the first suspending play and keeps the saved locals private', () => {
    const trial = evaluateStudioBehaviorTrial({
      scope: 'sprite',
      event: defaultStudioBehaviorTrialEvent('spriteActivated'),
      parameters: { marker },
      source: {
        version: 4,
        source: `parameter marker as text
on spriteActivated
  local label as text = "unpublished"
  play marker marker
  signal score label
end`,
      },
    });
    expect(trial).toMatchObject({
      ok: true,
      suspendedAtLine: 4,
      effects: [{ kind: 'playScoreMarker', markerId: marker }],
    });
    expect(trial).not.toHaveProperty('continuation');
    expect(JSON.stringify(trial)).not.toContain('unpublished');
  });

  it('uses the exact handler, reports typed values and never retains state between trials', () => {
    const event = Object.freeze({
      ...defaultStudioBehaviorTrialEvent('spriteActivated'),
      spriteId: 'selected-sprite',
      spanId: 'recorded-span',
      frame: 3,
      tick: 310,
    });
    const parameters = Object.freeze({ marker });
    const request = Object.freeze({ source: sprite, scope: 'sprite' as const, event, parameters });
    const trial = evaluateStudioBehaviorTrial(request);
    expect(trial).toEqual({
      ok: true,
      event,
      parameters: { amount: 25, marker },
      handler: { line: 4, column: 1 },
      initialProperties: { visits: 0 },
      properties: { visits: 1 },
      effects: [
        { kind: 'setSpriteOpacity', spriteId: 'selected-sprite', percent: 26, line: 7, column: 5 },
        { kind: 'gotoScoreMarker', markerId: marker, line: 8, column: 5 },
      ],
    });
    expect(evaluateStudioBehaviorTrial(request)).toEqual(trial);
    expect(
      evaluateStudioBehaviorTrial({
        ...request,
        event: JSON.stringify({ ...event, input: 'touch' }),
        parameters: JSON.stringify(parameters),
      }),
    ).toMatchObject({ ok: true, properties: { visits: 1 }, effects: [] });
    expect(parameters).toEqual({ marker });
  });

  it('distinguishes an observed release from the last press in keyboard trials', () => {
    const source = {
      version: 4,
      source: `on spriteKey
  if keyPressed("KeyB") and lastKeyCode() == "KeyB" and lastKey() == "b" then
    set x of sprite to 88
  end if
end`,
    };
    const scope = 'sprite' as const;
    const event = { ...defaultStudioBehaviorTrialEvent('spriteKey'), phase: 'up' };
    const keyboard = { lastCode: 'KeyB', lastKey: 'b', heldCodes: ['KeyB'] };
    const request = { source, scope, event, keyboard };
    expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
      ok: true,
      keyboard,
      effects: [{ kind: 'setSpritePosition', x: 88 }],
    });
    expect(evaluateStudioBehaviorTrial({ ...request, keyboard: undefined })).toMatchObject({
      ok: true,
      keyboard: { lastKey: 'a', lastCode: 'KeyA', heldCodes: [] },
      effects: [],
    });
    for (const override of [
      { heldCodes: ['KeyB', 'KeyB'] },
      { heldCodes: ['KeyA'] },
      { heldCodes: ['KeyXX'] },
      { heldCodes: null },
      { lastKey: 'word' },
      { lastCode: '' },
      { extra: 1 },
    ]) {
      expect(
        evaluateStudioBehaviorTrial({ ...request, keyboard: { ...keyboard, ...override } }),
      ).toMatchObject({ ok: false, stage: 'parameters' });
    }
    expect(
      evaluateStudioBehaviorTrial({ ...request, event: { ...event, phase: 'down' } }),
    ).toMatchObject({ ok: false, stage: 'parameters' });
    expect(
      evaluateStudioBehaviorTrial({ ...request, event: { ...event, repeat: true } }),
    ).toMatchObject({ ok: false, stage: 'event' });
    const background = { ...defaultStudioBehaviorTrialEvent('movieKey'), key: ' ', code: 'Space' };
    expect(parseStudioBehaviorTrialEvent(background, 'movie')).toEqual({
      ok: true,
      event: background,
    });
    for (const field of [
      { castId: 'wrong' },
      { key: '' },
      { code: 'wrong' },
      { meta: 1 },
      { button: 'primary' },
    ]) {
      expect(parseStudioBehaviorTrialEvent({ ...background, ...field }, 'movie')).toMatchObject({
        ok: false,
      });
    }
    const cancel = { ...background, key: '', code: '', phase: 'cancel' };
    expect(parseStudioBehaviorTrialEvent(cancel, 'movie')).toEqual({ ok: true, event: cancel });
    expect(
      parseStudioBehaviorTrialEvent({ ...cancel, spriteId: 'x', castId: 'y' }, 'movie'),
    ).toMatchObject({ ok: false, path: 'event.spriteId' });
  });

  it('accepts defaults and captured events for every Studio handler kind', () => {
    expect(studioBehaviorTrialEventKinds('frame')).toEqual([
      'framePrepared',
      'frameEntered',
      'frameExited',
      'frameMessage',
      'framePointer',
      'frameKey',
      'frameCuePassed',
      'frameMediaEnded',
    ]);
    expect(studioBehaviorTrialEventKinds('movie')).toEqual([
      'moviePrepared',
      'movieStarted',
      'movieStopped',
      'movieMessage',
      'timer',
      'timeOut',
      'primaryPointer',
      'moviePointer',
      'primaryKey',
      'movieKey',
      'hotspotEnter',
      'hotspotExit',
      'hotspotClick',
      'nodeEnter',
      'nodeExit',
      'cuePassed',
      'mediaEnded',
    ]);
    expect(studioBehaviorTrialEventKinds('scene')).toEqual([
      'scenePrepared',
      'sceneEntered',
      'sceneExited',
    ]);
    expect(studioBehaviorTrialEventKinds('sprite')).toEqual([
      'spriteEntered',
      'spriteStep',
      'spriteExited',
      'spriteActivated',
      'spriteMessage',
      'spriteContact',
      'spriteContactBegin',
      'spriteContactImpact',
      'spriteContactEnd',
      'spriteTimer',
      'spritePointer',
      'spriteKey',
      'spriteHotspotEnter',
      'spriteHotspotExit',
      'spriteHotspotClick',
      'spriteNodeEnter',
      'spriteNodeExit',
      'spriteCuePassed',
      'spriteMediaEnded',
    ]);
    for (const scope of ['frame', 'sprite', 'movie', 'scene', 'cast'] as const) {
      for (const kind of studioBehaviorTrialEventKinds(scope)) {
        const event = defaultStudioBehaviorTrialEvent(kind);
        expect(parseStudioBehaviorTrialEvent(event, scope)).toEqual({ ok: true, event });
        expect(
          evaluateStudioBehaviorTrial({
            source: { source: `on ${kind}\nend`, version: 4 },
            project: isStudioPanoramaEvent(kind) ? panoramaTrialProject() : undefined,
            scope,
            event,
          }),
        ).toMatchObject({ ok: true, event, effects: [] });
      }
    }
    const event = {
      ...defaultStudioBehaviorTrialEvent('spriteContactImpact'),
      normalImpulseMilliNs: 1750,
      bodyId: 'captured-body',
      contactId: 'captured-contact',
    };
    const source = {
      version: 4,
      source: `on spriteContactImpact
  if event.normalImpulseMilliNs >= 1500 then
    apply impulse 1 4 to body event.bodyId
    signal score event.contactId
  end if
end`,
    };
    expect(evaluateStudioBehaviorTrial({ source, scope: 'sprite', event })).toMatchObject({
      ok: true,
      event,
      effects: [
        { kind: 'physics', command: { kind: 'impulse', bodyId: 'captured-body', x: 1, y: 4 } },
        { kind: 'signalScore', signal: 'captured-contact' },
      ],
    });
  });

  it('proposes ordered timer changes in isolation while preserving a delayed sprite callback', () => {
    const event = Object.freeze({
      ...defaultStudioBehaviorTrialEvent('spriteTimer'),
      dueTick: 240,
      tick: 270,
      iteration: 3,
      repeating: true,
      persistent: true,
      timerName: 'pulse',
      periodMs: 40,
      senderSpriteId: '',
    });
    const source = {
      version: 4,
      source: `parameter recipient as text
on spriteTimer
  set period of timer event.timerName to event.periodMs + 1 ms
  start timer "done" after 250 ms to sprite recipient persistent
  start timer "update" every 10 ms
  cancel timer event.timerName
  set timeout to 1000 ms using keyboard
  cancel timeout
end`,
    };
    const input = {
      scope: 'sprite' as const,
      source,
      parameters: { recipient: marker },
      event: JSON.stringify(event),
    };
    const trial = evaluateStudioBehaviorTrial(input);
    expect(trial).toMatchObject({
      ok: true,
      event,
      effects: [
        { kind: 'setTimerPeriod', name: 'pulse', periodMs: 41 },
        {
          kind: 'startTimer',
          name: 'done',
          periodMs: 250,
          repeating: false,
          persistent: true,
          spriteId: marker,
        },
        { kind: 'startTimer', name: 'update', periodMs: 10, repeating: true, persistent: false },
        { kind: 'cancelTimer', name: 'pulse' },
        { kind: 'setTimeout', periodMs: 1000, activity: 'keyboard' },
        { kind: 'cancelTimeout' },
      ],
    });
    expect(evaluateStudioBehaviorTrial(input)).toEqual(trial);
  });

  it('accepts pointer callbacks with signed coordinates, text positions and explicit propagation', () => {
    const event = {
      ...defaultStudioBehaviorTrialEvent('castPointer'),
      phase: 'drag',
      x: -1_000_000,
      y: 1_000_000,
      shift: true,
      ctrl: true,
      charIndex: 9,
      wordIndex: 3,
      lineIndex: 2,
    };
    const source = {
      version: 4,
      source: `on castPointer
  if event.phase == "drag" and event.shift and event.x < 0 then
    set opacity of sprite to event.charIndex
    pass
  end if
  stopEvent
end`,
    };
    const request = { scope: 'cast' as const, source };
    expect(evaluateStudioBehaviorTrial({ ...request, event: JSON.stringify(event) })).toMatchObject(
      {
        ok: true,
        event,
        propagation: 'pass',
        effects: [{ kind: 'setSpriteOpacity', spriteId: 'test-sprite', percent: 9 }],
      },
    );
    expect(
      evaluateStudioBehaviorTrial({ ...request, event: { ...event, shift: false } }),
    ).toMatchObject({
      ok: true,
      propagation: 'stopEvent',
      effects: [],
    });
  });

  it('validates background IDs, required modifiers and complete text hits in pointer trials', () => {
    const event = defaultStudioBehaviorTrialEvent('spritePointer');
    const max = BEHAVIOR_LIMITS.studioPointerCoordinate;
    for (const [field, value] of [
      ['spriteId', ''],
      ['castId', ''],
      ['spanId', undefined],
      ['bodyId', undefined],
      ['phase', 'click'],
      ['pointerType', 'keyboard'],
      ['button', 'right'],
      ['x', -max - 1],
      ['y', max + 1],
      ['x', 0.25],
      ['shift', 'true'],
      ['ctrl', 1],
      ['alt', null],
      ['meta', undefined],
      ['charIndex', -1],
      ['wordIndex', 1],
      ['lineIndex', max + 1],
      ['charIndex', undefined],
    ] as const)
      expect(parseStudioBehaviorTrialEvent({ ...event, [field]: value }, 'sprite')).toMatchObject({
        ok: false,
        path: `event.${field}`,
      });
    for (const kind of ['primaryPointer', 'moviePointer', 'framePointer'] as const) {
      const scope = kind === 'framePointer' ? 'frame' : 'movie';
      const background = defaultStudioBehaviorTrialEvent(kind);
      expect(background).toMatchObject({
        spriteId: '',
        castId: '',
        spanId: '',
        bodyId: '',
        charIndex: 0,
        wordIndex: 0,
        lineIndex: 0,
      });
      expect(parseStudioBehaviorTrialEvent({ ...background, spriteId: 's' }, scope)).toMatchObject({
        ok: false,
        path: 'event.castId',
      });
      expect(parseStudioBehaviorTrialEvent({ ...background, bodyId: 'b' }, scope)).toMatchObject({
        ok: false,
        path: 'event.bodyId',
      });
      expect(
        parseStudioBehaviorTrialEvent(
          { ...background, charIndex: 1, wordIndex: 1, lineIndex: 1 },
          scope,
        ),
      ).toMatchObject({ ok: false, path: 'event.charIndex' });
      const targeted = { ...background, spriteId: 's', castId: 'member' };
      expect(parseStudioBehaviorTrialEvent(targeted, scope)).toEqual({ ok: true, event: targeted });
    }
  });

  it('checks timer fields, activity filters and bounds without assuming the due tick equals the delivery tick', () => {
    const timer = defaultStudioBehaviorTrialEvent('timer');
    const timeout = defaultStudioBehaviorTrialEvent('timeOut');
    for (const [field, value] of [
      ['timerName', 'bad\nname'],
      ['timerName', 'a'.repeat(BEHAVIOR_LIMITS.messageLength + 1)],
      ['periodMs', 0],
      ['periodMs', BEHAVIOR_LIMITS.studioTimerPeriodMs + 1],
      ['dueTick', 0],
      ['dueTick', timer.tick + 1],
      ['iteration', 0],
      ['iteration', 1.5],
      ['iteration', BEHAVIOR_LIMITS.studioTimerFirings + 1],
      ['senderBindingId', ''],
      ['senderSpriteId', undefined],
      ['repeating', 'true'],
      ['persistent', 1],
      ['spriteId', 'not-a-sprite-event'],
      ['activity', 'keyboard'],
    ] as const)
      expect(parseStudioBehaviorTrialEvent({ ...timer, [field]: value }, 'movie')).toMatchObject({
        ok: false,
        path: `event.${field}`,
      });
    for (const activity of ['keyboard', 'pointer', 'both']) {
      const event = {
        ...timeout,
        activity,
        dueTick: 1,
        iteration: BEHAVIOR_LIMITS.studioTimerFirings,
        periodMs: BEHAVIOR_LIMITS.studioTimerPeriodMs,
      };
      expect(parseStudioBehaviorTrialEvent(event, 'movie')).toStrictEqual({ ok: true, event });
    }
    expect(parseStudioBehaviorTrialEvent({ ...timeout, activity: 'touch' }, 'movie')).toMatchObject(
      {
        ok: false,
        path: 'event.activity',
      },
    );
    expect(
      parseStudioBehaviorTrialEvent({ ...timeout, timerName: 'wrong' }, 'movie'),
    ).toMatchObject({
      ok: false,
      path: 'event.timerName',
    });
    expect(parseStudioBehaviorTrialEvent(timer, 'sprite')).toMatchObject({
      ok: false,
      path: 'event.kind',
    });
  });

  it('replays a saved message handler in isolation and validates its recorded fields', () => {
    const event = {
      ...defaultStudioBehaviorTrialEvent('spriteMessage'),
      message: 'show-result',
      senderSpriteId: '',
    };
    const source = {
      version: 4,
      source: `on spriteMessage
  if event.message == "show-result" then
    set opacity of sprite to 60
  end if
end`,
    };
    expect(evaluateStudioBehaviorTrial({ source, scope: 'sprite', event })).toMatchObject({
      ok: true,
      event,
      effects: [{ kind: 'setSpriteOpacity', spriteId: 'test-sprite', percent: 60 }],
    });
    expect(
      parseStudioBehaviorTrialEvent({ ...event, message: 'contains\nnewline' }, 'sprite'),
    ).toMatchObject({ ok: false, path: 'event.message' });
    expect(
      parseStudioBehaviorTrialEvent({ ...event, senderBindingId: '' }, 'sprite'),
    ).toMatchObject({ ok: false, path: 'event.senderBindingId' });
  });

  it('retains the declared payload type in a trial and leaves older messages unchanged', () => {
    const message = defaultStudioBehaviorTrialEvent('spriteMessage');
    const source = {
      version: 4,
      source: 'on spriteMessage\n  signal score event.payloadType\nend',
    };
    for (const payload of [
      undefined,
      { type: 'number', value: -7 },
      { type: 'decimal', value: 3 },
      { type: 'text', value: '' },
      { type: 'boolean', value: false },
    ]) {
      const event = { ...message, ...(payload && { payload }) };
      const trial = evaluateStudioBehaviorTrial({
        source,
        scope: 'sprite',
        event: JSON.stringify(event),
      });
      expect(trial).toMatchObject({
        ok: true,
        effects: [{ kind: 'signalScore', signal: payload?.type ?? 'none' }],
      });
      if (trial.ok) expect(trial.event).toStrictEqual(event);
    }
  });

  it('rejects malformed or misplaced payloads, including nested accessors, without executing them', () => {
    const message = defaultStudioBehaviorTrialEvent('spriteMessage');
    const read = vi.fn();
    for (const payload of [
      undefined,
      null,
      { type: 'number', value: 0.1 },
      { type: 'number', value: Number.MAX_SAFE_INTEGER + 1 },
      { type: 'decimal', value: Infinity },
      { type: 'text', value: false },
      { type: 'boolean', value: 'false' },
      { type: 'boolean', value: true, extra: 1 },
      { type: 'list', value: [] },
      '{"type":"text","value":"hello"}',
      Object.defineProperty({ type: 'text' }, 'value', { enumerable: true, get: read }),
    ]) {
      expect(parseStudioBehaviorTrialEvent({ ...message, payload }, 'sprite')).toMatchObject({
        ok: false,
        path: 'event.payload',
      });
    }
    expect(read).not.toHaveBeenCalled();
    expect(
      parseStudioBehaviorTrialEvent(
        {
          ...message,
          payload: { type: 'text', value: 'x'.repeat(BEHAVIOR_LIMITS.sourceLength + 1) },
        },
        'sprite',
      ),
    ).toMatchObject({ ok: false, path: 'event.payload', diagnostic: { code: 'limit' } });
    expect(
      parseStudioBehaviorTrialEvent(
        {
          ...defaultStudioBehaviorTrialEvent('spriteActivated'),
          payload: { type: 'text', value: 'hi' },
        },
        'sprite',
      ),
    ).toMatchObject({ ok: false, path: 'event.payload' });
  });

  it('preserves ordered message arguments and captures listeners only when the handler needs them', () => {
    const args = [
      { type: 'number', value: 2 },
      { type: 'text', value: 'ready' },
      { type: 'boolean', value: false },
    ];
    const listenerSpriteIds = ['00000000-0000-4000-8000-000000000033', marker];
    const request = {
      scope: 'sprite' as const,
      source: {
        version: 4,
        source: `property heard as boolean = false
on spriteMessage
  if event.argumentCount == 3 then
    send "bump" to all sprites with event.numberValue, textArgument(2), booleanArgument(3) after 5 ticks into heard
  end if
end`,
      },
      event: { ...defaultStudioBehaviorTrialEvent('spriteMessage'), args },
    };
    const trial = evaluateStudioBehaviorTrial({ ...request, listenerSpriteIds });
    expect(trial).toMatchObject({
      ok: true,
      event: { args },
      listenerSpriteIds,
      properties: { heard: true },
      effects: [
        {
          kind: 'spriteBroadcast',
          spriteIds: listenerSpriteIds,
          name: 'bump',
          args,
          delayTicks: 5,
        },
      ],
    });
    expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
      ok: true,
      listenerSpriteIds: [],
      properties: { heard: false },
    });
    const skipped = evaluateStudioBehaviorTrial({
      ...request,
      listenerSpriteIds,
      event: defaultStudioBehaviorTrialEvent('spriteMessage'),
    });
    expect(skipped).toMatchObject({ ok: true, effects: [] });
    expect(skipped).not.toHaveProperty('listenerSpriteIds');
  });

  it('validates argument and listener arrays before a trial without reading accessors', () => {
    const event = defaultStudioBehaviorTrialEvent('spriteMessage');
    const payload = { type: 'text', value: 'x' };
    const read = vi.fn();
    const wrapped = Object.defineProperty([payload, payload], '1', { enumerable: true, get: read });
    const maximum = Array.from({ length: BEHAVIOR_LIMITS.spriteMessageArguments }, () => payload);
    expect(parseStudioBehaviorTrialEvent({ ...event, args: maximum }, 'sprite')).toMatchObject({
      ok: true,
    });
    for (const fields of [
      { args: [] },
      { args: [payload] },
      { args: [payload, payload], payload },
      { args: [...maximum, payload] },
      { args: wrapped },
      { args: [payload, { type: 'text', value: 'x'.repeat(BEHAVIOR_LIMITS.sourceLength) }] },
    ])
      expect(parseStudioBehaviorTrialEvent({ ...event, ...fields }, 'sprite')).toMatchObject({
        ok: false,
        path: 'event.args',
      });
    expect(
      parseStudioBehaviorTrialEvent(
        { ...event, args: [payload, { type: 'number', value: '1' }] },
        'sprite',
      ),
    ).toMatchObject({ ok: false, path: 'event.args.1' });
    const source = { version: 4, source: 'on spriteMessage\nend' };
    for (const listenerSpriteIds of [
      null,
      '[]',
      [marker, marker],
      ['bad-id'],
      wrapped,
      Array(BEHAVIOR_LIMITS.spriteMessageListeners + 1).fill(marker),
    ])
      expect(
        evaluateStudioBehaviorTrial({ scope: 'sprite', event, source, listenerSpriteIds }),
      ).toMatchObject({
        ok: false,
        stage: 'parameters',
        path: 'listenerSpriteIds',
      });
    expect(read).not.toHaveBeenCalled();
  });

  it('previews ordered group deliveries with the same typed payload and delay for each occurrence', () => {
    const left = '00000000-0000-4000-8000-000000000033';
    const right = '00000000-0000-4000-8000-000000000044';
    const source = {
      version: 4,
      source: `parameter left as text
parameter right as text
on spriteMessage
  send "bump" to sprites [left, right, left] with event.numberValue after 10 ticks
end`,
    };
    const payload = { type: 'number', value: 2 };
    const request = {
      source,
      scope: 'sprite' as const,
      parameters: { left, right },
      event: { ...defaultStudioBehaviorTrialEvent('spriteMessage'), payload },
    };
    expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
      ok: true,
      effects: [left, right, left].map((spriteId) => ({
        kind: 'spriteSend',
        name: 'bump',
        spriteId,
        payload,
        delayTicks: 10,
      })),
    });
    expect(
      evaluateStudioBehaviorTrial({
        ...request,
        event: {
          ...request.event,
          payload: { type: 'decimal', value: 2 },
        },
      }),
    ).toMatchObject({ ok: false, stage: 'evaluate' });
  });

  it('reports the failing event field and leaves accessors unread', () => {
    const activation = defaultStudioBehaviorTrialEvent('spriteActivated');
    const contact = defaultStudioBehaviorTrialEvent('spriteContactEnd');
    expect(parseStudioBehaviorTrialEvent(activation, 'frame')).toMatchObject({
      ok: false,
      path: 'event.kind',
      diagnostic: { code: 'context' },
    });
    for (const [event, field] of [
      [{ ...activation, frame: 1.5 }, 'frame'],
      [{ ...activation, tick: Number.MAX_SAFE_INTEGER + 1 }, 'tick'],
      [{ ...activation, input: 'mouse' }, 'input'],
      [{ ...activation, otherBodyId: 'outside' }, 'otherBodyId'],
      [{ ...contact, contactKind: 'begin' }, 'contactKind'],
      [{ ...contact, normalImpulseMilliNs: 10 }, 'normalImpulseMilliNs'],
    ]) {
      expect(parseStudioBehaviorTrialEvent(event, 'sprite')).toMatchObject({
        ok: false,
        path: `event.${field}`,
        diagnostic: { code: 'type' },
      });
    }
    const callback = vi.fn();
    const wrapped = Object.defineProperty({ ...activation }, 'spriteId', {
      enumerable: true,
      get: callback,
    });
    expect(parseStudioBehaviorTrialEvent(wrapped, 'sprite')).toMatchObject({
      ok: false,
      path: 'event',
    });
    expect(callback).not.toHaveBeenCalled();
  });

  it('keeps compile, missing handler, binding, runtime and budget diagnostics distinct', () => {
    const request: StudioBehaviorTrialInput = {
      scope: 'sprite',
      source: sprite,
      event: defaultStudioBehaviorTrialEvent('spriteActivated'),
    };
    expect(
      evaluateStudioBehaviorTrial({ ...request, source: { ...sprite, version: 3 } }),
    ).toMatchObject({
      ok: false,
      stage: 'compile',
      diagnostic: { code: 'version' },
    });
    expect(
      evaluateStudioBehaviorTrial({
        ...request,
        event: defaultStudioBehaviorTrialEvent('spriteExited'),
      }),
    ).toMatchObject({
      ok: false,
      stage: 'handler',
      diagnostic: { code: 'context' },
    });
    expect(evaluateStudioBehaviorTrial(request)).toMatchObject({
      ok: false,
      stage: 'parameters',
      diagnostic: { code: 'binding', line: 2 },
    });
    expect(
      evaluateStudioBehaviorTrial({ ...request, parameters: { amount: 'one', marker } }),
    ).toMatchObject({
      ok: false,
      stage: 'parameters',
      diagnostic: { code: 'binding', line: 1 },
    });
    expect(
      evaluateStudioBehaviorTrial({ ...request, parameters: { amount: 100, marker } }),
    ).toMatchObject({
      ok: false,
      stage: 'evaluate',
      diagnostic: { code: 'limit', line: 7 },
    });
    const overBudget = {
      version: 4,
      source:
        'on spriteActivated\n  repeat 32\n    signal score "x"\n  end repeat\n  signal score "y"\nend',
    };
    const failed = evaluateStudioBehaviorTrial({ ...request, source: overBudget });
    expect(failed).toMatchObject({ ok: false, stage: 'evaluate', diagnostic: { code: 'limit' } });
    expect(failed).not.toHaveProperty('effects');
    expect(evaluateStudioBehaviorTrial({ ...request, parameters: { marker } }).ok).toBe(true);
  });
});
