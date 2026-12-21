import { expect, it, vi } from 'vitest';
import { compileStudioBehavior, compileBehavior, runBehavior } from '../src/behaviors/language';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
const frame = {
  kind: 'frameEntered',
  sceneId: 's',
  frame: 17,
  tick: 3000,
  arrivalOrdinal: 1,
} as const;
function source(body: string, header = '') {
  return header + 'on frameEntered\n  ' + body + '\nend';
}
function compile(body: string, header = '') {
  const built = compileStudioBehavior(source(body, header), 4, 'frame');
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return built.program;
}
const messages = (...texts: string[]) => texts.map((text) => ({ text }));

it('reads one-based ranges, nested chunks and counts through both spellings', () => {
  const prog = compile(`put "Hej  alla" & RETURN & "Grön bil" into notes
  local i as number = 1
  local n as number = 2
  put char 1 of word 2 of line 2 of notes
  put notes.line[2].word[n].char[i]
  put notes.line[i..n].word[i + 1..n + 1]
  put word 1 to 2 of notes
  put the number of chars in "A😀Ö"
  put "A😀Ö".char.count
  put "A😀Ö".length
  put "A😀Ö".char[2..3]
  put chars("A😀Ö",2,3)
  put the number of lines in notes
  put notes.line.count
  put the number of words in line 1 of notes
  put notes.line[2].word.count
  put the last char in the last word of notes
  put the last line of notes
  put word 3 of line 1 of notes == EMPTY
  put notes.word[4..99]
  put char 4 to 1 of "abc"`);
  expect(runBehavior(prog, {}, frame)).toMatchObject({
    ok: true,
    actions: [],
    output: messages(
      'b',
      'b',
      'alla\nGrön',
      'Hej  alla',
      '3',
      '3',
      '4',
      '😀Ö',
      '😀Ö',
      '2',
      '2',
      '2',
      '2',
      'l',
      'Grön bil',
      'true',
      'bil',
      '',
    ),
  });
});

it('parses item delimiter aliases, captures actual reads and uses staged values in functions and formulas', () => {
  const prog = compile(
    `put the itemDelimiter
  set the itemDelimiter to "|"
  put itemDelimiter()
  put "X|Y||Z" into row
  put row.item.count
  put the number of items in row
  put item 3 of row == EMPTY
  put row.item[2..10]
  put part(row)
  put value("the last item of row")
  the itemDelimiter = TAB
  put part("A" & TAB & "B")
  set itemDelimiter to ","
  put value("the itemDelimiter")`,
    'function part(row as text) as text\n  return item 2 of row\nend function\n',
  );
  expect(prog.itemDelimiterReaderEvents).toEqual(['frameEntered']);
  const onReadItemDelimiter = vi.fn();
  expect(runBehavior(prog, {}, frame, { itemDelimiter: '-', onReadItemDelimiter })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setItemDelimiter', delimiter: '|' },
      { kind: 'setItemDelimiter', delimiter: '\t' },
      { kind: 'setItemDelimiter', delimiter: ',' },
    ],
    output: messages('-', '|', '4', '4', 'true', 'Y||Z', 'Y', 'Z', 'B', ','),
  });
  expect(onReadItemDelimiter).toHaveBeenCalledTimes(1);
  onReadItemDelimiter.mockClear();
  const skipped = compile(
    'put true or item 1 of "a,b" == "a"\n  put value("the last word of label")',
    'parameter label as text\n',
  );
  expect(
    runBehavior(skipped, { label: 'two words' }, frame, { onReadItemDelimiter }),
  ).toMatchObject({ ok: true, output: messages('true', 'words') });
  expect(onReadItemDelimiter).not.toHaveBeenCalled();
});

it('distinguishes Lingo text operators from exact contains() and overloads offset without changing geometry', () => {
  const prog = compile(`put "Åland" starts "aL"
  put "SÄKERHET" contains "aker"
  put not "abc" starts "b" and "a" & "b" contains "AB"
  put contains("Åland", "aland")
  put offset("HO", "😀aHöjd")
  put offset("x","Hej")
  put offset(rect(1,2,3,4), 2,-2)
  put value(QUOTE & "hej" & QUOTE) starts "H"
  put value(QUOTE & "Hej" & QUOTE & " contains " & QUOTE & "E" & QUOTE)`);
  expect(runBehavior(prog, {}, frame)).toMatchObject({
    ok: true,
    output: messages('true', 'true', 'true', 'false', '3', '0', 'rect(3, 0, 5, 2)', 'true', 'true'),
  });
});

