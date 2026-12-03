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
});
