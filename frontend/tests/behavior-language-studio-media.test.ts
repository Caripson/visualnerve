import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import {
  studioBehaviorLanguageContract,
  studioCueEvents,
  studioMediaEndEvents,
  studioMediaEvents,
} from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';
import {
  defaultStudioBehaviorTrialEvent,
  studioBehaviorEventScope,
} from '../src/studio/behavior-diagnostics';

const start = {
  kind: 'movieStarted',
  sceneId: 'intro',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
} as const;
const screen = '0bd7dc4b-979e-4978-b7cc-5ecfc51fdcac';
const movie = (body: string) =>
  `parameter screen as text\non startMovie\n  ${body}\nend startMovie`;
function program(source: string) {
  const result = compileStudioBehavior(source);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it('provides source position, target and typed cue fields at each level of media delivery', () => {
  for (const kind of studioCueEvents) {
    const source = `on ${kind}
  if event.spriteId == "film" and event.castId == "test-cast" and event.mediaKind == "video" then
    if event.channel == 2 and event.cuePointNumber == 3 and event.timeMs == 750 then
      signal score event.cuePointName
      pass
    end if
  end if
  hold score
end`;
    const result = compileStudioBehavior(source, 4, studioBehaviorEventScope(kind));
    if (!result.ok) throw Error(result.error.message);
    const event = {
      ...start,
      kind,
      castId: 'test-cast',
      spriteId: 'film',
      bodyId: '',
      spanId: 'shot',
      mediaKind: 'video' as const,
      channel: 2,
      timeMs: 750,
      cuePointNumber: 3,
      cuePointName: 'Reveal',
    };
    expect(runBehavior(result.program, {}, event)).toMatchObject({
      ok: true,
      propagation: 'pass',
      actions: [{ kind: 'signalScore', signal: 'Reveal' }],
    });
    expect(compileStudioBehavior(source, 4, 'scene').ok).toBe(false);
    expect(compileBehavior(source, 3).ok).toBe(false);
  }
});

it('makes media navigation and delivery controls contextual and keeps cue fields out of end events', () => {
  for (const kind of studioMediaEvents) {
    const suggestions = (prefix: string) => {
      const source = `on ${kind}\n  ${prefix}`;
      return behaviorCompletions(source, 4, source.length).map(({ label }) => label);
    };
    expect(suggestions('')).toEqual(
      expect.arrayContaining(['pass', 'stopEvent', 'play score', 'go to frame']),
    );
    expect(suggestions('if event.')).toEqual(
      expect.arrayContaining(['event.channel', 'event.mediaKind', 'event.timeMs']),
    );
    const media = suggestions('if event.mediaKind == ');
    expect(media).toContain('"video"');
    expect(media.includes('"audio"')).toBe(!kind.startsWith('sprite'));
    for (const command of [
      'go loop',
      'go to frame 1',
      'play done',
      'play marker target',
      'send "next" to sprite target',
    ])
      expect(
        compileStudioBehavior(
          `parameter target as text\non ${kind}\n  ${command}\nend`,
          4,
          studioBehaviorEventScope(kind),
        ).ok,
        command,
      ).toBe(true);
    if (kind.startsWith('sprite')) expect(suggestions('')).toContain('set opacity of sprite to');
    else expect(suggestions('')).not.toContain('set opacity of sprite to');
  }
  for (const kind of studioMediaEndEvents) {
    const code = program(`on ${kind}\n  stopEvent\n  go to frame event.channel\nend`);
    expect(runBehavior(code, {}, defaultStudioBehaviorTrialEvent(kind))).toMatchObject({
      ok: true,
      propagation: 'stopEvent',
      actions: [{ kind: 'gotoScoreFrame', frame: 1 }],
    });
    for (const command of ['signal score event.cuePointName', 'go to frame event.cuePointNumber'])
      expect(compileStudioBehavior(`on ${kind}\n  ${command}\nend`).ok).toBe(false);
  }
});

const ranges = `set startTime of sprite screen to 60
  set stopTime of sprite screen to 180
  play sound 1 member "Theme" from 1000 ms to 2500 ms
  queue sound 1 member "Theme" to 500 ms`;

const commands = `set movieTime of sprite screen to 180
  set movieRate of sprite screen to 1
  play sound 1 member "Theme"
  queue sound 1 member "Next"
  pause sound 1
  resume sound 1
  set volume of sound 1 to 0.5
  set pan of sound 1 to -100
  fade in sound 1
  fade out sound 1 over 250 ms
  fade sound 1 to 0.25 over 1200 ms
  set loop of sound 1 to true
  set mute of sound 1 to false
  stop sound 1`;

const gifCommands = `pause gif sprite screen
  set gifFrame of sprite screen to 1 + 1
  rewind gif sprite screen
  resume gif sprite screen`;

it('resolves parameter and event GIF targets while keeping contextual names assignable', () => {
  const code = program(movie(gifCommands));
  expect(code.spriteGeometryParameters).toEqual(['screen']);
  expect(runBehavior(code, { screen }, start)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'pauseGif', spriteId: screen, line: 3, column: 3 },
      { kind: 'setGifFrame', spriteId: screen, frame: 2, line: 4, column: 3 },
      { kind: 'rewindGif', spriteId: screen },
      { kind: 'resumeGif', spriteId: screen },
    ],
  });
  const click = program(`on spriteActivated
  local gifFrame as number = 1
  set gifFrame to gifFrame - 1
  set gifFrame of sprite event.spriteId to gifFrame
  pause gif sprite event.spriteId
end`);
  expect(click.spriteGeometryParameters).toBeUndefined();
  expect(
    runBehavior(
      click,
      {},
      { ...start, kind: 'spriteActivated', spriteId: screen, spanId: 'clip', input: 'pointer' },
    ),
  ).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setGifFrame', spriteId: screen, frame: 0 },
      { kind: 'pauseGif', spriteId: screen },
    ],
  });
  expect(runBehavior(code, { screen: 'not-a-uuid' }, start).ok).toBe(false);
  expect(
    compileStudioBehavior(movie(gifCommands).replace('as text', 'as text = "screen"')).ok,
  ).toBe(false);
});

