import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import { studioKeyEvents, studioPointerEvents } from '../src/behaviors/language-contract';

const exit = {
  kind: 'frameExited',
  sceneId: 'intro',
  frame: 4,
  tick: 20,
  arrivalOrdinal: 5,
} as const;
const destination = 'c0bf4708-5cc1-44ed-abff-193068dc6cfe';

function frameScript(source: string) {
  const result = compileStudioBehavior(source, 4, 'frame');
  if (!result.ok) throw new Error(result.error.message);
  return result.program;
}

it('treats exitFrame as a frame-only spelling of frameExited with a matching end', () => {
  for (const [head, end] of [
    ['on exitFrame', 'end'],
    ['On exitframe', 'End'],
    ['ON EXITFRAME', 'END exitFrame'],
    ['on frameExited', 'end exitFrame'],
  ]) {
    const source = `${head} # repeat from marker\n  go loop\n${end}`;
    const program = frameScript(source);
    expect(program.handlers).toMatchObject([{ kind: 'frameExited' }]);
    expect(runBehavior(program, {}, exit)).toEqual({
      ok: true,
      actions: [{ kind: 'loopScoreMarker', line: 2, column: 3 }],
    });
    expect(compileStudioBehavior(source, 4, 'movie')).toMatchObject({
      ok: false,
      error: { code: 'context' },
    });
    expect(compileBehavior(source, 3)).toMatchObject({ ok: false });
  }
  for (const source of [
    'on frameExited\nend\non exitFrame\nend',
    'On exitFrame\nEnd startMovie',
    'On startMovie\nEnd exitFrame',
    'on frameEntered\nend exitFrame',
    'on exitFrame\nif true then\nEnd exitFrame\nend',
    'parent\non exitFrame\nend',
  ])
    expect(compileStudioBehavior(source).ok, source).toBe(false);
});

it('keeps instance exitFrame methods separate from frame scripts', () => {
  const source = `parent
property hits as number = 0
function exitFrame() as number
  set hits to hits + 1
  return hits
end function`;
  const result = compileStudioBehavior(
    'instance clock = new "base"\non startMovie\nend',
    4,
    'movie',
    [{ id: 'base', version: 4, source }],
  );
  if (!result.ok) throw new Error(result.error.message);
  expect(runBehavior(result.program, {}, { ...exit, instance: 'clock' })).toMatchObject({
    ok: true,
    state: { 'clock.hits': 1 },
    actions: [],
  });
  expect(
    runBehavior(frameScript('on exitFrame\n  go loop\nend'), {}, { ...exit, instance: 'clock' }),
  ).toEqual({
    ok: true,
    actions: [],
  });
  for (const command of ['go loop', 'go the frame', 'go to frame 2', 'go to marker target'])
    expect(
      compileStudioBehavior(source.replace('set hits to hits + 1', command), 4, 'parent'),
    ).toMatchObject({
      ok: false,
      error: { code: 'context', line: 4 },
    });
});

it('uses the outgoing frame for contextual spellings and accepts whole-number expressions', () => {
  const script = frameScript(`parameter frame as number
parameter destination as text
on exitFrame
  local the as number = 2
  local loop as number = 1
  go the frame
  go to the frame
  go to frame event.frame
  go to frame frame + the * loop
  go to frame 0
  go to marker destination
end exitFrame`);
  expect(runBehavior(script, { frame: 5, destination }, exit)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'gotoScoreFrame', frame: 4, line: 6, column: 3 },
      { kind: 'gotoScoreFrame', frame: 4, line: 7 },
      { kind: 'gotoScoreFrame', frame: 4, line: 8 },
      { kind: 'gotoScoreFrame', frame: 7 },
      { kind: 'gotoScoreFrame', frame: 0 },
      { kind: 'gotoScoreMarker', markerId: destination },
    ],
  });
});

it('admits Score go actions only in the registered Studio handlers', () => {
  for (const command of [
    'go the frame',
    'go to the frame',
    'go to frame 0',
    'go loop',
    'go to marker target',
  ]) {
    const compile = (event: string) =>
      compileStudioBehavior(`parameter target as text\non ${event}\n  ${command}\nend`);
    for (const event of [
      'spriteActivated',
      ...studioPointerEvents,
      ...studioKeyEvents,
      'frameExited',
    ])
      expect(compile(event)).toMatchObject({ ok: true });
    for (const event of [
      'frameEntered',
      'framePrepared',
      'startMovie',
      'movieStarted',
      'spriteMessage',
    ])
      expect(compile(event)).toMatchObject({ ok: false, error: { code: 'context', line: 3 } });
    expect(compileBehavior(`on run\n  ${command}\nend`, 3)).toMatchObject({ ok: false });
  }
  for (const event of studioKeyEvents)
    for (const command of ['play marker target', 'play done'])
      expect(
        compileStudioBehavior(`parameter target as text\non ${event}\n  ${command}\nend`),
      ).toMatchObject({ ok: false, error: { code: 'context', line: 3 } });
});

it('checks literal and computed frame bounds, grammar and marker bindings', () => {
  for (const command of [
    'go',
    'go frame 1',
    'go the frame 2',
    'go to loop',
    'go loop 1',
    'go to frame',
    'go to frame 1.5',
    'go to frame -1',
    'go to frame 9007199254740992',
    'go to frame "5"',
    'go to the marker',
  ]) {
    expect(compileStudioBehavior(`on exitFrame\n  ${command}\nend`).ok, command).toBe(false);
  }
  const code = frameScript('on exitFrame\n  go to frame event.frame - 5\nend');
  expect(runBehavior(code, {}, exit)).toMatchObject({
    ok: false,
    error: { code: 'limit', line: 2 },
  });
  expect(compileStudioBehavior(`on exitFrame\n  go to marker "${destination}"\nend`)).toMatchObject(
    {
      ok: false,
      error: { message: expect.stringContaining('required text parameter') },
    },
  );
});
