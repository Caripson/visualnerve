import { expect, it, vi } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  compileStudioBehavior,
  initialStudioInputState,
  runBehavior,
} from '../src/behaviors/language';
import type { StudioTextRun } from '../src/behaviors/text-runs';

const spriteId = 'note';
const step = {
  kind: 'spriteStep',
  spriteId,
  spanId: 'span',
  sceneId: 'intro',
  frame: 2,
  tick: 40,
  arrivalOrdinal: 1,
} as const;
function compile(body: string, header = '') {
  const built = compileStudioBehavior(header + 'on spriteStep\n  ' + body + '\nend', 4, 'sprite');
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return built.program;
}

function fieldWrite(line: number, text: string, runs?: StudioTextRun[]) {
  return { kind: 'setFieldText', spriteId, text, line, column: 3, ...(runs && { runs }) };
}

const first = { fontWeight: 'bold', link: 'Intro' } as const;
const middle = { fontStyle: 'italic', link: 'Body' } as const;
const last = { color: '#335577', link: 'End' };
const note = {
  spriteId,
  text: 'red red red',
  start: 0,
  end: 3,
  runs: [
    { start: 0, end: 3, ...first },
    { start: 4, end: 7, ...middle },
    { start: 8, end: 11, ...last },
  ],
};

it('removes just the addressed occurrence and keeps reads and observers on the entry snapshot', () => {
  const program = compile(`delete word 2 of fieldText(event.spriteId)
  delete the last char of fieldText(event.spriteId)
  put fieldText(event.spriteId)
  put selectedText(event.spriteId)`);
  const fields = { focus: spriteId, values: [structuredClone(note)] };
  const onReadField = vi.fn();
  const result = runBehavior(program, {}, step, { fields, onReadField });
  expect(result).toMatchObject({ ok: true, output: [{ text: note.text }, { text: 'red' }] });
  expect(result.ok && result.actions).toEqual([
    fieldWrite(2, 'red red', [
      { start: 0, end: 3, ...first },
      { start: 4, end: 7, ...last },
    ]),
    fieldWrite(3, 'red re', [
      { start: 0, end: 3, ...first },
      { start: 4, end: 6, ...last },
    ]),
  ]);
  expect(onReadField.mock.calls).toEqual([[spriteId]]);
  expect(fields.values).toEqual([note]);
});

it('inherits the first replaced style and link across mixed runs, even with repeated text', () => {
  const program = compile(`put "red" into fieldText(event.spriteId).word[1..2]
  put "😀" after fieldText(event.spriteId).word[1]
  put "!" before word 2 of fieldText(event.spriteId)`);
  const fields = { focus: spriteId, values: [note] };
  expect(runBehavior(program, {}, step, { fields })).toEqual({
    ok: true,
    actions: [
      fieldWrite(2, 'red red', [
        { start: 0, end: 3, ...first },
        { start: 4, end: 7, ...last },
      ]),
      fieldWrite(3, 'red😀 red', [
        { start: 0, end: 5, ...first },
        { start: 6, end: 9, ...last },
      ]),
      fieldWrite(4, 'red😀 !red', [
        { start: 0, end: 5, ...first },
        { start: 7, end: 10, ...last },
      ]),
    ],
  });
});

it('uses staged HTML, selection and replacement when deleting a nested Unicode chunk', () => {
  const program = compile(`set fieldHTML of sprite to "<b>one</b><br><i>two</i>"
  set fieldSelection of sprite to 4, 7
  set selectedText of sprite to "A😀B"
  delete fieldText(event.spriteId).line[2].word[1].char[2]`);
  const onReadField = vi.fn();
  const bold = { start: 0, end: 3, fontWeight: 'bold' } as const;
  expect(runBehavior(program, {}, step, { onReadField })).toEqual({
    ok: true,
    actions: [
      fieldWrite(2, 'one\ntwo', [bold, { start: 4, end: 7, fontStyle: 'italic' }]),
      { kind: 'setFieldSelection', spriteId, start: 4, end: 7, line: 3, column: 3 },
      { kind: 'setSelectedText', spriteId, text: 'A😀B', line: 4, column: 3 },
      fieldWrite(5, 'one\nAB', [bold, { start: 4, end: 6, fontStyle: 'italic' }]),
    ],
  });
  expect(onReadField).not.toHaveBeenCalled();
});