it('retains the saved video and literal Cast references and separates sound from Score playback', () => {
  const code = program(movie(commands + '\n  play score\n  resume score'));
  expect(code.spriteGeometryParameters).toEqual(['screen']);
  const target = { kind: 'parameter', name: 'screen' };
  expect(code.handlers[0].body.slice(0, 4)).toMatchObject([
    { kind: 'setMovieTime', target },
    { kind: 'setMovieRate', target },
    { kind: 'playSound', member: 'Theme', memberLocation: { line: 5, column: 23, value: 'Theme' } },
    { kind: 'queueSound', member: 'Next', memberLocation: { line: 6, column: 24, value: 'Next' } },
  ]);
  expect(runBehavior(code, { screen }, start)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setMovieTime', spriteId: screen, time: 180, line: 3, column: 3 },
      { kind: 'setMovieRate', spriteId: screen, rate: 1 },
      { kind: 'playSound', channel: 1, member: 'Theme', line: 5, column: 3 },
      { kind: 'queueSound', channel: 1, member: 'Next' },
      { kind: 'pauseSound', channel: 1 },
      { kind: 'resumeSound', channel: 1 },
      { kind: 'setSoundVolume', channel: 1, volume: 0.5 },
      { kind: 'setSoundPan', channel: 1, pan: -100 },
      { kind: 'fadeInSound', channel: 1, durationMs: 1000 },
      { kind: 'fadeOutSound', channel: 1, durationMs: 250 },
      { kind: 'fadeSoundTo', channel: 1, volume: 0.25, durationMs: 1200 },
      { kind: 'setSoundLoop', channel: 1, enabled: true },
      { kind: 'setSoundMute', channel: 1, enabled: false },
      { kind: 'stopSound', channel: 1 },
      { kind: 'playScore' },
      { kind: 'playScore' },
    ],
  });
  expect(runBehavior(code, { screen: 'not-a-uuid' }, start).ok).toBe(false);
});

