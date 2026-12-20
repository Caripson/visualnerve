import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  runBehavior,
  type BehaviorRunOptions,
} from '../src/behaviors/language';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const screen = '0bd7dc4b-979e-4978-b7cc-5ecfc51fdcac';
const start = {
  kind: 'movieStarted',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
const movie = (body: string) => `parameter screen as text
on startMovie
  ${body}
end`;

function program(source: string, scope: 'movie' | 'sprite' = 'movie') {
  const result = compileStudioBehavior(source, 4, scope);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

type TrackReader = NonNullable<BehaviorRunOptions['mediaTracks']>;

it('uses the handler entry snapshot to choose picture, sound and text tracks', () => {
  const source = movie(`if trackCount(screen) == 4 and trackType(screen, 3) == "sound" then
    setTrackEnabled sprite screen 3 true
  end if
  if trackEnabled(screen, 3) == false and trackStartTime(screen, 4) == 0 then
    if trackStopTime(screen, 4) == 245 and trackText(screen, 4) == "Welcome" then
      setTrackEnabled sprite screen 1 false
      setTrackEnabled sprite screen 4 true
    end if
  end if`);
  const code = program(source);
  const values = {
    trackCount: 4,
    trackType: 'sound',
    trackEnabled: false,
    trackStartTime: 0,
    trackStopTime: 245,
    trackText: 'Welcome',
  };
  const mediaTracks = vi.fn<TrackReader>((key) => values[key]);
  expect(runBehavior(code, { screen }, start, { mediaTracks })).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setTrackEnabled', spriteId: screen, track: 3, enabled: true },
      { kind: 'setTrackEnabled', spriteId: screen, track: 1, enabled: false },
      { kind: 'setTrackEnabled', spriteId: screen, track: 4, enabled: true },
    ],
  });
  expect(mediaTracks.mock.calls).toEqual([
    ['trackCount', screen],
    ['trackType', screen, 3],
    ['trackEnabled', screen, 3],
    ['trackStartTime', screen, 4],
    ['trackStopTime', screen, 4],
    ['trackText', screen, 4],
  ]);
  expect(code.mediaTrackParameters).toEqual(['screen']);
  expect(code.spriteGeometryParameters).toBeUndefined();
  for (const version of [1, 2, 3]) expect(compileBehavior(source, version).ok).toBe(false);
});

it('indexes both read and write bindings without inferring the identity of the enclosing button', () => {
  const code = program(
    `parameter other as text
parameter screen as text
on spriteActivated
  if trackCount(other) > 2 then
    setTrackEnabled sprite screen 3 true
  end if
end`,
    'sprite',
  );
  expect(code.mediaTrackParameters).toEqual(['other', 'screen']);
  expect(code.eventMediaTrack).toBeUndefined();
  const current = program(
    `on spriteActivated
  setTrackEnabled sprite event.spriteId 2 not trackEnabled(event.spriteId, 2)
end`,
    'sprite',
  );
  expect(current.mediaTrackParameters).toBeUndefined();
  expect(current.eventMediaTrack).toBe(true);
  const event = {
    ...start,
    kind: 'spriteActivated',
    spriteId: 'host-id',
    spanId: 'video',
    input: 'pointer',
  } as const;
  const mediaTracks = vi.fn<TrackReader>(() => true);
  expect(runBehavior(current, {}, event, { mediaTracks })).toMatchObject({
    ok: true,
    actions: [{ kind: 'setTrackEnabled', spriteId: 'host-id', track: 2, enabled: false }],
  });
  expect(mediaTracks).toHaveBeenCalledWith('trackEnabled', 'host-id', 2);
  expect(
    program('on spriteActivated\n  setTrackEnabled sprite event.spriteId 2 true\nend', 'sprite')
      .eventMediaTrack,
  ).toBe(true);
  expect(
    program('on spriteActivated\n  local n as number = trackCount(event.spriteId)\nend', 'sprite')
      .eventMediaTrack,
  ).toBe(true);
});

it('bounds literal and computed track numbers before returning any actions', () => {
  for (const body of [
    'setTrackEnabled sprite screen i true',
    'local enabled as boolean = trackEnabled(screen, i)',
  ]) {
    const code = program('parameter i as number\n' + movie('hold score\n  ' + body));
    for (const i of [1, 18])
      expect(runBehavior(code, { screen, i }, start, { mediaTracks: () => true }).ok).toBe(true);
    for (const i of [0, 19]) {
      const literal = body.replace(/\bi\b/, String(i));
      expect(compileStudioBehavior(movie(literal))).toMatchObject({
        ok: false,
        error: { code: 'limit', line: 3 },
      });
      const mediaTracks = vi.fn<TrackReader>(() => true);
      const result = runBehavior(code, { screen, i }, start, { mediaTracks });
      expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 5 } });
      expect(result).not.toHaveProperty('actions');
      expect(mediaTracks).not.toHaveBeenCalled();
    }
  }
});

