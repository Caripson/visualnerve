import { expect, it } from 'vitest';
import {
  compileStudioBehavior,
  isStudioKeyCode,
  isStudioKeyData,
  isStudioKeyboardState,
  runBehavior,
  type BehaviorStudioEvent,
  type StudioKeyData,
} from '../src/behaviors/language';
import { studioKeyEvents } from '../src/behaviors/language-contract';

const down = {
  phase: 'down',
  key: 'Å',
  code: 'BracketLeft',
  repeat: true,
  shift: true,
  ctrl: false,
  alt: false,
  meta: false,
} satisfies StudioKeyData;
const cancel = {
  ...down,
  phase: 'cancel',
  key: '',
  code: '',
  repeat: false,
  shift: false,
} satisfies StudioKeyData;
const placement = {
  spriteId: 'hero',
  spanId: 'onstage',
  castId: 'knight',
  bodyId: '',
  sceneId: 'intro',
  frame: 4,
  tick: 24,
  arrivalOrdinal: 1,
};
const step = { ...placement, kind: 'spriteStep' } as const;
const keyboard = { heldCodes: ['ShiftLeft', 'BracketLeft'], lastCode: 'BracketLeft', lastKey: 'Å' };

function compile(
  source: string,
  definitions: { id: string; version: number; source: string }[] = [],
) {
  const result = compileStudioBehavior(source, 4, 'sprite', definitions);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it.each(studioKeyEvents)(
  'exposes layout, physical key, modifiers, focus and propagation in %s',
  (kind) => {
    const scope =
      kind === 'primaryKey' || kind === 'movieKey'
        ? 'movie'
        : kind === 'frameKey'
          ? 'frame'
          : kind === 'castKey'
            ? 'cast'
            : 'sprite';
    const event = { ...placement, ...down, kind } satisfies BehaviorStudioEvent;
    const source = `on ${kind}
  if event.phase == "down" and event.key == "Å" and event.code == "BracketLeft" then
    if event.repeat and event.shift and event.ctrl == false and event.alt == false and event.meta == false then
      if event.spanId == "onstage" and event.frame == 4 then
        signal score concat(event.castId, event.spriteId)
        pass
      end if
    end if
  end if
  stopEvent
end`;
    const result = compileStudioBehavior(source, 4, scope);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.program.usesKeyboard).toBeUndefined();
    expect(runBehavior(result.program, {}, event)).toMatchObject({
      ok: true,
      actions: [{ kind: 'signalScore', signal: 'knighthero' }],
      propagation: 'pass',
    });
    expect(runBehavior(result.program, {}, { ...event, phase: 'up', repeat: false })).toMatchObject(
      {
        ok: true,
        actions: [],
        propagation: 'stopEvent',
      },
    );
    expect(runBehavior(result.program, {}, { ...event, phase: 'up' })).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
    expect(compileStudioBehavior(source, 4, 'scene').ok).toBe(false);
    for (const statement of [
      'signal score event.pointerType',
      'signal score event.message',
      'signal score asText(event.charIndex)',
    ])
      expect(compileStudioBehavior(`on ${kind}\n ${statement}\nend`, 4, scope).ok).toBe(false);
    expect(compileStudioBehavior(`on ${kind}\n set x of sprite to 1\nend`, 4, scope).ok).toBe(
      scope === 'sprite' || scope === 'cast',
    );
  },
);

