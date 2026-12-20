import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  initialStudioInputState,
  isStudioInputState,
  isStudioItemDelimiter,
  runBehavior,
  type StudioInputState,
} from '../src/behaviors/language';
import { sampleStudioPointer } from '../src/behaviors/input-state';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const spriteId = '006ab259-4ce3-4a0a-bf03-7c7c89384503';
const castId = '1c974563-95d8-468c-8922-6afc9df57df4';
const position = { sceneId: 'intro', frame: 2, tick: 40, arrivalOrdinal: 1 };
const step = { ...position, kind: 'spriteStep', spriteId, spanId: 'span' } as const;
const value = { spriteId, text: 'One\n \nTwo\nA😀B end\nLast\n\nAfter', start: 0, end: 3 };
const fields = { focus: 'score', values: [value] };
const indices = { charIndex: value.text.indexOf('😀') + 1, wordIndex: 3, lineIndex: 4 };
const pointer = {
  ...step,
  kind: 'spritePointer',
  bodyId: '',
  castId,
  x: 3,
  y: 5,
  phase: 'down',
  button: 'primary',
  pointerType: 'mouse',
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
  ...indices,
} as const;
const inputState = sampleStudioPointer(initialStudioInputState(), pointer, 40, castId);
function compile(
  source: string,
  definitions: { id: string; version: number; source: string }[] = [],
) {
  const result = compileStudioBehavior(source, 4, undefined, definitions);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}
const handler = (body: string) => `on spriteStep\n  ${body}\nend`;

it('samples all indices only while the pointer still hits its own text', () => {
  expect(isStudioInputState(initialStudioInputState(), 40)).toBe(true);
  expect(isStudioInputState(inputState, 40)).toBe(true);
  expect(inputState).toMatchObject(indices);
  for (const change of [
    { hitSpriteId: 'other', phase: 'drag' },
    { hitSpriteId: '' },
    { inside: false },
    { phase: 'leave', inside: true },
    { phase: 'cancel' },
    { phase: 'upOutside', inside: true },
    { charIndex: 0, wordIndex: 0, lineIndex: 0 },
  ] as const) {
    const next = sampleStudioPointer(inputState, { ...pointer, ...change }, 41, castId);
    expect(isStudioInputState(next, 41)).toBe(true);
    for (const key of Object.keys(indices)) expect(next).not.toHaveProperty(key);
  }
  expect(inputState).toMatchObject(indices);
  for (const change of [
    { charIndex: 0 },
    { wordIndex: 1.2 },
    { lineIndex: 1_000_001 },
    { lineIndex: undefined },
    { text: value.text },
    { inside: false },
    { spriteId: '' },
    { castId: '' },
    { spriteId: '', castId: '' },
  ])
    expect(isStudioInputState({ ...inputState, ...change }, 40)).toBe(false);
  expect(
    isStudioInputState(
      { ...initialStudioInputState(), inside: true, spriteId, castId, charIndex: 1 },
      40,
    ),
  ).toBe(false);
  expect(
    isStudioInputState(
      Object.defineProperty({ ...inputState }, 'wordIndex', {
        get() {
          throw Error('getter');
        },
      }),
      40,
    ),
  ).toBe(false);
});

it('reads continuous text indices on a frame or pointer without capturing field content', () => {
  const body = 'set c to mouseChar()\n  set w to mouseWord()\n  set l to mouseLine()';
  const program = compile(`property c as number = 0
property w as number = 0
property l as number = 0
on framePointer
  ${body}
end
on frameEntered
  ${body}
end`);
  expect(program).toMatchObject({ usesInputState: true, usesPointer: true });
  expect(program.usesFields).toBeUndefined();
  expect(program.usesItemDelimiter).toBeUndefined();
  const onReadField = vi.fn(),
    onReadInputState = vi.fn(),
    onReadItemDelimiter = vi.fn();
  const frame = { ...position, kind: 'frameEntered' } as const;
  const hit = { ok: true, actions: [], state: { c: indices.charIndex, w: 3, l: 4 } };
  expect(runBehavior(program, {}, { ...pointer, kind: 'framePointer' })).toEqual(hit);
  expect(
    runBehavior(program, {}, frame, {
      inputState,
      fields,
      onReadField,
      onReadInputState,
      onReadItemDelimiter,
    }),
  ).toEqual(hit);
  expect(onReadInputState).toHaveBeenCalledOnce();
  expect(onReadField).not.toHaveBeenCalled();
  expect(onReadItemDelimiter).not.toHaveBeenCalled();
  expect(runBehavior(program, {}, frame)).toEqual({
    ok: true,
    actions: [],
    state: { c: 0, w: 0, l: 0 },
  });
});