it('rejects invalid targets, argument types and missing track numbers', () => {
  for (const body of [
    'setTrackEnabled sound screen 1 true',
    'setTrackEnabled sprite screen 2.5 true',
    'setTrackEnabled sprite screen 1 1',
    'setTrackEnabled sprite "video" 3 true',
    'local count as number = trackCount(screen, 3)',
    'local count as number = trackCount("video")',
    'local title as text = trackText(screen)',
    'local title as text = trackType(screen, false)',
    'local title as number = trackEnabled(screen, 4)',
  ])
    expect(compileStudioBehavior(movie(body)).ok, body).toBe(false);
  for (const body of [
    'setTrackEnabled sprite screen 1 true',
    'local n as number = trackCount(screen)',
  ])
    expect(compileStudioBehavior(movie(body).replace('as text', 'as text = "video"')).ok).toBe(
      false,
    );
  const source = movie('local n as number = trackCount(screen)');
  expect(
    runBehavior(program(source), { screen: 'not-uuid' }, start, { mediaTracks: () => 4 }),
  ).toMatchObject({ ok: false, error: { code: 'type', line: 3 } });
});

it('validates host replies and confines errors to their reading line', () => {
  for (const [body, invalid] of [
    ['local count as number = trackCount(screen)', [1, 19]],
    ['local enabled as boolean = trackEnabled(screen, 1)', [1, 'true']],
    ['local kind as text = trackType(screen, 1)', ['audio', false]],
    ['local note as text = trackText(screen, 4)', ['a'.repeat(513), 'a\r', 'a\u0000', 1]],
    ['local last as number = trackStopTime(screen, 2)', [-1, 0.5, NaN]],
  ] as const) {
    const code = program(movie(body));
    for (const value of invalid)
      expect(runBehavior(code, { screen }, start, { mediaTracks: () => value }).ok, body).toBe(
        false,
      );
    expect(runBehavior(code, { screen }, start)).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 3 },
    });
    expect(
      runBehavior(code, { screen }, start, {
        mediaTracks: () => {
          throw new Error('Missing track.');
        },
      }),
    ).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 3, message: 'Missing track.' },
    });
  }
  const cue = program(movie('local note as text = trackText(screen, 4)'));
  for (const text of ['', 'First\nSecond', 'a'.repeat(512)])
    expect(runBehavior(cue, { screen }, start, { mediaTracks: () => text }).ok).toBe(true);
});

it('preserves local function names and confines host reads to Studio handlers', () => {
  const code = program(`property n as number = 0
function trackCount(value as number) as number
  return value + 1
end function
on startMovie
  set n to trackCount(3)
end`);
  expect(code.mediaTrackParameters).toBeUndefined();
  expect(runBehavior(code, {}, start)).toMatchObject({ ok: true, state: { n: 4 } });
  const read =
    'parameter screen as text\nfunction videos() as number\n  return trackCount(screen)\nend function\n';
  expect(compileStudioBehavior(read + 'on startMovie\n  hold score\nend')).toMatchObject({
    ok: false,
    error: { code: 'context', line: 3 },
  });
});

it('offers only binding targets, one-based tracks and typed expressions in Studio', () => {
  const choices = (prefix: string) => {
    const source = `parameter screen as text\nparameter active as boolean\nparameter i as number\non spriteActivated\n  ${prefix}`;
    return behaviorCompletions(source, 4, source.length).map(({ label }) => label);
  };
  expect(choices('setTrackEnabled sprite ')).toEqual(
    expect.arrayContaining(['screen', 'event.spriteId']),
  );
  expect(choices('setTrackEnabled sprite screen ')).toEqual(
    expect.arrayContaining(['i', '1', '2', '3']),
  );
  expect(choices('setTrackEnabled sprite screen ')).not.toContain('0');
  expect(choices('setTrackEnabled sprite screen 2 ')).toEqual(
    expect.arrayContaining(['true', 'false', 'active']),
  );
  expect(choices('if trackEnabled(')).toEqual(expect.arrayContaining(['screen', 'event.spriteId']));
  expect(choices('if trackEnabled(screen, ')).toContain('1');
  expect(choices('if trackEnabled(screen, ')).not.toContain('0');
  const lines = highlightBehaviorSource(
    movie('setTrackEnabled sprite screen 3 trackEnabled(screen, 2)'),
    4,
  );
  expect(lines[2]).toContainEqual({ text: 'setTrackEnabled', kind: 'keyword' });
  expect(lines[2]).toContainEqual({ text: 'trackEnabled', kind: 'function' });
});
