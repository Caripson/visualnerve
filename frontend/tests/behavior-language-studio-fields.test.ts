import { expect, it, vi } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  compileBehavior,
  compileStudioBehavior,
  isStudioFieldOffset,
  isStudioFieldState,
  isStudioFieldText,
  isStudioFieldValue,
  runBehavior,
  type StudioFieldState,
} from '../src/behaviors/language';
import {
  STUDIO_FIELD_LIMIT,
  studioBehaviorLanguageContract,
} from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const spriteId = '006ab259-4ce3-4a0a-bf03-7c7c89384503';
const second = '1c974563-95d8-468c-8922-6afc9df57df4';
const position = { sceneId: 'intro', frame: 2, tick: 40, arrivalOrdinal: 1 };
const step = { ...position, kind: 'spriteStep', spriteId, spanId: 'span' } as const;
const value = { spriteId, text: 'Å😀\nx', start: 1, end: 3 };
const fields: StudioFieldState = {
  focus: spriteId,
  values: [value, { spriteId: second, text: 'not read', start: 0, end: 0 }],
};
function compile(
  source: string,
  definitions: { id: string; version: number; source: string }[] = [],
) {
  const result = compileStudioBehavior(source, 4, undefined, definitions);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}
const handler = (body: string) => `on spriteStep\n  ${body}\nend`;

it('reads the movie clipboard switch without capturing fields or keyboard input', () => {
  const program = compile(`property before as boolean = false
property changed as boolean = true
on spriteStep
  set before to editShortCutsEnabled()
  set editShortCutsEnabled to false
  set changed to editShortCutsEnabled()
  set editShortCutsEnabled to before
end`);
  expect(program.editShortCutsReaderEvents).toEqual(['spriteStep']);
  expect(program.usesEditShortCuts).toBe(true);
  expect(program.usesFields).toBeUndefined();
  expect(program.usesKeyboard).toBeUndefined();
  for (const editShortCutsEnabled of [undefined, true, false]) {
    const onReadEditShortCutsEnabled = vi.fn();
    const options = { editShortCutsEnabled, onReadEditShortCutsEnabled };
    const before = editShortCutsEnabled ?? true;
    expect(runBehavior(program, {}, step, options)).toEqual({
      ok: true,
      state: { before, changed: false },
      actions: [
        { kind: 'setEditShortCutsEnabled', enabled: false, line: 5, column: 3 },
        { kind: 'setEditShortCutsEnabled', enabled: before, line: 7, column: 3 },
      ],
    });
    expect(onReadEditShortCutsEnabled).toHaveBeenCalledOnce();
    expect(options.editShortCutsEnabled).toBe(editShortCutsEnabled);
  }
});

it('follows reads in helpers and child methods, without sampling untaken branches or writes alone', () => {
  const program = compile(
    `use "switch" as Switch
instance child = new "child"
function allowed() as boolean
  return Switch.read()
end function
on spriteEntered
  set editShortCutsEnabled to false
end
on spriteStep
  if event.frame == 5 then
    set editShortCutsEnabled to allowed()
  end if
end
on spriteExited
  call "check", child
end`,
    [
      {
        id: 'switch',
        version: 4,
        source: 'module\nfunction read() as boolean\n  return editShortCutsEnabled()\nend function',
      },
      {
        id: 'child',
        version: 4,
        source:
          'parent\nuse "switch" as Switch\nfunction check() as boolean\n  return Switch.read()\nend function',
      },
    ],
  );
  expect(program.editShortCutsReaderEvents).toEqual(['spriteStep', 'spriteExited']);
  const onReadEditShortCutsEnabled = vi.fn();
  const options = { editShortCutsEnabled: false, onReadEditShortCutsEnabled };
  expect(runBehavior(program, {}, { ...step, kind: 'spriteEntered' }, options)).toMatchObject({
    ok: true,
    actions: [{ kind: 'setEditShortCutsEnabled', enabled: false }],
  });
  expect(runBehavior(program, {}, step, options)).toEqual({ ok: true, actions: [] });
  expect(onReadEditShortCutsEnabled).not.toHaveBeenCalled();
  expect(runBehavior(program, {}, { ...step, frame: 5 }, options)).toMatchObject({
    ok: true,
    actions: [{ kind: 'setEditShortCutsEnabled', enabled: false }],
  });
  expect(runBehavior(program, {}, { ...step, kind: 'spriteExited' }, options)).toMatchObject({
    ok: true,
  });
  expect(onReadEditShortCutsEnabled).toHaveBeenCalledTimes(2);
});

