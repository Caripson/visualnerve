import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  isStudioSpriteHit,
  runBehavior,
  type StudioSpriteHit,
} from '../src/behaviors/language';
import { BEHAVIOR_LIMITS } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';
import { studioSpriteTargetRoles } from '../src/studio/behavior-references';
import {
  remapStudioBehaviorParameter,
  studioBehaviorParameterUses,
} from '../src/studio/behavior-reference-remap';

const spriteId = crypto.randomUUID();
const tray = crypto.randomUUID();
const event = {
  kind: 'spriteStep',
  spriteId,
  spanId: 'intro',
  frame: 2,
  sceneId: 'opening',
  tick: 40,
  arrivalOrdinal: 1,
} as const;
const pair = { firstId: spriteId, secondId: tray, intersects: true, within: true, matte: false };

function compile(source: string) {
  const built = compileStudioBehavior(source);
  if (!built.ok) throw new Error(JSON.stringify(built.error));
  return built.program;
}

it('reads each ordered sprite pair once at handler entry without measuring the individual sprites', () => {
  const program = compile(`parameter target as text
parameter card as text
on spriteStep
  if intersects(event.spriteId, target) then
    set loc of sprite to point(1,2)
  end if
  if within(target, event.spriteId) then
    signal score "reverse"
  end if
  if within(card, target) then
    signal score "inside"
  end if
end`);
  expect(program).toMatchObject({
    usesSpriteHits: true,
    eventSpriteGeometry: true,
    spriteGeometryParameters: ['target', 'card'],
  });
  const spriteGeometry = vi.fn();
  const first = { ...pair };
  const spriteHit = vi.fn((firstId: string, secondId: string) => {
    if (firstId === spriteId) return first;
    first.within = false;
    return { firstId, secondId, intersects: true, within: false, matte: true };
  });
  const result = runBehavior(program, { target: tray, card: spriteId }, event, {
    spriteGeometry,
    spriteHit,
  });
  expect(result).toMatchObject({
    ok: true,
    actions: [
      { kind: 'setSpritePosition', x: 1, y: 2 },
      { kind: 'signalScore', signal: 'inside' },
    ],
  });
  expect(spriteGeometry).not.toHaveBeenCalled();
  expect(spriteHit.mock.calls).toEqual([
    [spriteId, tray],
    [tray, spriteId],
  ]);
  expect(
    runBehavior(program, { target: tray, card: spriteId }, event, { spriteHit }),
  ).toMatchObject({ ok: true, actions: [{ kind: 'setSpritePosition' }] });
  expect(spriteHit).toHaveBeenCalledTimes(4);
});

it('permits identical targets and short-circuits skipped hit tests', () => {
  const program = compile(`parameter target as text
on spriteStep
  if event.frame > 0 and within(target,event.spriteId) and intersects(event.spriteId,target) then
    signal score "same"
  end if
end`);
  const spriteHit = vi.fn(() => ({ ...pair, secondId: spriteId }));
  expect(
    runBehavior(program, { target: spriteId }, { ...event, frame: 0 }, { spriteHit }),
  ).toMatchObject({ ok: true, actions: [] });
  expect(spriteHit).not.toHaveBeenCalled();
  expect(runBehavior(program, { target: spriteId }, event, { spriteHit })).toMatchObject({
    ok: true,
    actions: [{ signal: 'same' }],
  });
  expect(spriteHit).toHaveBeenCalledExactlyOnceWith(spriteId, spriteId);
});

it('requires a valid result for the requested ordered pair and reports host errors at the call', () => {
  const program = compile(`parameter target as text
on spriteStep
  signal score "before"
  if intersects(event.spriteId,target) then
    signal score "hit"
  end if
end`);
  const getter = vi.fn(() => true);
  const accessor = Object.defineProperty({ ...pair }, 'within', { get: getter });
  for (const entry of [
    undefined,
    null,
    [],
    { ...pair, firstId: 'card' },
    { ...pair, secondId: '' },
    { ...pair, intersects: 1 },
    { ...pair, within: 'true' },
    { ...pair, matte: undefined },
    { ...pair, extra: true },
    accessor,
  ]) {
    expect(isStudioSpriteHit(entry)).toBe(false);
    const result = runBehavior(program, { target: tray }, event, {
      spriteHit: () => entry as StudioSpriteHit,
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'binding', line: 4, column: 6 } });
    expect(result).not.toHaveProperty('actions');
  }
  expect(getter).not.toHaveBeenCalled();
  expect(isStudioSpriteHit(pair)).toBe(true);
  for (const entry of [
    { ...pair, secondId: spriteId },
    { ...pair, firstId: tray },
    { ...pair, firstId: tray, secondId: spriteId },
  ]) {
    expect(runBehavior(program, { target: tray }, event, { spriteHit: () => entry })).toMatchObject(
      { ok: false, error: { code: 'binding', line: 4 } },
    );
  }
  expect(runBehavior(program, { target: tray }, event)).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 4 },
  });
  expect(
    runBehavior(program, { target: tray }, event, {
      spriteHit: () => {
        throw new Error('PNG unavailable');
      },
    }),
  ).toMatchObject({ ok: false, error: { line: 4, column: 6, message: 'PNG unavailable' } });
  const spriteHit = vi.fn(() => pair);
  expect(runBehavior(program, { target: 'tray' }, event, { spriteHit })).toMatchObject({
    ok: false,
    error: { line: 4, column: 32 },
  });
  expect(spriteHit).not.toHaveBeenCalled();
});