it('validates physical codes separately from printable characters, named keys and release flags', () => {
  for (const [key, code] of [
    [' ', 'Space'],
    ['Enter', 'NumpadEnter'],
    ['F24', 'F24'],
    ['ArrowDown', 'ArrowDown'],
    ['ß', 'Minus'],
    ['😀', 'KeyQ'],
    ['Dead', 'Quote'],
    ['Shift', 'ShiftRight'],
    ['AltGraph', 'AltRight'],
    ['Control', 'ControlLeft'],
    ['Meta', 'MetaRight'],
    ['₩', 'IntlYen'],
    ['HangulMode', 'Lang1'],
  ])
    expect(isStudioKeyData({ ...down, key, code, kind: 'stage-key' })).toBe(true);
  for (const key of [
    '',
    'ab',
    'Space',
    'KeyA',
    'F25',
    '\n',
    '\u007f',
    '\ud800',
    '\u200b',
    'x'.repeat(33),
  ])
    expect(isStudioKeyData({ ...down, key })).toBe(false);
  for (const code of [
    '',
    'a',
    'Å',
    'KeyAA',
    'keyA',
    'F0',
    'F25',
    'Shift',
    'Numpad11',
    'KeyA\n',
    'X'.repeat(33),
  ])
    expect(isStudioKeyCode(code)).toBe(false);
  expect(isStudioKeyData(cancel)).toBe(true);
  expect(isStudioKeyData({ ...down, phase: 'up', repeat: false })).toBe(true);
  for (const data of [
    null,
    [],
    { ...down, phase: 'up' },
    { ...down, phase: 'press' },
    { ...down, shift: 0 },
    { ...down, repeat: undefined },
    { ...cancel, meta: true },
    { ...cancel, repeat: true },
    { ...cancel, key: 'a' },
    { ...cancel, code: 'KeyA' },
  ])
    expect(isStudioKeyData(data)).toBe(false);
});

it('accepts at most 32 distinct held codes and a coherent last key pair', () => {
  const heldCodes = Array.from({ length: 24 }, (_, i) => 'F' + (i + 1)).concat(
    Array.from({ length: 8 }, (_, i) => 'Digit' + i),
  );
  expect(isStudioKeyboardState({ ...keyboard, heldCodes })).toBe(true);
  expect(isStudioKeyboardState({ heldCodes: [], lastCode: '', lastKey: '' })).toBe(true);
  for (const bad of [
    null,
    [],
    { ...keyboard, heldCodes: [...heldCodes, 'Space'] },
    { ...keyboard, heldCodes: ['Space', 'Space'] },
    { ...keyboard, heldCodes: ['Keya'] },
    { ...keyboard, heldCodes: new Array(1) },
    { ...keyboard, heldKeys: undefined },
    { ...keyboard, heldKeys: ['Shift'] },
    { ...keyboard, heldKeys: new Array(2) },
    { ...keyboard, heldKeys: ['Shift', 'å'] },
    { ...keyboard, heldKeys: ['long', 'Å'] },
    { ...keyboard, heldKeys: 'Å' },
    { ...keyboard, lastCode: '' },
    { ...keyboard, lastKey: '' },
    { ...keyboard, lastKey: 'abc' },
    { ...keyboard, lastCode: 'a' },
    { ...keyboard, extra: true },
  ])
    expect(isStudioKeyboardState(bad)).toBe(false);
});

it('reads the same step snapshot in local and imported functions and starts empty', () => {
  const source = `use "keys" as Input
function held() as boolean
  return Input.down(lastKeyCode())
end function
on spriteStep
  if held() and keyPressed("ShiftLeft") then
    signal score concat(lastKey(), lastKeyCode())
  end if
end`;
  const program = compile(source, [
    {
      id: 'keys',
      version: 4,
      source: `module
function down(code as text) as boolean
  return keyPressed(code)
end function`,
    },
  ]);
  expect(program.usesKeyboard).toBe(true);
  expect(runBehavior(program, {}, step)).toMatchObject({ ok: true, actions: [] });
  expect(runBehavior(program, {}, step, { keyboard })).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: 'ÅBracketLeft' }],
  });
  expect(
    runBehavior(program, {}, step, { keyboard: { ...keyboard, heldCodes: ['ShiftLeft'] } }),
  ).toMatchObject({ ok: true, actions: [] });
  expect(
    runBehavior(program, {}, step, { keyboard: { ...keyboard, lastCode: 'bad' } }),
  ).toMatchObject({ ok: false, error: { code: 'type' } });
  const imported = compile('use "keys" as Input\non spriteStep\n signal score Input.last()\nend', [
    {
      id: 'keys',
      version: 4,
      source: 'module\nfunction last() as text\n return lastKey()\nend function',
    },
  ]);
  expect(imported.usesKeyboard).toBe(true);
  expect(runBehavior(imported, {}, step, { keyboard })).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: 'Å' }],
  });
});

