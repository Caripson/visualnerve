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

const wing = '0bd7dc4b-979e-4978-b7cc-5ecfc51fdcac';
type SpriteResolver = NonNullable<BehaviorRunOptions['spriteDirectToStage']>;

it('indexes both sprite readers and writers and distinguishes saved vectors from event targets', () => {
  const result = compileStudioBehavior(
    `parameter leftWing as text
parameter rightWing as text
on spriteActivated
  set directToStage of sprite leftWing to spriteDirectToStage(rightWing)
  set directToStage of sprite event.spriteId to not spriteDirectToStage(event.spriteId)
end`,
    4,
    'sprite',
  );
  if (!result.ok) throw new Error(result.error.message);
  expect(result.program).toMatchObject({
    usesSpriteDirectToStage: true,
    spriteDirectToStageParameters: ['leftWing', 'rightWing'],
    eventSpriteDirectToStage: true,
  });
  expect(result.program.usesDirectToStage).toBeUndefined();
  expect(result.program.spriteGeometryParameters).toBeUndefined();
  const spriteDirectToStage = vi.fn<SpriteResolver>((id) => id === wing);
  const event = {
    ...start,
    kind: 'spriteActivated',
    spriteId: 'event-target',
    spanId: 'first',
    input: 'pointer',
  } as const;
  const leftWing = '0bd7dc4b-979e-4978-b7cc-5ecfc51fdcaa';
  expect(
    runBehavior(result.program, { leftWing, rightWing: wing }, event, { spriteDirectToStage }),
  ).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setSpriteDirectToStage', spriteId: leftWing, enabled: true },
      { kind: 'setSpriteDirectToStage', spriteId: 'event-target', enabled: true },
    ],
  });
  expect(spriteDirectToStage.mock.calls.map(([id]) => id)).toEqual([
    leftWing,
    wing,
    'event-target',
    'event-target',
  ]);
});

it('passes earlier vector placements and removals to each channel read including the RHS of a setter', () => {
  const code = program(`parameter channel as number
on startMovie
  place sprite channel from member "Wing" at 1, 2 size 3, 4
  set directToStage of sprite channel to not spriteDirectToStage(channel)
  if spriteDirectToStage(channel) then
    remove sprite channel
  end if
  place sprite channel from member "Another" at 4, 3 size 2, 1
  if not spriteDirectToStage(channel) then
    hold score
  end if
end`);
  expect(code.usesSpriteDirectToStage).toBe(true);
  expect(code.spriteDirectToStageParameters).toBeUndefined();
  const spriteDirectToStage = vi.fn<SpriteResolver>((id, pending) => {
    expect(id).toBe(128);
    return pending.at(-1)?.kind === 'setChannelDirectToStage';
  });
  expect(runBehavior(code, { channel: 128 }, start, { spriteDirectToStage })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'placeSprite', channel: 128 },
      { kind: 'setChannelDirectToStage', channel: 128, enabled: true },
      { kind: 'removeSprite', channel: 128 },
      { kind: 'placeSprite', channel: 128 },
      { kind: 'holdScore' },
    ],
  });
  expect(spriteDirectToStage.mock.calls.map(([, pending]) => pending.map((a) => a.kind))).toEqual([
    ['placeSprite'],
    ['placeSprite'],
    ['placeSprite', 'setChannelDirectToStage'],
    ['placeSprite', 'setChannelDirectToStage', 'removeSprite', 'placeSprite'],
  ]);
});

it('rejects invalid sprite bindings, unavailable targets, and literal and computed channel overflow', () => {
  for (const body of [
    'set directToStage of sprite TARGET to false',
    'local plane as boolean = spriteDirectToStage(TARGET)',
  ]) {
    for (const literal of ['"name"', 'true', '0', '1.25', '129'])
      expect(compileStudioBehavior(movie(body.replace('TARGET', literal))).ok, literal).toBe(false);
    const script = movie(body.replace('TARGET', 'channel'));
    expect(compileStudioBehavior('parameter channel as text = "name"\n' + script).ok).toBe(false);
    const numeric = program('parameter channel as number\n' + script);
    for (const channel of [0, 129]) {
      const spriteDirectToStage = vi.fn<SpriteResolver>(() => true);
      expect(runBehavior(numeric, { channel }, start, { spriteDirectToStage })).toMatchObject({
        ok: false,
        error: { code: 'limit', line: 3 },
      });
      expect(spriteDirectToStage).not.toHaveBeenCalled();
    }
    const saved = program('parameter channel as text\n' + script);
    expect(
      runBehavior(saved, { channel: 'name' }, start, { spriteDirectToStage: () => true }),
    ).toMatchObject({ ok: false, error: { code: 'type', line: 3 } });
    for (const spriteDirectToStage of [
      undefined,
      () => 1 as unknown as boolean,
      () => {
        throw new Error('Empty channel.');
      },
    ]) {
      const result = runBehavior(saved, { channel: wing }, start, { spriteDirectToStage });
      expect(result).toMatchObject({ ok: false, error: { code: 'binding', line: 3 } });
      expect(result).not.toHaveProperty('actions');
    }
  }
});

it('completes both vector targets and one-based script channels without offering free text', () => {
  const choices = (prefix: string) => {
    const source =
      'parameter wing as text\nparameter channel as number\nparameter mode as boolean\non spriteActivated\n  ' +
      prefix;
    return behaviorCompletions(source, 4, source.length).map((c) => c.label);
  };
  expect(choices('set directToStage of ')).toEqual(expect.arrayContaining(['sprite', 'member']));
  for (const prefix of ['set directToStage of sprite ', 'if spriteDirectToStage(']) {
    expect(choices(prefix)).toEqual(
      expect.arrayContaining(['wing', 'event.spriteId', 'channel', '1']),
    );
    expect(choices(prefix)).not.toContain('0');
    expect(choices(prefix)).not.toContain('""');
  }
  expect(choices('if spriteDir')).toContain('spriteDirectToStage()');
  for (const target of ['wing', 'channel', '1', 'event.spriteId'])
    expect(choices('set directToStage of sprite ' + target + ' to ')).toEqual(
      expect.arrayContaining(['mode', 'false', 'true']),
    );
});
