import { expect, it } from 'vitest';
import { compileBehavior, compileStudioBehavior, runBehavior } from '../src/behaviors/language';
import {
  STUDIO_SCORE_CHANNEL_LIMIT,
  studioBehaviorLanguageContract,
} from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';

const frame = {
  kind: 'frameEntered',
  frame: 2,
  sceneId: 'opening',
  tick: 40,
  arrivalOrdinal: 1,
} as const;
const step = { ...frame, kind: 'spriteStep', spriteId: 'target', spanId: 'intro' } as const;

function compile(source: string) {
  const result = compileStudioBehavior(source);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('preserves one-based Score numbers independently of runtime sprite channels', () => {
  const program = compile(`parameter base as number
parameter freeze as boolean
on frameEntered
  puppetSprite base + event.frame, freeze
  puppetSprite 1, false
end`);
  expect(runBehavior(program, { base: 999998, freeze: true }, frame)).toEqual({
    ok: true,
    actions: [
      {
        kind: 'puppetSprite',
        scoreChannel: STUDIO_SCORE_CHANNEL_LIMIT,
        enabled: true,
        line: 4,
        column: 3,
      },
      { kind: 'puppetSprite', scoreChannel: 1, enabled: false, line: 5, column: 3 },
    ],
  });
});

it('omits the channel for the current sprite and preserves existing property names', () => {
  const program = compile(`property puppet as boolean = false
on spriteStep
  set puppet to true
  set puppet of sprite to puppet
  set position of sprite to 10, 20
  set puppet of sprite to false
end`);
  const result = runBehavior(program, {}, step);
  if (!result.ok) throw Error(result.error.message);
  expect(result.actions).toStrictEqual([
    { kind: 'puppetSprite', enabled: true, line: 4, column: 3 },
    { kind: 'setSpritePosition', spriteId: step.spriteId, x: 10, y: 20, line: 5, column: 3 },
    { kind: 'puppetSprite', enabled: false, line: 6, column: 3 },
  ]);
  expect(runBehavior(program, {}, { ...step, spriteId: '' })).toMatchObject({
    ok: false,
    error: { code: 'context', line: 4 },
  });
});

it('allows a numbered channel in all Studio events and the alias only on sprite events', () => {
  const contract = studioBehaviorLanguageContract();
  const allowed: readonly string[] = contract.actions.setSpritePosition!.events;
  for (const event of Object.keys(contract.events)) {
    const handler = (command: string) => `on ${event}\n  ${command}\nend`;
    expect(compileStudioBehavior(handler('puppetSprite 1, true')).ok, event).toBe(true);
    expect(compileStudioBehavior(handler('set puppet of sprite to true')).ok, event).toBe(
      allowed.includes(event),
    );
  }
  for (const command of ['puppetSprite 1, true', 'set puppet of sprite to true']) {
    expect(compileBehavior(`on run\n  ${command}\nend`, 3).ok).toBe(false);
    expect(
      compileStudioBehavior(
        `function test() as number\n  ${command}\n  return 1\nend function\non spriteStep\nend`,
      ).ok,
    ).toBe(false);
  }
});

it('rejects invalid literal targets, separators, aliases and enable expressions', () => {
  for (const command of [
    'puppetSprite 0, true',
    'puppetSprite -1, false',
    'puppetSprite 1000001, false',
    'puppetSprite 1.0, false',
    'puppetSprite "1", false',
    'puppetSprite 1 true',
    'puppetSprite 1, 1',
    'puppetSprite 1, "true"',
    'puppetSprite 1, true, false',
    'set puppet of sprite 1 to false',
    'set puppet of member to true',
    'set puppet of sprite to 1',
  ])
    expect(compileStudioBehavior(`on spriteStep\n  ${command}\nend`), command).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
});

it('rejects an invalid computed channel before returning any earlier proposals', () => {
  const program = compile(`parameter base as number
on frameEntered
  signal score "before"
  puppetSprite base + 1, true
end`);
  for (const base of [-1, 1000000]) {
    const result = runBehavior(program, { base }, frame);
    expect(result).toMatchObject({ ok: false, error: { code: 'limit', line: 4, column: 16 } });
    expect(result).not.toHaveProperty('actions');
  }
});

it('completes Score numbers and booleans and highlights only the command words', () => {
  const header = 'parameter target as number\nproperty puppet as boolean = true\non spriteStep\n  ';
  function choices(command: string) {
    const source = header + command;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  }
  expect(choices('')).toEqual(expect.arrayContaining(['puppetSprite', 'set puppet of sprite to']));
  expect(choices('puppetSprite ')).toEqual(expect.arrayContaining(['1', 'target']));
  expect(choices('puppetSprite ')).not.toContain('0');
  expect(choices('puppetSprite target ')).toEqual([',']);
  for (const command of ['puppetSprite target + 1, ', 'set puppet of sprite to ']) {
    expect(choices(command)).toEqual(expect.arrayContaining(['puppet', 'true', 'false']));
    expect(choices(command)).not.toContain('target');
  }
  const lines = highlightBehaviorSource(
    header + 'puppetSprite target, puppet\n  set puppet of sprite to false',
    4,
  );
  expect(lines[3]).toContainEqual({ kind: 'keyword', text: 'puppetSprite' });
  expect(lines[3]).toContainEqual({ kind: 'word', text: 'puppet' });
  expect(lines[4]).toContainEqual({ kind: 'keyword', text: 'puppet' });
});