it('resolves event.spriteId without a geometry sample and keeps contextual variables assignable', () => {
  const code = program(`on spriteActivated
  local movieRate as number = 1
  local startTime as number = 1
  local stopTime as number = 2
  local sound as number = 7
  local mute as boolean = false
  set movieRate to 2
  set startTime to startTime * 60
  set stopTime to startTime + stopTime * 60
  set mute to true
  set startTime of sprite event.spriteId to startTime
  set stopTime of sprite event.spriteId to stopTime
  set movieRate of sprite event.spriteId to movieRate + 0.5
  set movieTime of sprite event.spriteId to 60 * 3
  play sound sound + 1 member "Title Music"
  set mute of sound sound to mute
end`);
  expect(code.spriteGeometryParameters).toBeUndefined();
  const event = {
    ...start,
    kind: 'spriteActivated',
    spriteId: screen,
    spanId: 'clip',
    input: 'pointer',
  } as const;
  expect(runBehavior(code, {}, event)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setMovieStartTime', spriteId: screen, time: 60 },
      { kind: 'setMovieStopTime', spriteId: screen, time: 180 },
      { kind: 'setMovieRate', spriteId: screen, rate: 2.5 },
      { kind: 'setMovieTime', spriteId: screen, time: 180 },
      { kind: 'playSound', channel: 8, member: 'Title Music' },
      { kind: 'setSoundMute', channel: 7, enabled: true },
    ],
  });
});

it('retains the range expressions and Cast references and only emits explicit endpoints', () => {
  const code = program(
    movie(`local ms as number = 500
  play sound 1 member "Theme" from ms * 2 ms to ms * 3 ms
  queue sound 1 member "Theme" to ms ms
  play sound 2 member "Theme" from 0 ms
  queue sound 2 member "Theme"`),
  );
  expect(code.handlers[0].body[1]).toMatchObject({
    memberLocation: { line: 4, column: 23, value: 'Theme' },
    startTimeMs: { line: 4 },
    endTimeMs: { line: 4 },
  });
  const result = runBehavior(code, { screen }, start);
  if (!result.ok) throw new Error(result.error.message);
  expect(result.actions).toStrictEqual([
    {
      kind: 'playSound',
      channel: 1,
      member: 'Theme',
      line: 4,
      column: 3,
      startTimeMs: 1000,
      endTimeMs: 1500,
    },
    { kind: 'queueSound', channel: 1, member: 'Theme', line: 5, column: 3, endTimeMs: 500 },
    { kind: 'playSound', channel: 2, member: 'Theme', line: 6, column: 3, startTimeMs: 0 },
    { kind: 'queueSound', channel: 2, member: 'Theme', line: 7, column: 3 },
  ]);
});

it('reports empty and inverted sound ranges at the out point and discards earlier effects', () => {
  for (const command of ['play', 'queue']) {
    const body = `${command} sound 1 member "Theme" from 500 ms to `;
    const code = program(`parameter limit as number\n${movie(`hold score\n  ${body}limit ms`)}`);
    for (const limit of [499, 500]) {
      const error = { code: 'limit', column: body.length + 3 };
      expect(compileStudioBehavior(movie(body + limit + ' ms'))).toMatchObject({
        ok: false,
        error: { ...error, line: 3 },
      });
      const result = runBehavior(code, { screen, limit }, start);
      expect(result).toMatchObject({ ok: false, error: { ...error, line: 5 } });
      expect(result).not.toHaveProperty('actions');
    }
    expect(runBehavior(code, { screen, limit: 501 }, start).ok).toBe(true);
  }
});

