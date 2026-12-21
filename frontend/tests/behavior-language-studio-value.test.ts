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
const source = (body: string, header = '') => header + 'on frameEntered\n  ' + body + '\nend';
function compile(body: string, header = '') {
  const built = compileStudioBehavior(source(body, header), 4, 'frame');
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}
const messages = (...texts: string[]) => texts.map((text) => ({ text }));
const input = 'parameter formula as text\n';

it('reads editable formulas in the current lexical scope without losing decimal types', () => {
  const program = compile(
    `local count as number = 4
  set factor to 2.5
  the floatPrecision = 3
  put value(formula)
  set count to 6
  put value(formula)
  put floatP(value(formula))
  put integerP(value("3"))
  put floatP(value("3.0"))
  put value("the frame + the ticks")
  put value("1 + 2 * 3") * 2
  put value("1") / value("2")
  put (value("3.0")).sqrt`,
    input + 'property factor as decimal = 1.0\n',
  );
  expect(runBehavior(program, { formula: 'count * factor + event.frame' }, frame)).toMatchObject({
    ok: true,
    state: { factor: 2.5 },
    output: messages('27.000', '32.000', 'true', 'true', 'true', '77', '14', '0.500', '1.732'),
  });
});

it('passes scalar, point and list results to typed locals, functions, comparisons and messages', () => {
  const program = compile(
    `local n as number = value("2+1")
  local animals as list of text = value("[" & QUOTE & "cat" & QUOTE & "," & QUOTE & "dog" & QUOTE & "]")
  local origin as point = value("point(2, 4)")
  put animals
  put at(animals, value("2"))
  put count(value("[2,4,8]"))
  put listP(value("[2,4,8]"))
  put listP(origin)
  put listP(rect(1,2,3,4))
  put origin + value("point(1, 2)")
  put value("origin") == origin
  put twice(value("n"))
  put value("n > 2") and TRUE
  put value("n") mod 2
  put stringP(value(QUOTE & "hej" & QUOTE))
  put length("hej")
  send "answer" to sprite other with value("n"), value("2.0")`,
    'parameter other as text\nfunction twice(n as number) as number\n  return value("n*2")\nend function\n',
  );
  const actual = runBehavior(program, { other: crypto.randomUUID() }, frame);
  expect(actual).toMatchObject({
    ok: true,
    output: messages(
      '["cat","dog"]',
      'dog',
      '3',
      'true',
      'true',
      'true',
      'point(3, 6)',
      'true',
      '6',
      'true',
      '1',
      'true',
      '3',
    ),
    actions: [
      {
        kind: 'spriteSend',
        args: [
          { type: 'number', value: 3 },
          { type: 'decimal', value: 2 },
        ],
      },
    ],
  });
});

it('distinguishes VOID from text, an empty string, false and zero', () => {
  const program = compile(`put value("penny")
  put voidP(VOID)
  put voidP("VOID")
  put value("penny") == VOID
  put value("penny") != "VOID"
  put voidP(EMPTY)
  put voidP(FALSE)
  put voidP(0)
  put floatP(VOID)
  put stringP(VOID)
  put listP(VOID)
  put "x" & VOID
  if voidP(value("bad")) or value("bad") + 1 == 2 then
    put "handled"
  end if`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages(
      'VOID',
      'true',
      'false',
      'true',
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'xVOID',
      'handled',
    ),
  });
});

it('joins values after addition and before comparison, retaining spaces and line breaks', () => {
  const program = compile(`the floatPrecision = 2
  put "a" & 2 + 3 && 1.5 * 2 == "a5 3.00"
  put "hej" && "du" & "!"
  put QUOTE & SPACE & TAB & RETURN & QUOTE
  put "x" & [1,2,3]
  put value("the sqrt of" && "2.0")
  put value("2" & "+" & "3")`);
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('true', 'hej du!', '" \t\n"', 'x[1,2,3]', '1.41', '5'),
  });
});

it('uses the saved meanings of words that were already valid names', () => {
  const program = compile(
    `local TRUE as number = 7
  local SPACE as number = 2
  local VOID as number = 9
  put TRUE + SPACE + VOID
  put value(1)
  put voidP(1)
  put length(1)
  put listP(1)`,
    ['value', 'voidP', 'length', 'listP']
      .map((name) => 'function ' + name + '(n as number) as number\n  return n + 4\nend function\n')
      .join(''),
  );
  expect(runBehavior(program, {}, frame)).toMatchObject({
    ok: true,
    output: messages('18', '5', '5', '5', '5'),
  });
  for (const version of [1, 2, 3])
    for (const expr of ['value("4")', '"a" & "b"', '"a" && "b"', 'QUOTE', 'VOID', '[1,2]']) {
      expect(
        compileBehavior('on connectionAdded\n  rename event.target to ' + expr + '\nend', version)
          .ok,
      ).toBe(false);
    }
});

