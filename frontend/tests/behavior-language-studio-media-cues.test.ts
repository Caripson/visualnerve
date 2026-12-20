import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  type BehaviorRunOptions,
} from '../src/behaviors/language';
import { behaviorCompletions } from '../src/behaviors/source-tools';

const start = {
  kind: 'movieStarted',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
const sprite = '0bd7dc4b-979e-4978-b7cc-5ecfc51fdcac';
const movie = (body: string) => 'on startMovie\n  ' + body + '\nend';
function program(source: string) {
  const result = compileStudioBehavior(source, 4, 'movie');
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it('reads ordered Cast cue names, times and counts, including unnamed and repeated cues', () => {
  const script = program(`property first as text = ""
property ms as number = 0
property total as number = 0
property names as list of text = []
on startMovie
  set names to cuePointNames("Färjan")
  set first to at(names, 1)
  set ms to at(cuePointTimes("Färjan"), 2)
  set total to cuePointCount("Färjan")
end`);
  expect(script.usesMediaCues).toBe(true);
  expect(
    script.mediaCueMembers?.map(({ member, memberLocation, scriptId }) => [
      member,
      memberLocation.line,
      scriptId,
    ]),
  ).toEqual([
    ['Färjan', 6, undefined],
    ['Färjan', 8, undefined],
    ['Färjan', 9, undefined],
  ]);
  const names = ['Intro', '', 'Intro'];
  const mediaCues = vi.fn<NonNullable<BehaviorRunOptions['mediaCues']>>((reader) =>
    reader === 'cuePointNames' ? names : reader === 'cuePointTimes' ? [0, 1300, 1400] : 3,
  );
  const result = runBehavior(script, {}, start, { mediaCues });
  names[0] = 'Changed';
  expect(result).toMatchObject({
    ok: true,
    state: { first: 'Intro', ms: 1300, total: 3, names: ['Intro', '', 'Intro'] },
  });
  expect(mediaCues.mock.calls).toEqual([
    ['cuePointNames', 'Färjan'],
    ['cuePointTimes', 'Färjan'],
    ['cuePointCount', 'Färjan'],
  ]);
});

it('honours the VNS 64-item list bound and accepts one-based starts up to the final page', () => {
  const values = Array.from({ length: 256 }, (_, i) => i * 100);
  const script = program(`property one as list of number = []
property two as list of number = []
property endPage as list of number = []
property empty as list of text = []
on startMovie
  set one to cuePointTimes("Track")
  set two to cuePointTimes("Track", count(one) + 1)
  set endPage to cuePointTimes("Track", 255)
  set empty to cuePointNames("Track", 257)
end`);
  expect(
    runBehavior(script, {}, start, {
      mediaCues: (reader) => (reader === 'cuePointNames' ? ['Single'] : values),
    }),
  ).toMatchObject({
    ok: true,
    state: {
      one: values.slice(0, 64),
      two: values.slice(64, 128),
      endPage: [25400, 25500],
      empty: [],
    },
  });
});

it('distinguishes video sprite and sound channel targets, name counts and cue ordinals', () => {
  const script = program(`parameter screen as text
on cuePassed
  local current as number = mostRecentCuePoint(event.channel)
  if isPastCuePoint(event.channel, event.cuePointName) == 2 and isPastCuePoint(screen, current) == 1 then
    signal score asText(mostRecentCuePoint(screen))
  end if
end`);
  expect(script.spriteGeometryParameters).toEqual(['screen']);
  expect(script.mediaCueMembers).toBeUndefined();
  const mediaCues = vi.fn<NonNullable<BehaviorRunOptions['mediaCues']>>((reader, target, id) =>
    reader === 'mostRecentCuePoint' ? (target === sprite ? 5 : 3) : typeof id === 'string' ? 2 : 1,
  );
  expect(
    runBehavior(
      script,
      { screen: sprite },
      {
        ...start,
        kind: 'cuePassed',
        mediaKind: 'audio',
        channel: 8,
        cuePointName: '',
        cuePointNumber: 3,
        timeMs: 2000,
        castId: 'cast',
        spriteId: '',
        spanId: '',
        bodyId: '',
      },
      { mediaCues },
    ),
  ).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: '5' }],
  });
  expect(mediaCues.mock.calls).toEqual([
    ['mostRecentCuePoint', 8],
    ['isPastCuePoint', 8, ''],
    ['isPastCuePoint', sprite, 3],
    ['mostRecentCuePoint', sprite],
  ]);
});

it('allows a missing ordinal, including zero before the first cue', () => {
  const script = program(
    movie(`if isPastCuePoint(1, mostRecentCuePoint(1)) == 0 and isPastCuePoint(2, 0) == 0 then
    hold score
  end if`),
  );
  const mediaCues = vi.fn(() => 0);
  expect(runBehavior(script, {}, start, { mediaCues })).toMatchObject({
    ok: true,
    actions: [{ kind: 'holdScore' }],
  });
  expect(mediaCues.mock.calls).toEqual([
    ['mostRecentCuePoint', 1],
    ['isPastCuePoint', 1, 0],
    ['isPastCuePoint', 2, 0],
  ]);
});