it('evaluates per-channel pan, fade level and duration expressions and applies the one-second default', () => {
  const code = program(
    movie(`local pan as number = 80
  local fade as decimal = 0.25
  local ms as number = 5
  set pan to pan + 20
  set pan of sound 2 + 1 to pan
  fade sound 3 to fade + 0.25
  fade in sound 8 over ms * 400 ms
  fade out sound 7`),
  );
  expect(runBehavior(code, { screen }, start)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setSoundPan', channel: 3, pan: 100, line: 7, column: 3 },
      { kind: 'fadeSoundTo', channel: 3, volume: 0.5, durationMs: 1000 },
      { kind: 'fadeInSound', channel: 8, durationMs: 2000 },
      { kind: 'fadeOutSound', channel: 7, durationMs: 1000 },
    ],
  });
});

it('validates media literals and computed controls without returning partial actions', () => {
  for (const [command, type, valid, invalid] of [
    ['set gifFrame of sprite screen to', 'number', [0, 1, 255], [-1, 256]],
    ['set movieRate of sprite screen to', 'decimal', [0, 0.0625, 1, 16], [-1, 0.0624, 16.001]],
    ['set movieTime of sprite screen to', 'number', [0, 36_288_000], [-1, 36_288_001]],
    ['set startTime of sprite screen to', 'number', [0, 36_288_000], [-1, 36_288_001]],
    ['set stopTime of sprite screen to', 'number', [1, 36_288_000], [0, 36_288_001]],
    ['play sound 1 member "Theme" from', 'number', [0, 604_800_000], [-1, 604_800_001]],
    ['queue sound 1 member "Theme" to', 'number', [1, 604_800_000], [0, 604_800_001]],
    ['set volume of sound 1 to', 'decimal', [0, 0.5, 1], [-0.001, 1.01]],
    ['fade sound 8 to', 'decimal', [0, 0.5, 1], [-0.001, 1.01]],
    ['set pan of sound 1 to', 'number', [-100, 0, 100], [-101, 101]],
    ['pause sound', 'number', [1, 8], [0, 9]],
    ['fade in sound 1 over', 'number', [1, 604_800_000], [0, 604_800_001]],
  ] as const) {
    const suffix = command.endsWith('over') || command.includes(' member ') ? ' ms' : '';
    const source = movie(`hold score\n  ${command} value${suffix}`);
    const code = program(`parameter value as ${type}\n${source}`);
    for (const value of valid) expect(runBehavior(code, { screen, value }, start).ok).toBe(true);
    for (const value of invalid) {
      expect(compileStudioBehavior(movie(`${command} ${value}${suffix}`))).toMatchObject({
        ok: false,
        error: { code: 'limit', line: 3 },
      });
      const result = runBehavior(code, { screen, value }, start);
      expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 5 } });
      expect(result).not.toHaveProperty('actions');
    }
  }
});

it('rejects indirect members and sprites, fractional channels and invalid media assignments', () => {
  for (const body of [
    'play sound 1 member screen',
    'pause gif sprite "screen"',
    'resume gif screen',
    'rewind sound 1',
    'play gif sprite screen',
    'local alias as text = screen\nrewind gif sprite alias',
    'set gifFrame of sprite screen to 1.5',
    'set gifFrame of sprite screen to true',
    'queue sound 1 member " "',
    'play sound 1.0 member "Theme"',
    'pause sound 1 member "Theme"',
    'resume sound 9',
    'stop sound -1',
    'set movieRate of sprite "screen" to 1',
    'local alias as text = screen\nset movieRate of sprite alias to 1',
    'set movieTime of sprite screen to 0.5',
    'set movieTime of sprite event.spriteId to 1',
    'set startTime of sprite screen to 1.5',
    'set stopTime of sprite "screen" to 10',
    'play sound 1 member "Theme" from 0',
    'play sound 1 member "Theme" from 1.5 ms',
    'play sound 1 member "Theme" from 0 to 500 ms',
    'play sound 1 member "Theme" to 500 ms from 0 ms',
    'queue sound 1 member "Theme" from 1 ms from 2 ms',
    'queue sound 1 member "Theme" to 1 ms to 2 ms',
    'queue sound 1 member "Theme" to 1.5 ms',
    'queue sound 1 member "Theme" to true ms',
    'set loop of sound 1 to 1',
    'set mute of sound 0 to true',
    'set volume of sound 1 to false',
    'set pan of sound 1 to 0.5',
    'set pan of sound 9 to 100',
    'fade in sound 1 to 0.5',
    'fade out sound 1 over 1.5 ms',
    'fade out sound 1 over 1000',
    'fade in sound 0',
    'fade sound 1 over 500 ms',
    'fade sound 1 to 0 over 0 ms',
    'fade sound 1 to true',
  ])
    expect(compileStudioBehavior(movie(body)).ok, body).toBe(false);
  expect(compileStudioBehavior(movie(commands).replace('as text', 'as text = "screen"')).ok).toBe(
    false,
  );
});

