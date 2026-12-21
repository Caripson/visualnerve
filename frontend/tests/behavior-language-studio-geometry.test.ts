import { expect, it, vi } from 'vitest';
import {
  compileBehavior,
  compileStudioBehavior,
  createBehaviorInstanceState,
  runBehavior,
} from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';
import { behaviorCompletions, highlightBehaviorSource } from '../src/behaviors/source-tools';
import type { StudioScriptSource } from '../src/behaviors/studio-scripts';
import { studioSpriteTargetRoles } from '../src/studio/behavior-references';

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
const geometry = { x: 8, y: 7, left: 2, top: 3, right: 12, bottom: 13 };

function compile(source: string, definitions: StudioScriptSource[] = []) {
  const result = compileStudioBehavior(source, 4, 'sprite', definitions);
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.program;
}

it('reads registration and bounds from the same entry snapshot across aliases and writes loc and rect', () => {
  const program = compile(`parameter source as text
on spriteStep
  local reference as rect = spriteRect(source)
  set rect of sprite to offset(reference, 3, -8)
  set loc of sprite to spriteLoc(event.spriteId) + point(6, -2)
  if reference == spriteRect(event.spriteId) and spriteLoc(source) != point(0, 0) then
    set x of sprite to locH(spriteLoc(source))
  end if
end`);
  expect(program).toMatchObject({
    eventSpriteGeometry: true,
    spriteGeometryParameters: ['source'],
  });
  const spriteGeometry = vi.fn(() => geometry);
  expect(runBehavior(program, { source: spriteId }, event, { spriteGeometry })).toStrictEqual({
    ok: true,
    actions: [
      {
        kind: 'setSpriteRect',
        spriteId,
        left: 5,
        top: -5,
        right: 15,
        bottom: 5,
        line: 4,
        column: 3,
      },
      { kind: 'setSpritePosition', spriteId, x: 14, y: 5, line: 5, column: 3 },
      { kind: 'setSpritePosition', spriteId, x: 8, line: 7, column: 5 },
    ],
  });
  expect(spriteGeometry).toHaveBeenCalledExactlyOnceWith(spriteId);
  expect(runBehavior(program, { source: track }, event)).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 3 },
  });
});

it('passes immutable values through locals, globals, state, functions and arithmetic precedence', () => {
  const program = compile(`property home as point = point(-3, 5)
global bounds as rect = rect(point(-10, -5), point(10, 15))
function shift(base as point, amount as point) as point
  return base + amount * 2
end function
on spriteStep
  local first as point = home
  set home to shift(first, point(1, -3)) + 2
  set bounds to offset(bounds, locH(first), locV(first))
  local destination as rect = rect(0, 0, 40, 40)
  set loc of sprite to map(first, bounds, destination)
  set rect of sprite to destination
end`);
  const state = createBehaviorInstanceState(program);
  const result = runBehavior(program, {}, event, { state });
  expect(result).toMatchObject({
    ok: true,
    state: { home: { x: 1, y: 1 } },
    globals: { bounds: { left: -13, top: 0, right: 7, bottom: 20 } },
    actions: [
      { kind: 'setSpritePosition', x: 20, y: 10 },
      { kind: 'setSpriteRect', left: 0, top: 0, right: 40, bottom: 40 },
    ],
  });
  expect(state).toEqual({ home: { x: -3, y: 5 } });
  const invalidPoints: Record<string, number>[] = [
    { x: 2 },
    { x: 2, y: 3, other: 4 },
    { x: 2.5, y: 2 },
  ];
  for (const bad of invalidPoints) {
    expect(runBehavior(program, {}, event, { state: { home: bad } })).toMatchObject({
      ok: false,
      error: { code: 'binding', line: 1 },
    });
  }
  expect(runBehavior(program, {}, event, { globals: { bounds: { x: 1, y: 2 } } })).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 2 },
  });
});

it('supports strict geometry literals on parent instances and passes points through imported methods', () => {
  const definition = {
    id: 'mover',
    version: 4,
    source: `parent
property start as point = point(0, 0)
property area as rect = rect(0, 0, 1, 1)
function destination(delta as point) as point
  if inside(start, area) then
    return start + delta
  end if
  return start
end function`,
  };
  const source = `instance card = new "mover"(start = point(5, 6), area = rect(0, 0, 20, 20))
on spriteStep
  set loc of sprite to card.destination(point(-2, 1))
end`;
  expect(runBehavior(compile(source, [definition]), {}, event)).toMatchObject({
    ok: true,
    actions: [{ kind: 'setSpritePosition', x: 3, y: 7 }],
  });
  expect(
    compileStudioBehavior(source.replace('point(5, 6)', 'point(abs(5), 6)'), 4, 'sprite', [
      definition,
    ]),
  ).toMatchObject({ ok: false, error: { line: 1 } });
});