it('validates the movie switch and drops its proposed change on a later interpreter failure', () => {
  for (const body of [
    'set editShortCutsEnabled to 1',
    'set editShortCutsEnabled to "false"',
    'set editShortCutsEnabled to editShortCutsEnabled(true)',
    'local value as text = editShortCutsEnabled()',
  ])
    expect(compileStudioBehavior(handler(body), 4).ok).toBe(false);
  expect(compileBehavior('on run\n set editShortCutsEnabled to true\nend', 3).ok).toBe(false);
  const program = compile(
    handler('set editShortCutsEnabled to false\n  set fieldSelection of sprite to 0, 100'),
  );
  expect(runBehavior(program, {}, step, { fields })).toMatchObject({
    ok: false,
    error: { line: 3 },
  });
  expect(
    runBehavior(program, {}, step, { editShortCutsEnabled: 1 as unknown as boolean }),
  ).toMatchObject({
    ok: false,
    error: { code: 'type', line: 1 },
  });
});

it('keeps prior helpers and assignments named editShortCutsEnabled intact', () => {
  const program = compile(`property editShortCutsEnabled as number = 1
function editShortCutsEnabled() as number
  return 42
end function
on spriteStep
  set editShortCutsEnabled to editShortCutsEnabled()
end`);
  expect(program.usesEditShortCuts).toBeUndefined();
  expect(runBehavior(program, {}, step)).toEqual({
    ok: true,
    actions: [],
    state: { editShortCutsEnabled: 42 },
  });
});

it('targets the current sprite or its Cast member while reads keep the entry editability', () => {
  const program = compile(`parameter enabled as boolean
on spriteStep
  set editable of sprite to enabled
  set editable of member to fieldEditable(event.spriteId)
end`);
  expect(program.fieldReaderEvents).toEqual(['spriteStep']);
  for (const flag of [undefined, true, false]) {
    const row = flag === undefined ? value : { ...value, editable: flag };
    const editable = flag !== false;
    const onReadField = vi.fn();
    const snapshot = { focus: 'score', values: [row] };
    const result = runBehavior(program, { enabled: !editable }, step, {
      fields: snapshot,
      onReadField,
    });
    expect(result).toEqual({
      ok: true,
      actions: [
        { kind: 'setSpriteEditable', spriteId, editable: !editable, line: 3, column: 3 },
        { kind: 'setMemberEditable', spriteId, editable, line: 4, column: 3 },
      ],
    });
    expect(onReadField).toHaveBeenCalledExactlyOnceWith(spriteId);
  }
  const missing = runBehavior(program, { enabled: true }, step);
  expect(missing).toMatchObject({ ok: false, error: { code: 'binding', line: 4 } });
  expect(missing).not.toHaveProperty('actions');
});

it('allows scripted text and selection changes on a locked field', () => {
  const program = compile(
    handler(`set fieldSelection of sprite to 1, 3
  set selectedText of sprite to "planet"
  set fieldText of sprite to "hello"`),
  );
  const locked = { focus: 'score', values: [{ ...value, editable: false }] };
  expect(runBehavior(program, {}, step, { fields: locked })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setFieldSelection', spriteId, start: 1, end: 3 },
      { kind: 'setSelectedText', spriteId, text: 'planet' },
      { kind: 'setFieldText', spriteId, text: 'hello' },
    ],
  });
});