it('uses typed channel expressions without converting text bindings to runtime addresses', () => {
  const code = program(`parameter numberOfShip as number
on startMovie
 local other as number = numberOfShip + 1
 pause gif sprite numberOfShip
 set gifFrame of sprite other to 2
 resume gif sprite (other - 1)
 rewind gif sprite 128
end`);
  expect(runBehavior(code, { numberOfShip: 1 }, start)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'pauseChannelGif', channel: 1 },
      { kind: 'setChannelGifFrame', channel: 2, frame: 2 },
      { kind: 'resumeChannelGif', channel: 1 },
      { kind: 'rewindChannelGif', channel: 128 },
    ],
  });
  expect(runBehavior(code, { numberOfShip: 128 }, start).ok).toBe(false);
  for (const line of [
    'pause gif sprite 0',
    'rewind gif sprite 129',
    'resume gif sprite true',
    'pause gif sprite "1"',
    'set gifFrame of sprite 1 to 256',
    'set gifFrame of sprite 1 to -1',
    'set movieRate of sprite 1 to 2',
  ])
    expect(compileStudioBehavior(movie(line)).ok, line).toBe(false);
});

it('offers all media actions to Studio handlers alone', () => {
  const all =
    commands +
    '\n  ' +
    ranges +
    '\n  ' +
    gifCommands +
    '\n  ' +
    gifCommands.replaceAll('sprite screen', 'sprite 1');
  for (const event of Object.keys(studioBehaviorLanguageContract().events)) {
    const source = `parameter screen as text\non ${event}\n  ${all}\nend`;
    expect(compileStudioBehavior(source).ok, event).toBe(true);
  }
  for (const command of all.split('\n')) {
    expect(compileBehavior(`parameter screen as text\non run\n${command}\nend`, 3).ok).toBe(false);
    expect(
      compileStudioBehavior(
        `parent\nfunction f(screen as text) as number\n${command}\nreturn 1\nend function`,
      ).ok,
    ).toBe(false);
  }
});

