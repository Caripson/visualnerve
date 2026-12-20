import { expect, it } from 'vitest';
import {
  compileStudioBehavior,
  isStudioPointerData,
  runBehavior,
  studioPointerPhasesForProgram,
  type BehaviorStudioEvent,
  type BehaviorStudioScope,
} from '../src/behaviors/language';
import { studioPointerEvents, studioPointerPhases } from '../src/behaviors/language-contract';

const hit = {
  phase: 'down',
  pointerType: 'pen',
  button: 'secondary',
  x: -37,
  y: 60,
  shift: false,
  ctrl: true,
  alt: true,
  meta: false,
  charIndex: 4,
  wordIndex: 2,
  lineIndex: 1,
} as const;
const target = {
  spriteId: 'card',
  spanId: 'active',
  castId: 'title',
  bodyId: '',
  sceneId: 'intro',
  frame: 4,
  tick: 24,
  arrivalOrdinal: 1,
};

function compile(source: string, scope: BehaviorStudioScope = 'sprite') {
  const result = compileStudioBehavior(source, 4, scope);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it.each(studioPointerEvents)(
  'exposes typed Stage, text, modifier and placement data to %s',
  (kind) => {
    const scope =
      kind === 'primaryPointer' || kind === 'moviePointer'
        ? 'movie'
        : kind === 'framePointer'
          ? 'frame'
          : kind === 'castPointer'
            ? 'cast'
            : 'sprite';
    const event = { ...target, ...hit, kind } satisfies BehaviorStudioEvent;
    const source = `on ${kind}
  if event.phase == "down" and event.pointerType == "pen" and event.button == "secondary" then
    if event.charIndex == 4 and event.wordIndex == 2 and event.lineIndex == 1 then
      if event.ctrl and event.alt and event.shift == false and event.meta == false then
        if event.x + event.y == 23 and event.spanId == "active" then
          signal score concat(event.castId, event.spriteId)
          pass
        end if
      end if
    end if
  end if
  stopEvent
end`;
    const program = compile(source, scope);
    expect(runBehavior(program, {}, event)).toMatchObject({
      ok: true,
      actions: [{ kind: 'signalScore', signal: 'titlecard' }],
      propagation: 'pass',
    });
    expect(runBehavior(program, {}, { ...event, shift: true })).toMatchObject({
      ok: true,
      actions: [],
      propagation: 'stopEvent',
    });
    expect(compileStudioBehavior(source, 4, 'scene').ok).toBe(false);
    for (const statement of [
      'signal score event.message',
      'signal score event.x',
      'signal score textArgument(1)',
    ]) {
      expect(compileStudioBehavior(`on ${kind}\n  ${statement}\nend`, 4, scope).ok).toBe(false);
    }
    expect(
      compileStudioBehavior(`on ${kind}\n  set opacity of sprite to 90\nend`, 4, scope).ok,
    ).toBe(scope === 'sprite' || scope === 'cast');
  },
);

it('preserves stopEvent and does not repeat pointer effects after a play marker return', () => {
  const code = compile(`parameter destination as text
on spritePointer
  stopEvent
  local originalTick as number = event.tick
  set opacity of sprite to 10
  play marker destination
  signal score asText(originalTick)
  pass
  signal score "unreachable"
end`);
  const event = { ...target, ...hit, kind: 'spritePointer' } satisfies BehaviorStudioEvent;
  const bindings = { destination: 'c0bf4708-5cc1-44ed-abff-193068dc6cfe' };
  const first = runBehavior(code, bindings, event);
  expect(first).toMatchObject({
    actions: [{ kind: 'setSpriteOpacity' }, { kind: 'playScoreMarker' }],
    propagation: 'stopEvent',
  });
  if (!first.ok || !first.continuation) throw new Error('Expected to resume the pointer handler.');
  const resumed = runBehavior(
    code,
    bindings,
    { ...event, tick: 40 },
    { continuation: first.continuation },
  );
  expect(resumed).toMatchObject({ actions: [{ signal: '24' }], propagation: 'stopEvent' });
  expect(resumed).not.toHaveProperty('continuation');
});

it('limits browser polling only for explicitly phase-guarded actions', () => {
  const phases = (body: string) =>
    studioPointerPhasesForProgram(compile('on spritePointer\n' + body + '\nend'));
  const down = 'if event.phase == "down" and event.shift then\n  pass\nend if';
  expect(phases(down + '\nif event.phase == "up" then\n  stopEvent\nend if')).toEqual(
    new Set(['down', 'up']),
  );
  for (const body of [
    'pass',
    down + '\nstopEvent',
    'if event.phase != "drag" then\npass\nend if',
    'if event.phase == "drag" then\npass\nelse\nstopEvent\nend if',
  ]) {
    expect(phases(body)).toEqual(new Set(studioPointerPhases));
  }
  expect(
    studioPointerPhasesForProgram(compile('on spriteActivated\n set opacity of sprite to 20\nend'))
      .size,
  ).toBe(0);
});

it('validates signed Stage pixels and rejects partial, mixed or out-of-range glyph positions', () => {
  const { charIndex, wordIndex, lineIndex, ...plain } = hit;
  expect(isStudioPointerData({ ...plain, x: 1_000_000, y: -1_000_000 })).toBe(true);
  expect(isStudioPointerData({ ...plain, charIndex, wordIndex, lineIndex })).toBe(true);
  expect(isStudioPointerData({ ...plain, charIndex: 0, wordIndex: 0, lineIndex: 0 })).toBe(true);
  for (const bad of [
    null,
    [],
    plain.x,
    { ...plain, charIndex },
    { ...hit, lineIndex: 0 },
    { ...hit, x: NaN },
    { ...hit, button: 'left' },
    { ...hit, ctrl: 'false' },
    { ...hit, wordIndex: 1_000_001 },
    { ...hit, phase: 'press' },
    { ...hit, x: 0.1 },
  ])
    expect(isStudioPointerData(bad)).toBe(false);
});

it('selects exact primary names, exposes the original event and preserves assignments with older variable names', () => {
  const program = compile(
    `property keyUpScript as text = ""
on primaryPointer
  signal score event.handler
end
on primaryPointer "new"
  set keyUpScript to "value"
  set mouseDownScript to concat(keyUpScript,"1")
  flushInputEvents()
  pass
end`,
    'movie',
  );
  const event = { ...hit, ...target, kind: 'primaryPointer' as const };
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: 'primaryPointer' }],
  });
  expect(runBehavior(program, {}, { ...event, handler: 'new' })).toMatchObject({
    ok: true,
    propagation: 'pass',
    actions: [
      { kind: 'setPrimaryScript', slot: 'mouseDownScript', handler: 'value1' },
      { kind: 'flushInputEvents' },
    ],
  });
});

it.each([
  'on primaryPointer "primaryPointer"\nend',
  'on primaryKey "gate"\nend\non primaryKey "gate"\nend',
  'on primaryPointer ""\nend',
  'on moviePointer "gate"\nend',
  'on movieKey\n  signal score event.handler\nend',
  'on movieKey\n  set keyUpScript to 42\nend',
  'on movieKey\n  set mouseDownScript to "  "\nend',
  'on startMovie\n  flushInputEvents(1)\nend',
  'on startMovie\n  flushInputEvents\nend',
])('rejects invalid routing syntax %s', (source) => {
  expect(compileStudioBehavior(source, 4, 'movie').ok).toBe(false);
});