it('isolates malformed viewer expressions, handler calls and statements from the host', () => {
  const program = compile(
    'put value(formula)\n  put "still running"',
    input + 'function hidden() as number\n  return 42\nend function\n',
  );
  for (const formula of [
    '',
    '   ',
    '7 2',
    '2+',
    '7 # comment',
    '7\nput 8',
    '1/0',
    '1.0 + "bad"',
    '[1,"text":]',
    'random(1) bad',
    'random(6) / 0',
    'put 1',
    'stop movie',
    'set the randomSeed to 3',
    'the floatPrecision = 2',
    'value("1")',
    'hidden()',
    'spriteX("id")',
    'fieldText("id")',
    'constructor("7")',
    'unknown.name',
    '\u0000',
  ]) {
    const next = runBehavior(program, { formula }, frame);
    expect(next, formula).toMatchObject({
      ok: true,
      actions: [],
      output: messages('VOID', 'still running'),
    });
    expect(next).not.toHaveProperty('nextRandomSeed');
  }
});

it('enforces the declared type at assignment and does not commit a mismatched value', () => {
  const program = compile(
    'put "before"\n  set total to value(formula)',
    input + 'property total as number = 1\n',
  );
  for (const formula of ['2.0', 'true', '"2"', 'penny', '[1,2]']) {
    const next = runBehavior(program, { formula }, frame);
    expect(next, formula).toMatchObject({
      ok: false,
      error: { code: 'type', line: 5, column: 16 },
    });
    expect(next).not.toHaveProperty('output');
    expect(next).not.toHaveProperty('state');
  }
});

it('shares call, work, expression and text limits across input and saved script', () => {
  const program = compile('put "before"\n  put value(formula)', input);
  for (const formula of [
    '('.repeat(18) + '3' + ')'.repeat(18),
    Array(130).fill('1').join('+'),
    Array(600).fill('1').join('+') + '?',
    '[' + Array(65).fill('2').join(',') + ']',
  ]) {
    expect(runBehavior(program, { formula }, frame)).toMatchObject({
      ok: false,
      error: { code: 'limit', line: 4, column: 7 },
    });
  }
  const repeated = compile('repeat 2\n    put value(formula)\n  end repeat', input);
  const overHalf = ' '.repeat(BEHAVIOR_LIMITS.sourceLength / 2) + '1';
  expect(runBehavior(repeated, { formula: overHalf }, frame)).toMatchObject({
    ok: false,
    error: { code: 'limit', message: expect.stringContaining('expression text') },
  });
  const calls = compile('repeat 17\n    put value("abs(-1)")\n  end repeat');
  expect(runBehavior(calls, {}, frame)).toMatchObject({
    ok: false,
    error: { code: 'limit', message: expect.stringContaining('Too many calls') },
  });
});

it('does not execute a computed operand twice or read a skipped expression', () => {
  const observer = vi.fn();
  const program = compile(`put true or value("random(6)") == 0
  put value("random(6)") + 1
  put string(value("random(6)"))
  put the randomSeed`);
  const result = runBehavior(program, {}, frame, { randomSeed: 42, onReadRandomSeed: observer });
  const direct = runBehavior(
    compile('put true\n  put random(6) + 1\n  put string(random(6))\n  put the randomSeed'),
    {},
    frame,
    { randomSeed: 42 },
  );
  if (!direct.ok || !result.ok) throw new Error('Expected successful formula execution.');
  expect(result.nextRandomSeed).toBe(direct.nextRandomSeed);
  expect(observer.mock.calls).toEqual([[42]]);
  expect(result.output?.map((x) => x.text)).toEqual(direct.output?.map((x) => x.text));
});

it('retains decimal state through serialized handler boundaries, independently of display precision', () => {
  const program = compile(
    `the floatPrecision = 0
  set distance to value("distance + speed * 0.5")
  set total to total + distance
  put distance
  put floatP(total)`,
    'parameter speed as decimal\nproperty distance as decimal = 0.0\nglobal total as decimal = 0.125\n',
  );
  const first = runBehavior(program, { speed: 2.5 }, frame);
  expect(first).toMatchObject({
    ok: true,
    state: { distance: 1.25 },
    globals: { total: 1.375 },
    output: messages('1', 'true'),
  });
  if (!first.ok) throw new Error('Expected successful first event.');
  expect(
    runBehavior(
      program,
      { speed: 2.5 },
      frame,
      JSON.parse(JSON.stringify({ state: first.state, globals: first.globals })),
    ),
  ).toMatchObject({
    ok: true,
    state: { distance: 2.5 },
    globals: { total: 3.875 },
    output: messages('3', 'true'),
  });
  for (const amount of [Infinity, -Infinity, NaN, '2.5', false]) {
    for (const options of [{ state: { distance: amount } }, { globals: { total: amount } }])
      expect(runBehavior(program, { speed: 1.5 }, frame, options)).toMatchObject({
        ok: false,
        error: { code: 'binding' },
      });
  }
  for (const header of ['property distance as decimal = 2', 'global distance as decimal = "0.5"'])
    expect(compileStudioBehavior(source('put distance', header + '\n'), 4, 'frame')).toMatchObject({
      ok: false,
      error: { line: 1, code: 'type' },
    });
  const old = compileBehavior(
    'property total as decimal = 1.5\non queueChanged\n  set total to 2.5\nend',
    3,
  );
  expect(old.ok).toBe(false);
});