it('treats a cancelled key as released and rejects invalid reader arguments before any actions commit', () => {
  const event = {
    ...placement,
    ...cancel,
    kind: 'movieKey',
    spriteId: '',
    castId: '',
    spanId: '',
  } as const;
  const result = compileStudioBehavior(
    'on movieKey\n if keyPressed(event.code) then\n pass\n end if\n stopEvent\nend',
    4,
    'movie',
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  expect(runBehavior(result.program, {}, event)).toMatchObject({
    ok: true,
    actions: [],
    propagation: 'stopEvent',
  });
  for (const expression of [
    'keyPressed(127)',
    'keyPressed(true)',
    'keyPressed(1.5)',
    'keyPressed("ab")',
    'keyPressed("")',
    'keyPressed("Space", "Enter")',
    'lastKey("x")',
    'lastKeyCode(1)',
  ]) {
    expect(
      compileStudioBehavior(`on spriteStep\n signal score asText(${expression})\nend`, 4, 'sprite'),
    ).toMatchObject({ ok: false, error: { code: 'type' } });
  }
  const computed = compile(
    'on spriteStep\n signal score "before"\n if keyPressed(event.spriteId) then\n signal score "after"\n end if\nend',
  );
  expect(runBehavior(computed, {}, step)).toMatchObject({
    ok: false,
    error: { code: 'type', line: 3 },
  });
});

it('distinguishes the last character, the held layout and the physical position across a repeat', () => {
  const program = compile(`on spriteStep
  repeat 2
    if the key == the keyPressed and keyPressed() == the key then
      signal score concat("key", the key)
      signal score asText(the keyCode)
    end if
    if keyPressed(the keyCode) and keyPressed(the key) then
      signal score "last"
    end if
    if keyPressed(0) and keyPressed("KeyA") and keyPressed("q") and not keyPressed("a") then
      signal score "mapped"
    end if
  end repeat
end`);
  expect(program.keyboardReaderEvents).toEqual(['spriteStep']);
  function check(
    state: (typeof keyboard & { heldKeys?: string[] }) | undefined,
    ...effects: string[]
  ) {
    expect(runBehavior(program, {}, step, { keyboard: state })).toMatchObject({
      ok: true,
      actions: [...effects, ...effects].map((signal) => ({ kind: 'signalScore', signal })),
    });
  }
  check(undefined, 'key', '-1');
  const held = { lastKey: 'b', lastCode: 'KeyB', heldCodes: ['KeyA', 'KeyB'] };
  check({ ...held, heldKeys: ['Q', 'b'] }, 'keyb', '11', 'last', 'mapped');
  check(held, 'keyb', '11', 'last');
  check({ ...held, heldCodes: ['KeyA'], heldKeys: ['Q'] }, 'keyb', '11', 'mapped');
  check({ ...held, heldCodes: [] }, 'keyb', '11');
});

it('keeps keypad Enter distinct from RETURN and supports arrow positions', () => {
  const program = compile(`on spriteStep
    if the key == RETURN and keyPressed(RETURN) then
      signal score "return"
    end if
    if keyPressed(the keyCode) then
      signal score asText(the keyCode)
    end if
end`);
  const signals = (lastCode: string, lastKey = 'Enter') =>
    runBehavior(program, {}, step, {
      keyboard: { heldCodes: [lastCode], lastCode, lastKey },
    });
  expect(signals('Enter')).toMatchObject({
    ok: true,
    actions: [{ signal: 'return' }, { signal: '36' }],
  });
  expect(signals('NumpadEnter')).toMatchObject({ ok: true, actions: [{ signal: '76' }] });
  expect(signals('ArrowLeft', 'ArrowLeft')).toMatchObject({
    ok: true,
    actions: [{ signal: '123' }],
  });
  expect(signals('F24', 'F24')).toMatchObject({ ok: true, actions: [] });
});

it('uses the runtime type of a key binding, including a zero code, and rejects decimals', () => {
  const options = { keyboard: { lastCode: 'KeyA', lastKey: 'q', heldCodes: ['KeyA'] } };
  const query = (source: string) =>
    runBehavior(
      compile(`on spriteStep
    if keyPressed(${source}) then
      signal score "held"
    end if
  end`),
      {},
      step,
      options,
    );
  for (const binding of ['value("0")', '[#go: "q"].go'])
    expect(query(binding)).toMatchObject({ ok: true, actions: [{ signal: 'held' }] });
  for (const binding of ['value("0.0")', 'value("true")', '[#go: #q].go'])
    expect(query(binding)).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
});

it('preserves existing user functions that shadow keyboard readers', () => {
  const program = compile(
    'function keyPressed(n as number) as text\n return asText(n)\nend function\non spriteStep\n signal score keyPressed(2)\nend',
  );
  expect(program.usesKeyboard).toBeUndefined();
  expect(runBehavior(program, {}, step)).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: '2' }],
  });
});

