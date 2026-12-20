import { expect, it, vi } from 'vitest';
import {
  compileStudioBehavior,
  compileBehavior,
  runBehavior,
  studioPointerPhasesForProgram,
} from '../src/behaviors/language';
import {
  studioBehaviorLanguageContract,
  studioPointerPhases,
} from '../src/behaviors/language-contract';

const event = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 4,
  tick: 24,
  arrivalOrdinal: 1,
} as const;
function compile(source: string) {
  const built = compileStudioBehavior(source);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

function result(expression: string) {
  const program = compile(`property matched as boolean = false
on frameEntered
  set matched to ${expression}
end`);
  return runBehavior(program, {}, event);
}

it.each([
  ['true or false and false', false],
  ['true or (false and false)', true],
  ['false and false or true', true],
  ['not (event.frame < 4 or event.sceneId != "intro")', true],
  ['not event.frame == 4 or not false', true],
  ['not true and false', false],
  ['not not true', true],
  ['not (not true and false)', true],
  ['(2 + event.frame) * 3 == 18 and 1 < 2', true],
  ['(true or false) == (not false)', true],
  ['(event.frame > 7) != (event.sceneId == "intro")', true],
  ['not (point(2, 4) == point(2, 5))', true],
])('combines typed terms, comparisons and explicit groups in %s', (source, matched) => {
  expect(result(source)).toMatchObject({ ok: true, state: { matched } });
});

it('passes boolean expressions through typed locals, collections, function arguments, returns and actions', () => {
  const program = compile(`property active as boolean = false
global allowed as boolean = true
function choose(flag as boolean, n as number) as boolean
  return not flag or (n >= 2 and n < 8)
end function
on frameEntered
  local checks as list of boolean = []
  set checks to append(checks, event.frame > 0 and not event.frame == 5)
  local good as boolean = choose(at(checks, 1) and allowed, event.frame)
  set active to good or false
  set allowed to not active
  set editShortCutsEnabled to active and not allowed
  if (allowed or active) and good then
    signal score "yes"
  else
    signal score "no"
  end if
end`);
  expect(runBehavior(program, {}, event, { globals: { allowed: true } })).toMatchObject({
    ok: true,
    state: { active: true },
    globals: { allowed: false },
    actions: [
      { kind: 'setEditShortCutsEnabled', enabled: true },
      { kind: 'signalScore', signal: 'yes' },
    ],
  });
});

it('skips unused terms without reading their fields, evaluating calls or consuming call budget', () => {
  const late = 'lineCount("unknown") > 0';
  const read = vi.fn();
  const program = compile(`on frameEntered
  if true or ${late} and false or event.frame == 4 then
    signal score "passed"
  end if
end`);
  expect(runBehavior(program, {}, event, { fieldLayout: read })).toMatchObject({
    ok: true,
    actions: [{ signal: 'passed' }],
  });
  expect(read).not.toHaveBeenCalled();
  expect(result('false and ' + late)).toMatchObject({ ok: true, state: { matched: false } });
  expect(result('false or ' + late)).toMatchObject({ ok: false, error: { code: 'binding' } });
  expect(result('true or false and ' + late)).toMatchObject({
    ok: false,
    error: { code: 'binding' },
  });
  expect(result('true' + ' or abs(1) > 0'.repeat(34))).toMatchObject({
    ok: true,
    state: { matched: true },
  });
  expect(result('false' + ' or abs(1) < 0'.repeat(34))).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
});

it('keeps or and not contextual for existing VNS 4 movie sources and adjacent coordinates', () => {
  const program = compile(`property not as boolean = false
property or as number = 17
on frameEntered
  if not == false and or == 17 then
    apply impulse 1 or to body "track"
  end if
end`);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    actions: [{ command: { x: 1, y: 17 } }],
  });
  const names = compile(`function not(flag as boolean) as boolean
  return flag
end function
function or() as boolean
  return true
end function
on frameEntered
  if not(true) and or() then
    signal score "legacy"
  end if
end`);
  expect(runBehavior(names, {}, event)).toMatchObject({
    ok: true,
    actions: [{ signal: 'legacy' }],
  });
});

it('keeps non-Studio versions and their old and-only grammar intact', () => {
  expect(studioBehaviorLanguageContract().precedence.slice(-2)).toEqual([['not'], ['and', 'or']]);
  for (const version of [1, 2, 3]) {
    const source = (condition: string) => `on connectionAdded
  if ${condition} then
    rename event.target to "matched"
  end if
end`;
    expect(compileBehavior(source('true and false'), version).ok).toBe(true);
    for (const word of ['true or false', 'not true', '(true and true)'])
      expect(compileBehavior(source(word), version).ok).toBe(false);
  }
});

it('preserves type checks even in skipped branches, and bounds nesting', () => {
  for (const invalid of [
    'true or 7',
    'not 14',
    'true or false > true',
    'false and 1 == "1"',
    'not',
    'not ()',
    'false or',
    'not (1 + 3)',
    'true or false or 0',
    'true or true == true == false',
  ]) {
    expect(
      compileStudioBehavior(
        `on frameEntered\n  if ${invalid} then\n    signal score "yes"\n  end if\nend`,
      ).ok,
      invalid,
    ).toBe(false);
  }
  expect(
    compileStudioBehavior(
      'on frameEntered\n  if ' +
        'not '.repeat(17) +
        'true then\n    signal score "yes"\n  end if\nend',
    ),
  ).toMatchObject({ ok: false, error: { code: 'limit' } });
});

it('observes each reachable pointer phase through or and negated or unguarded alternatives', () => {
  const phases = (guard: string) =>
    studioPointerPhasesForProgram(
      compile('on spritePointer\n  if ' + guard + ' then\n    pass\n  end if\nend'),
    );
  const down = 'event.phase == "down"',
    up = 'event.phase == "up"';
  expect(phases(down + ' or ' + up)).toEqual(new Set(['down', 'up']));
  expect(phases('(' + down + ' or ' + up + ') and not event.alt')).toEqual(new Set(['down', 'up']));
  expect(phases(down + ' and (event.ctrl or event.meta)')).toEqual(new Set(['down']));
  for (const guard of [
    'not ' + down,
    down + ' or event.alt',
    'not (' + down + ' or ' + up + ')',
    down + ' or (' + up + ' or event.ctrl)',
  ])
    expect(phases(guard)).toEqual(new Set(studioPointerPhases));
});
