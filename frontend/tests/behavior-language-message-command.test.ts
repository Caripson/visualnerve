import { expect, it, vi } from 'vitest';
import {
  compileStudioBehavior,
  runStudioMessageCommand,
  type StudioMessageVariable,
} from '../src/behaviors/language';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';

const output = (...texts: string[]) => texts.map((text) => ({ text }));
function run(command: string, variables: readonly StudioMessageVariable[] = []) {
  const result = runStudioMessageCommand(command, variables);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result;
}

it('runs a single expression or a block at the original source positions and never replays previous commands', () => {
  const first = run('  n = 2\n  put "once"');
  expect(first).toMatchObject({
    variables: [{ name: 'n', type: 'number', value: 2 }],
    output: [{ text: 'once', line: 2, column: 3 }],
  });
  const second = run('repeat 2\n  n = n + 4\nend repeat\n  put n', first.variables);
  expect(second.output).toEqual([{ line: 4, column: 3, text: '10' }]);
  expect(run('   n * 2', second.variables).output).toEqual([{ line: 1, column: 4, text: '20' }]);
  expect(first.variables[0].value).toBe(2);
  expect(run('the traceLoad').output).toEqual([{ line: 1, column: 1, text: '0' }]);
  expect(run('\r\n  the traceLoad\n').output).toEqual([{ line: 2, column: 3, text: '0' }]);
  expect(runStudioMessageCommand('  1 / 0')).toMatchObject({
    ok: false,
    error: { line: 1, column: 7 },
  });
  expect(runStudioMessageCommand('  the trace = TRUE\n   3 + 4')).toMatchObject({
    ok: false,
    error: { line: 2 },
  });
});

it('keeps individual types through JSON, text writes, sorted insertion, nested fields and reassignment', () => {
  const a = run(
    'name = "Jo"\nprice = 2.0\nuser = [#name:name, #tags:[#blue,"red"]]\nids = [2,1]\nsort ids\nmissing = VOID',
  );
  const previous = JSON.parse(JSON.stringify(a.variables));
  const b = run(
    `put "han" after name
user.name = name
user.tags.add(#orange)
ids.add(0)
put floatP(price)
put voidP(missing)
put user
put ids
price = #free
showLocals`,
    previous,
  );
  expect(b.output).toMatchObject(
    output('true', 'true', '[#name:"Johan",#tags:[#blue,"red",#orange]]', '[0,1,2]'),
  );
  expect(run('symbolP(price)', b.variables).output).toMatchObject(output('true'));
  expect(run('user.name', a.variables).output).toMatchObject(output('Jo'));
  expect(previous).toEqual(a.variables);
});

it('publishes only outer console variables and presents them as globals', () => {
  const first = run(`local name as text = "Johan"
if true then
  temp = 2
end if
showLocals
showGlobals`);
  expect(first.output).toEqual([{ line: 6, column: 1, text: 'name = Johan' }]);
  expect(first.variables).toEqual([{ name: 'name', type: 'text', value: 'Johan' }]);
  expect(runStudioMessageCommand('temp', first.variables).ok).toBe(false);
  const unchanged = run('if false then\n  clearGlobals\nend if', first.variables);
  expect(unchanged).not.toHaveProperty('clearedGlobals');
  expect(unchanged.variables).toEqual(first.variables);
  const reset = run('clearGlobals\nn = 5\nshowGlobals', first.variables);
  expect(reset).toMatchObject({
    clearedGlobals: true,
    variables: [{ name: 'n', type: 'number', value: 5 }],
    output: output('n = 5'),
  });
  expect(run('clearGlobals', reset.variables).variables).toEqual([]);
});

