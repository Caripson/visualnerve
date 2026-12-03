import { describe, expect, it } from 'vitest';
import {
  studioPhysicsGravityMps2,
  studioPhysicsPixelsPerMetre,
  type StudioDynamicBody,
  type StudioStaticBody,
} from '../src/studio/physics-definition';
import {
  StudioPhysicsRuntime,
  studioPhysicsRuntimeBodyLimit,
  studioPhysicsStepTicks,
  type StudioPhysicsContact,
} from '../src/studio/physics-runtime';
import { studioScoreTicksPerSecond } from '../src/studio/score-runtime';

const world = {
  id: 'physics',
  pixelsPerMetre: studioPhysicsPixelsPerMetre,
  gravityMps2: studioPhysicsGravityMps2,
};

function ball(overrides: Partial<StudioDynamicBody> = {}): StudioDynamicBody {
  return {
    id: 'ball',
    type: 'dynamic',
    collider: { id: 'z-circle', kind: 'circle', radiusM: 0.25 },
    pose: { xM: 0, yM: 2, rotationRad: 0 },
    velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
    restitution: 0,
    friction: 0.4,
    linearDamping: 0,
    angularDamping: 0,
    massKg: 1,
    ...overrides,
  };
}

const floor: StudioStaticBody = {
  id: 'floor',
  type: 'static',
  collider: { id: 'a-floor', kind: 'rectangle', widthM: 8, heightM: 0.3 },
  pose: { xM: 0, yM: -0.15, rotationRad: 0 },
  restitution: 0,
  friction: 0.6,
};

function body(runtime: StudioPhysicsRuntime, id: string) {
  return runtime.snapshot().bodies.find((entry) => entry.id === id)!;
}

