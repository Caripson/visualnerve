import { expect, it } from 'vitest';
import { compileStudioBehavior, runBehavior } from '../src/behaviors/language';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;

function run(body: string, declarations = '') {
  const built = compileStudioBehavior(`${declarations}on frameEntered\n  ${body}\nend`, 4, 'frame');
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return runBehavior(built.program, {}, frame);
}

function messages(...expressions: string[]) {
  const result = run(expressions.map((expr) => 'put ' + expr).join('\n  '));
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.output!.map(({ text }) => text);
}

it('rounds integer roots, preserves decimal roots and returns a typed zero for negative inputs', () => {
  expect(messages('sqrt(2)', 'sqrt(3)', 'sqrt(0)', 'sqrt(-3)', 'sqrt(-3.0)')).toEqual([
    '1',
    '2',
    '0',
    '0',
    '0',
  ]);
  expect(Number(messages('sqrt(3.0)')[0])).toBeCloseTo(1.7320508075688772, 14);
  expect(messages('integerP(sqrt(-3))', 'floatP(sqrt(-3.0))', 'floatP(sqrt(float(4)))')).toEqual([
    'true',
    'true',
    'true',
  ]);
  // Both roots round to the same binary float, on opposite sides of the true midpoint.
  expect(messages('sqrt(4503599694479360)', 'sqrt(4503599694479361)')).toEqual([
    '67108864',
    '67108865',
  ]);
});

it('returns a decimal for all four numeric pairs in power', () => {
  for (const [expression, value] of [
    ['power(4, 3)', '64'],
    ['power(9, 0.5)', '3'],
    ['power(2.0, -3)', '0.125'],
    ['power(-2.0, 3.0)', '-8'],
  ])
    expect(messages(expression, `floatP(${expression})`)).toEqual([value, 'true']);
});

it.each([
  ['sin', 0.8414709848078965],
  ['cos', 0.5403023058681398],
  ['tan', 1.5574077246549023],
  ['atan', 0.7853981633974483],
  ['log', 0],
  ['exp', 2.718281828459045],
] as const)(
  'evaluates %s for integers and decimals using radians and natural logarithms',
  (name, value) => {
    const [whole, decimal, type] = messages(`${name}(1)`, `${name}(1.0)`, `floatP(${name}(1))`);
    expect(Number(whole)).toBeCloseTo(value, 14);
    expect(decimal).toBe(whole);
    expect(type).toBe('true');
  },
);

it('preserves fractional values through nested math calls', () => {
  const [log, original, angle] = messages('log(10.5)', 'exp(log(10.5))', 'tan(atan(-0.25))');
  expect(Number(log)).toBeCloseTo(2.3513752571634776, 14);
  expect(Number(original)).toBeCloseTo(10.5, 12);
  expect(Number(angle)).toBeCloseTo(-0.25, 14);
});

it('diagnoses domain and range errors at the call without returning earlier output or actions', () => {
  for (const [expression, code, message] of [
    ['log(0)', 'type', /log.*positive/],
    ['log(-0.5)', 'type', /log.*positive/],
    ['power(0, -1)', 'type', /power.*zero/],
    ['power(-4, 0.5)', 'type', /power.*negative base/],
    ['power(2, 1024)', 'limit', /power.*finite decimal/],
    ['exp(1000)', 'limit', /exp.*finite decimal/],
  ] as const) {
    const result = run(`signal score "before"\n  put "before"\n  put ${expression}`);
    expect(result, expression).toMatchObject({
      ok: false,
      error: { code, message, line: 4, column: 7 },
    });
    expect(result).not.toHaveProperty('actions');
    expect(result).not.toHaveProperty('output');
  }
});

it('rejects wrong argument counts and nonnumeric input before running', () => {
  for (const expression of [
    'sqrt("3")',
    'power(1)',
    'power(true, 3)',
    'sin()',
    'atan(1, 2)',
    'exp(false)',
  ])
    expect(
      compileStudioBehavior(`on frameEntered\n  put ${expression}\nend`),
      expression,
    ).toMatchObject({ ok: false, error: { code: 'type', line: 2 } });
});

it('preserves existing functions and local names when adding math built-ins', () => {
  for (const name of ['sqrt', 'power', 'sin', 'cos', 'tan', 'atan', 'log', 'exp', 'random']) {
    const result = run(
      `local ${name} as number = 2\n  put ${name}(${name})`,
      `function ${name}(input as number) as number\n  return input + 10\nend function\n`,
    );
    expect(result, name).toMatchObject({ ok: true, output: [{ text: '12' }] });
  }
});
