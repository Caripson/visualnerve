import { expect, it } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  runStudioMessageCommand,
} from '../src/behaviors/language';
import { defaultStudioBehaviorTrialEvent } from '../src/studio/behavior-diagnostics';

const start = defaultStudioBehaviorTrialEvent('movieStarted');
function compile(body: string, header = '') {
  return compileStudioBehavior(`${header}on startMovie\n${body}\nend`, 4, 'movie');
}

function run(body: string, header = '') {
  const built = compile(body, header);
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return runBehavior(built.program, {}, start);
}

function output(body: string, header = '') {
  const result = run(body, header);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.output?.map((row) => row.text) ?? [];
}

it('finds a match in a function and keeps the counter after exit repeat (Dictionary p. 223)', () => {
  expect(
    output(
      'put firstMatch(7)\nput firstMatch(2)',
      `function firstMatch(n as number) as number
  repeat with i = 1 to 1000
    if i = n then exit repeat
  end repeat
  return i
end function
`,
    ),
  ).toEqual(['7', '2']);
});

it('matches the printed odds example including single equals, mod and next repeat (p. 433)', () => {
  expect(
    output(`repeat with i = 1 to 10
  if (i mod 2) = 0 then next repeat
  put i
end repeat`),
  ).toEqual(['1', '3', '5', '7', '9']);
});

it('takes inclusive range bounds once and skips reversed intervals without overwriting existing variables', () => {
  expect(
    output(`last = 4
repeat with n = 1 + 1 to last
  last = 1
  put n
end repeat
repeat with n = 5 to 2
  put "unexpected"
end repeat
put n
repeat with k = 1 down to 2
  put "unexpected"
end repeat
put k
repeat with m = 0 down to -2
  put m
end repeat
repeat with m = 3 down to 3
  put m
end repeat`),
  ).toEqual(['2', '3', '4', '4', '1', '0', '-1', '-2', '3']);
});

it('preserves list order and value types across writes, duplicates, nested values and empty lists', () => {
  expect(
    output(`values = [3, 1, 2]
sort values
repeat with n in values
  deleteAt values, 1
  put n
end repeat
put count(values)
repeat with v in [#gold: 9, #gold: 7]
  put v
end repeat
repeat with cell in [#blue, "blue", [6, 8], true]
  put cell
end repeat
repeat with missing in []
  put "unexpected"
end repeat
put voidP(missing)`),
  ).toEqual(['1', '2', '3', '0', '9', '7', '#blue', 'blue', '[6,8]', 'true', 'true']);
});

it('uses the nearest loop for multi-line continue and break inside a nested while', () => {
  expect(
    output(`repeat 2
  counter = 0
  repeat while counter < 6
    counter = counter + 1
    if counter = 1 then
      next repeat
    else
      if counter = 3 then
        exit repeat
      end if
    end if
    put counter
  end repeat
  put counter
end repeat
repeat while FALSE
  put "unreachable"
end repeat`),
  ).toEqual(['2', '3', '2', '3']);
});

it('writes properties and globals without allowing invalid item assignments', () => {
  const header = 'property total as number = 0\nglobal label as text = "start"\n';
  expect(
    run(
      `repeat with total = 2 to 4
  put total
end repeat
repeat with label in ["one", "two"]
  put label
end repeat`,
      header,
    ),
  ).toMatchObject({ ok: true, state: { total: 4 }, globals: { label: 'two' } });
  expect(
    run(
      `repeat with total in [1, "two"]
  put total
end repeat`,
      header,
    ),
  ).toMatchObject({ ok: false, error: { code: 'type' } });
});

it('checks actual passes and the handler budget, including empty and skipped bodies', () => {
  expect(output('repeat with i = 1 to 32\nend repeat\nput i')).toEqual(['32']);
  expect(
    output('repeat with i = 1 to 999999\n  if i = 32 then exit repeat\nend repeat\nput i'),
  ).toEqual(['32']);
  for (const body of [
    'repeat with i = 0 to 32\nend repeat',
    'repeat with i = 4 down to -28\n  next repeat\nend repeat',
    'repeat while TRUE\nend repeat',
    'repeat 32\nrepeat with i = 1 to 5\nend repeat\nend repeat',
  ])
    expect(run(body)).toMatchObject({ ok: false, error: { code: 'limit' } });
});

it('retains the existing counter syntax and contextual names in previously saved scripts', () => {
  expect(
    output(`with = 5
while = 2
next = 1
exit = 1
repeat with mod 2
  put next
end repeat
repeat while
  put exit
end repeat`),
  ).toEqual(['1', '1', '1']);
  for (const version of [1, 2, 3])
    for (const clause of ['with i = 1 to 2', 'with i in [3]', 'while true']) {
      const result = compileBehavior(
        'on connectionAdded\nrepeat ' + clause + '\nend repeat\nend',
        version,
      );
      expect(result.ok).toBe(false);
    }
});

it.each([
  'next repeat',
  'if TRUE then exit repeat',
  'repeat while 3\nend repeat',
  'repeat with i = 0.5 to 2\nend repeat',
  'repeat with i = 0 down 2\nend repeat',
  'repeat with i in "ABC"\nend repeat',
  'repeat with i in 12\nend repeat',
  'repeat with i = 1 to 2\nnext repeat 2\nend repeat',
  'word = "cat"\nrepeat with word = 1 to 2\nend repeat',
  'repeat with steps = 1 to 2\nend repeat',
  'repeat 2\n local inside as number = 1\nend repeat\nput inside',
])('rejects invalid repeat syntax or access in %s', (body) => {
  expect(compile(body, 'parameter steps as number = 2\n').ok).toBe(false);
});

it('runs multi-line loops in Message and returns the final variable for the next command', () => {
  const result = runStudioMessageCommand('repeat with n = 1 to 3\n  put n\nend repeat');
  expect(result).toMatchObject({ ok: true, variables: [{ name: 'n', type: 'number', value: 3 }] });
});