it('preserves legacy helper and variable names without executing user code in declarations', () => {
  const program = compile(`property rect as number = 0
property origin as point = point(1, 2)
function point(n as number) as number
  return n + 4
end function
function spriteRect(n as number) as number
  return n + 1
end function
on spriteStep
  set rect to point(spriteRect(1))
  set loc of sprite to origin
end`);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    state: { rect: 6, origin: { x: 1, y: 2 } },
    actions: [{ kind: 'setSpritePosition', x: 1, y: 2 }],
  });
  expect(program.eventSpriteGeometry).toBeUndefined();
});

it('preserves geometry across arithmetic chains on both sides of numeric operators', () => {
  const program = compile(`property delta as point = point(1, -3)
on spriteStep
  set loc of sprite to delta + delta
  set loc of sprite to (2 * 3 * delta - 1) / 2
  set loc of sprite to 2 + delta * 4 - point(2, 2)
  set loc of sprite to point(1, 2)-2
end`);
  expect(runBehavior(program, {}, event)).toMatchObject({
    ok: true,
    actions: [
      { x: 2, y: -6 },
      { x: 3, y: -10 },
      { x: 4, y: -12 },
      { x: -1, y: 0 },
    ],
  });
});

it('limits both actions to Studio sprite handlers and keeps parameters, payloads and collections scalar', () => {
  const contract = studioBehaviorLanguageContract();
  const allowed: readonly string[] = contract.actions.setSpritePosition!.events;
  for (const kind of Object.keys(contract.events)) {
    const source = `on ${kind}\n  set loc of sprite to point(0,0)\n  set rect of sprite to rect(0,0,4,5)\nend`;
    expect(compileStudioBehavior(source).ok, kind).toBe(allowed.includes(kind));
  }
  for (const version of [1, 2, 3])
    expect(compileBehavior('on "test"\n  local x as point = point(0, 0)\nend', version).ok).toBe(
      false,
    );
  for (const source of [
    'parameter location as point',
    'parameter area as rect',
    'property values as list of point = []',
    'property values as map of rect = {}',
    'property location as point = point(1.0, 2)',
    'global location as point = point(1 + 1, 2)',
    'property location as point = point(sample(4, 8), 0)',
    'property area as rect = rect(4, 2, 1, 3)',
    'global area as rect = rect(point(1,2), point(max(2,3),4))',
    'property area as rect = offset(rect(0,0,1,1),2,3)',
  ])
    expect(compileStudioBehavior(source + '\non spriteStep\nend'), source).toMatchObject({
      ok: false,
      error: { line: 1 },
    });
  for (const statement of [
    'set loc of sprite to 0',
    'set rect of sprite to point(1, 2)',
    'set rect of sprite to rect(1,2,3,4) + 1',
    'set loc of sprite to point(1,2) * point(1,2)',
    'set loc of sprite to 1 - point(2,3)',
    'set loc of sprite to point(2,3) % 2',
    'set loc of sprite to point(2,3) + 1.5',
    'set loc of sprite to spriteLoc(event.spanId)',
    'set rect of sprite to spriteRect("unbound")',
    'if point(1,2) < point(1,2) then\n  end if',
    'if point(1,2) == rect(1,2,3,4) then\n  end if',
    'send "value" to all sprites with point(1,2)',
    'send "value" to all sprites with rect(1,2,3,4)',
  ])
    expect(compileStudioBehavior(`on spriteStep\n  ${statement}\nend`), statement).toMatchObject({
      ok: false,
      error: { line: 2 },
    });
});

