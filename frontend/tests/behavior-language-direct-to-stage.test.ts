import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  type BehaviorRunOptions,
} from '../src/behaviors/language';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const start = {
  kind: 'movieStarted',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
const movie = (body: string) => 'on startMovie\n  ' + body + '\nend';
function program(source: string) {
  const result = compileStudioBehavior(source, 4, 'movie');
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}
type Resolver = NonNullable<BehaviorRunOptions['directToStage']>;

it('resolves each named member once and observes earlier writes within the same handler', () => {
  const code = program(
    movie(`set directToStage of member "Båt" to not directToStage("Båt")
  if directToStage("Båt") then
    set directToStage of member "Flag" to directToStage("Båt")
    set directToStage of member "Båt" to false
    if not directToStage("Båt") and directToStage("Flag") then
      hold score
    end if
  end if`),
  );
  expect(code.usesDirectToStage).toBe(true);
  expect(
    code.directToStageMembers?.map(({ member, memberLocation: l }) => [member, l.line]),
  ).toEqual([
    ['Båt', 2],
    ['Båt', 2],
    ['Båt', 3],
    ['Flag', 4],
    ['Båt', 4],
    ['Båt', 5],
    ['Båt', 6],
    ['Flag', 6],
  ]);
  const directToStage = vi.fn<Resolver>(() => false);
  expect(runBehavior(code, {}, start, { directToStage })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setDirectToStage', member: 'Båt', enabled: true },
      { kind: 'setDirectToStage', member: 'Flag', enabled: true },
      { kind: 'setDirectToStage', member: 'Båt', enabled: false },
      { kind: 'holdScore' },
    ],
  });
  expect(directToStage.mock.calls).toEqual([['Båt'], ['Flag']]);
  expect(runBehavior(code, {}, start, { directToStage: () => true })).toMatchObject({
    ok: true,
    actions: [{ kind: 'setDirectToStage', member: 'Båt', enabled: false }],
  });
});

it('rejects unknown members and invalid host replies without returning partial actions', () => {
  for (const body of [
    'set directToStage of member "Lost" to true',
    'local plane as boolean = directToStage("Lost")',
  ]) {
    const code = program(movie('hold score\n  ' + body));
    for (const directToStage of [
      undefined,
      () => 1 as unknown as boolean,
      () => {
        throw new Error('Missing video.');
      },
    ]) {
      const result = runBehavior(code, {}, start, { directToStage });
      expect(result).toMatchObject({ ok: false, error: { code: 'binding', line: 3 } });
      expect(result).not.toHaveProperty('actions');
    }
  }
});

it('requires a literal name and typed boolean in a Studio event handler', () => {
  for (const body of [
    'set directToStage of member "" to false',
    'set directToStage of member target to true',
    'set directToStage of sprite "Movie" to false',
    'set directToStage of member "Movie" to 1',
    'set directToStage of member "Movie" to true extra',
    'local plane as boolean = directToStage()',
    'local plane as boolean = directToStage(1)',
    'local plane as boolean = directToStage(target)',
    'local plane as boolean = directToStage(" ")',
    'local plane as boolean = directToStage("Movie", 1)',
    'local plane as text = directToStage("Movie")',
  ])
    expect(compileStudioBehavior('parameter target as text\n' + movie(body)).ok, body).toBe(false);
  for (const version of [1, 2, 3])
    expect(
      compileBehavior('on run\n  set directToStage of member "Movie" to true\nend', version).ok,
    ).toBe(false);
  expect(
    compileStudioBehavior(
      'function status() as boolean\n  return directToStage("Movie")\nend function\n' +
        movie('hold score'),
    ),
  ).toMatchObject({ ok: false, error: { code: 'context', line: 2 } });
});

it('retains user-defined functions named directToStage', () => {
  const code = program(
    'function directToStage(n as number) as number\n  return n + 2\nend function\n' +
      movie('if directToStage(1) == 3 then\n    hold score\n  end if'),
  );
  expect(code.directToStageMembers).toBeUndefined();
  expect(runBehavior(code, {}, start)).toMatchObject({
    ok: true,
    actions: [{ kind: 'holdScore' }],
  });
});

it('offers exact member names and boolean inputs without a selected sprite', () => {
  const choices = (prefix: string) => {
    const source = 'parameter enabled as boolean\non startMovie\n  ' + prefix;
    return behaviorCompletions(source, 4, source.length).map((c) => c.label);
  };
  expect(choices('set dire')).toContain('directToStage');
  expect(choices('set directToStage of ')).toContain('member');
  expect(choices('set directToStage of member ')).toContain('"member name"');
  expect(choices('set directToStage of member "Movie" to ')).toEqual(
    expect.arrayContaining(['true', 'false', 'enabled']),
  );
  expect(choices('if dire')).toContain('directToStage()');
  expect(choices('if directToStage(')).toEqual(['"name"']);
  const tokens = highlightBehaviorSource(
    movie('set directToStage of member "Movie" to directToStage("Flag")'),
    4,
  )[1];
  expect(tokens).toContainEqual({ text: 'directToStage', kind: 'keyword' });
  expect(tokens).toContainEqual({ text: 'directToStage', kind: 'function' });
});