it('writes in order, preserving adjacent text and block scope without printing the edits', () => {
  const prog = compile(
    `put "fox dog cat" into animalList
  put "elk " before word 2 of animalList
  put "!" after animalList.word[4]
  put animalList
  put "hej" into groupName
  put 2 after groupName
  put "0" before groupName
  put "abc" & RETURN & "anna bil" into row
  put "A" into char 1 of word 1 of line 2 of row
  put "båt" into row.line[2].word[2]
  put groupName
  put row
  put "A" into box
  put "C" into item 3 of box
  put box
  put highlight("bana")
  the floatPrecision = 3
  put 3.5 into label
  put label`,
    `property groupName as text = ""
global row as text = ""
function highlight(s as text) as text
  put "!" after s
  put "[" before s
  put "]" after s
  return s
end function
`,
  );
  expect(runBehavior(prog, {}, frame)).toMatchObject({
    ok: true,
    state: { groupName: '0hej2' },
    globals: { row: 'abc\nAnna båt' },
    actions: [{ kind: 'setFloatPrecision', precision: 3 }],
    output: messages('fox elk dog cat!', '0hej2', 'abc\nAnna båt', 'A,,C', '[bana!]', '3.500'),
  });
  expect(
    compileStudioBehavior(source('if true then\n    put "cat" into name\n  end if\n  put name')),
  ).toMatchObject({ ok: false });
});

it('edits the attached Stage field in order and leaves ordinary reads at the original snapshot', () => {
  const spriteId = crypto.randomUUID();
  const built = compileStudioBehavior(
    `on spriteStep
  put "blue" into word 1 of fieldText(event.spriteId)
  put "!" after fieldText(event.spriteId)
  put "[" before fieldText(event.spriteId).word[2]
  put fieldText(event.spriteId)
end`,
    4,
    'sprite',
  );
  if (!built.ok) throw Error(JSON.stringify(built.error));
  const fields = { focus: spriteId, values: [{ spriteId, text: 'red pen', start: 0, end: 0 }] };
  expect(
    runBehavior(
      built.program,
      {},
      { ...frame, kind: 'spriteStep', spriteId, spanId: 's' },
      { fields },
    ),
  ).toMatchObject({
    ok: true,
    actions: ['blue pen', 'blue pen!', 'blue [pen!'].map((text) => ({
      kind: 'setFieldText',
      spriteId,
      text,
    })),
    output: messages('red pen'),
  });
  expect(fields.values[0].text).toBe('red pen');
});

it('accepts named operands, older geometry functions and aliases without reserving the new words', () => {
  const prog = compile(
    `local word as text = "one"
  local line as text = "two"
  local item as number = 7
  local char as number = 4
  local starts as boolean = true
  put word && line
  put item + char
  put starts
  put chars(7)`,
    'function chars(n as number) as number\n  return n + 2\nend function\n',
  );
  expect(runBehavior(prog, {}, frame)).toMatchObject({
    ok: true,
    output: messages('one two', '11', 'true', '9'),
  });
  for (const version of [1, 2, 3])
    for (const expression of [
      'word 1 of "a b"',
      '"a".char[1]',
      '"a" contains "a"',
      'the itemDelimiter',
    ]) {
      expect(
        compileBehavior(
          'on connectionAdded\n  rename event.target to ' + expression + '\nend',
          version,
        ).ok,
      ).toBe(false);
    }
});

it('checks text, indexes, write access and editing limits before publishing changes', () => {
  for (const expr of [
    'the itemDelimiter = "ab"',
    'put word 1.0 of "a"',
    'put char 1 of 5',
    'put "x" into "literal"',
    'put "x" into target',
    'put "x" into word 1 of target',
    'put word of "abc"',
    'put "x" into "hi".word.count',
    'put "abc" starts 1',
    'put 1 contains "1"',
    'put "abc".char[1..]',
    'put "a" after fieldText(target)',
  ]) {
    expect(
      compileStudioBehavior(source(expr, 'parameter target as text\n'), 4, 'frame').ok,
      expr,
    ).toBe(false);
  }
  for (const expr of [
    'put char value("1.0") of "x"',
    'put value("1") starts "x"',
    'put value("1").word[1]',
    'put "x" into item 999999999 of label',
    'put "x" after label',
  ]) {
    const prog = compile(
      'put "ready"\n  put target into label\n  ' + expr,
      'parameter target as text\nproperty label as text = ""\n',
    );
    const result = runBehavior(prog, { target: 'x'.repeat(BEHAVIOR_LIMITS.sourceLength) }, frame);
    expect(result, expr).toMatchObject({ ok: false });
    expect(result).not.toHaveProperty('output');
    expect(result).not.toHaveProperty('state');
  }
});

it('resolves computed chunk indexes once and in the same order for reading and writing', () => {
  const program = compile(`put "ab cd" into letters
  the randomSeed = 42
  put letters.word[random(2)].char[random(2)]
  put the randomSeed into snapshot
  the randomSeed = 42
  put "*" into letters.word[random(2)].char[random(2)]
  put letters
  put string(the randomSeed) == snapshot`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('c', 'ab *d', 'true'),
  });
});

it('accepts a prefix and a variable with the same spelling in one expression', () => {
  const program = compile(`put "red ball" into word
  put "x,y" into item
  put "a" & RETURN & "b" into line
  put "ab" into char
  local index as number = 2
  put word 1 of word
  put "kit" into word index of word
  put word
  put item 1 of item
  put line 2 of line
  put char (index - 1) of char
  put word contains "kit"`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('red', 'red kit', 'x', 'b', 'a', 'true'),
  });
});
