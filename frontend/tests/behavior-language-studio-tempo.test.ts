import { expect, it, vi } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import {
  studioBehaviorLanguageContract,
  studioKeyEvents,
  studioMediaEvents,
  studioPanoramaEvents,
  studioPointerEvents,
} from '../src/behaviors/language-contract';

const frame = {
  kind: 'frameEntered',
  sceneId: 'intro',
  frame: 2,
  tick: 40,
  arrivalOrdinal: 3,
} as const;
function script(body: string, declarations = '') {
  const result = compileStudioBehavior(
    `${declarations}\non frameEntered\n${body}\nend`,
    4,
    'frame',
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.program;
}

it('reads decimal fps, adjusts the current tempo and releases it to the authored rate in order', () => {
  const program = script(`  hold score
  local original as decimal = frameTempo()
  puppetTempo the frameTempo + 10
  puppetTempo 2 * frameTempo()
  puppetTempo original
  puppetTempo 0
  signal score asText(the frameTempo)
  step score backward
  step score forward
  play score
  resume score`);
  const onFrameTempoRead = vi.fn();
  expect(program.usesFrameTempo).toBe(true);
  expect(
    runBehavior(program, {}, frame, {
      frameTempo: 7.5,
      authoredFrameTempo: 37.5,
      onFrameTempoRead,
    }),
  ).toMatchObject({
    ok: true,
    actions: [
      { kind: 'holdScore', line: 3, column: 3 },
      { kind: 'puppetTempo', fps: 17.5, line: 5 },
      { kind: 'puppetTempo', fps: 35 },
      { kind: 'puppetTempo', fps: 7.5 },
      { kind: 'puppetTempo', fps: 0 },
      { kind: 'signalScore', signal: '37.5' },
      { kind: 'stepScoreBackward' },
      { kind: 'stepScoreForward' },
      { kind: 'playScore' },
      { kind: 'playScore' },
    ],
  });
  expect(onFrameTempoRead).toHaveBeenCalledTimes(1);
});

it('only captures tempo for executed reads and defaults both rates to 30 fps', () => {
  const onFrameTempoRead = vi.fn();
  const program = script(`  puppetTempo 0
  if event.frame == 0 then
    puppetTempo the frameTempo
  end if`);
  expect(program.usesFrameTempo).toBe(true);
  expect(runBehavior(program, {}, frame, { onFrameTempoRead })).toMatchObject({
    ok: true,
    actions: [{ fps: 0 }],
  });
  expect(onFrameTempoRead).not.toHaveBeenCalled();
  expect(
    runBehavior(program, {}, { ...frame, frame: 0 }, { frameTempo: 20, onFrameTempoRead }),
  ).toMatchObject({
    actions: [{ fps: 0 }, { fps: 30 }],
  });
  expect(onFrameTempoRead).toHaveBeenCalledTimes(1);
  expect(runBehavior(script('puppetTempo frameTempo()'), {}, frame)).toMatchObject({
    actions: [{ fps: 30 }],
  });
});

it('supports helpers and imported parent readers while preserving user identifiers and methods', () => {
  const result = compileStudioBehavior(
    'instance clock = new "base"\non frameEntered\n  puppetTempo clock.speed()\nend',
    4,
    'frame',
    [
      {
        id: 'base',
        version: 4,
        source: 'parent\nfunction speed() as decimal\n  return the frameTempo\nend function',
      },
    ],
  );
  if (!result.ok) throw new Error(result.error.message);
  expect(result.program.usesFrameTempo).toBe(true);
  expect(runBehavior(result.program, {}, frame, { frameTempo: 37.5 })).toMatchObject({
    actions: [{ fps: 37.5 }],
  });
  const shadow = script(
    `  local the as number = 1
  local frameTempo as number = 2
  apply impulse the frameTempo to body "body"
  puppetTempo frameTempo()`,
    'function frameTempo() as number\n  return 25\nend function',
  );
  const onFrameTempoRead = vi.fn();
  expect(shadow.usesFrameTempo).toBeUndefined();
  expect(runBehavior(shadow, {}, frame, { onFrameTempoRead })).toMatchObject({
    ok: true,
    actions: [{ kind: 'physics' }, { kind: 'puppetTempo', fps: 25 }],
  });
  expect(onFrameTempoRead).not.toHaveBeenCalled();
});

it('validates decimal and integer limits and publishes no partial actions on failure', () => {
  const code = script('hold score\npuppetTempo speed', 'parameter speed as decimal');
  for (const speed of [0, 1, 7.5, 37.5, 2999.75, 3000])
    expect(runBehavior(code, { speed }, frame)).toMatchObject({
      ok: true,
      actions: [{ kind: 'holdScore' }, { fps: speed }],
    });
  for (const speed of [-1, 0.99, 3000.01]) {
    const result = runBehavior(code, { speed }, frame);
    expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 4 } });
    expect(result).not.toHaveProperty('actions');
    expect(compileStudioBehavior(`on frameEntered\npuppetTempo ${speed}\nend`)).toMatchObject({
      ok: false,
      error: { code: 'limit' },
    });
  }
  for (const source of [
    'puppetTempo true',
    'puppetTempo "30"',
    'puppetTempo frameTempo(1)',
    'puppetTempo 5.0 + false',
    'step score',
    'step score next',
    'resume marker',
    'hold score 1',
    'play score 2',
    'puppetTempo 10\nlocal x as decimal = 1.5 + 2',
  ])
    expect(compileStudioBehavior(`on frameEntered\n${source}\nend`).ok, source).toBe(false);
  for (const frameTempo of [Infinity, NaN, 0, 3001])
    expect(
      runBehavior(script('puppetTempo frameTempo()'), {}, frame, { frameTempo }),
    ).toMatchObject({ ok: false, error: { code: 'limit' } });
});

it('allows playback and tempo for Studio handlers only and limits stepping to live interactions', () => {
  const stepping = new Set([
    'spriteActivated',
    ...studioPointerEvents,
    ...studioKeyEvents,
    ...studioMediaEvents,
    ...studioPanoramaEvents,
    'frameEntered',
    'timer',
    'spriteTimer',
    'timeOut',
    'spriteMessage',
    'castMessage',
    'frameMessage',
    'movieMessage',
  ]);
  const controls = 'puppetTempo 30\nhold score\nplay score\nresume score';
  for (const event of Object.keys(studioBehaviorLanguageContract().events)) {
    expect(compileStudioBehavior(`on ${event}\n${controls}\nend`).ok, event).toBe(true);
    for (const direction of ['forward', 'backward'])
      expect(compileStudioBehavior(`on ${event}\nstep score ${direction}\nend`).ok, event).toBe(
        stepping.has(event),
      );
  }
  for (const command of [...controls.split('\n'), 'step score forward', 'step score backward']) {
    expect(compileBehavior(`on run\n${command}\nend`, 3).ok).toBe(false);
    expect(
      compileStudioBehavior(
        `parent\nfunction change() as number\n${command}\nreturn 1\nend function`,
      ).ok,
    ).toBe(false);
  }
});