describe('Studio fixed-step physics', () => {
  it('falls, bounces according to restitution and emits one begin for a resting contact', () => {
    function run(restitution: number) {
      const runtime = new StudioPhysicsRuntime(world, [ball({ restitution }), floor]);
      let peakAfterContact = 0;
      let lowestBeforeContact = 2;
      const contacts: StudioPhysicsContact[] = [];
      for (let i = 1; i <= 240; i++) {
        contacts.push(...runtime.step(i * studioPhysicsStepTicks));
        const { pose } = body(runtime, 'ball');
        if (contacts.length) peakAfterContact = Math.max(peakAfterContact, pose.yM);
        else lowestBeforeContact = Math.min(lowestBeforeContact, pose.yM);
      }
      return { contacts, lowestBeforeContact, peakAfterContact, state: body(runtime, 'ball') };
    }

    const rest = run(0);
    expect(rest.lowestBeforeContact).toBeLessThan(0.4);
    expect(rest.contacts).toEqual([
      {
        kind: 'begin',
        tick: expect.any(Number),
        bodyAId: 'floor',
        colliderAId: 'a-floor',
        bodyBId: 'ball',
        colliderBId: 'z-circle',
      },
    ]);
    expect(rest.contacts[0].tick % studioPhysicsStepTicks).toBe(0);
    expect(rest.state.pose.yM).toBeCloseTo(0.25, 1);
    expect(rest.state.velocity.yMps).toBeCloseTo(0, 6);
    expect(run(0.8).peakAfterContact).toBeGreaterThan(rest.peakAfterContact + 0.8);
  });

  it('computes mass from circle area and transfers momentum between unequal masses', () => {
    const light = ball({
      id: 'light',
      pose: { xM: -0.8, yM: 0, rotationRad: 0 },
      velocity: { xMps: 2, yMps: 0, angularRadps: 0 },
      restitution: 1,
    });
    const heavy = ball({
      id: 'heavy',
      collider: { id: 'heavy-circle', kind: 'circle', radiusM: 0.4 },
      pose: { xM: 0.8, yM: 0, rotationRad: 0 },
      velocity: { xMps: -2, yMps: 0, angularRadps: 0 },
      restitution: 1,
      massKg: 3,
    });
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, [heavy, light]);
    for (let i = 1; i <= 60; i++) runtime.step(i * studioPhysicsStepTicks);
    expect(body(runtime, 'light').velocity.xMps).toBeCloseTo(-4, 6);
    expect(body(runtime, 'heavy').velocity.xMps).toBeCloseTo(0, 6);
  });

  it('uses separate linear damping, angular damping and contact friction', () => {
    const moving = ball({
      pose: { xM: 0, yM: 0.25, rotationRad: 0.1 },
      velocity: { xMps: 4, yMps: 0, angularRadps: 2 },
      friction: 0,
    });
    const initial = new StudioPhysicsRuntime(world, [moving]).snapshot();
    expect(initial.bodies[0]).toEqual({
      id: moving.id,
      pose: moving.pose,
      velocity: moving.velocity,
    });
    function run(definition: StudioDynamicBody) {
      const runtime = new StudioPhysicsRuntime(world, [definition, floor]);
      for (let i = 1; i <= 30; i++) runtime.step(i * studioPhysicsStepTicks);
      return body(runtime, 'ball').velocity;
    }
    const free = run(moving);
    const linear = run({ ...moving, linearDamping: 2 });
    const angular = run({ ...moving, angularDamping: 3 });
    const friction = run({ ...moving, friction: 0.8 });
    expect(linear.xMps).toBeLessThan(free.xMps);
    expect(linear.angularRadps).toBeCloseTo(free.angularRadps, 7);
    expect(angular.angularRadps).toBeLessThan(free.angularRadps);
    expect(angular.xMps).toBeCloseTo(free.xMps, 7);
    expect(friction.xMps).toBeLessThan(free.xMps);
    expect(new StudioPhysicsRuntime(world, [moving]).snapshot()).toEqual(initial);
  });

  it('produces the same canonical states and contacts at equal ticks across render rates', () => {
    function renderAt(fps: number, reverse = false) {
      const definitions = [ball({ restitution: 0.5 }), floor];
      const runtime = new StudioPhysicsRuntime(
        world,
        reverse ? definitions.reverse() : definitions,
      );
      const contacts: StudioPhysicsContact[] = [];
      let tick = 0;
      for (let frame = 1; frame <= fps * 2; frame++) {
        const displayTick = (frame * studioScoreTicksPerSecond) / fps;
        while (tick + studioPhysicsStepTicks <= displayTick) {
          tick += studioPhysicsStepTicks;
          contacts.push(...runtime.step(tick));
        }
        runtime.snapshot();
      }
      return { snapshot: runtime.snapshot(), contacts };
    }
    const reference = renderAt(60);
    expect(reference.snapshot.tick).toBe(studioScoreTicksPerSecond * 2);
    expect(reference.contacts.length).toBeGreaterThan(0);
    for (const fps of [15, 30, 60, 120]) expect(renderAt(fps, true)).toEqual(reference);
  });

  it('orders simultaneous begins by stable collider pair and snapshots by body identity', () => {
    const balls = [
      { id: 'Y', colliderId: 'z', xM: 2 },
      { id: 'Z', colliderId: 'a', xM: -2 },
      { id: 'X', colliderId: 'b', xM: 0 },
    ].map(({ id, colliderId, xM }) =>
      ball({
        id,
        collider: { id: colliderId, kind: 'circle', radiusM: 0.25 },
        pose: { xM, yM: 0.2, rotationRad: 0 },
      }),
    );
    const runtime = new StudioPhysicsRuntime(world, [...balls, floor]);
    expect(runtime.snapshot().bodies.map(({ id }) => id)).toEqual(['X', 'Y', 'Z', 'floor']);
    expect(
      runtime
        .step(studioPhysicsStepTicks)
        .map(({ colliderAId, colliderBId }) => [colliderAId, colliderBId]),
    ).toEqual([
      ['a', 'a-floor'],
      ['a-floor', 'b'],
      ['a-floor', 'z'],
    ]);
    expect(runtime.step(studioPhysicsStepTicks * 2)).toEqual([]);
  });

  it('bounds admitted bodies and rejects nonconsecutive ticks without advancing state', () => {
    const runtime = new StudioPhysicsRuntime(world, [ball()]);
    const initial = runtime.snapshot();
    expect(() => runtime.step(studioPhysicsStepTicks * 2)).toThrow('exactly 50');
    expect(runtime.snapshot()).toEqual(initial);
    initial.bodies[0].pose.yM = 30;
    expect(body(runtime, 'ball').pose.yM).toBe(2);
    runtime.step(studioPhysicsStepTicks);
    expect(() => runtime.step(studioPhysicsStepTicks)).toThrow('exactly 50');
    expect(runtime.snapshot().tick).toBe(studioPhysicsStepTicks);
    expect(() => new StudioPhysicsRuntime(world, [ball(), ball()])).toThrow('unique IDs');
    expect(
      () =>
        new StudioPhysicsRuntime(
          world,
          Array.from({ length: studioPhysicsRuntimeBodyLimit + 1 }, () => ball()),
        ),
    ).toThrow('up to 64 bodies');
  });
});