it('keeps editable assignments and fieldEditable helpers distinct from the Studio commands', () => {
  const program = compile(`property editable as boolean = true
function fieldEditable() as boolean
  return false
end function
on spriteStep
  set editable to fieldEditable()
  set editable of sprite to editable
  set editable of member to true
end`);
  expect(program.usesFields).toBeUndefined();
  expect(runBehavior(program, {}, step)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setSpriteEditable', spriteId, editable: false },
      { kind: 'setMemberEditable', spriteId, editable: true },
    ],
    state: { editable: false },
  });
  expect(runBehavior(program, {}, { ...step, spriteId: '' })).toMatchObject({
    ok: false,
    error: { code: 'context', line: 7 },
  });
});

it('proposes ordered text and focus changes against the field snapshot at handler entry', () => {
  const program = compile(`parameter next as text
on spriteStep
  set fieldFocus to next
  set fieldText of sprite to "changed"
  local selected as number = fieldEnd(fieldFocus()) - fieldStart(fieldFocus())
  set fieldText of sprite to concat(fieldText(concat(event.spriteId, "")), asText(selected))
  set fieldFocus to "disabled"
  set fieldFocus to "score"
end`);
  expect(program.fieldReaderEvents).toEqual(['spriteStep']);
  expect(program.usesFields).toBe(true);
  expect(program.usesKeyboard).toBeUndefined();
  expect(program.keyboardReaderEvents).toBeUndefined();
  const onReadField = vi.fn();
  const onReadFieldFocus = vi.fn();
  expect(
    runBehavior(program, { next: second }, step, { fields, onReadField, onReadFieldFocus }),
  ).toEqual({
    ok: true,
    actions: [
      { kind: 'setFieldFocus', targetId: second, line: 3, column: 3 },
      { kind: 'setFieldText', spriteId, text: 'changed', line: 4, column: 3 },
      { kind: 'setFieldText', spriteId, text: 'Å😀\nx2', line: 6, column: 3 },
      { kind: 'setFieldFocus', targetId: 'disabled', line: 7, column: 3 },
      { kind: 'setFieldFocus', targetId: 'score', line: 8, column: 3 },
    ],
  });
  expect(onReadField).toHaveBeenCalledExactlyOnceWith(spriteId);
  expect(onReadFieldFocus).toHaveBeenCalledTimes(1);
  expect(fields.focus).toBe(spriteId);
  expect(fields.values[0]).toEqual({ spriteId, text: 'Å😀\nx', start: 1, end: 3 });
});

