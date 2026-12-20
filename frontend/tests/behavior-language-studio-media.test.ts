import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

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
  local sound as number = 7
  local mute as boolean = false
  set movieRate to 2
  set mute to true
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
      { kind: 'setMovieRate', spriteId: screen, rate: 2.5 },
      { kind: 'setMovieTime', spriteId: screen, time: 180 },
      { kind: 'playSound', channel: 8, member: 'Title Music' },
      { kind: 'setSoundMute', channel: 7, enabled: true },
    ],
  });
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
    ['set movieRate of sprite screen to', 'decimal', [0, 0.0625, 1, 16], [-1, 0.0624, 16.001]],
    ['set movieTime of sprite screen to', 'number', [0, 36_288_000], [-1, 36_288_001]],
    ['set volume of sound 1 to', 'decimal', [0, 0.5, 1], [-0.001, 1.01]],
    ['fade sound 8 to', 'decimal', [0, 0.5, 1], [-0.001, 1.01]],
    ['set pan of sound 1 to', 'number', [-100, 0, 100], [-101, 101]],
    ['pause sound', 'number', [1, 8], [0, 9]],
    ['fade in sound 1 over', 'number', [1, 604_800_000], [0, 604_800_001]],
  ] as const) {
    const suffix = command.endsWith('over') ? ' ms' : '';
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
    'queue sound 1 member " "',
    'play sound 1.0 member "Theme"',
    'pause sound 1 member "Theme"',
    'resume sound 9',
    'stop sound -1',
    'set movieRate of sprite "screen" to 1',
    'local alias as text = screen\nset movieRate of sprite alias to 1',
    'set movieTime of sprite screen to 0.5',
    'set movieTime of sprite event.spriteId to 1',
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

it('offers all media actions to Studio handlers alone', () => {
  for (const event of Object.keys(studioBehaviorLanguageContract().events)) {
    const source = `parameter screen as text\non ${event}\n  ${commands}\nend`;
    expect(compileStudioBehavior(source).ok, event).toBe(true);
  }
  for (const command of commands.split('\n')) {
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
  expect(choices('set movieTime of sprite ')).toEqual(['event.spriteId', 'screen']);
  expect(choices('set movieRate of sprite screen to ')).toContain('0.5');
  expect(choices('queue sound ')).toContain('1');
  expect(choices('queue sound ')).not.toContain('0');
  expect(choices('play sound 1 ')).toEqual(['member']);
  expect(choices('play sound 1 member ')).toEqual(['"member name"']);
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
