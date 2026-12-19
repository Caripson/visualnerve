import { expect, it, vi } from 'vitest';
import {
  BEHAVIOR_LIMITS,
  compileBehavior,
  compileStudioBehavior,
  isStudioSpriteGeometry,
  runBehavior,
  type StudioSpriteGeometry,
} from '../src/behaviors/language';
import { studioBehaviorLanguageContract } from '../src/behaviors/language-contract';

const spriteId = '006ab259-4ce3-4a0a-bf03-7c7c89384503';
const track = '1c974563-95d8-468c-8922-6afc9df57df4';
const position = { sceneId: 'opening', frame: 2, tick: 40, arrivalOrdinal: 1 };
const event = { ...position, kind: 'spriteStep', spriteId, spanId: 'span' } as const;
const geometry: StudioSpriteGeometry = { x: 9, y: -4, left: -10, right: 28, top: -11, bottom: 3 };
const limit = BEHAVIOR_LIMITS.studioPointerCoordinate;

function compile(source: string) {
  const result = compileStudioBehavior(source);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.program;
}

it('emits ordered, sparse position and constraint effects while preserving the original geometry', () => {
  const program = compile(`parameter track as text
on spriteStep
  set constraint of sprite to track
  set position of sprite to spriteX(track) + 1, spriteY(track) - 2
  set x of sprite to 0
  set y of sprite to spriteX(track)
  clear constraint of sprite
end`);
  expect(program.spriteGeometryParameters).toEqual(['track']);
  expect(program.handlers[0].body).toMatchObject([
    { kind: 'setSpriteConstraint', target: { kind: 'parameter', name: 'track' } },
    { kind: 'setSpritePosition', x: { kind: 'arithmetic' }, y: { kind: 'arithmetic' } },
    { kind: 'setSpritePosition', x: { kind: 'literal', value: 0 } },
    {
      kind: 'setSpritePosition',
      y: { kind: 'call', spriteGeometry: true, args: [{ kind: 'parameter', name: 'track' }] },
    },
    { kind: 'setSpriteConstraint' },
  ]);
  const spriteGeometry = vi.fn(() => geometry);
  expect(runBehavior(program, { track }, event, { spriteGeometry })).toEqual({
    ok: true,
    actions: [
      { kind: 'setSpriteConstraint', spriteId, targetId: track, line: 3, column: 3 },
      { kind: 'setSpritePosition', spriteId, x: 10, y: -6, line: 4, column: 3 },
      { kind: 'setSpritePosition', spriteId, x: 0, line: 5, column: 3 },
      { kind: 'setSpritePosition', spriteId, y: 9, line: 6, column: 3 },
      { kind: 'setSpriteConstraint', spriteId, line: 7, column: 3 },
    ],
  });
  expect(spriteGeometry).toHaveBeenCalledExactlyOnceWith(track);
});

it('clamps both axes inclusively and caches a geometry snapshot per referenced placement per handler', () => {
  const program = compile(`parameter track as text
parameter alias as text
parameter other as text
on spriteStep
  set position of sprite to constrainH(track, -500), constrainV(alias, 200)
  set position of sprite to constrainH(alias, 500), constrainV(track, -200)
  set position of sprite to constrainH(track, spriteX(other)), constrainV(alias, 0)
  set position of sprite to spriteRight(track)-spriteLeft(alias), spriteBottom(track)-spriteTop(alias)
end`);
  expect(program.spriteGeometryParameters).toEqual(['track', 'alias', 'other']);
  const spriteGeometry = vi.fn((id: string) =>
    id === spriteId ? { ...geometry, x: -5 } : geometry,
  );
  for (let i = 0; i < 2; ++i) {
    expect(
      runBehavior(program, { track, alias: track, other: spriteId }, event, { spriteGeometry }),
    ).toMatchObject({
      ok: true,
      actions: [
        { x: -10, y: 3 },
        { x: 28, y: -11 },
        { x: -5, y: 0 },
        { x: 38, y: 14 },
      ],
    });
  }
  expect(spriteGeometry.mock.calls).toEqual([[track], [spriteId], [track], [spriteId]]);
});

it('can read bound geometry in all Studio events while restricting mutations to the opacity contexts', () => {
  const contract = studioBehaviorLanguageContract();
  const allowed: readonly string[] = contract.actions.setSpriteOpacity!.events;
  for (const kind of Object.keys(contract.events)) {
    const source = `parameter track as text\non ${kind}\n`;
    expect(compileStudioBehavior(source + '  local n as number = spriteX(track)\nend').ok).toBe(
      true,
    );
    for (const action of [
      'set x of sprite to 0',
      'set y of sprite to -1',
      'set position of sprite to 9, 2',
      'set constraint of sprite to track',
      'clear constraint of sprite',
    ])
      expect(compileStudioBehavior(source + '  ' + action + '\nend').ok).toBe(
        allowed.includes(kind),
      );
  }
  const program = compile(`parameter track as text
on movieStarted
  if spriteLeft(track) < spriteRight(track) then
    signal score asText(max(1, spriteBottom(track)))
  end if
end`);
  expect(
    runBehavior(
      program,
      { track },
      { ...position, kind: 'movieStarted' },
      { spriteGeometry: () => geometry },
    ),
  ).toMatchObject({
    ok: true,
    actions: [{ kind: 'signalScore', signal: '3' }],
  });
});