it('does not disclose a field or focus from a skipped branch', () => {
  const onReadField = vi.fn();
  const onReadFieldFocus = vi.fn();
  const program = compile(
    handler(
      'if event.frame == 5 then\n    set fieldText of sprite to fieldText(fieldFocus())\n  end if',
    ),
  );
  expect(program.usesFields).toBe(true);
  expect(runBehavior(program, {}, step, { fields, onReadField, onReadFieldFocus })).toEqual({
    ok: true,
    actions: [],
  });
  expect(onReadField).not.toHaveBeenCalled();
  expect(onReadFieldFocus).not.toHaveBeenCalled();
});
it('keeps focus-only reads private, defaults to Score and supports empty fields', () => {
  const onReadField = vi.fn();
  const program = compile(handler('set fieldText of sprite to fieldFocus()'));
  expect(runBehavior(program, {}, step, { onReadField })).toMatchObject({
    ok: true,
    actions: [{ text: 'score' }],
  });
  expect(runBehavior(program, {}, step, { fields, onReadField })).toMatchObject({
    ok: true,
    actions: [{ text: spriteId }],
  });
  expect(
    runBehavior(program, {}, step, { fields: { focus: 'disabled', values: [] }, onReadField }),
  ).toMatchObject({ ok: true, actions: [{ text: 'disabled' }] });
  expect(onReadField).not.toHaveBeenCalled();
  const empty = compile(handler('set fieldText of sprite to ""'));
  expect(empty.usesFields).toBeUndefined();
  expect(runBehavior(empty, {}, step)).toMatchObject({ ok: true, actions: [{ text: '' }] });
});
it('allows field reads and focus in every Studio event and restricts writes like sprite color', () => {
  const contract = studioBehaviorLanguageContract();
  const allowed: readonly string[] = contract.actions.setSpriteColor!.events;
  for (const kind of Object.keys(contract.events)) {
    const header = `parameter target as text\non ${kind}\n`;
    const program = compile(
      header +
        `  set fieldFocus to target
  local start as number = fieldStart(target)
  local endPos as number = fieldEnd(target)
  local label as text = fieldText(target)
  local html as text = fieldHTML(target)
  local rtf as text = fieldRTF(target)
  local enabled as boolean = fieldEditable(target)
  set fieldFocus to fieldFocus()
end`,
    );
    expect(program.fieldReaderEvents).toEqual([kind]);
    for (const action of [
      'set fieldText of sprite to "x"',
      'set fieldHTML of sprite to "<b>x</b>"',
      'set fieldRTF of sprite to "{\\\\rtf1 x}"',
      'set editable of sprite to false',
      'set editable of member to true',
    ])
      expect(compileStudioBehavior(header + action + '\nend').ok, action).toBe(
        allowed.includes(kind),
      );
  }
  expect(compileBehavior('on run\n set fieldFocus to "disabled"\nend', 3).ok).toBe(false);
  expect(compileBehavior('on queueChanged\n local item as text = fieldFocus()\nend', 2).ok).toBe(
    false,
  );
  expect(
    runBehavior(
      compile(handler('set fieldText of sprite to "test"')),
      {},
      { ...step, spriteId: '' },
    ),
  ).toMatchObject({ ok: false, error: { code: 'context' } });
});
it('distinguishes keyboard and field readers through imported, local and inherited calls', () => {
  const definitions = [
    {
      id: 'input',
      version: 4,
      source: `module
function read(id as text) as text
  return fieldText(id)
end function
function unused() as boolean
  return keyPressed("Space")
end function`,
    },
    {
      id: 'base',
      version: 4,
      source: `parent
use "input" as Input
function getText() as text
  return Input.read(fieldFocus())
end function`,
    },
    {
      id: 'child',
      version: 4,
      source: `parent extends "base"
function getText() as text
  return "hidden"
end function`,
    },
  ];
  const program = compile(
    `use "input" as Input
instance child = new "child"
function wrapped(id as text) as text
  return Input.read(id)
end function
on spriteEntered
  call "getText", child
end
on spriteStep
  set fieldText of sprite to wrapped(event.spriteId)
end
on spriteActivated
  callAncestor "getText", child
end
on spriteExited
  set fieldText of sprite to lastKey()
end`,
    definitions,
  );
  expect(program.fieldReaderEvents).toEqual(['spriteStep', 'spriteActivated']);
  expect(program.keyboardReaderEvents).toEqual(['spriteExited']);
  const onReadField = vi.fn();
  expect(runBehavior(program, {}, step, { fields, onReadField })).toMatchObject({
    ok: true,
    actions: [{ text: value.text }],
  });
  expect(
    runBehavior(
      program,
      {},
      { ...step, kind: 'spriteActivated', input: 'api' },
      { fields, onReadField },
    ),
  ).toMatchObject({ ok: true, actions: [] });
  expect(onReadField.mock.calls).toEqual([[spriteId], [spriteId]]);
});
it('validates field rows, focus, text bounds and UTF-16 selections without splitting a pair', () => {
  const full = '🟢'.repeat(BEHAVIOR_LIMITS.sourceLength / 2);
  expect(isStudioFieldText(full)).toBe(true);
  expect(isStudioFieldText(full + 'a')).toBe(false);
  expect(isStudioFieldText('a\nb')).toBe(true);
  expect(isStudioFieldText('a\r\nb')).toBe(false);
  expect(isStudioFieldText('\ud800')).toBe(false);
  expect(isStudioFieldText('\udc00')).toBe(false);
  expect([0, 1, 2, 3, 4, 5].map((i) => isStudioFieldOffset(value.text, i))).toEqual([
    true,
    true,
    false,
    true,
    true,
    true,
  ]);
  expect(isStudioFieldValue({ ...value, text: full, start: 0, end: full.length })).toBe(true);
  expect(isStudioFieldValue({ ...value, text: '', start: 0, end: 0 })).toBe(true);
  for (const row of [
    { ...value, editable: null },
    { ...value, editable: undefined },
    { ...value, editable: 1 },
    { ...value, editable: 'false' },
    { ...value, start: -1 },
    { ...value, end: 6 },
    { ...value, start: 2 },
    { ...value, end: 2 },
    { ...value, start: 4 },
    { ...value, end: 3.5 },
    { ...value, end: NaN },
    { ...value, spriteId: '' },
    { ...value, spriteId: 'score' },
    { ...value, spriteId: 'disabled' },
    { ...value, extra: true },
  ])
    expect(isStudioFieldValue(row)).toBe(false);
  const rows = Array.from({ length: STUDIO_FIELD_LIMIT }, (_, i) => ({
    ...value,
    spriteId: 'trial-' + i,
  }));
  expect(isStudioFieldState({ focus: spriteId, values: rows })).toBe(true);
  for (const state of [
    null,
    [],
    { ...fields, values: [...rows, value] },
    { ...fields, values: [value, value] },
    { ...fields, values: new Array(1) },
    { ...fields, focus: ' ' },
    { ...fields, extra: true },
  ])
    expect(isStudioFieldState(state)).toBe(false);
});
it('rejects invalid readers, malformed fields and computed writes without returning partial effects', () => {
  for (const statement of [
    'set editable of sprite to 1',
    'set editable of member to "true"',
    'set editable of cast to true',
    'set editable of sprite to fieldEditable()',
    'set editable of member to fieldEditable(false)',
    'set editable of sprite to fieldEditable("disabled")',
    'set fieldFocus to fieldEditable(event.spriteId)',
    'set fieldFocus to 1',
    'set fieldFocus to ""',
    'set fieldText of sprite to false',
    'set fieldText of sprite to "\\r"',
    'set fieldText of sprite to fieldText()',
    'set fieldText of sprite to fieldText(1)',
    'set fieldText of sprite to fieldText("score")',
    'set fieldText of sprite to fieldStart("test")',
    'set fieldFocus to fieldFocus("test")',
    'set fieldFocus to fieldEnd(true)',
    'local ok as boolean = contains("abc",1)',
  ])
    expect(compileStudioBehavior(handler(statement)).ok, statement).toBe(false);
  const program = compile(
    handler('set fieldFocus to "disabled"\n  set fieldText of sprite to fieldText(event.spriteId)'),
  );
  const onReadField = vi.fn();
  expect(runBehavior(program, {}, step, { onReadField })).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 3 },
  });
  expect(
    runBehavior(program, {}, step, {
      onReadField,
      fields: { focus: 'score', values: [{ ...value, start: 2 }] },
    }),
  ).toMatchObject({ ok: false, error: { code: 'type' } });
  expect(onReadField).not.toHaveBeenCalled();
  const write = compile(
    'parameter answer as text\n' + handler('set fieldText of sprite to answer'),
  );
  const max = 'x'.repeat(16384);
  expect(runBehavior(write, { answer: max }, step)).toMatchObject({
    ok: true,
    actions: [{ text: max }],
  });
  expect(runBehavior(write, { answer: max + 'x' }, step).ok).toBe(false);
  expect(runBehavior(write, { answer: 'x\r' }, step).ok).toBe(false);
  const focus = compile('parameter answer as text\n' + handler('set fieldFocus to answer'));
  expect(runBehavior(focus, { answer: '' }, step)).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
});
it('filters typed digits without subscribing to held keys and preserves existing names', () => {
  const program = compile(`on spriteKey
  if event.phase == "down" and contains("0123456789", event.key) then
    pass
  end if
  stopEvent
end`);
  const event = {
    ...step,
    kind: 'spriteKey',
    bodyId: '',
    castId: 'title',
    key: '3',
    code: 'Digit3',
    phase: 'down',
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    repeat: false,
  } as const;
  expect(program.usesKeyboard).toBeUndefined();
  expect(program.usesFields).toBeUndefined();
  expect(runBehavior(program, {}, event)).toMatchObject({ ok: true, propagation: 'pass' });
  expect(runBehavior(program, {}, { ...event, key: 'å', code: 'BracketLeft' })).toMatchObject({
    ok: true,
    propagation: 'stopEvent',
  });
  const old = compile(`property fieldFocus as number = 1
function fieldText(n as number) as number
  return n
end function
function contains() as number
  return fieldText(9)
end function
on spriteStep
  set fieldFocus to contains()
end`);
  expect(old.usesFields).toBeUndefined();
  expect(runBehavior(old, {}, step)).toMatchObject({
    ok: true,
    actions: [],
    state: { fieldFocus: 9 },
  });
});

