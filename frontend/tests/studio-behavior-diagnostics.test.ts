import { describe, expect, it, vi } from 'vitest';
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

  it('accepts defaults and captured events for every Studio handler kind', () => {
    expect(studioBehaviorTrialEventKinds('frame')).toEqual([
      'framePrepared',
      'frameEntered',
      'frameExited',
    ]);
    expect(studioBehaviorTrialEventKinds('movie')).toEqual([
      'moviePrepared',
      'movieStarted',
      'movieStopped',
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
    ]);
    for (const scope of ['frame', 'sprite', 'movie', 'scene'] as const) {
      for (const kind of studioBehaviorTrialEventKinds(scope)) {
        const event = defaultStudioBehaviorTrialEvent(kind);
        expect(parseStudioBehaviorTrialEvent(event, scope)).toEqual({ ok: true, event });
        expect(
          evaluateStudioBehaviorTrial({
            source: { source: `on ${kind}\nend`, version: 4 },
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