it.each([
  ['mouseChar', '😀'],
  ['mouseWord', 'A😀B'],
  ['mouseLine', 'A😀B end'],
  ['mouseParagraph', 'Two\nA😀B end\nLast'],
  ['mouseField', value.text],
  ['mouseItem', value.text],
])(
  'selects %s on the hit field from a movie and preserves handler-entry reads',
  (name, expected) => {
    const program = compile(`property before as text = ""
on movieStarted
  select ${name}
  set before to selectedText(mouseSprite())
end`);
    const onReadField = vi.fn(),
      onReadItemDelimiter = vi.fn();
    const start = value.text.indexOf(expected);
    expect(
      runBehavior(
        program,
        {},
        { ...position, kind: 'movieStarted' },
        { fields, inputState, onReadField, onReadItemDelimiter },
      ),
    ).toEqual({
      ok: true,
      state: { before: 'One' },
      actions: [
        {
          kind: 'setFieldSelection',
          spriteId,
          start,
          end: start + expected.length,
          line: 3,
          column: 3,
        },
      ],
    });
    expect(onReadField).toHaveBeenCalledExactlyOnceWith(spriteId);
    expect(onReadItemDelimiter).toHaveBeenCalledTimes(name === 'mouseItem' ? 1 : 0);
  },
);

it('leaves the selection alone for a miss, non-field, or stale offset between surrogate halves', () => {
  const program = compile(`property ordinal as number = 5
on spriteStep
  set ordinal to mouseItem()
  select mouseField
  select mouseItem
end`);
  for (const state of [
    undefined,
    { ...inputState, spriteId: 'other' },
    { ...inputState, charIndex: indices.charIndex + 1 },
    { ...inputState, charIndex: 500 },
    { ...inputState, charIndex: 4 },
  ]) {
    const onReadItemDelimiter = vi.fn();
    expect(
      runBehavior(program, {}, step, { fields, inputState: state, onReadItemDelimiter }),
    ).toEqual({
      ok: true,
      actions: [],
      state: { ordinal: 0 },
    });
    expect(onReadItemDelimiter).not.toHaveBeenCalled();
  }
});

it('selects from earlier field writes and keeps enough entry data to replay them', () => {
  const program = compile(
    handler(`set fieldText of sprite to "blue green"
  select mouseWord
  set selectedText of sprite to "red"
  set fieldSelection of sprite to 8, 8`),
  );
  const onReadField = vi.fn();
  const options = { fields, inputState: { ...inputState, charIndex: 6 }, onReadField };
  expect(runBehavior(program, {}, step, options)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setFieldText', text: 'blue green' },
      { kind: 'setFieldSelection', start: 5, end: 10 },
      { kind: 'setSelectedText', text: 'red' },
      { kind: 'setFieldSelection', start: 8, end: 8 },
    ],
  });
  expect(onReadField).toHaveBeenCalledExactlyOnceWith(spriteId);
});

it('counts empty items and selects whole items after an in-handler Unicode delimiter change', () => {
  const program = compile(`property first as number = 0
property next as number = 0
property original as text = ""
property current as text = ""
on spriteStep
  set original to itemDelimiter()
  set first to mouseItem()
  set itemDelimiter to "😀"
  set next to mouseItem()
  set current to itemDelimiter()
  select mouseItem
  set selectedText of sprite to "x"
  set fieldSelection of sprite to 8, 8
end`);
  const text = 'a,,😀😀box',
    start = text.indexOf('b');
  const onReadItemDelimiter = vi.fn();
  const state = { ...inputState, charIndex: start + 1 };
  const options = {
    fields: { focus: spriteId, values: [{ ...value, text }] },
    inputState: state,
    onReadItemDelimiter,
  };
  expect(runBehavior(program, {}, step, options)).toMatchObject({
    ok: true,
    state: { first: 3, next: 3, original: ',', current: '😀' },
    actions: [
      { kind: 'setItemDelimiter', delimiter: '😀' },
      { kind: 'setFieldSelection', spriteId, start, end: text.length },
      { kind: 'setSelectedText', text: 'x' },
      { kind: 'setFieldSelection', start: 8, end: 8 },
    ],
  });
  expect(onReadItemDelimiter).toHaveBeenCalledOnce();
  expect(options.fields.values[0].text).toBe(text);
  const delimiterHit = compile(`property n as number = 9
on spriteStep
  set n to mouseItem()
  select mouseItem
end`);
  expect(
    runBehavior(delimiterHit, {}, step, { ...options, inputState: { ...state, charIndex: 2 } }),
  ).toEqual({ ok: true, actions: [], state: { n: 0 } });
});

it('allows a tab separator and reads the movie setting without observing the pointer or fields', () => {
  const program = compile(`property sep as text = ""
on spriteStep
  set itemDelimiter to "\\t"
  set sep to itemDelimiter()
end`);
  expect(program.itemDelimiterReaderEvents).toEqual(['spriteStep']);
  expect(program.usesFields).toBeUndefined();
  expect(program.usesInputState).toBeUndefined();
  expect(runBehavior(program, {}, step)).toMatchObject({
    ok: true,
    state: { sep: '\t' },
    actions: [{ kind: 'setItemDelimiter', delimiter: '\t' }],
  });
});