it('retains the checked built-in when a later helper declares the same name', () => {
  const program = compile(`function hasDigit(label as text) as boolean
  return contains(label, "5")
end function
function contains() as text
  return lastKey()
end function
on spriteStep
  if hasDigit("12345") then
    set fieldText of sprite to "digit"
  end if
end`);
  expect(program.usesKeyboard).toBeUndefined();
  expect(runBehavior(program, {}, step)).toMatchObject({ ok: true, actions: [{ text: 'digit' }] });
});

it('completes and highlights contextual editable commands alongside a property of the same name', () => {
  const prefix = 'property editable as boolean = true\non spriteStep\n  ';
  function options(body: string) {
    const source = prefix + body;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  }
  expect(options('set editable ')).toEqual(expect.arrayContaining(['of', 'to']));
  expect(options('set editable of ')).toEqual(['sprite', 'member']);
  for (const target of ['sprite', 'member']) {
    const command = `set editable of ${target} to `;
    expect(options('')).toContain(command.trim());
    expect(options(command)).toEqual(
      expect.arrayContaining(['true', 'false', 'editable', 'fieldEditable()']),
    );
    expect(options(command)).not.toContain('fieldText()');
    const lines = highlightBehaviorSource(prefix + command + 'fieldEditable(event.spriteId)', 4);
    expect(lines[0]).toContainEqual({ kind: 'word', text: 'editable' });
    expect(lines[2]).toContainEqual({ kind: 'keyword', text: 'editable' });
    expect(lines[2]).toContainEqual({ kind: 'keyword', text: target });
    expect(lines[2]).toContainEqual({ kind: 'function', text: 'fieldEditable' });
  }
  expect(options('if fieldEditable(')).toContain('event.spriteId');
});

