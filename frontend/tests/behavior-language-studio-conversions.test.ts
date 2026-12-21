import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 7,
  tick: 700,
  arrivalOrdinal: 1,
} as const;

function compile(source: string) {
  const built = compileStudioBehavior(source);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

it('converts whole and decimal numbers and complete numeric text, rounding halves away from zero', () => {
  const code = compile(`property total as number = 0
on frameEntered
  local amount as decimal = float(event.frame) / float(" +.2e1 ")
  set total to integer(amount)
  put amount
  put integer(3.75)
  put integer("-2.5")
  put integer(-2.49)
  put round(-2.5)
  put integer(7)
  put float(-1.25)
end`);
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    state: { total: 4 },
    output: ['3.5', '4', '-3', '-2', '-2', '7', '-1.25'].map((text) => ({ text })),
  });
});

it('tests compiled types even when a decimal value is a whole number at runtime', () => {
  const code = compile(`parameter amount as decimal
function isDecimal(value as decimal) as boolean
  return floatP(value) and not integerP(value)
end function
on frameEntered
  put floatP(7.0)
  put integerP(7.0)
  put floatP(7)
  put integerP(7)
  put isDecimal(amount)
  put floatP(float(7))
  put integerP(integer(7.0))
  put floatP(14 / 2)
  put integerP("7")
  put floatP(true)
end`);
  expect(runBehavior(code, { amount: 7 }, frame)).toMatchObject({
    ok: true,
    output: [true, false, false, true, true, true, true, true, false, false].map((value) => ({
      text: String(value),
    })),
  });
});

it('uses the same text as put and distinguishes geometry from collections with matching keys', () => {
  const code = compile(`property values as list of decimal = []
property coords as map of number = {}
on frameEntered
  set coords to put(put(coords, "y", 2), "x", 1)
  put string(coords)
  put string(point(1,2))
  put string(rect(0,0,1,2))
  put string(append(values, 2.5))
  put concat(string(7), string(false))
  put string("Hello")
  put floatP(coords)
  put integerP(values)
  put integerP(point(1,2))
  put floatP(rect(0,0,1,2))
end`);
  expect(runBehavior(code, {}, frame)).toMatchObject({
    ok: true,
    output: [
      '{"x":1,"y":2}',
      'point(1, 2)',
      'rect(0, 0, 1, 2)',
      '[2.5]',
      '7false',
      'Hello',
      'false',
      'false',
      'false',
      'false',
    ].map((text) => ({ text })),
  });
});

it('rejects invalid text and unsafe conversions at the call without publishing partial results', () => {
  for (const [expression, code] of [
    ['float("")', 'type'],
    ['integer("  ")', 'type'],
    ['float("0x10")', 'type'],
    ['integer("1.2kg")', 'type'],
    ['float("1e999")', 'type'],
    ['integer("9007199254740992")', 'limit'],
  ]) {
    const program = compile(`on frameEntered
  signal score "before"
  put "before"
  put ${expression}
end`);
    const result = runBehavior(program, {}, frame);
    expect(result, expression).toMatchObject({ ok: false, error: { code, line: 4, column: 7 } });
    expect(result).not.toHaveProperty('output');
    expect(result).not.toHaveProperty('actions');
  }
  const long = compile(`parameter textValue as text
property items as list of text = []
on frameEntered
  put string(append(items, textValue))
end`);
  expect(
    runBehavior(long, { textValue: 'a'.repeat(BEHAVIOR_LIMITS.sourceLength) }, frame),
  ).toMatchObject({ ok: false, error: { code: 'limit', line: 4, column: 7 } });
});

it('checks arity and argument types before running a conversion', () => {
  for (const expression of [
    'float(false)',
    'integer(point(1,2))',
    'string()',
    'floatP(1,2)',
    'integerP()',
  ])
    expect(
      compileStudioBehavior(`on frameEntered\n  put ${expression}\nend`),
      expression,
    ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
});

it.each(['float', 'integer', 'floatP', 'integerP', 'string'])(
  'keeps %s available for existing parameters, variables and user functions',
  (name) => {
    for (const version of [1, 2, 3]) {
      expect(
        compileBehavior(
          `parameter ${name} as text\non connectionAdded\n  rename event.target to ${name}\nend`,
          version,
        ).ok,
      ).toBe(true);
      expect(
        compileBehavior(`on connectionAdded\n  rename event.target to ${name}(7)\nend`, version).ok,
      ).toBe(false);
    }
    const user = compile(`function ${name}(input as number) as number
  return input + 10
end function
on frameEntered
  local ${name} as number = 5
  put ${name}(${name})
end`);
    expect(runBehavior(user, {}, frame)).toMatchObject({ ok: true, output: [{ text: '15' }] });
    const param = compile(`parameter ${name} as text\non frameEntered\n  put ${name}\nend`);
    expect(runBehavior(param, { [name]: 'kept' }, frame)).toMatchObject({
      ok: true,
      output: [{ text: 'kept' }],
    });
  },
);