it('carries links through mouseWord selection and a subsequent chunk write', () => {
  const program = compile(`select mouseWord
  set selectedText of sprite to "blue"
  put "!" after word 2 of fieldText(event.spriteId)`);
  const fields = { focus: spriteId, values: [note] };
  const inputState = {
    ...initialStudioInputState(),
    inside: true,
    spriteId,
    castId: 'cast',
    charIndex: 6,
    wordIndex: 2,
    lineIndex: 1,
  };
  expect(runBehavior(program, {}, step, { fields, inputState })).toEqual({
    ok: true,
    actions: [
      { kind: 'setFieldSelection', spriteId, start: 4, end: 7, line: 2, column: 3 },
      { kind: 'setSelectedText', spriteId, text: 'blue', line: 3, column: 3 },
      fieldWrite(4, 'red blue! red', [
        { start: 0, end: 3, ...first },
        { start: 4, end: 9, ...middle },
        { start: 10, end: 13, ...last },
      ]),
    ],
  });
});

it('leaves missing chunks untouched, including the selection used by the next write', () => {
  const program = compile(`delete word 7 of fieldText(event.spriteId)
  delete fieldText(event.spriteId).line[3].char[1]
  set selectedText of sprite to "x"
  delete word 3 of fieldText(event.spriteId)`);
  expect(runBehavior(program, {}, step, { fields: { focus: spriteId, values: [note] } })).toEqual({
    ok: true,
    actions: [
      { kind: 'setSelectedText', spriteId, text: 'x', line: 4, column: 3 },
      fieldWrite(5, 'x red', [
        { start: 0, end: 1, ...first },
        { start: 2, end: 5, ...middle },
      ]),
    ],
  });
});

it('clears inline formatting on whole-field replacement and keeps later edits plain', () => {
  const program = compile(`put "new text" into fieldText(event.spriteId)
  put "!" after fieldText(event.spriteId)
  delete word 1 of fieldText(event.spriteId)`);
  const onReadField = vi.fn();
  expect(
    runBehavior(program, {}, step, { fields: { focus: spriteId, values: [note] }, onReadField }),
  ).toEqual({
    ok: true,
    actions: [fieldWrite(2, 'new text'), fieldWrite(3, 'new text!'), fieldWrite(4, 'text!')],
  });
  expect(onReadField).not.toHaveBeenCalled();
});

it('deletes chunks from locals, function arguments, properties and globals without field actions', () => {
  const program = compile(
    `put "one two" & RETURN & "three four" into label
  delete label.line[2].word[1]
  delete the last char of title
  set the itemDelimiter to "|"
  delete item 2 to 3 of row
  put shorten(label)
  put label`,
    `property title as text = "Hi😀"
global row as text = "a|b|c|d"
function shorten(s as text) as text
  delete line 1 of s
  return s
end function
`,
  );
  expect(runBehavior(program, {}, step)).toMatchObject({
    ok: true,
    actions: [{ kind: 'setItemDelimiter', delimiter: '|' }],
    state: { title: 'Hi' },
    globals: { row: 'a|d' },
    output: [{ text: 'four' }, { text: 'one two\nfour' }],
  });
});

it('rejects delete without a writable text chunk in the current scope', () => {
  for (const statement of [
    'delete title',
    'delete fieldText(event.spriteId)',
    'delete title.word.count',
    'delete word 1 of "literal"',
    'delete word 1 of target',
    'delete word 1 of fieldText(target)',
    'delete word 1 of fieldHTML(event.spriteId)',
    'delete word 1 of event.spriteId',
  ]) {
    const source = `parameter target as text
property title as text = "note"
on spriteStep
  ${statement}
end`;
    expect(compileStudioBehavior(source, 4, 'sprite'), statement).toMatchObject({
      ok: false,
      error: { line: 4 },
    });
  }
});

it('rejects bad ranges and excessive padding without publishing earlier edits or output', () => {
  for (const statement of [
    'delete char 0 of fieldText(event.spriteId)',
    'delete fieldText(event.spriteId).word[3..1]',
    'put "x" into item 999999999 of fieldText(event.spriteId)',
  ]) {
    const program = compile(`put "ready"
  delete word 2 of fieldText(event.spriteId)
  ${statement}`);
    const fields = { focus: spriteId, values: [structuredClone(note)] };
    const result = runBehavior(program, {}, step, { fields });
    expect(result, statement).toMatchObject({ ok: false, error: { line: 4 } });
    expect(result).not.toHaveProperty('actions');
    expect(result).not.toHaveProperty('output');
    expect(fields.values).toEqual([note]);
  }
});

it('bounds the edited field by UTF-16 length, including the unchanged rich text', () => {
  const text = 'a'.repeat(BEHAVIOR_LIMITS.sourceLength - 1);
  const fields = { focus: spriteId, values: [{ ...note, text }] };
  const program = compile('put "😀" after char 1 of fieldText(event.spriteId)');
  expect(runBehavior(program, {}, step, { fields })).toMatchObject({
    ok: false,
    error: { line: 2 },
  });
});
