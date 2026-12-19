import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  isStudioSpriteGeometry,
  runBehavior,
} from '../src/behaviors/language';
import {
  STUDIO_PLACEMENT_LIMIT,
  studioBehaviorLanguageContract,
} from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const start = {
  kind: 'movieStarted',
  frame: 0,
  tick: 0,
  arrivalOrdinal: 1,
  sceneId: 'intro',
} as const;
const spriteId = '006ab259-4ce3-4a0a-bf03-7c7c89384503';
const step = { ...start, kind: 'spriteStep', spriteId, spanId: '' } as const;
const geometry = { x: 4, y: 7, left: 0, right: 8, top: 0, bottom: 14 };
const handler = (command: string) => `on startMovie\n  ${command}\nend`;
function compile(source: string) {
  const result = compileStudioBehavior(source, 4);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('proposes ordered placements and channel edits with typed expressions', () => {
  const program = compile(`parameter badge as text
parameter enabled as boolean
property layer as number = 127
on startMovie
  local channel as number = event.frame + 1
  place sprite channel from member "Badge" at -1000000, 1000000 size 60, 100000
  set angle of sprite channel to layer + 1
  set visible of sprite channel to enabled
  set layer of sprite channel to layer + 1
  set text of sprite channel to concat(badge, "!")
  remove sprite channel
end`);
  expect(program.handlers[0].body).toContainEqual(
    expect.objectContaining({
      kind: 'placeSprite',
      member: 'Badge',
    }),
  );
  expect(runBehavior(program, { badge: 'Hej', enabled: false }, start)).toMatchObject({
    ok: true,
    actions: [
      {
        kind: 'placeSprite',
        channel: 1,
        member: 'Badge',
        x: -1000000,
        y: 1000000,
        width: 60,
        height: 100000,
        line: 6,
        column: 3,
      },
      { kind: 'setSpriteAngle', channel: 1, angle: 128, line: 7, column: 3 },
      { kind: 'setSpriteVisible', channel: 1, visible: false, line: 8, column: 3 },
      { kind: 'setSpriteLayer', channel: 1, layer: 128, line: 9, column: 3 },
      { kind: 'setSpriteText', channel: 1, text: 'Hej!', line: 10, column: 3 },
      { kind: 'removeSprite', channel: 1, line: 11, column: 3 },
    ],
  });
});

it('preserves exact quoted Cast names and accepts every Studio event', () => {
  const member = 'Blue "vane" ' + '⛵'.repeat(100);
  const commands = `place sprite 128 from member ${JSON.stringify(member)} at 1, 2 size 3, 4
  set angle of sprite 128 to -360
  set visible of sprite 128 to true
  set layer of sprite 128 to 1
  set text of sprite 128 to ""
  remove sprite 128`;
  for (const event of Object.keys(studioBehaviorLanguageContract().events))
    expect(compileStudioBehavior(`on ${event}\n  ${commands}\nend`).ok, event).toBe(true);
  expect(compileBehavior(`on run\n  ${commands}\nend`, 3).ok).toBe(false);
  expect(compile(handler(commands)).handlers[0].body[0]).toMatchObject({ member });
  expect(
    compile(handler(`place sprite 1 from member "${spriteId}" at 1, 2 size 3, 4`)).handlers[0]
      .body[0],
  ).toMatchObject({ member: spriteId });
});

it('validates literal names, types and bounds at the source token', () => {
  for (const [command, invalid] of [
    ['place sprite 0 from member "A" at 1, 2 size 3, 4', '0'],
    ['place sprite 1 from member name at 1, 2 size 3, 4', 'name'],
    ['place sprite 1 from member concat("A", "B") at 1, 2 size 3, 4', 'concat'],
    ['place sprite 1 from member " " at 1, 2 size 3, 4', '" "'],
    ['place sprite 1 from member "A" at 1, 1000001 size 3, 4', '1000001'],
    ['place sprite 1 from member "A" at 1, 2 size 0, 4', '0'],
    ['place sprite 1 from member "A" at 1, 2 size 3, 100001', '100001'],
    ['remove sprite 129', '129'],
    ['set angle of sprite 1 to 360.0', '360.0'],
    ['set angle of sprite 1 to -361', '-361'],
    ['set layer of sprite 1 to 0', '0'],
    ['set visible of sprite 1 to 0', '0'],
    ['set text of sprite 1 to true', 'true'],
    ['set text of sprite 1 to "\\r"', '"'],
  ])
    expect(
      compileStudioBehavior('parameter name as text\n' + handler(command)),
      command,
    ).toMatchObject({
      ok: false,
      error: { line: 3, column: command.indexOf(invalid) + 3 },
    });
});

it('discards all proposals when a computed placement argument is invalid', () => {
  const program = compile(`parameter channel as number
parameter angle as number
parameter layer as number
parameter caption as text
parameter size as number
on startMovie
  signal score "opening"
  place sprite channel from member "Caption" at 0, 0 size size, size
  set angle of sprite channel to angle
  set layer of sprite channel to layer
  set text of sprite channel to concat(caption, "!")
end`);
  const defaults = { channel: 1, angle: 360, layer: 1, caption: 'Hi', size: 2 };
  for (const [overrides, line] of [
    [{ channel: -1 }, 8],
    [{ size: 100001 }, 8],
    [{ angle: 361 }, 9],
    [{ layer: 129 }, 10],
    [{ caption: 'x'.repeat(16384) }, 11],
    [{ caption: '\r' }, 11],
  ] as const) {
    const result = runBehavior(program, { ...defaults, ...overrides }, start);
    expect(result).toMatchObject({ ok: false, error: { line } });
    expect(result).not.toHaveProperty('actions');
  }
});

it('shares channel and bounds at handler entry and distinguishes authored sprites', () => {
  const program = compile(`parameter saved as text
on spriteStep
  local channel as number = spriteChannel(event.spriteId)
  if channel > 0 then
    set angle of sprite channel to spriteX(saved) + spriteChannel(saved)
  end if
end`);
  expect(program.spriteGeometryParameters).toEqual(['saved']);
  expect(program.eventSpriteChannel).toBe(true);
  expect(program.eventSpriteGeometry).toBe(true);
  const spriteGeometry = vi.fn(() => ({ ...geometry, channel: STUDIO_PLACEMENT_LIMIT }));
  expect(runBehavior(program, { saved: spriteId }, step, { spriteGeometry })).toMatchObject({
    ok: true,
    actions: [{ kind: 'setSpriteAngle', channel: 128, angle: 132 }],
  });
  expect(spriteGeometry).toHaveBeenCalledExactlyOnceWith(spriteId);
  for (const authored of [geometry, { ...geometry, channel: 0 }])
    expect(
      runBehavior(program, { saved: spriteId }, step, { spriteGeometry: () => authored }),
    ).toMatchObject({ ok: true, actions: [] });
  for (const channel of [null, undefined, '1', 1.1, -1, 129])
    expect(isStudioSpriteGeometry({ ...geometry, channel })).toBe(false);
  for (const target of ['"anything"', 'concat(event.spriteId, "")', 'event.frame'])
    expect(
      compileStudioBehavior(`on spriteStep\n remove sprite spriteChannel(${target})\nend`).ok,
    ).toBe(false);
});

it('reads the event sprite geometry directly and falls back to channel zero after removal', () => {
  const program = compile(`on spriteStep
  local channel as number = spriteChannel(event.spriteId)
  if channel > 0 then
    place sprite channel from member "Badge" at spriteX(event.spriteId), spriteY(event.spriteId) size 60, 60
  end if
end`);
  expect(program.spriteGeometryParameters).toBeUndefined();
  const spriteGeometry = vi.fn(() => ({ ...geometry, channel: 4 }));
  expect(runBehavior(program, {}, step, { spriteGeometry })).toMatchObject({
    ok: true,
    actions: [{ kind: 'placeSprite', channel: 4, member: 'Badge', x: 4, y: 7 }],
  });
  expect(spriteGeometry).toHaveBeenCalledExactlyOnceWith(spriteId);
  expect(runBehavior(program, {}, step)).toMatchObject({ ok: true, actions: [] });
  expect(runBehavior(program, {}, { ...step, spriteId: '' }, { spriteGeometry })).toMatchObject({
    ok: true,
    actions: [],
  });
  expect(spriteGeometry).toHaveBeenCalledTimes(1);
  const bounds = compile('on spriteStep\n  set x of sprite to spriteLeft(event.spriteId)\nend');
  expect(bounds.eventSpriteGeometry).toBe(true);
  expect(bounds.eventSpriteChannel).toBeUndefined();
  expect(runBehavior(bounds, {}, step)).toMatchObject({ ok: false, error: { code: 'binding' } });
  expect(
    runBehavior(program, {}, step, { spriteGeometry: () => ({ ...geometry, channel: -1 }) }),
  ).toMatchObject({ ok: false, error: { code: 'binding' } });
});

it('suggests a literal member name, typed channel actions and the event sprite', () => {
  const header = 'on spriteStep\n  ';
  const choices = (command: string) => {
    const source = header + command;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  };
  expect(choices('')).toEqual(
    expect.arrayContaining([
      'place sprite',
      'remove sprite',
      'set angle of sprite',
      'set visible of sprite',
      'set text of sprite',
      'set layer of sprite',
    ]),
  );
  expect(choices('place sprite ')).toEqual(expect.arrayContaining(['1', 'spriteChannel()']));
  expect(choices('place sprite 1 from ')).toEqual(expect.arrayContaining(['member', 'bitmap']));
  expect(choices('place sprite 1 from member ')).toEqual(['"member name"']);
  expect(choices('place sprite 1 from member "Badge" at 10, ')).not.toContain('event.spriteId');
  expect(choices('remove sprite spriteChannel(')).toEqual(['event.spriteId']);
  expect(choices('set visible of sprite 1 to ')).toEqual(expect.arrayContaining(['true', 'false']));
  expect(choices('set visible of sprite 1 to ')).not.toContain('1');
  const lines = highlightBehaviorSource(
    header +
      'place sprite 1 from member "Badge" at 40, 50 size 60, 60\n  set text of sprite 1 to "Hi"',
    4,
  );
  for (const word of ['place', 'sprite', 'from', 'member', 'at', 'size'])
    expect(lines[1]).toContainEqual({ kind: 'keyword', text: word });
  expect(lines[2]).toContainEqual({ kind: 'keyword', text: 'text' });
});