it('suggests only legal movie targets and highlights sound commands without reserving variables', () => {
  const body = 'parameter screen as text\nparameter extra as text = "x"\non spriteActivated\n  ';
  const choices = (command: string) =>
    behaviorCompletions(body + command, 4, body.length + command.length).map(({ label }) => label);
  for (const command of ['set gifFrame of', 'pause gif', 'resume gif', 'rewind gif'])
    expect(choices(command + ' sprite ')).toEqual([
      'event.spriteId',
      'screen',
      'event.frame',
      'event.tick',
      'event.arrivalOrdinal',
      '1',
    ]);
  expect(choices('set gifFrame of sprite screen to ')).toContain('0');
  expect(choices('pause ')).toContain('gif');
  expect(choices('resume ')).toContain('gif');
  const gif = highlightBehaviorSource(body + gifCommands + '\nend', 4);
  expect(gif[3]).toContainEqual({ kind: 'keyword', text: 'gif' });
  expect(gif[4]).toContainEqual({ kind: 'keyword', text: 'gifFrame' });
  expect(gif[4]).toContainEqual({ kind: 'keyword', text: 'to' });
  expect(choices('set movieTime of sprite ')).toEqual(['event.spriteId', 'screen']);
  expect(choices('set startTime of sprite ')).toEqual(['event.spriteId', 'screen']);
  expect(choices('set stopTime of sprite ')).toEqual(['event.spriteId', 'screen']);
  expect(choices('set stopTime of sprite screen to ')).toContain('60');
  expect(choices('set stopTime of sprite screen to ')).not.toContain('0');
  expect(choices('set movieRate of sprite screen to ')).toContain('0.5');
  expect(choices('queue sound ')).toContain('1');
  expect(choices('queue sound ')).not.toContain('0');
  expect(choices('play sound 1 ')).toEqual(['member']);
  expect(choices('play sound 1 member ')).toEqual(['"member name"']);
  expect(choices('play sound 1 member "Theme" ')).toEqual(['from', 'to']);
  expect(choices('play sound 1 member "Theme" from ')).toContain('0');
  expect(choices('play sound 1 member "Theme" from 100 + 50 ')).toEqual(['ms']);
  expect(choices('play sound 1 member "Theme" from 100 ms ')).toEqual(['to']);
  expect(choices('queue sound 1 member "Theme" to ')).toContain('1000');
  expect(choices('play sound 1 member "Theme" from 1000 ms to ')).toContain('2000');
  expect(choices('queue sound 1 member "Theme" to ')).not.toContain('0');
  expect(choices('queue sound 1 member "Theme" to 100 ')).toEqual(['ms']);
  expect(choices('queue sound 1 member "Theme" to 100 ms ')).toEqual([]);
  const trimmed = highlightBehaviorSource(body + ranges + '\nend', 4);
  expect(trimmed[3]).toContainEqual({ kind: 'keyword', text: 'startTime' });
  expect(trimmed[4]).toContainEqual({ kind: 'keyword', text: 'stopTime' });
  expect(trimmed[5].filter(({ text }) => text === 'ms')).toEqual([
    { kind: 'keyword', text: 'ms' },
    { kind: 'keyword', text: 'ms' },
  ]);
  expect(trimmed[6]).toContainEqual({ kind: 'keyword', text: 'ms' });
  expect(choices('set volume of sound 1 to ')).toContain('0.5');
  expect(choices('set pan of sound 1 to ')).toEqual(expect.arrayContaining(['-100', '0', '100']));
  expect(choices('fade ')).toEqual(['in', 'out', 'sound']);
  expect(choices('fade in sound ')).toContain('1');
  expect(choices('fade in sound 1 ')).toEqual(['over']);
  expect(choices('fade out sound 3 over ')).toContain('1000');
  expect(choices('fade out sound 3 over ')).not.toContain('0');
  expect(choices('fade sound 1 to ')).toContain('0.5');
  expect(choices('fade sound 1 to 1 + ')).toContain('0.5');
  expect(choices('fade sound 1 to 1 over 10 + ')).not.toContain('0.5');
  expect(choices('fade sound 1 to 0.25 over 500 ')).toEqual(['ms']);
  expect(choices('set mute of sound 1 to ')).toContain('false');
  const lines = highlightBehaviorSource(
    body + 'local sound as number = 1\n  play sound sound member "Theme"\nend',
    4,
  );
  expect(lines[3]).toContainEqual({ kind: 'word', text: 'sound' });
  expect(lines[4]).toContainEqual({ kind: 'keyword', text: 'sound' });
  expect(lines[4]).toContainEqual({ kind: 'word', text: 'sound' });
  expect(lines[4]).toContainEqual({ kind: 'keyword', text: 'member' });
  const fading = highlightBehaviorSource(body + 'fade sound 1 to 0.5 over 500 ms\nend', 4);
  for (const text of ['fade', 'sound', 'to', 'over', 'ms'])
    expect(fading[3]).toContainEqual({ kind: 'keyword', text });
});