it('tracks imported literal locations once per source and lets local functions shadow new readers', () => {
  const module = {
    id: 'base',
    version: 4,
    source: 'module\nfunction points() as number\n return cuePointCount("Music")\nend function',
  };
  const defs = ['a', 'b'].map((id) => ({
    id,
    version: 4,
    source:
      'module\nuse "base" as helper\nfunction total() as number\n return helper.points()\nend function',
  }));
  const result = compileStudioBehavior(
    'use "a" as leftCount\nuse "b" as rightCount\n' +
      movie('signal score asText(leftCount.total() + rightCount.total())'),
    4,
    'movie',
    [module, ...defs],
  );
  if (!result.ok) throw new Error(result.error.message);
  expect(result.program.mediaCueMembers).toMatchObject([
    {
      kind: 'mediaCueMember',
      member: 'Music',
      scriptId: 'base',
      memberLocation: { kind: 'literal', value: 'Music', line: 3, column: 23 },
    },
  ]);
  expect(result.program.usesMediaCues).toBe(true);
  expect(runBehavior(result.program, {}, start, { mediaCues: () => 2 })).toMatchObject({
    ok: true,
    actions: [{ signal: '4' }],
  });
  const shadow = program(
    'function cuePointCount() as text\n return "old"\nend function\n' +
      movie('signal score cuePointCount()'),
  );
  expect(shadow.usesMediaCues).toBeUndefined();
  expect(runBehavior(shadow, {}, start)).toMatchObject({ ok: true, actions: [{ signal: 'old' }] });
});

it('rejects invalid signatures, nonliteral Cast references and invalid channel or index literals', () => {
  for (const statement of [
    'local x as number = cuePointNames("A")',
    'local x as list of number = cuePointTimes(" ")',
    'local x as list of number = cuePointTimes(concat("A", "B"))',
    'local x as list of number = cuePointTimes("A", 0)',
    'local x as number = cuePointCount("A", 2)',
    'local x as number = mostRecentCuePoint(0)',
    'local x as number = mostRecentCuePoint("not an ID")',
    'local x as number = isPastCuePoint(9, "Name")',
    'local x as number = isPastCuePoint(1, false)',
    'local x as number = isPastCuePoint(1)',
    'local x as number = isPastCuePoint(1, " Name ")',
    'local x as number = isPastCuePoint(1.0, 1)',
  ])
    expect(compileStudioBehavior(movie(statement)), statement).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
  for (const version of [1, 2, 3])
    expect(
      compileBehavior('on run\n  local x as number = cuePointCount("A")\nend', version).ok,
    ).toBe(false);
  const read = program(
    'parameter channel as number\n' + movie('signal score asText(isPastCuePoint(channel, 1))'),
  );
  expect(runBehavior(read, { channel: 9 }, start, { mediaCues: () => 1 })).toMatchObject({
    ok: false,
    error: { code: 'limit', line: 3 },
  });
});

it('reports located host errors, checks returned values and never publishes partial changes', () => {
  const script = program(movie('hold score\n  signal score asText(cuePointCount("Track"))'));
  for (const options of [
    {},
    { mediaCues: () => -1 },
    { mediaCues: () => 257 },
    { mediaCues: () => ['A'] },
  ])
    expect(runBehavior(script, {}, start, options)).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 3, column: 23 },
    });
  const error = runBehavior(script, {}, start, {
    mediaCues: () => {
      throw new Error('Ambiguous Cast name.');
    },
  });
  expect(error).toMatchObject({
    ok: false,
    error: { line: 3, column: 23, message: 'Ambiguous Cast name.' },
  });
  expect(error).not.toHaveProperty('actions');
  for (const [call, value] of [
    ['count(cuePointTimes("A"))', [-1]],
    ['count(cuePointNames("A"))', ['Bad\nname']],
    ['count(cuePointTimes("A"))', Array.from({ length: 257 }, () => 0)],
    ['isPastCuePoint(1, 2)', 2],
    ['mostRecentCuePoint(1)', 2.4],
  ] as const)
    expect(
      runBehavior(program(movie('signal score asText(' + call + ')')), {}, start, {
        mediaCues: () => value,
      }),
    ).toMatchObject({ ok: false, error: { code: 'binding', line: 2 } });
});

it('offers exact member literals, typed page and playback inputs only for VNS 4', () => {
  function choices(line: string, version = 4) {
    const source = 'parameter screen as text\non cuePassed\n  ' + line;
    return behaviorCompletions(source, version, source.length).map((x) => x.label);
  }
  expect(choices('local names as list of text = cue')).toEqual(['cuePointNames()']);
  expect(choices('local times as list of number = cue')).toEqual(['cuePointTimes()']);
  expect(choices('local total as number = cue')).toEqual(['cuePointCount()']);
  expect(choices('local total as number = cuePointCount(')).toEqual(['"name"']);
  expect(choices('if mostRecentCuePoint(')).toEqual(
    expect.arrayContaining(['screen', 'event.spriteId', 'event.channel', '1']),
  );
  expect(choices('if mostRecentCuePoint(')).not.toContain('0');
  expect(choices('if isPastCuePoint(screen, ')).toEqual(
    expect.arrayContaining(['1', '""', 'event.cuePointName', 'event.cuePointNumber']),
  );
  expect(choices('if isPastCuePoint(screen, ')).not.toContain('0');
  expect(choices('local names as list of text = cuePointNames("A", ')).toContain('1');
  expect(choices('if isPastCuePoint(1, cuePointCount(')).toEqual(['"name"']);
  expect(choices('local x as number = cue', 3)).toEqual([]);
});