it('offers scoped actions, text and numeric readers, typed arguments and focus modes', () => {
  function options(body: string, scope: 'sprite' | 'movie' = 'sprite') {
    const source = `parameter recipient as text\non ${scope === 'movie' ? 'movieStarted' : 'spriteStep'}\n  ${body}`;
    return behaviorCompletions(source, 4, source.length, scope).map(({ label }) => label);
  }
  expect(options('')).toEqual(
    expect.arrayContaining(['set fieldFocus to', 'set fieldText of sprite to']),
  );
  expect(options('', 'movie')).toContain('set fieldFocus to');
  for (const scope of ['movie', 'sprite'] as const) {
    expect(options('', scope)).toContain('set editShortCutsEnabled to');
    expect(options('set editShortCutsEnabled to ', scope)).toEqual(
      expect.arrayContaining(['true', 'false', 'editShortCutsEnabled()']),
    );
    expect(options('set editShortCutsEnabled to ', scope)).not.toContain('recipient');
  }
  const command = highlightBehaviorSource(
    handler('set editShortCutsEnabled to editShortCutsEnabled()'),
    4,
  )[1];
  expect(command).toContainEqual({ kind: 'keyword', text: 'editShortCutsEnabled' });
  expect(command).toContainEqual({ kind: 'function', text: 'editShortCutsEnabled' });
  expect(options('', 'movie')).not.toContain('set fieldText of sprite to');
  expect(options('', 'movie')).not.toContain('set editable of sprite to');
  expect(options('', 'movie')).not.toContain('set editable of member to');
  expect(options('set fieldFocus to ')).toEqual(
    expect.arrayContaining(['"score"', '"disabled"', 'fieldFocus()', 'recipient']),
  );
  expect(options('if fieldFocus() == ')).toContain('"score"');
  expect(options('')).toEqual(
    expect.arrayContaining(['set fieldSelection of sprite to', 'set selectedText of sprite to']),
  );
  expect(options('', 'movie')).not.toContain('set fieldSelection of sprite to');
  expect(options('set fieldSelection of sprite to 2, ')).toContain('fieldEnd()');
  expect(options('set fieldSelection of sprite to 2, ')).not.toContain('fieldFocus()');
  expect(options('if selectionStyle(event.spriteId, ')).toEqual(
    expect.arrayContaining(['"fontWeight"', '"fontSizePx"', '"fontStyle"', '"color"']),
  );
  expect(options('set selectedText of sprite to sel')).toEqual(
    expect.arrayContaining(['selectedText()', 'selectionStyle()']),
  );
  expect(options('set fieldText of sprite to field')).toEqual([
    'fieldText()',
    'fieldHTML()',
    'fieldRTF()',
    'fieldFocus()',
  ]);
  expect(options('local index as number = field')).toEqual(['fieldStart()', 'fieldEnd()']);
  expect(options('if cont')).toContain('contains()');
  expect(options('if contains("abc", fieldText(')).toEqual(
    expect.arrayContaining(['event.spriteId', 'recipient', 'fieldFocus()']),
  );
  expect(options('if fieldStart(')).not.toContain('event.tick');
  for (const name of ['fieldText', 'fieldHTML', 'fieldRTF']) {
    const command = 'set ' + name + ' of sprite to';
    expect(options('')).toContain(command);
    expect(options('', 'movie')).not.toContain(command);
    expect(options(command + ' ' + name + '(')).toContain('event.spriteId');
    const lines = highlightBehaviorSource(handler(command + ' ' + name + '(event.spriteId)'), 4);
    expect(lines[1]).toContainEqual({ kind: 'keyword', text: name });
    expect(lines[1]).toContainEqual({ kind: 'function', text: name });
  }
});

