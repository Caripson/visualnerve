import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  isStudioSpriteGeometry,
  runBehavior,
} from '../src/behaviors/language';
import {
  STUDIO_SCORE_CHANNEL_LIMIT,
  studioBehaviorLanguageContract,
} from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const spriteId = crypto.randomUUID();
const track = crypto.randomUUID();
const event = {
  kind: 'spriteStep',
  spriteId,
  spanId: 'intro',
  frame: 2,
  sceneId: 'opening',
  tick: 40,
  arrivalOrdinal: 1,
} as const;
const geometry = { x: 2, y: 3, left: 2, top: 3, right: 12, bottom: 13 };

function compile(source: string) {
  const result = compileStudioBehavior(source);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('reads effective permission and constraint at entry, even after proposing changes', () => {
  const program = compile(`parameter card as text
parameter rail as text
on spriteStep
  set moveableSprite of sprite to false
  clear constraint of sprite
  if moveableSprite(event.spriteId) and spriteConstraint(card) == rail then
    set moveableSprite of channel 2 to moveableSprite(card)
  end if
end`);
  expect(program).toMatchObject({
    eventSpriteGeometry: true,
    usesMoveableSprite: true,
    usesSpriteConstraint: true,
    spriteGeometryParameters: ['card'],
  });
  const spriteGeometry = vi.fn(() => ({ ...geometry, moveable: true, constraintId: track }));
  expect(
    runBehavior(program, { card: spriteId, rail: track }, event, { spriteGeometry }),
  ).toStrictEqual({
    ok: true,
    actions: [
      { kind: 'setSpriteMoveable', enabled: false, line: 4, column: 3 },
      { kind: 'setSpriteConstraint', spriteId, line: 5, column: 3 },
      { kind: 'setSpriteMoveable', scoreChannel: 2, enabled: true, line: 7, column: 5 },
    ],
  });
  expect(spriteGeometry).toHaveBeenCalledExactlyOnceWith(spriteId);
});

it('defaults to locked and unconstrained on measured sprites, and rejects absent or malformed geometry', () => {
  const program = compile(`on spriteStep
  if spriteConstraint(event.spriteId) == "" then
    set moveableSprite of sprite to moveableSprite(event.spriteId)
  end if
end`);
  for (const entry of [geometry, { ...geometry, moveable: false }])
    expect(runBehavior(program, {}, event, { spriteGeometry: () => entry })).toMatchObject({
      ok: true,
      actions: [{ kind: 'setSpriteMoveable', enabled: false }],
    });
  for (const entry of [
    undefined,
    { ...geometry, moveable: null },
    { ...geometry, moveable: 1 },
    { ...geometry, constraintId: '' },
    { ...geometry, constraintId: 'rail' },
  ]) {
    expect(isStudioSpriteGeometry(entry)).toBe(false);
    expect(
      runBehavior(program, {}, event, { spriteGeometry: () => entry as typeof geometry }),
    ).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 2 },
    });
  }
});

it('uses one-based saved Score channels and preserves existing property names', () => {
  const program = compile(`parameter base as number
property moveableSprite as boolean = false
on spriteStep
  set moveableSprite to true
  set moveableSprite of channel base + event.frame to moveableSprite
  set moveableSprite of sprite to moveableSprite
end`);
  expect(runBehavior(program, { base: 999998 }, event)).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setSpriteMoveable', scoreChannel: STUDIO_SCORE_CHANNEL_LIMIT, enabled: true },
      { kind: 'setSpriteMoveable', enabled: true },
    ],
  });
  for (const base of [-2, 999999]) {
    const result = runBehavior(program, { base }, event);
    expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 5 } });
    expect(result).not.toHaveProperty('actions');
  }
  expect(runBehavior(program, { base: 1 }, { ...event, spriteId: '' })).toMatchObject({
    ok: false,
    error: { code: 'context', line: 6 },
  });
});

it('allows a numbered channel in all Studio events and the implicit target in sprite handlers only', () => {
  const contract = studioBehaviorLanguageContract();
  const allowed: readonly string[] = contract.actions.setSpritePosition!.events;
  for (const kind of Object.keys(contract.events)) {
    const handler = (target: string) =>
      `on ${kind}\n  set moveableSprite of ${target} to true\nend`;
    expect(compileStudioBehavior(handler('channel 1')).ok, kind).toBe(true);
    expect(compileStudioBehavior(handler('sprite')).ok, kind).toBe(allowed.includes(kind));
  }
  expect(compileBehavior('on run\n  set moveableSprite of channel 1 to true\nend', 3).ok).toBe(
    false,
  );
});

it('checks channel, target, binding and result types at the source', () => {
  for (const command of [
    'set moveableSprite of sprite 1 to false',
    'set moveableSprite of member to true',
    'set moveableSprite of channel to true',
    'set moveableSprite of channel 0 to true',
    'set moveableSprite of channel 1000001 to true',
    'set moveableSprite of channel 1.0 to true',
    'set moveableSprite of channel 1 to 1',
    'set moveableSprite of sprite to "true"',
    'set moveableSprite of sprite to spriteConstraint(event.spriteId)',
    'set x of sprite to moveableSprite(event.spriteId)',
    'set moveableSprite of sprite to moveableSprite(event.spanId)',
    `set moveableSprite of sprite to moveableSprite("${spriteId}")`,
    'local track as text = spriteConstraint()',
    'local track as text = spriteConstraint(event.spriteId, event.spriteId)',
  ])
    expect(compileStudioBehavior(`on spriteStep\n  ${command}\nend`), command).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
});

it('suggests typed readers, targets, channel numbers and drag permission, highlighting each role', () => {
  const header = 'parameter target as text\nparameter channel as number\non spriteStep\n  ';
  function choices(command: string) {
    const source = header + command;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  }
  expect(choices('set moveableSprite of ')).toEqual(expect.arrayContaining(['sprite', 'channel']));
  expect(choices('set moveableSprite of channel ')).toEqual(
    expect.arrayContaining(['1', 'channel']),
  );
  expect(choices('set moveableSprite of channel ')).not.toContain('0');
  for (const target of ['sprite', 'channel channel + 1']) {
    const command = `set moveableSprite of ${target} to `;
    expect(choices(command)).toEqual(expect.arrayContaining(['true', 'false', 'moveableSprite()']));
    expect(choices(command)).not.toContain('spriteConstraint()');
    expect(choices(command + 'moveableSprite(')).toEqual(['event.spriteId', 'target']);
  }
  expect(choices('local rail as text = sp')).toContain('spriteConstraint()');
  expect(choices('local rail as text = spriteConstraint(')).toEqual(['event.spriteId', 'target']);
  const lines = highlightBehaviorSource(
    header + 'set moveableSprite of channel 1 to moveableSprite(target)',
    4,
  );
  expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'moveableSprite' });
  expect(lines[3]).toContainEqual({ kind: 'function', text: 'moveableSprite' });
});