it('binds and remaps both sprite parameters even in a handler without an event sprite', () => {
  const program = compile(`parameter card as text
parameter tray as text
on frameEntered
  if intersects(card,tray) and within(card,tray) then
    signal score "inside"
  end if
end`);
  expect(program.usesSpriteHits).toBe(true);
  expect(program.eventSpriteGeometry).toBeUndefined();
  expect([...studioSpriteTargetRoles(program)]).toEqual([
    ['card', 'Stage sprite'],
    ['tray', 'Stage sprite'],
  ]);
  const uses = studioBehaviorParameterUses(program);
  for (const [name, id] of [
    ['card', spriteId],
    ['tray', tray],
  ]) {
    const copy = crypto.randomUUID();
    expect(
      remapStudioBehaviorParameter(id, uses.get(name), undefined, {
        sprites: new Map([[id, copy]]),
      }),
    ).toBe(copy);
  }
  expect(
    runBehavior(
      program,
      { card: spriteId, tray },
      { ...event, kind: 'frameEntered' },
      { spriteHit: () => pair },
    ),
  ).toMatchObject({ ok: true, actions: [{ signal: 'inside' }] });
});

it('caps hit tests alongside the per-handler call budget', () => {
  const ids = Array.from({ length: 6 }, (_, i) => 'id' + i);
  const parameters = ids.map((name) => 'parameter ' + name + ' as text').join('\n');
  const bindings = Object.fromEntries(ids.map((name) => [name, crypto.randomUUID()]));
  const checks = ids.flatMap((first) =>
    ids.map((second) => `  set hit to intersects(${first},${second})`),
  );
  const program = (count: number) =>
    compile(
      `${parameters}\nproperty hit as boolean = false\non spriteStep\n${checks.slice(0, count).join('\n')}\nend`,
    );
  const spriteHit = vi.fn((firstId: string, secondId: string) => ({ ...pair, firstId, secondId }));
  expect(BEHAVIOR_LIMITS.spriteHitPairs).toBe(32);
  expect(runBehavior(program(32), bindings, event, { spriteHit })).toMatchObject({
    ok: true,
    state: { hit: true },
  });
  expect(spriteHit).toHaveBeenCalledTimes(32);
  spriteHit.mockClear();
  expect(runBehavior(program(33), bindings, event, { spriteHit })).toMatchObject({
    ok: false,
    error: { code: 'limit' },
  });
  expect(spriteHit).toHaveBeenCalledTimes(32);
});

it('checks both operands, event scope and boolean result without reserving user helper names', () => {
  for (const name of ['intersects', 'within']) {
    const header =
      'parameter target as text\nparameter fixed as text = "default"\non spriteStep\n  ';
    for (const args of [
      '',
      'target',
      'target,target,target',
      'true,target',
      'target,1',
      'target,event.spanId',
      'event.spanId,target',
      'fixed,target',
      'target,fixed',
      `"${spriteId}",target`,
      `target,"${spriteId}"`,
    ]) {
      expect(
        compileStudioBehavior(header + `local hit as boolean = ${name}(${args})\nend`),
        args,
      ).toMatchObject({ ok: false, error: { line: 4 } });
    }
    expect(
      compileStudioBehavior(header + `set x of sprite to ${name}(target,target)\nend`).ok,
    ).toBe(false);
    expect(
      compileBehavior(`on "test"\n local hit as boolean = ${name}(target,target)\nend`, 3).ok,
    ).toBe(false);
    expect(
      compileStudioBehavior(
        `function check(a as text,b as text) as boolean\n  return ${name}(a,b)\nend function\non spriteStep\nend`,
      ),
    ).toMatchObject({ ok: false, error: { code: 'context', line: 2 } });
    const custom = compile(`function ${name}(n as number) as number
  return n + 4
end function
on spriteStep
  set x of sprite to ${name}(5)
end`);
    expect(custom.usesSpriteHits).toBeUndefined();
    expect(runBehavior(custom, {}, event)).toMatchObject({
      ok: true,
      actions: [{ kind: 'setSpritePosition', x: 9 }],
    });
  }
});

it('offers only event sprites and required parameters at both positions of a pair test', () => {
  const header = 'parameter target as text\nparameter fixed as text = "one"\non spriteStep\n  ';
  function choices(line: string, prefix = header) {
    const source = prefix + line;
    return behaviorCompletions(source, 4, source.length, 'sprite').map(({ label }) => label);
  }
  for (const name of ['intersects', 'within']) {
    expect(choices('local hit as boolean = ')).toContain(name + '()');
    expect(choices('set x of sprite to ')).not.toContain(name + '()');
    expect(choices('if ' + name + '(')).toEqual(['event.spriteId', 'target']);
    expect(choices('if ' + name + '(event.spriteId, ')).toEqual(['event.spriteId', 'target']);
    expect(
      choices('if ' + name + '(target, ', header.replace('spriteStep', 'frameEntered')),
    ).toEqual(['target']);
    expect(choices('if ' + name + '(target,event.spriteId) ')).toContain('then');
    const custom = `function ${name}(a as number, b as number) as number\n  return a + b\nend function\n`;
    expect(choices('set x of sprite to ' + name + '(2, ', custom + header)).toContain('0');
    expect(
      highlightBehaviorSource(header + 'if ' + name + '(target,event.spriteId) then', 4)[3],
    ).toContainEqual({ kind: 'function', text: name });
  }
});