it('subscribes only the handlers that can reach a keyboard read through local and imported helpers', () => {
  const sources = [
    {
      id: 'deep',
      version: 4,
      source: `module
function readCode() as text
  return lastKeyCode()
end function
function fixed() as text
  return "fixed"
end function`,
    },
    {
      id: 'relay',
      version: 4,
      source: `module
use "deep" as Keys
function code() as text
  return Keys.readCode()
end function
function constant() as text
  return Keys.fixed()
end function`,
    },
  ];
  const declarations = `use "relay" as Relay
function relayCode() as text
  return Relay.code()
end function
function held() as boolean
  return keyPressed(relayCode())
end function
function again(n as number) as text
  if n == 0 then
    return relayCode()
  end if
  return again(n - 1)
end function
on spriteEntered
  signal score Relay.constant()
end`;
  const unused = compile(declarations, sources);
  expect(unused.usesKeyboard).toBeUndefined();
  expect(unused.keyboardReaderEvents).toBeUndefined();
  const onlyKey =
    declarations +
    `
on spriteKey
  if held() then
    pass
  end if
end`;
  expect(compile(onlyKey, sources).keyboardReaderEvents).toEqual(['spriteKey']);
  const program = compile(
    onlyKey +
      `
on spriteStep
  signal score again(1)
end
on spriteExited
  signal score "exit"
end`,
    sources,
  );
  expect(program.keyboardReaderEvents).toEqual(['spriteKey', 'spriteStep']);
  expect(runBehavior(program, {}, step, { keyboard })).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: 'BracketLeft' }],
  });
});

it('tracks reachable parent reads through overrides, ancestor calls and computed dispatch', () => {
  const sources = [
    {
      id: 'base',
      version: 4,
      source: `parent
function label() as text
  return lastKey()
end function
function other() as text
  return "other"
end function`,
    },
    {
      id: 'child',
      version: 4,
      source: `parent extends "base"
function late() as text
  return label()
end function
function label() as text
  return "covered"
end function
function explicit(n as number) as text
  return ancestor.label()
end function`,
    },
  ];
  const script = (statement: string) =>
    compile(
      `instance x = new "child"
instance y = new "base"
on spriteStep
  ${statement}
end`,
      sources,
    );
  for (const statement of [
    'signal score x.late()',
    'call "label", x',
    'call "other", [x,y]',
    'call event.spriteId, x',
    'call event.spriteId, x, true',
    'callAncestor "other", x',
    'call "label", []',
  ]) {
    expect(script(statement).keyboardReaderEvents, statement).toBeUndefined();
  }
  for (const statement of [
    'signal score x.ancestor.label()',
    'signal score x.explicit(1)',
    'call "label", [x,y]',
    'call event.spriteId, [x,y]',
    'call event.spriteId, x, 1',
    'callAncestor "label", x',
    'callAncestor event.spriteId, x',
  ]) {
    expect(script(statement).keyboardReaderEvents, statement).toEqual(['spriteStep']);
  }
  expect(runBehavior(script('signal score x.late()'), {}, step, { keyboard })).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: 'covered' }],
  });
});