it.each([
  ['set x of sprite to 1.5', 'type'],
  ['set position of sprite to 0, true', 'type'],
  ['set position of sprite to 0 -3', 'syntax'],
  ['set y of sprite to -1000001', 'limit'],
  ['set position of sprite to 1000001, 0', 'limit'],
  ['set constraint of sprite to "id"', 'syntax'],
  ['set constraint of sprite to concat(track, "")', 'syntax'],
  ['clear constraint of sprite to track', 'syntax'],
  ['set x of sprite to spriteX(event.spriteId)', 'syntax'],
  ['set x of sprite to spriteRight("id")', 'syntax'],
  ['set x of sprite to spriteX()', 'type'],
  ['set x of sprite to spriteTop(42)', 'type'],
  ['set x of sprite to constrainH(track, 2.3)', 'type'],
  ['set y of sprite to constrainV(track)', 'type'],
])('rejects invalid sprite command %s', (action, code) => {
  expect(
    compileStudioBehavior(`parameter track as text\non spriteStep\n  ${action}\nend`),
  ).toMatchObject({ ok: false, error: { code, line: 3 } });
});

it('requires stable sprite bindings, including nested reads and constraints without a geometry call', () => {
  for (const action of [
    'set position of sprite to 0, max(0, spriteY(track))',
    'set constraint of sprite to track',
  ]) {
    const source = (decl: string) => `${decl}\non spriteStep\n  ${action}\nend`;
    for (const decl of [
      `parameter track as text = "${track}"`,
      `property track as text = "${track}"`,
    ]) {
      expect(compileStudioBehavior(source(decl))).toMatchObject({
        ok: false,
        error: { code: 'syntax', message: /required text parameter/ },
      });
    }
    const program = compile(source('parameter track as text'));
    expect(program.spriteGeometryParameters).toEqual(['track']);
    const spriteGeometry = vi.fn();
    expect(runBehavior(program, { track: 'not-a-uuid' }, event, { spriteGeometry })).toMatchObject({
      ok: false,
      error: { code: 'type', message: /sprite UUID/ },
    });
    expect(spriteGeometry).not.toHaveBeenCalled();
  }
});

it('rejects missing geometry only if read and does not commit earlier actions or writes on failure', () => {
  const program = compile(`parameter track as text
property total as number = 0
on spriteStep
  set total to total + 1
  set constraint of sprite to track
  if event.frame > 0 then
    set x of sprite to spriteX(track)
  end if
end`);
  const state = { total: 3 };
  expect(runBehavior(program, { track }, { ...event, frame: 0 }, { state })).toMatchObject({
    ok: true,
    state: { total: 4 },
    actions: [{ kind: 'setSpriteConstraint', targetId: track }],
  });
  const result = runBehavior(program, { track }, event, { state });
  expect(result).toMatchObject({
    ok: false,
    error: { code: 'binding', line: 7, message: /Stage sprite/ },
  });
  expect(result).not.toHaveProperty('actions');
  expect(result).not.toHaveProperty('state');
  expect(state).toEqual({ total: 3 });
});

it('bounds computed Stage coordinates and rejects malformed geometry at the host boundary', () => {
  const program = compile(`parameter track as text
on spriteStep
  set position of sprite to -1000000, 1000000
  set x of sprite to spriteX(track) + 1
end`);
  expect(
    runBehavior(program, { track }, event, {
      spriteGeometry: () => ({ ...geometry, x: limit, right: limit }),
    }),
  ).toMatchObject({ ok: false, error: { code: 'limit', line: 4 } });
  expect(isStudioSpriteGeometry({ ...geometry, left: -limit, right: limit })).toBe(true);
  expect(
    runBehavior(
      compile(
        'parameter track as text\non spriteStep\n  set y of sprite to constrainV(track, event.frame)\nend',
      ),
      { track },
      { ...event, frame: NaN },
      { spriteGeometry: () => geometry },
    ),
  ).toMatchObject({ ok: false, error: { code: 'type', line: 3 } });
  for (const invalid of [
    { ...geometry, x: NaN },
    { ...geometry, right: limit + 1 },
    { ...geometry, y: 0.1 },
    { ...geometry, left: 29 },
    { ...geometry, top: 4 },
  ]) {
    expect(isStudioSpriteGeometry(invalid)).toBe(false);
    expect(runBehavior(program, { track }, event, { spriteGeometry: () => invalid })).toMatchObject(
      { ok: false, error: { code: 'binding', line: 4 } },
    );
  }
});

it('charges cached reads to the shared function call budget and fails on a missing event sprite', () => {
  const program = compile(`parameter track as text
on spriteStep
  repeat 32
    local x as number = spriteX(track)
  end repeat
  set y of sprite to spriteY(track)
end`);
  expect(runBehavior(program, { track }, event, { spriteGeometry: () => geometry })).toMatchObject({
    ok: false,
    error: { code: 'limit', message: /calls/ },
  });
  expect(
    runBehavior(
      compile('on spriteStep\n  clear constraint of sprite\nend'),
      {},
      { ...event, spriteId: '' },
    ),
  ).toMatchObject({ ok: false, error: { code: 'context' } });
});

it('keeps new names contextual, preserves declared functions, and forbids host reads from reusable helpers', () => {
  const program = compile(`property position as number = 2
function spriteX(x as number) as number
  return x + 5
end function
on spriteStep
  local constraint as number = spriteX(position)
  set position to constraint
end`);
  expect(program).not.toHaveProperty('spriteGeometryParameters');
  expect(runBehavior(program, {}, event)).toMatchObject({ ok: true, state: { position: 7 } });
  for (const header of ['parent', 'module']) {
    expect(
      compileStudioBehavior(
        `${header}\nfunction read(track as text) as number\n  return spriteX(track)\nend function`,
      ),
    ).toMatchObject({ ok: false, error: { code: 'context' } });
  }
  for (const version of [1, 2, 3])
    expect(compileBehavior('on connectionAdded\n  set x of sprite to 1\nend', version).ok).toBe(
      false,
    );
});
