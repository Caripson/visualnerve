import { expect, it } from 'vitest';
import {
  compileStudioBehavior,
  validateBehaviorBindings,
  type BehaviorBindings,
  type BehaviorStudioScope,
} from '../src/behaviors/language';
import {
  compileStudioBehaviorHostChecks,
  createStudioBehaviorHostCatalog,
} from '../src/studio/behavior-host-validation';
import type { StudioExploreControl } from '../src/studio/document';
import type { StudioPhysicsBody } from '../src/studio/physics-definition';

const ball = '625c76a5-aaee-4bfc-a28e-5d6052a45b83';
const floor = '45ca15ae-08d5-4db4-b09e-5f5e7391963a';
const platform = '89eba1f1-8c22-42e5-bb22-e7427cb6ed5b';
const routeControl = '8e494cb7-6d10-48c6-8193-fec7af8d199c';
const workControl = '52ba0eb6-55fa-4e8d-a856-9a16585483d0';
const missing = '6076abd4-8947-4c62-8357-88372b8cd0d8';
const pose = { xM: 0, yM: 1, rotationRad: 0 };
const velocity = { xMps: 0, yMps: 0, angularRadps: 0 };
const materials = { restitution: 0, friction: 0 };
const bodies: StudioPhysicsBody[] = [
  {
    id: floor,
    type: 'static',
    pose,
    ...materials,
    collider: { id: 'floor-fixture', kind: 'rectangle', widthM: 4, heightM: 0.3 },
  },
  {
    id: ball,
    type: 'dynamic',
    pose,
    velocity,
    ...materials,
    collider: { id: 'ball-fixture', kind: 'circle', radiusM: 0.3 },
    massKg: 1,
    linearDamping: 0,
    angularDamping: 0,
  },
  {
    id: platform,
    type: 'kinematic',
    pose,
    velocity,
    ...materials,
    collider: { id: 'platform-fixture', kind: 'rectangle', widthM: 2, heightM: 0.3 },
  },
];
const exploreControls: StudioExploreControl[] = [
  {
    id: routeControl,
    label: 'Route',
    unit: '',
    help: '',
    target: { kind: 'edge-enabled', edgeId: 'edge' },
    input: { kind: 'boolean', initial: true },
  },
  {
    id: workControl,
    label: 'Staff',
    unit: 'people',
    help: '',
    target: { kind: 'work-capacity', nodeId: 'work' },
    input: { kind: 'number', initial: 1, min: 1, max: 5, step: 2 },
  },
];
const catalog = createStudioBehaviorHostCatalog({
  physics: { id: 'world', pixelsPerMetre: 100, gravityMps2: 9.81 },
  bodies,
  exploreControls,
});

function checks(source: string, scope: BehaviorStudioScope = 'frame') {
  const compiled = compileStudioBehavior(source, 4, scope);
  if (!compiled.ok) throw new Error(compiled.error.message);
  const hostChecks = compileStudioBehaviorHostChecks(compiled.program);
  return {
    needsPhysics: hostChecks.needsPhysics,
    validate(
      bindings: BehaviorBindings,
      catalog: ReturnType<typeof createStudioBehaviorHostCatalog>,
    ) {
      const resolved = validateBehaviorBindings(compiled.program, bindings);
      if (!resolved.ok) throw new Error(resolved.error.message);
      return hostChecks.validate(resolved.bindings, catalog);
    },
  };
}

it('reuses a compiled physics check across bindings and reads saved defaults', () => {
  const program = checks(`parameter target as text = "${ball}"
on frameEntered
  apply impulse 1 0 to body target
end`);
  expect(program.needsPhysics).toBe(true);
  expect(program.validate({}, catalog)).toBeUndefined();
  expect(program.validate({ target: floor }, catalog)).toMatchObject({
    parameter: 'target',
    diagnostic: {
      code: 'binding',
      line: 3,
      column: 29,
      message: 'An impulse or force command requires a dynamic body.',
    },
  });
  expect(program.validate({ target: missing }, catalog)).toMatchObject({
    diagnostic: { message: expect.stringContaining(missing) },
  });
});

it('validates static target UUIDs before catalog lookup and identifies the original operand', () => {
  const noHosts = createStudioBehaviorHostCatalog({});
  const membership = checks('on frameEntered\n  remove body "typo"\nend');
  expect(membership.validate({}, noHosts)).toEqual({
    diagnostic: {
      code: 'binding',
      line: 2,
      column: 15,
      message: 'Choose a saved physics body UUID.',
    },
  });
  const explore = checks(
    'parameter target as text\non frameEntered\n  set control target to false\nend',
  );
  expect(explore.needsPhysics).toBe(false);
  expect(explore.validate({ target: 'typo' }, noHosts)).toEqual({
    parameter: 'target',
    diagnostic: {
      code: 'binding',
      line: 3,
      column: 15,
      message: 'Choose a saved Explore control UUID.',
    },
  });
  expect(explore.validate({ target: missing }, catalog)?.diagnostic.message).toContain(missing);
});