it('allows empty rectangles as values and rejects invalid stage writes without publishing earlier effects', () => {
  const valid = compile(`property empty as rect = rect(0,0,0,0)
on spriteStep
  set loc of sprite to point(-1000000,1000000)
  set rect of sprite to rect(-1000000,-1000000,1000000,1000000)
end`);
  expect(runBehavior(valid, {}, event)).toMatchObject({
    ok: true,
    actions: [
      { x: -1000000, y: 1000000 },
      { left: -1000000, right: 1000000 },
    ],
  });
  for (const statement of [
    'set rect of sprite to rect(0,0,0,1)',
    'set rect of sprite to rect(-1000001,0,2,4)',
    'set loc of sprite to point(1,1000001)',
    'set loc of sprite to point(1,2) / 0',
    'set loc of sprite to point(9007199254740991,2) + 1',
    'set loc of sprite to map(point(1,2),rect(0,0,0,0),rect(0,0,4,4))',
  ]) {
    const program = compile(`on spriteStep\n  signal score "before"\n  ${statement}\nend`);
    const result = runBehavior(program, {}, event);
    expect(result, statement).toMatchObject({ ok: false, error: { line: 3 } });
    expect(result).not.toHaveProperty('actions');
  }
});

it('registers both sprite readers as Stage targets for the editor and Player', () => {
  const program = compile(`parameter card as text
parameter rail as text
on spriteStep
  set loc of sprite to spriteLoc(card)
  set rect of sprite to spriteRect(rail)
end`);
  for (const kind of [undefined, 'geometry'] as const)
    expect([...studioSpriteTargetRoles(program, kind)]).toEqual([
      ['card', 'Stage sprite'],
      ['rail', 'Stage sprite'],
    ]);
  expect(studioSpriteTargetRoles(program, 'timer').size).toBe(0);
});

it('offers contextual types, typed arithmetic and overloads, and excludes geometry from external input', () => {
  function choices(source: string, version = 4) {
    return behaviorCompletions(
      source,
      version,
      source.length,
      version === 4 ? 'sprite' : undefined,
    ).map(({ label }) => label);
  }
  for (const header of [
    'property p as ',
    'global q as ',
    'function shift(p as ',
    'function shift(p as point) as ',
    'on spriteStep\n local p as ',
  ])
    expect(choices(header)).toEqual(expect.arrayContaining(['point', 'rect']));
  for (const header of ['parameter p as ', 'property p as list of ', 'global q as map of '])
    expect(choices(header)).not.toContain('point');
  expect(choices('property p as ', 3)).not.toContain('rect');
  expect(choices('property p as point = ')).toEqual(['point(0, 0)']);
  expect(choices('global r as rect = ')).toEqual(['rect(0, 0, 100, 100)']);
  const header = `parameter track as text
property center as point = point(2, 4)
global area as rect = rect(0, 0, 8, 8)
on spriteStep
  `;
  const options = (line: string) => choices(header + line);
  expect(options('set loc of sprite to ')).toEqual(
    expect.arrayContaining(['point()', 'center', 'spriteLoc()', 'map()']),
  );
  expect(options('set rect of sprite to ')).toEqual(
    expect.arrayContaining(['rect()', 'area', 'spriteRect()', 'union()', 'map()']),
  );
  expect(options('set rect of sprite to ')).not.toContain('point()');
  expect(options('set loc of sprite to spriteLoc(')).toEqual(['event.spriteId', 'track']);
  expect(options('set rect of sprite to spriteRect(')).toEqual(['event.spriteId', 'track']);
  expect(options('set loc of sprite to spriteLoc(track) + ')).toEqual(
    expect.arrayContaining(['center', 'point()', '0']),
  );
  expect(options('set loc of sprite to center / ')).not.toContain('point()');
  expect(options('set rect of sprite to rect(point(1,2), ')).toContain('center');
  expect(options('set rect of sprite to rect(point(1,2), ')).not.toContain('0');
  expect(options('set rect of sprite to map(area, ')).toContain('area');
  expect(options('send "value" to all sprites with ')).not.toContain('point()');
  expect(options('if center ')).toEqual(['=', '==', '!=']);
  for (const operator of options('if center ')) {
    const program = compile(header + `if center ${operator} point(2, 4) then\nput 1\nend if\nend`);
    const match = runBehavior(program, { track }, event);
    expect(match.ok && match.output?.[0]?.text).toBe(operator === '!=' ? undefined : '1');
  }
  const lines = highlightBehaviorSource(
    header + 'set rect of sprite to rect(center, point(8, 9))',
    4,
  );
  expect(lines[1]).toContainEqual({ kind: 'type', text: 'point' });
  expect(lines[4]).toContainEqual({ kind: 'keyword', text: 'rect' });
  expect(lines[4]).toContainEqual({ kind: 'function', text: 'rect' });
});
