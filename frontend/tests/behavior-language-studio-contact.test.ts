import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_STUDIO_VERSION,
  behaviorHandlerLocation,
  compileBehavior,
  compileStudioBehavior,
  createBehaviorInstanceState,
  runBehavior,
  type BehaviorStudioEvent,
} from '../src/behaviors/language';

const contact = {
  kind: 'spriteContact',
  sceneId: 'bounce-demo',
  frame: 5,
  tick: 550,
  arrivalOrdinal: 6,
  spriteId: 'ball-sprite',
  spanId: 'ball-span',
  bodyId: 'ball',
  colliderId: 'circle',
  otherBodyId: 'floor',
  otherColliderId: 'rectangle',
} satisfies BehaviorStudioEvent;

describe('Studio sprite contact scripts', () => {
  it('counts contacts from typed fields and proposes bounded effects on the attached sprite', () => {
    const source = `parameter floor as text = "floor"
property bounces as number = 0
on spriteContact
  if event.sceneId == "bounce-demo" and event.spriteId == "ball-sprite" and event.spanId == "ball-span" and event.frame == 5 and event.tick >= 550 and event.arrivalOrdinal == 6 and event.bodyId == "ball" and event.colliderId == "circle" and event.otherBodyId == floor and event.otherColliderId == "rectangle" then
    set bounces to bounces + 1
    set opacity of sprite to 50 + bounces
    if bounces == 1 then
      signal score "first bounce"
    end if
  end if
end`;
    const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, 'sprite');
    if (!compiled.ok) throw new Error(compiled.error.message);
    const { program } = compiled;
    expect(program.contexts).toEqual(['studio-sprite']);
    expect(behaviorHandlerLocation(program, contact)).toEqual({ line: 3, column: 1 });
    const initial = createBehaviorInstanceState(program);
    expect(
      runBehavior(program, {}, { ...contact, otherBodyId: 'side-wall' }, { state: initial }),
    ).toEqual({
      ok: true,
      actions: [],
      state: { bounces: 0 },
    });
    const first = runBehavior(program, {}, contact, { state: initial });
    expect(first).toEqual({
      ok: true,
      actions: [
        { kind: 'setSpriteOpacity', spriteId: 'ball-sprite', percent: 51, line: 6, column: 5 },
        { kind: 'signalScore', signal: 'first bounce', line: 8, column: 7 },
      ],
      state: { bounces: 1 },
    });
    if (!first.ok) throw new Error(first.error.message);
    expect(runBehavior(program, {}, { ...contact, tick: 650 }, { state: first.state })).toEqual({
      ok: true,
      actions: [
        { kind: 'setSpriteOpacity', spriteId: 'ball-sprite', percent: 52, line: 6, column: 5 },
      ],
      state: { bounces: 2 },
    });
    expect(initial).toEqual({ bounces: 0 });
    expect(runBehavior(program, {}, { ...contact, kind: 'spriteEntered' })).toMatchObject({
      ok: true,
      actions: [],
    });
    expect(
      runBehavior(
        program,
        {},
        {
          ...contact,
          kind: 'spriteContactBegin',
          contactKind: 'begin',
          contactId: 'pair',
          normalImpulseMilliNs: 0,
        },
      ),
    ).toMatchObject({ state: { bounces: 1 } });
    expect(
      runBehavior(
        program,
        {},
        {
          ...contact,
          kind: 'spriteContactImpact',
          contactKind: 'impact',
          contactId: 'pair',
          normalImpulseMilliNs: 1000,
        },
      ),
    ).toMatchObject({ actions: [], state: { bounces: 0 } });
  });

  it('keeps contact handlers and read-only contact identifiers in their sprite scope', () => {
    const source = 'on spriteContact\n  signal score event.otherBodyId\nend';
    expect(compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, 'frame')).toMatchObject({
      ok: false,
      error: { code: 'context', line: 1 },
    });
    expect(
      compileStudioBehavior('on spriteEntered\n  signal score event.colliderId\nend'),
    ).toMatchObject({ ok: false, error: { code: 'context', line: 2 } });
    expect(
      compileStudioBehavior('on spriteContact\n  set event.bodyId to "another body"\nend'),
    ).toMatchObject({
      ok: false,
      error: { code: 'context', line: 2, message: expect.stringContaining('read-only') },
    });
    expect(
      compileStudioBehavior('on spriteContact\n  set opacity of sprite to event.bodyId\nend'),
    ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
    expect(compileBehavior(source, 3)).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 1 },
    });
    expect(compileBehavior(source, 4)).toMatchObject({ ok: false, error: { code: 'version' } });
  });

  it('distinguishes contact phases and exposes contact filters and canonical color', () => {
    const source = `property hits as number = 0
on spriteContactBegin
  if event.contactKind == "begin" and event.normalImpulseMilliNs == 0 then
    signal score "touch"
  end if
end
on spriteContactImpact
  if event.contactId == "circle-floor" and event.normalImpulseMilliNs >= 1500 then
    set hits to hits + 1
    set color of sprite to "#0BCDEF"
    apply impulse 1 -2 to body event.bodyId
  end if
end
on spriteContactEnd
  if event.contactKind == "end" and event.normalImpulseMilliNs == 0 then
    signal score "separated"
  end if
end`;
    const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, 'sprite');
    if (!compiled.ok) throw new Error(compiled.error.message);
    const base = { ...contact, contactId: 'circle-floor', normalImpulseMilliNs: 1500 };
    expect(
      runBehavior(
        compiled.program,
        {},
        { ...base, kind: 'spriteContactBegin', contactKind: 'begin' },
      ),
    ).toMatchObject({ actions: [{ kind: 'signalScore', signal: 'touch' }], state: { hits: 0 } });
    expect(
      runBehavior(
        compiled.program,
        {},
        { ...base, kind: 'spriteContactImpact', contactKind: 'impact', normalImpulseMilliNs: 1499 },
      ),
    ).toMatchObject({ actions: [], state: { hits: 0 } });
    expect(
      runBehavior(
        compiled.program,
        {},
        { ...base, kind: 'spriteContactImpact', contactKind: 'impact' },
      ),
    ).toMatchObject({
      actions: [
        { kind: 'setSpriteColor', spriteId: 'ball-sprite', color: '#0bcdef', line: 10, column: 5 },
        {
          kind: 'physics',
          command: { kind: 'impulse', bodyId: 'ball', x: 1, y: -2 },
          line: 11,
          column: 5,
        },
      ],
      state: { hits: 1 },
    });
    expect(
      runBehavior(compiled.program, {}, { ...base, kind: 'spriteContactEnd', contactKind: 'end' }),
    ).toMatchObject({
      actions: [{ kind: 'signalScore', signal: 'separated' }],
      state: { hits: 0 },
    });
    expect(
      compileStudioBehavior('on spriteContact\nend\non spriteContactBegin\nend'),
    ).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 3 },
    });
  });

  it('allows typed force and velocity on frames, rejects invalid inputs, and uses the existing action budget', () => {
    const source = `parameter ball as text = "ball"
parameter strength as number = 3
on frameEntered
  apply force strength + 1 -2 to body ball
  set velocity 0 7 of body ball
  set velocity 1 4 angular -5 of body ball
end`;
    const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, 'frame');
    if (!compiled.ok) throw new Error(compiled.error.message);
    const frame = {
      kind: 'frameEntered',
      sceneId: 'launch',
      frame: 2,
      tick: 200,
      arrivalOrdinal: 3,
    } as const;
    expect(runBehavior(compiled.program, {}, frame)).toMatchObject({
      ok: true,
      actions: [
        { kind: 'physics', command: { kind: 'force', bodyId: 'ball', x: 4, y: -2 } },
        { kind: 'physics', command: { kind: 'velocity', bodyId: 'ball', x: 0, y: 7 } },
        {
          kind: 'physics',
          command: { kind: 'velocity', bodyId: 'ball', x: 1, y: 4, angularRadps: -5 },
        },
      ],
    });
    expect(
      compileStudioBehavior('on frameEntered\n  set color of sprite to "#ff0000"\nend'),
    ).toMatchObject({ ok: false, error: { code: 'context', line: 2 } });
    expect(
      compileStudioBehavior('on frameEntered\n  apply force "strong" 2 to body "ball"\nend'),
    ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
    expect(
      compileStudioBehavior('on spriteContactImpact\n  set color of sprite to "red"\nend'),
    ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
    expect(compileBehavior('on run\n  apply impulse 1 2 to body "ball"\nend', 3)).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 2 },
    });
    const excessive = compileStudioBehavior(
      `on frameEntered\n${'  apply impulse 1 2 to body "ball"\n'.repeat(33)}end`,
    );
    if (!excessive.ok) throw new Error(excessive.error.message);
    expect(runBehavior(excessive.program, {}, frame)).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 34 },
    });
  });

  it('accepts fractional physics vectors from literals, declared parameters and locals', () => {
    const source = `parameter ball as text = "ball"
parameter speed as decimal = 0.75
on frameEntered
  local sideways as decimal = -0.5
  apply impulse 1.25 sideways to body ball
  apply force speed -2 to body ball
  set velocity 0 speed angular sideways of body ball
end`;
    const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, 'frame');
    if (!compiled.ok) throw new Error(compiled.error.message);
    expect(
      runBehavior(
        compiled.program,
        { speed: 0.625 },
        {
          kind: 'frameEntered',
          sceneId: 'launch',
          frame: 2,
          tick: 200,
          arrivalOrdinal: 3,
        },
      ),
    ).toMatchObject({
      ok: true,
      actions: [
        { kind: 'physics', command: { kind: 'impulse', bodyId: 'ball', x: 1.25, y: -0.5 } },
        { kind: 'physics', command: { kind: 'force', bodyId: 'ball', x: 0.625, y: -2 } },
        {
          kind: 'physics',
          command: { kind: 'velocity', bodyId: 'ball', x: 0, y: 0.625, angularRadps: -0.5 },
        },
      ],
    });
  });

  it('proposes typed captured-body membership commands in Studio handlers', () => {
    const source = `parameter ball as text = "captured-ball"
on frameEntered
  add body ball
  remove body "captured-floor"
end`;
    const compiled = compileStudioBehavior(source, BEHAVIOR_STUDIO_VERSION, 'frame');
    if (!compiled.ok) throw new Error(compiled.error.message);
    const frame = {
      kind: 'frameEntered',
      sceneId: 'room',
      frame: 2,
      tick: 200,
      arrivalOrdinal: 3,
    } as const;
    expect(runBehavior(compiled.program, {}, frame)).toMatchObject({
      ok: true,
      actions: [
        { kind: 'physics', command: { kind: 'add', bodyId: 'captured-ball' }, line: 3, column: 3 },
        {
          kind: 'physics',
          command: { kind: 'remove', bodyId: 'captured-floor' },
          line: 4,
          column: 3,
        },
      ],
    });
    const cleanup = compileStudioBehavior(
      'on spriteContactEnd\n  remove body event.otherBodyId\nend',
      4,
      'sprite',
    );
    if (!cleanup.ok) throw new Error(cleanup.error.message);
    expect(
      runBehavior(
        cleanup.program,
        {},
        {
          ...contact,
          kind: 'spriteContactEnd',
          contactId: 'pair',
          contactKind: 'end',
          normalImpulseMilliNs: 0,
        },
      ),
    ).toMatchObject({
      actions: [{ kind: 'physics', command: { kind: 'remove', bodyId: 'floor' } }],
    });
    expect(compileStudioBehavior('on frameEntered\n  add body 2\nend')).toMatchObject({
      ok: false,
      error: { code: 'type', line: 2 },
    });
    expect(compileStudioBehavior('on frameEntered\n  remove body ""\nend')).toMatchObject({
      ok: false,
      error: { code: 'type', line: 2 },
    });
    expect(compileBehavior('on run\n  add body "captured-ball"\nend', 3)).toMatchObject({
      ok: false,
      error: { code: 'syntax', line: 2 },
    });
  });
});