it('reads selected text and each shared style at entry including inherited styles and gaps', () => {
  const rich = {
    ...value,
    text: 'abcdefg',
    start: 2,
    end: 5,
    style: { fontSizePx: 17.5, color: '#aaBBcc', fontWeight: 'normal' },
    runs: [
      { start: 2, end: 4, fontWeight: 'bold', fontStyle: 'italic' },
      { start: 4, end: 7, fontWeight: 'bold', color: '#AABBCC' },
    ],
  } as const;
  const program = compile(
    handler(`set fieldSelection of sprite to 0, 0
  set selectedText of sprite to selectedText(event.spriteId)
  set selectedText of sprite to selectionStyle(event.spriteId,"fontWeight")
  set selectedText of sprite to selectionStyle(event.spriteId,"fontStyle")
  set selectedText of sprite to selectionStyle(event.spriteId,"color")
  set selectedText of sprite to selectionStyle(event.spriteId,"fontSizePx")`),
  );
  const read = (start: number, end: number) => {
    const onReadField = vi.fn();
    const result = runBehavior(program, {}, step, {
      fields: { ...fields, values: [{ ...rich, start, end }] },
      onReadField,
    });
    if (!result.ok) throw Error(result.error.message);
    expect(onReadField).toHaveBeenCalledExactlyOnceWith(spriteId);
    return result.actions.slice(1).map((action) => ('text' in action ? action.text : null));
  };
  expect(read(2, 5)).toEqual(['cde', 'bold', 'mixed', '#aabbcc', '17.5']);
  expect(read(0, 7)).toEqual(['abcdefg', 'mixed', 'mixed', '#aabbcc', '17.5']);
  expect(read(2, 2)).toEqual(['', 'normal', '', '#aabbcc', '17.5']);
  expect(read(4, 4)).toEqual(['', 'bold', 'italic', '#aabbcc', '17.5']);
  expect(read(5, 6)).toEqual(['f', 'bold', '', '#aabbcc', '17.5']);
  for (const invalid of [
    { ...rich, style: { background: 'transparent' } },
    { ...rich, style: {} },
    { ...rich, runs: [] },
    { ...rich, runs: [{ start: 0, end: 1, color: 'red' }] },
    { ...rich, runs: undefined },
    { ...rich, style: null },
  ])
    expect(isStudioFieldValue(invalid)).toBe(false);
});