it('reads a movie snapshot by name without exposing writable movie globals', () => {
  const script = compileStudioBehavior(
    'global varv as number = 0\nglobal user as propList = [#name:"Ada"]\non startMovie\n  showGlobals\nend',
  );
  if (!script.ok) throw new Error(script.error.message);
  const globalDeclarations = script.program.globals!;
  const globals = { varv: 2, user: globalDeclarations[1].initialValue };
  const movie = { globals, globalDeclarations };
  const values = run('n = 3').variables;
  const call = (cmd: string) => runStudioMessageCommand(cmd, values, movie);
  expect(call('varv + n')).toMatchObject({ ok: true, output: output('5') });
  expect(call('showGlobals')).toMatchObject({
    ok: true,
    output: output('varv = 2', 'user = [#name:"Ada"]', 'n = 3'),
  });
  expect(call('clearGlobals\nshowGlobals')).toMatchObject({
    ok: true,
    clearedGlobals: true,
    variables: [],
    output: output('varv = 2', 'user = [#name:"Ada"]'),
  });
  for (const command of ['varv = 42', 'set varv to 42', 'user.name = "changed"']) {
    const result = call(command);
    expect(result, command).toMatchObject({
      ok: false,
      error: { code: 'context', line: 1, column: 1, message: expect.stringMatching(/read-only/) },
    });
    expect(result).not.toHaveProperty('variables');
  }
  expect(runStudioMessageCommand('showGlobals', run('varv = 20').variables, movie)).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
  expect(globals.varv).toBe(2);
  expect(call('user.name')).toMatchObject({ ok: true, output: output('Ada') });
});

it('evaluates a submitted expression once with the active event, trace and numeric preferences', () => {
  const event = {
    kind: 'movieStarted',
    sceneId: 'scene',
    frame: 8,
    tick: 600,
    arrivalOrdinal: 3,
  } as const;
  const traceSettings = { trace: true, traceLoad: 2, traceLogFile: 'Eval.txt' } as const;
  const options = { randomSeed: 123, floatPrecision: 2, traceSettings };
  const value = runStudioMessageCommand('  1.5 + event.frame', [], options, event);
  expect(value).toMatchObject({
    ok: true,
    actions: [],
    output: [
      { category: 'statement', text: '1.5 + event.frame', logFile: 'Eval.txt', line: 1, column: 3 },
      { text: '9.50', logFile: 'Eval.txt', line: 1, column: 3 },
    ],
  });
  const explicit = runStudioMessageCommand('put random(6)', [], options, event);
  const bare = runStudioMessageCommand('random(6)', [], options, event);
  if (!bare.ok || !explicit.ok) throw new Error('Random should run.');
  expect(bare.nextRandomSeed).toBe(explicit.nextRandomSeed);
  expect(bare.output?.at(-1)?.text).toBe(explicit.output?.at(-1)?.text);
});

it('rejects handler escapes and rolls back output and variable changes on invalid commands', () => {
  for (const command of [
    'end\non startMovie\n  put 2',
    'on startMovie\n  put 2\nend',
    'global name as text = "x"',
    'use "module" as tools',
    'function f() as number\n  return 1\nend function',
    'repeat 1\n  put 1',
    '  # empty',
  ]) {
    expect(runStudioMessageCommand(command), command).toMatchObject({ ok: false });
  }
  const previous = run('n = 5').variables;
  const result = runStudioMessageCommand(
    'n = n + 1\nshowGlobals\nclearGlobals\n  put getAt([1],2)',
    previous,
  );
  expect(result).toMatchObject({ ok: false, error: { line: 4 } });
  for (const key of ['output', 'variables', 'actions', 'clearedGlobals'])
    expect(result).not.toHaveProperty(key);
  expect(run('n', previous).output).toMatchObject(output('5'));
});

it('enforces variable count, encoding size and input types before publishing a new session', () => {
  const full = Array.from({ length: BEHAVIOR_LIMITS.globals }, (_, i) => 'n' + i + ' = ' + i).join(
    '\n',
  );
  const values = run(full).variables;
  const getter = vi.fn(() => 4);
  const invalid = Object.defineProperty({ ...values[0] }, 'value', { get: getter });
  expect(runStudioMessageCommand('showGlobals', [invalid])).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
  expect(getter).not.toHaveBeenCalled();
  expect(values).toHaveLength(BEHAVIOR_LIMITS.globals);
  expect(runStudioMessageCommand('other = 1', values)).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
  const huge = Array.from({ length: 6 }, (_, i) => ({
    name: 'x' + i,
    type: 'text' as const,
    value: 'å'.repeat(6000),
  }));
  expect(runStudioMessageCommand('put 7', huge)).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
  expect(
    runStudioMessageCommand('put n', [{ name: 'n', type: 'number', value: 'bad' }]),
  ).toMatchObject({ ok: false, error: { code: 'binding' } });
  expect(runStudioMessageCommand('a'.repeat(BEHAVIOR_LIMITS.sourceLength + 1))).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
});
