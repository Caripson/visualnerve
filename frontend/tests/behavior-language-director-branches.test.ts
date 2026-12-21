import { expect, it } from 'vitest';
import {
  BEHAVIOR_LIMITS,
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

function program(body: string, header = '') {
  const built = compile(body, header);
  if (!built.ok) throw Error(JSON.stringify(built.error));
  return built.program;
}

function output(body: string, header = '') {
  const result = runBehavior(program(body, header), {}, start);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.output?.map((row) => row.text) ?? [];
}

it('reads the selector once and stops testing labels at the first match (Dictionary p. 120)', () => {
  expect(
    output(`the randomSeed = 42
chosen = random(6)
saved = the randomSeed
the randomSeed = 42
case random(6) of
  chosen + 1: put "wrong"
  0, chosen, 1 mod 0: put "first"
  chosen: put "duplicate"
  1 mod 0: put "late"
  otherwise: put "fallback"
end case
put the randomSeed == saved`),
  ).toEqual(['first', 'true']);
});

it('matches key characters using the alternate of form and arrow key codes (pp. 213, 328)', () => {
  const movie = program(`case the key
  of "A": put "Apple"
  of "B", "C":
    put the key
    put "Mango"
  otherwise put "Beep"
end case
case (the keyCode) of
  123: put "Left"
  126: put "Forward"
  125: put "Back"
  124: put "Right"
end case`);
  expect(movie.keyboardReaderEvents).toEqual(['movieStarted']);
  function press(lastCode: string, lastKey = lastCode) {
    const run = runBehavior(movie, {}, start, {
      keyboard: { lastCode, lastKey, heldCodes: [lastCode] },
    });
    if (!run.ok) throw Error(JSON.stringify(run.error));
    return run.output?.map((row) => row.text) ?? [];
  }
  expect(press('KeyA', 'A')).toEqual(['Apple']);
  expect(press('KeyC', 'C')).toEqual(['C', 'Mango']);
  expect(press('ArrowLeft')).toEqual(['Beep', 'Left']);
  expect(press('ArrowUp')).toEqual(['Beep', 'Forward']);
  expect(press('ArrowDown')).toEqual(['Beep', 'Back']);
  expect(press('ArrowRight')).toEqual(['Beep', 'Right']);
});

it('uses Studio equality for symbols, text, dates, geometry and dynamic values', () => {
  expect(
    output(`case #North of
  #south, #north: put "symbol"
end case
case "North" of
  "north": put "wrong case"
  otherwise: put "text"
end case
case date(20240301)-1 of
  date(2024,2,29): put "date"
end case
case point(1, 2) of
  point(0, 0), point(1, 2): put "point"
end case
case value("3") of
  "3": put "wrong type"
  2 + 1: put "number"
end case
case 3.0 of
  3: put "equal numbers"
end case
case VOID of
  VOID: put "void"
end case`),
  ).toEqual(['symbol', 'text', 'date', 'point', 'number', 'equal numbers', 'void']);
});

it('distinguishes label punctuation from property lists, strings and nested calls', () => {
  expect(
    output(`case "A:B" of
  "else", concat("A", ":B"):
    note = [#key:"A:B", #count:3]
    put note.key
    put [#example: "case: end case"]
  otherwise: put "no"
end case`),
  ).toEqual(['A:B', '[#example:"case: end case"]']);
});

it('supports single statements, else on the next line, else if chains and one-line else (p. 301)', () => {
  expect(
    output(`result = 0
if true then result = 1
if false then result = 10
else result = result + 1
end if
if result = 2 then put "then" else put "else"
if result = 3 then put "unexpected" else result = result + 2
if result = 3 then
  put "unexpected"
else if result = 4 then
  put result
else if 1 / 0 > 0.0 then
  put "unreachable"
else
  put "wrong"
end if`),
  ).toEqual(['then', '4']);
});

it('keeps else attached to the nearest conditional and preserves the surrounding block', () => {
  expect(
    output(`if true then
  if false then put 1
  else put 2
  end if
else
  put 3
end if
if true then
  if true then put 4
  put 5
else
  put 6
end if`),
  ).toEqual(['2', '4', '5']);
});

it('binds each inline else to the nearest unmatched if on the same line (p. 301)', () => {
  expect(
    output(`if TRUE then if FALSE then put 1 else put 2
if FALSE then if TRUE then put 3 else put 4
if TRUE then if FALSE then put 5 else put 6 else put 7
if FALSE then if TRUE then put 8 else put 9 else put 10`),
  ).toEqual(['2', '6', '10']);
});

it('allows else commands after loop guards without claiming an older outer else block', () => {
  expect(
    output(`repeat with i = 1 to 3
  if i = 1 then next repeat
  else put i
  end if
end repeat
repeat with n = 1 to 3
  if n = 3 then exit repeat
  else put n
  end if
end repeat
repeat with k = 1 to 2
  if k = 1 then
    if k = 1 then next repeat
  else
    put "outer"
  end if
end repeat`),
  ).toEqual(['2', '3', '1', '2', 'outer']);
});

it('distinguishes symbol operands from comments after a colon, then or else', () => {
  expect(
    output(`case #go of
  #stop: put #red
  #go: if TRUE then put #green else put #red
  otherwise: put #yellow
end case
if FALSE then put #no else put #yes #comment
case 1 of
  1: # comment
    put #done
end case`),
  ).toEqual(['#green', '#yes', '#done']);
});

it('selects only the innermost matching arm, respecting loop control and local scope', () => {
  expect(
    output(`repeat with i = 1 to 5
  case i of
    1: next repeat
    2, 3:
      local label as number = i * 10
      case label of
        20: put label
        otherwise: put label + 1
      end case
    4: exit repeat
    otherwise:
      local label as text = "unreachable"
      put label
  end case
end repeat
put i`),
  ).toEqual(['20', '31', '4']);
});

it('recognizes exhaustive returns inside a function but rejects missing paths', () => {
  const fn = `function direction(n as number) as text
  case n of
    1, 2: return "up"
    otherwise:
      if n < 0 then return "down" else return "stay"
  end case
end function
`;
  expect(output('put direction(1)\nput direction(-1)\nput direction(0)', fn)).toEqual([
    'up',
    'down',
    'stay',
  ]);
  expect(compile('put direction(0)', fn.replace('otherwise:', '0:')).ok).toBe(false);
  expect(compile('put direction(0)', fn.replace(' else return "stay"', '')).ok).toBe(false);
});

it('resumes inside the selected arm without re-reading the selector after play marker', () => {
  const destination = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';
  const built = compileStudioBehavior(
    `parameter target as text
on frameEntered
  case event.frame of
    1: put "wrong"
    2:
      original = event.frame
      play marker target
      put original
      put event.frame
    otherwise: put "default"
  end case
  put "done"
end`,
    4,
    'frame',
  );
  if (!built.ok) throw Error(JSON.stringify(built.error));
  const frame = {
    kind: 'frameEntered',
    sceneId: 's',
    frame: 2,
    tick: 0,
    arrivalOrdinal: 1,
  } as const;
  const first = runBehavior(built.program, { target: destination }, frame);
  if (!first.ok || !first.continuation) throw Error(JSON.stringify(first));
  expect(first.actions).toMatchObject([{ kind: 'playScoreMarker', markerId: destination }]);
  const next = runBehavior(
    built.program,
    { target: destination },
    { ...frame, frame: 1, tick: 200 },
    {
      continuation: JSON.parse(JSON.stringify(first.continuation)),
    },
  );
  expect(next).toMatchObject({
    ok: true,
    output: [{ text: '2' }, { text: '1' }, { text: 'done' }],
  });
  expect(next).not.toHaveProperty('continuation');
});

it('writes to outer Message variables and drops per-branch temporaries', () => {
  const result = runStudioMessageCommand(`answer = 0
case 10 of
  10:
    temp = 2
    if temp = 2 then answer = temp * 5
  otherwise: answer = 1
end case
put answer`);
  expect(result).toMatchObject({
    ok: true,
    variables: [{ name: 'answer', type: 'number', value: 10 }],
    output: [{ text: '10', line: 8 }],
  });
});

it('keeps case, of and otherwise usable as existing names in Studio scripts', () => {
  expect(output('case = 2\nof = 3\notherwise = 4\nput case + of + otherwise')).toEqual(['9']);
});

it('retains the old conditional grammar in versions 1 to 3', () => {
  const rename = 'rename event.target to "yes"';
  for (const version of [1, 2, 3]) {
    const build = (body: string) =>
      compileBehavior('on connectionAdded\n' + body + '\nend', version);
    expect(build(`if true then\n${rename}\nend if`).ok).toBe(true);
    expect(build(`if true then ${rename}`).ok).toBe(false);
    expect(build(`case true of\ntrue: ${rename}\nend case`).ok).toBe(false);
  }
});

it('limits nested cases and charges each attempted label to the handler budget', () => {
  const cases = (count: number) =>
    'case 1 of\n1:\n'.repeat(count) + 'put "ok"' + '\nend case'.repeat(count);
  expect(output(cases(BEHAVIOR_LIMITS.nestingDepth))).toEqual(['ok']);
  expect(compile(cases(BEHAVIOR_LIMITS.nestingDepth + 1))).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
  const labels = Array.from(
    { length: BEHAVIOR_LIMITS.instructionsPerHandler + 1 },
    (_, i) => i,
  ).join(', ');
  const test = (n: number) => program(`case ${n} of\n${labels}: put "ok"\nend case`);
  expect(runBehavior(test(0), {}, start)).toMatchObject({ ok: true, output: [{ text: 'ok' }] });
  expect(runBehavior(test(-1), {}, start)).toMatchObject({ ok: false, error: { code: 'limit' } });
});

it.each([
  'case 1 of\nend case',
  'case 1 of\notherwise: put 1\nend case',
  'case 1 of\n1:\n2: put 1\nend case',
  'case 1 of\n1: put 1\nput 2\nend case',
  'case [1,2] of\n1: put 1\nend case',
  'case 1 of\n[1,2]: put 1\nend case',
  'case 1 of\n1 put 1\nend case',
  'case 1 of\n1,: put 1\nend case',
  'case 1 of\n1: put 1\notherwise: put 3\n2: put 2\nend case',
  'case 1 of\n1: put 1\notherwise: put 3\notherwise: put 4\nend case',
  'case 1 of\n1: put 1\nend if',
  'case 1 of\n1: put 1\n2: put unknown\nend case',
  'case 1 of\n1: temp = 2\n2: put temp\nend case',
  'case 1 of\n1: temp = 2\nend case\nput temp',
  'case 1 of\n1: play done\nend case\nput 1',
  'if true then temp = 1\nput temp',
  'if true then put 1 else put unknown',
  'if true then put 1 else',
  'if false then\nput 1\nelse if true then\nput 2',
])('rejects malformed or out-of-scope branches in %s', (body) => {
  expect(compile(body).ok).toBe(false);
});