it('checks selection commands in order while leaving the supplied field unchanged', () => {
  const program = compile(
    handler(`set fieldSelection of sprite to 1, 3
  set selectedText of sprite to "planet"
  set fieldSelection of sprite to 1, 7
  set selectedText of sprite to ""`),
  );
  const observed = vi.fn();
  expect(program.fieldReaderEvents).toEqual(['spriteStep']);
  expect(runBehavior(program, {}, step, { fields, onReadField: observed })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setFieldSelection', start: 1, end: 3, spriteId },
      { kind: 'setSelectedText', text: 'planet', spriteId },
      { kind: 'setFieldSelection', start: 1, end: 7, spriteId },
      { kind: 'setSelectedText', text: '', spriteId },
    ],
  });
  expect(observed).toHaveBeenCalledExactlyOnceWith(spriteId);
  expect(fields.values[0]).toMatchObject({ text: 'Å😀\nx', start: 1, end: 3 });
  expect(runBehavior(program, {}, step)).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 2 },
  });
  const seed = compile(
    handler(
      'set fieldText of sprite to "x"\n  set fieldSelection of sprite to 0, 1\n  set selectedText of sprite to "a"',
    ),
  );
  expect(runBehavior(seed, {}, step)).toMatchObject({
    ok: true,
    actions: [{ text: 'x' }, { start: 0, end: 1 }, { text: 'a' }],
  });
});

it('rejects reversed, oversized or split selections and invalid style keys before publishing proposals', () => {
  for (const body of [
    'set fieldSelection of sprite to -1, 1',
    'set fieldSelection of sprite to 0, 16385',
    'set fieldSelection of sprite to 3, 2',
    'set fieldSelection of sprite to 2 3',
    'set fieldSelection of sprite to "0", 3',
    'set selectedText of sprite to 42',
    'set selectedText of sprite to "\\r"',
    'set selectedText of sprite to selectionStyle(event.spriteId,"size")',
    'set selectedText of sprite to selectedText()',
  ]) {
    expect(compileStudioBehavior(handler(body)).ok, body).toBe(false);
  }
  for (const body of [
    'set fieldSelection of sprite to 0, 2',
    'set fieldSelection of sprite to 2, 2',
    'set fieldSelection of sprite to 1, 9',
    'set fieldSelection of sprite to fieldEnd(event.spriteId), 0',
    'set selectedText of sprite to selectionStyle(event.spriteId,fieldText(event.spriteId))',
  ]) {
    const result = runBehavior(
      compile(handler('set fieldFocus to "disabled"\n  ' + body)),
      {},
      step,
      { fields },
    );
    expect(result).toMatchObject({ ok: false, error: { line: 3 } });
    expect(result).not.toHaveProperty('actions');
  }
  const full = { ...value, text: 'a'.repeat(16384), start: 0, end: 1 };
  expect(
    runBehavior(compile(handler('set selectedText of sprite to "🌎"')), {}, step, {
      fields: { ...fields, values: [full] },
    }),
  ).toMatchObject({ ok: false, error: { code: 'limit' } });
  expect(
    compileStudioBehavior('on movieStarted\n set selectedText of sprite to "A"\nend', 4, 'movie')
      .ok,
  ).toBe(false);
});