it('tracks imported readers and child methods only in handlers that call them', () => {
  const program = compile(
    `instance child = new "child"
use "lookup" as Lookup
function item() as number
  return Lookup.atPointer()
end function
on spriteEntered
  set itemDelimiter to "|"
end
on spriteStep
  if event.frame == 5 then
    local n as number = item()
  end if
end
on spriteExited
  call "check", child
end`,
    [
      {
        id: 'lookup',
        version: 4,
        source: 'module\nfunction atPointer() as number\n  return mouseItem()\nend function',
      },
      {
        id: 'child',
        version: 4,
        source:
          'parent\nuse "lookup" as Lookup\nfunction check() as number\n  return Lookup.atPointer()\nend function',
      },
    ],
  );
  expect(program).toMatchObject({
    usesPointer: true,
    usesItemDelimiter: true,
    fieldReaderEvents: ['spriteStep', 'spriteExited'],
    itemDelimiterReaderEvents: ['spriteStep', 'spriteExited'],
  });
  const options = {
    fields,
    inputState,
    onReadInputState: vi.fn(),
    onReadField: vi.fn(),
    onReadItemDelimiter: vi.fn(),
  };
  for (const event of [step, { ...step, kind: 'spriteEntered' }] as const)
    expect(runBehavior(program, {}, event, options).ok).toBe(true);
  for (const hook of [options.onReadField, options.onReadInputState, options.onReadItemDelimiter])
    expect(hook).not.toHaveBeenCalled();
  for (const event of [
    { ...step, frame: 5 },
    { ...step, kind: 'spriteExited' },
  ] as const)
    expect(runBehavior(program, {}, event, options).ok).toBe(true);
  for (const hook of [options.onReadField, options.onReadInputState, options.onReadItemDelimiter])
    expect(hook).toHaveBeenCalledTimes(2);
});

it('rejects invalid delimiters, unsupported syntax and malformed input state without keeping writes', () => {
  for (const value of ['', 'xx', '\n', '\r', '\x00', '\u0085', '\ud800', '\udfff', '😀x', true])
    expect(isStudioItemDelimiter(value)).toBe(false);
  for (const value of ['\t', ' ', '😀', '|']) expect(isStudioItemDelimiter(value)).toBe(true);
  for (const line of [
    'set itemDelimiter to "xx"',
    'set itemDelimiter to 15',
    'select mouseChar()',
    'select mouseOther',
    'select "mouseLine"',
    'select mouseField extra',
    'local n as number = mouseWord(1)',
  ])
    expect(compileStudioBehavior(handler(line), 4).ok).toBe(false);
  expect(compileBehavior('on run\n select mouseWord\nend', 3).ok).toBe(false);
  const program = compile(
    'parameter sep as text\n' + handler('select mouseChar\n  set itemDelimiter to sep'),
  );
  for (const [sep, options] of [
    ['xx', { inputState }],
    ['|', { inputState, itemDelimiter: 'xx' }],
    ['|', { inputState: { ...inputState, lineIndex: undefined } as StudioInputState }],
  ] as const) {
    const result = runBehavior(program, { sep }, step, { fields, ...options });
    expect(result).toMatchObject({ ok: false, error: { code: 'type' } });
    expect(result).not.toHaveProperty('actions');
  }
});

it('keeps existing identifiers and offers typed completions and highlights for movie scripts', () => {
  const program = compile(`property itemDelimiter as number = 0
function mouseItem() as number
  return 42
end function
on spriteStep
  set itemDelimiter to mouseItem()
end`);
  expect(program.usesPointer).toBeUndefined();
  expect(runBehavior(program, {}, step)).toEqual({
    ok: true,
    state: { itemDelimiter: 42 },
    actions: [],
  });
  function labels(tail: string) {
    const source = 'on movieStarted\n  ' + tail;
    return behaviorCompletions(source, 4, source.length, 'movie').map(({ label }) => label);
  }
  expect(labels('')).toEqual(
    expect.arrayContaining(['select mouseWord', 'select mouseItem', 'set itemDelimiter to']),
  );
  expect(labels('select ')).toEqual(
    expect.arrayContaining([
      'mouseChar',
      'mouseWord',
      'mouseLine',
      'mouseParagraph',
      'mouseItem',
      'mouseField',
    ]),
  );
  expect(labels('set itemDelimiter to ')).toContain('itemDelimiter()');
  expect(labels('local n as number = ')).toEqual(
    expect.arrayContaining(['mouseChar()', 'mouseWord()', 'mouseLine()', 'mouseItem()']),
  );
  expect(highlightBehaviorSource(handler('select mouseWord'), 4)[1]).toContainEqual({
    kind: 'keyword',
    text: 'mouseWord',
  });
});