it('keeps decimal values and formula scope private to each parent script instance', () => {
  const script = {
    id: 'measure',
    version: 4,
    source: `parent
property weight as decimal = 1.0
function add(delta as decimal) as decimal
  set weight to value("weight + delta")
  return weight
end function`,
  };
  const built = compileStudioBehavior(
    `instance leftBox = new "measure"(weight = 0.25)
instance rightBox = new "measure"(weight = 0.75)
on frameEntered
  put leftBox.add(0.125)
  put rightBox.add(0.125)
end`,
    4,
    'frame',
    [script],
  );
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  const result = runBehavior(built.program, {}, frame);
  expect(result).toMatchObject({ ok: true, output: messages('0.375', '0.875') });
  if (!result.ok) throw new Error('Expected parent to succeed.');
  expect(runBehavior(built.program, {}, frame, { state: result.state })).toMatchObject({
    ok: true,
    output: messages('0.5', '1'),
  });
});

it('reads the actual movie tempo, preserving the stream on a failed calculation', () => {
  const program = compile(`put value("the frameTempo")
  put random(value("6"))
  put value("random(6) / 0")
  put random(6)`);
  expect(program).toMatchObject({ usesFrameTempo: true, usesRandom: true });
  const options = { frameTempo: 9.75, randomSeed: 42 };
  const direct = runBehavior(compile('put random(6)\n  put random(6)'), {}, frame, options);
  if (!direct.ok || !direct.output) throw Error('Expected two draws.');
  const result = runBehavior(program, {}, frame, options);
  expect(result).toMatchObject({
    ok: true,
    nextRandomSeed: direct.nextRandomSeed,
    output: messages('9.75', direct.output[0].text, 'VOID', direct.output[1].text),
  });
});

it('carries the formula text budget across a play marker checkpoint', () => {
  const program = compile(
    'put value(formula)\n  play marker target\n  put value(formula)',
    input + 'parameter target as text\n',
  );
  const bindings = {
    formula: ' '.repeat(BEHAVIOR_LIMITS.sourceLength / 2) + '1',
    target: crypto.randomUUID(),
  };
  const first = runBehavior(program, bindings, frame);
  if (!first.ok || !first.continuation) throw Error('Missing checkpoint');
  const continuation = JSON.parse(JSON.stringify(first.continuation));
  expect(runBehavior(program, bindings, frame, { continuation })).toMatchObject({
    ok: false,
    error: { code: 'limit', message: expect.stringContaining('expression text') },
  });
});

it('matches runtime argument types in Parent calls without exposing imported declarations', () => {
  const script = {
    id: 'measure',
    version: 4,
    source: `parent
global weight as decimal = 1.0
global hidden as decimal = 0.0
function add(delta as decimal) as decimal
  set weight to value("weight + delta")
  return weight
end function`,
  };
  const built = compileStudioBehavior(
    `instance box = new "measure"
property weight as decimal = 2.0
parameter formula as text
on frameEntered
  call "add", box, value(formula)
  put weight
  put value("weight")
  put value("hidden")
  put box.add(value("0.25"))
end`,
    4,
    'frame',
    [script],
  );
  if (!built.ok) throw Error(JSON.stringify(built.error));
  expect(runBehavior(built.program, { formula: '0.125' }, frame)).toMatchObject({
    ok: true,
    output: messages('2', '2', 'VOID', '1.375'),
  });
  for (const formula of ['3', 'false', 'penny'])
    expect(runBehavior(built.program, { formula }, frame)).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
});

it('checks computed list items at runtime and preserves integral decimal types', () => {
  const program = compile(
    `local numbers as list of number = [value("1"), value(formula)]
  put numbers
  put [value("2"), 3]
  put floatP(at([value("3.0")], 1))`,
    input,
  );
  expect(runBehavior(program, { formula: '2' }, frame)).toMatchObject({
    ok: true,
    output: messages('[1,2]', '[2,3]', 'true'),
  });
  for (const formula of ['2.0', 'penny', 'true', '[2]'])
    expect(runBehavior(program, { formula }, frame)).toMatchObject({
      ok: false,
      error: { code: 'type' },
    });
});