it('validates captured definitions without requiring runtime body membership', () => {
  const add = checks(`on frameEntered\n  add body "${ball}"\nend`);
  expect(add.validate({}, catalog)).toBeUndefined();
  const remove = checks(`on frameEntered\n  remove body "${missing}"\nend`);
  expect(remove.validate({}, catalog)?.diagnostic.message).toContain('missing physics body');
  const dynamic = checks('on spriteContactBegin\n  add body event.otherBodyId\nend', 'sprite');
  expect(dynamic.validate({}, catalog)).toBeUndefined();
  expect(dynamic.validate({}, createStudioBehaviorHostCatalog({}))).toMatchObject({
    diagnostic: { line: 2, column: 3, message: expect.stringContaining('physics world') },
  });
});

it('checks known physics vectors independently of dynamic targets and keeps operand locations', () => {
  const impulse = checks(
    `parameter strength as number
on spriteContactBegin
  apply impulse strength 0 to body event.otherBodyId
end`,
    'sprite',
  );
  expect(impulse.validate({ strength: 10_000 }, catalog)).toBeUndefined();
  expect(impulse.validate({ strength: 10_001 }, catalog)).toMatchObject({
    parameter: 'strength',
    diagnostic: { line: 3, column: 17, message: expect.stringContaining('Physics x component') },
  });
  const force = checks(`on frameEntered\n  apply force 0 -100001 to body "${ball}"\nend`);
  expect(force.validate({}, catalog)?.diagnostic).toMatchObject({
    line: 2,
    column: 17,
    message: expect.stringContaining('Physics y component'),
  });
  const rotation = checks(
    `on frameEntered\n  set velocity 0 0 angular 101 of body "${platform}"\nend`,
  );
  expect(rotation.validate({}, catalog)?.diagnostic).toMatchObject({
    line: 2,
    column: 28,
    message: expect.stringContaining('Angular velocity'),
  });
});

it('uses the captured body ranges for fractional vectors and decimal overrides', () => {
  const program = checks(`parameter speed as decimal = 99.75
on frameEntered
  apply impulse 9999.75 -9999.75 to body "${ball}"
  set velocity speed 0 angular -0.25 of body "${platform}"
end`);
  expect(program.validate({}, catalog)).toBeUndefined();
  expect(program.validate({ speed: 100.25 }, catalog)).toMatchObject({
    parameter: 'speed',
    diagnostic: { line: 4, column: 16, message: expect.stringContaining('-100 to 100') },
  });
});

it('uses the saved Explore ranges, choices and Boolean domain for known values', () => {
  const program = checks(`parameter people as number = 2
on frameEntered
  set control "${workControl}" to people + 1
end`);
  expect(program.validate({}, catalog)).toBeUndefined();
  expect(program.validate({ people: 1 }, catalog)?.diagnostic.message).toContain('increments of 2');
  expect(program.validate({ people: 6 }, catalog)?.diagnostic.message).toContain('1 to 5');
  const route = checks(`on frameEntered\n  set control "${routeControl}" to 1\nend`);
  expect(route.validate({}, catalog)?.diagnostic.message).toBe('Choose on or off.');
  const choice = createStudioBehaviorHostCatalog({
    exploreControls: [
      {
        ...exploreControls[1],
        input: { kind: 'choice', initial: 3, options: [{ label: 'Three', value: 3 }] },
      },
    ],
  });
  expect(program.validate({ people: 3 }, choice)?.diagnostic.message).toBe(
    'Choose a saved option.',
  );
});

it('uses decimal defaults and overrides with the captured numeric choice rules', () => {
  const rateControl = 'ce0c8471-20d1-42b8-853b-11ce65ec4ca9';
  const choices = createStudioBehaviorHostCatalog({
    exploreControls: [
      ...exploreControls,
      {
        id: rateControl,
        label: 'Offered load',
        unit: 'items/hour',
        help: '',
        target: { kind: 'source-rate', nodeId: 'arrivals' },
        input: {
          kind: 'choice',
          initial: 0.25,
          options: [
            { label: 'Normal', value: 0.25 },
            { label: 'High', value: 0.5 },
          ],
        },
      },
    ],
  });
  const program = checks(`parameter target as text = "${rateControl}"
parameter rate as decimal = 0.25
on frameEntered
  set control target to rate
end`);
  expect(program.validate({}, choices)).toBeUndefined();
  expect(program.validate({ rate: 0.5 }, choices)).toBeUndefined();
  expect(program.validate({ rate: 0.3 }, choices)).toMatchObject({
    parameter: 'rate',
    diagnostic: { code: 'binding', line: 4, message: 'Choose a saved option.' },
  });
  expect(program.validate({ target: workControl, rate: 1.5 }, choices)).toMatchObject({
    diagnostic: { message: 'Enter a nonnegative safe integer for work capacity.' },
  });
});

it('preserves runtime fallback for dynamic values and reports overflow in an entirely static sum', () => {
  const dynamic = checks(`property control as text = "${workControl}"
on frameEntered
  set control control to event.frame + 1
end`);
  expect(dynamic.validate({}, catalog)).toBeUndefined();
  expect(dynamic.validate({}, createStudioBehaviorHostCatalog({}))).toMatchObject({
    diagnostic: { line: 3, column: 3, message: expect.stringContaining('Explore control') },
  });
  const overflow = checks(`parameter delta as number
on frameEntered
  set control "${workControl}" to 9007199254740991 + delta
end`);
  const issue = overflow.validate({ delta: 1 }, catalog);
  expect(issue).toMatchObject({ parameter: 'delta', diagnostic: { code: 'type', line: 3 } });
  expect(issue?.diagnostic.message).toBe('Addition exceeded the safe integer range.');
});
