import { describe, expect, it } from 'vitest';
import {
  studioPhysicsGravityMps2,
  studioPhysicsPixelsPerMetre,
  validateStudioPhysicsCommand,
  type StudioDynamicBody,
  type StudioKinematicBody,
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
  it('initializes the selected body set and retains inactive captured definitions', () => {
    const definitions = [floor, ball()];
    const base = new StudioPhysicsRuntime(world, definitions);
    const floorOnly = new StudioPhysicsRuntime(world, definitions, ['floor']);
    const empty = new StudioPhysicsRuntime(world, definitions, []);
    expect(base.snapshot().bodies.map(({ id }) => id)).toEqual(['ball', 'floor']);
    expect(floorOnly.snapshot().bodies.map(({ id }) => id)).toEqual(['floor']);
    expect(empty.snapshot()).toEqual({ tick: 0, bodies: [] });
    expect(() => empty.step(50, [{ kind: 'impulse', bodyId: 'ball', x: 1, y: 0 }])).toThrow(
      'This physics body is inactive.',
    );
    empty.step(50, [
      { kind: 'add', bodyId: 'ball' },
      { kind: 'add', bodyId: 'floor' },
    ]);
    base.step(50);
    expect(empty.snapshot()).toEqual(base.snapshot());
  });

  it('validates the initial selection and all definitions even when none starts active', () => {
    const definitions = [floor, ball()];
    expect(() => new StudioPhysicsRuntime(world, definitions, ['unknown'])).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(() => new StudioPhysicsRuntime(world, definitions, ['ball', 'ball'])).toThrow(
      expect.objectContaining({ status: 422 }),
    );
    expect(() => new StudioPhysicsRuntime(world, [floor, ball({ id: floor.id })], [])).toThrow(
      'Physics bodies and colliders must have unique IDs.',
    );
    expect(
      () =>
        new StudioPhysicsRuntime(
          world,
          [floor, ball({ collider: { id: floor.collider.id, kind: 'circle', radiusM: 0.25 } })],
          [],
        ),
    ).toThrow('Physics bodies and colliders must have unique IDs.');
  });

  it('falls, bounces according to restitution and emits one begin for a resting contact', () => {
    function run(restitution: number, impactThresholdNs?: number) {
      const runtime = new StudioPhysicsRuntime({ ...world, impactThresholdNs }, [
        ball({ restitution }),
        floor,
      ]);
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
    expect(rest.contacts).toMatchObject([
      {
        kind: 'begin',
        tick: 1800,
        id: '["a-floor","z-circle"]',
        bodyAId: 'floor',
        colliderAId: 'a-floor',
        bodyBId: 'ball',
        colliderBId: 'z-circle',
      },
      {
        kind: 'impact',
        tick: 1800,
        id: '["a-floor","z-circle"]',
        normalImpulseNs: expect.any(Number),
      },
    ]);
    expect(rest.contacts[1].normalImpulseNs).toBeCloseTo(5.886, 6);
    expect(rest.state.pose.yM).toBeCloseTo(0.25, 1);
    expect(rest.state.velocity.yMps).toBeCloseTo(0, 6);
    const bounce = run(0.8);
    expect(bounce.peakAfterContact).toBeGreaterThan(rest.peakAfterContact + 0.8);
    expect(bounce.contacts.slice(0, 3)).toMatchObject([
      { kind: 'begin', id: rest.contacts[0].id },
      { kind: 'impact', id: rest.contacts[0].id },
      { kind: 'end', id: rest.contacts[0].id },
    ]);
    expect(new Set(bounce.contacts.map(({ tick, id, kind }) => `${tick}:${id}:${kind}`)).size).toBe(
      bounce.contacts.length,
    );
    expect(run(0, 6).contacts.map(({ kind }) => kind)).toEqual(['begin']);
  });

  it('applies the same impulse by mass and clears a force after one fixed step', () => {
    const light = ball({ id: 'light', massKg: 1 });
    const heavy = ball({
      id: 'heavy',
      massKg: 4,
      collider: { id: 'rectangle', kind: 'rectangle', widthM: 0.3, heightM: 0.4 },
      pose: { xM: 0, yM: 4, rotationRad: 0 },
    });
    const settings = { ...world, gravityMps2: 0, engine: 'planck@1.4.2', stepTicks: 50 } as const;
    const run = new StudioPhysicsRuntime(settings, [light, heavy]);
    const replay = new StudioPhysicsRuntime(settings, [heavy, light]);
    const impulses = [light, heavy].map(({ id: bodyId }) => ({
      kind: 'impulse' as const,
      bodyId,
      x: 4,
      y: 0,
    }));
    for (const runtime of [run, replay]) {
      expect(runtime.step(50, impulses)).toEqual([]);
      expect(body(runtime, 'light').velocity.xMps).toBeCloseTo(4, 6);
      expect(body(runtime, 'heavy').velocity.xMps).toBeCloseTo(1, 6);
      expect(body(runtime, 'heavy').velocity.angularRadps).toBe(0);
      expect(runtime.step(100, [{ kind: 'force', bodyId: 'light', x: 60, y: 0 }])).toEqual([]);
      const paused = runtime.snapshot();
      expect(body(runtime, 'light').velocity.xMps).toBeCloseTo(5, 6);
      expect(runtime.snapshot()).toEqual(paused);
      runtime.step(150);
      expect(body(runtime, 'light').velocity.xMps).toBeCloseTo(5, 6);
      expect(body(runtime, 'heavy').velocity.xMps).toBeCloseTo(1, 6);
    }
    expect(run.snapshot()).toEqual(replay.snapshot());
  });

  it('drives a kinematic platform in command order, preserving omitted angular velocity', () => {
    const platform: StudioKinematicBody = {
      id: 'platform',
      type: 'kinematic',
      collider: { id: 'platform-rectangle', kind: 'rectangle', widthM: 0.4, heightM: 0.5 },
      pose: { xM: -1.2, yM: 2, rotationRad: 0 },
      velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
      restitution: 0,
      friction: 0,
    };
    const settings = { ...world, gravityMps2: 0 };
    const runtime = new StudioPhysicsRuntime(settings, [platform, ball()]);
    runtime.step(50, [
      { kind: 'velocity', bodyId: 'platform', x: -1, y: 0, angularRadps: 0.01 },
      { kind: 'velocity', bodyId: 'platform', x: 1, y: 0 },
    ]);
    const contacts: StudioPhysicsContact[] = [];
    for (let step = 2; step <= 60; step++) contacts.push(...runtime.step(step * 50));
    const driven = body(runtime, 'platform');
    expect(driven.pose.xM).toBeCloseTo(-0.2, 6);
    expect(driven.pose.rotationRad).toBeCloseTo(0.01, 6);
    expect(driven.velocity.angularRadps).toBe(0.01);
    expect(body(runtime, 'ball').pose.xM).toBeGreaterThan(0.2);
    expect(contacts).toContainEqual(
      expect.objectContaining({ kind: 'begin', bodyAId: 'platform', bodyBId: 'ball' }),
    );
  });

  it('reports sensor transitions without force and honors both collision bit masks', () => {
    const sensor: StudioStaticBody = {
      ...floor,
      id: 'sensor',
      collider: { id: 'a-sensor', kind: 'circle', radiusM: 0.35 },
      pose: { xM: 0, yM: 0, rotationRad: 0 },
      collision: { categoryBits: 4, maskBits: 2, sensor: true },
    };
    const detected = ball({
      id: 'detected',
      collider: { id: 'b-detector', kind: 'rectangle', widthM: 0.2, heightM: 0.2 },
      velocity: { xMps: 2, yMps: 0, angularRadps: 0 },
      pose: { xM: -1, yM: 0, rotationRad: 0 },
      collision: { categoryBits: 2, maskBits: 4 },
    });
    const excluded = ball({
      id: 'excluded',
      velocity: detected.velocity,
      pose: { xM: -1.4, yM: 0, rotationRad: 0 },
      collision: { categoryBits: 2, maskBits: 0 },
    });
    const incompatible = ball({
      id: 'incompatible',
      collider: { id: 'd-circle', kind: 'circle', radiusM: 0.2 },
      velocity: detected.velocity,
      pose: { xM: -1.6, yM: 0, rotationRad: 0 },
      collision: { categoryBits: 8, maskBits: 4 },
    });
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, [
      detected,
      excluded,
      incompatible,
      sensor,
    ]);
    const contacts: StudioPhysicsContact[] = [];
    for (let step = 1; step <= 60; step++) contacts.push(...runtime.step(step * 50));
    expect(contacts).toMatchObject([
      { kind: 'begin', bodyAId: 'sensor', bodyBId: 'detected' },
      { kind: 'end', bodyAId: 'sensor', bodyBId: 'detected' },
    ]);
    expect(contacts[0].id).toBe(contacts[1].id);
    expect(body(runtime, 'detected').velocity.xMps).toBe(2);
    expect(body(runtime, 'detected').pose.xM).toBeCloseTo(1, 6);
  });

  it('validates every command before mutating the solver', () => {
    const definitions = [ball(), floor];
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, definitions);
    const initial = runtime.snapshot();
    const valid = { kind: 'impulse', bodyId: 'ball', x: 4, y: 0 } as const;
    for (const invalid of [
      { ...valid, bodyId: 'missing' },
      { ...valid, bodyId: 'floor' },
      { ...valid, x: Infinity },
      { ...valid, x: 10_001 },
      { ...valid, angularRadps: 0 },
      { ...valid, kind: 'velocity' },
      { ...valid, next: 50 },
      { kind: 'force', bodyId: 'ball', x: 0 },
    ]) {
      expect(() => validateStudioPhysicsCommand(invalid, definitions)).toThrow(
        expect.objectContaining({ status: 422 }),
      );
    }
    expect(() => runtime.step(50, [valid, { ...valid, y: NaN }])).toThrow('finite number');
    expect(runtime.snapshot()).toEqual(initial);
    runtime.step(50);
    expect(body(runtime, 'ball').velocity.xMps).toBe(0);
  });

  it('ends a sensor contact on removal and re-adds the captured body with its original motion', () => {
    const sensor = { ...floor, collision: { categoryBits: 1, maskBits: 0xffff, sensor: true } };
    const moving = ball({
      pose: { xM: 0, yM: 0.2, rotationRad: 0 },
      velocity: { xMps: 1, yMps: 0, angularRadps: 0 },
    });
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, [sensor, moving]);
    const forceId = crypto.randomUUID();
    const contacts = runtime.step(50, [
      { kind: 'force-start', bodyId: 'ball', forceId, x: 60, y: 0 },
    ]);
    expect(contacts).toMatchObject([{ kind: 'begin', tick: 50 }]);
    expect(body(runtime, 'ball').velocity.xMps).toBeCloseTo(2, 6);

    expect(runtime.step(100, [{ kind: 'remove', bodyId: 'ball' }])).toEqual([
      { ...contacts[0], tick: 100, kind: 'end' },
    ]);
    expect(runtime.hasBody('ball')).toBe(false);
    expect(runtime.heldForces()).toEqual([]);
    expect(
      runtime.step(150, [{ kind: 'force-stop', bodyId: 'ball', forceId: crypto.randomUUID() }]),
    ).toEqual([]);
    expect(runtime.step(200, [{ kind: 'add', bodyId: 'ball' }])).toEqual([
      { ...contacts[0], tick: 200 },
    ]);
    expect(runtime.hasBody('ball')).toBe(true);
    expect(runtime.snapshot().bodies.map(({ id }) => id)).toEqual(['ball', 'floor']);
    expect(body(runtime, 'ball').velocity).toEqual(moving.velocity);
    expect(body(runtime, 'ball').pose.xM).toBeCloseTo(1 / 60, 6);
    expect(() =>
      runtime.step(250, [{ kind: 'force-start', bodyId: 'ball', forceId, x: 60, y: 0 }]),
    ).toThrow('already been released');
  });

  it('applies held forces each step and releases only the matching token', () => {
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, [ball()]);
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    const canceled = crypto.randomUUID();
    runtime.step(50, [
      { kind: 'force-start', bodyId: 'ball', forceId: canceled, x: 60, y: 0 },
      { kind: 'force-stop', bodyId: 'ball', forceId: canceled },
    ]);
    expect(runtime.heldForces()).toEqual([]);
    expect(body(runtime, 'ball').velocity.xMps).toBe(0);

    runtime.step(100, [{ kind: 'force-start', bodyId: 'ball', forceId: first, x: 60, y: 0 }]);
    expect(body(runtime, 'ball').velocity.xMps).toBeCloseTo(1, 6);
    runtime.step(150);
    expect(body(runtime, 'ball').velocity.xMps).toBeCloseTo(2, 6);
    runtime.step(200, [
      { kind: 'force-stop', bodyId: 'ball', forceId: first },
      { kind: 'force-start', bodyId: 'ball', forceId: second, x: 120, y: 0 },
      { kind: 'force-stop', bodyId: 'ball', forceId: first },
    ]);
    expect(runtime.heldForces()).toEqual([{ bodyId: 'ball', forceId: second, x: 120, y: 0 }]);
    expect(body(runtime, 'ball').velocity.xMps).toBeCloseTo(4, 6);
    runtime.step(250);
    expect(body(runtime, 'ball').velocity.xMps).toBeCloseTo(6, 6);
    runtime.releaseForces();
    expect(runtime.heldForces()).toEqual([]);
    expect(() =>
      runtime.step(300, [{ kind: 'force-start', bodyId: 'ball', forceId: second, x: 120, y: 0 }]),
    ).toThrow('already been released');
    runtime.step(300, [{ kind: 'force-stop', bodyId: 'ball', forceId: second }]);
    expect(body(runtime, 'ball').velocity.xMps).toBeCloseTo(6, 6);
  });

  it('rejects a delayed start when its release was ordered before it', () => {
    const other = ball({
      id: 'other',
      collider: { id: 'other-circle', kind: 'circle', radiusM: 0.25 },
      pose: { xM: 0, yM: 4, rotationRad: 0 },
    });
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, [ball(), other]);
    const forceId = crypto.randomUUID();
    const start = { kind: 'force-start', bodyId: 'ball', forceId, x: 60, y: 0 } as const;
    const stop = { kind: 'force-stop', bodyId: 'ball', forceId: forceId.toUpperCase() } as const;
    const conflict = expect.objectContaining({
      status: 409,
      message: expect.stringContaining('released'),
    });
    expect(() =>
      runtime.validateCommands([
        { tick: 50, command: stop },
        { tick: 50, command: start },
      ]),
    ).toThrow(conflict);
    expect(() => runtime.validateCommands([{ tick: 50, command: start }])).not.toThrow();
    runtime.step(50, [stop]);
    expect(() => runtime.step(100, [start])).toThrow(conflict);
    expect(body(runtime, 'ball').velocity.xMps).toBe(0);
    runtime.step(100, [{ ...start, bodyId: 'other' }]);
    expect(body(runtime, 'other').velocity.xMps).toBeCloseTo(1, 6);
  });

  it('preflights future membership and force tokens without mutating the current step', () => {
    const runtime = new StudioPhysicsRuntime({ ...world, gravityMps2: 0 }, [ball()]);
    const initial = runtime.snapshot();
    const remove = { kind: 'remove', bodyId: 'ball' } as const;
    const add = { kind: 'add', bodyId: 'ball' } as const;
    const push = {
      kind: 'force-start',
      bodyId: 'ball',
      forceId: crypto.randomUUID(),
      x: 60,
      y: 0,
    } as const;
    const stop = { kind: 'force-stop', bodyId: 'ball', forceId: push.forceId } as const;
    runtime.validateCommands([
      { tick: 50, command: remove },
      { tick: 50, command: { ...stop, forceId: crypto.randomUUID() } },
      { tick: 100, command: add },
      { tick: 100, command: push },
      { tick: 150, command: stop },
    ]);
    expect(runtime.hasBody('ball')).toBe(true);
    expect(runtime.snapshot()).toEqual(initial);
    expect(runtime.heldForces()).toEqual([]);

    for (const scheduled of [
      [{ tick: 50, command: add }],
      [
        { tick: 50, command: remove },
        { tick: 50, command: add },
      ],
      [
        { tick: 50, command: remove },
        { tick: 100, command: push },
      ],
      [
        { tick: 50, command: push },
        { tick: 100, command: { ...push, forceId: crypto.randomUUID() } },
      ],
    ])
      expect(() => runtime.validateCommands(scheduled)).toThrow(
        expect.objectContaining({ status: 409 }),
      );
    for (const scheduled of [
      [{ tick: 0, command: remove }],
      [{ tick: 49, command: remove }],
      [
        { tick: 100, command: remove },
        { tick: 50, command: add },
      ],
      [{ tick: 50, command: { ...push, forceId: 'bad-token' } }],
      [{ tick: 50, command: { ...stop, x: 60 } }],
      [{ tick: 50, command: { ...add, bodyId: 'unknown' } }],
    ])
      expect(() => runtime.validateCommands(scheduled)).toThrow(
        expect.objectContaining({ status: 422 }),
      );
    expect(() => runtime.step(50, [push, remove, add])).toThrow(
      expect.objectContaining({ status: 409 }),
    );
    expect(runtime.snapshot()).toEqual(initial);
    expect(runtime.heldForces()).toEqual([]);
    runtime.step(50);
    expect(body(runtime, 'ball').velocity.xMps).toBe(0);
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
