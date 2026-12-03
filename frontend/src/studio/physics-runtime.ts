import { Box, Circle, World, type Body, type Fixture } from 'planck';
import { studioPhysicsBodyLimit, studioPhysicsStepTicks } from './physics-definition';
import type {
  StudioPhysicsBody,
  StudioPhysicsPose,
  StudioPhysicsSettings,
  StudioPhysicsVelocity,
} from './physics-definition';

export { studioPhysicsStepTicks };
export const studioPhysicsAdapterVersion = 'planck@1.4.2';
export const studioPhysicsSolver = {
  stepSeconds: 1 / 60,
  velocityIterations: 8,
  positionIterations: 3,
} as const;
export const studioPhysicsRuntimeBodyLimit = studioPhysicsBodyLimit;

export interface StudioPhysicsBodyState {
  id: string;
  pose: StudioPhysicsPose;
  velocity: StudioPhysicsVelocity;
}

export interface StudioPhysicsSnapshot {
  tick: number;
  bodies: StudioPhysicsBodyState[];
}

interface ContactPair {
  bodyAId: string;
  colliderAId: string;
  bodyBId: string;
  colliderBId: string;
}

export interface StudioPhysicsContact extends ContactPair {
  tick: number;
  kind: 'begin';
}

interface FixtureIdentity {
  bodyId: string;
  colliderId: string;
}

function compareId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Fixed-step owner for a validated Studio physics world captured in a run. */
export class StudioPhysicsRuntime {
  private readonly world: World;
  private readonly bodies = new Map<string, Body>();
  private readonly fixtures = new WeakMap<Fixture, FixtureIdentity>();
  // A body has one collider. Each unordered pair can emit at most one row per step.
  private readonly began = new Map<string, ContactPair>();
  private tick = 0;

  constructor(settings: StudioPhysicsSettings, definitions: readonly StudioPhysicsBody[]) {
    if (definitions.length > studioPhysicsRuntimeBodyLimit)
      throw new RangeError(
        `A Studio physics run supports up to ${studioPhysicsRuntimeBodyLimit} bodies.`,
      );
    this.world = new World({
      gravity: { x: 0, y: -settings.gravityMps2 },
      allowSleep: false,
      continuousPhysics: true,
    });
    const colliderIds = new Set<string>();
    for (const definition of [...definitions].sort((a, b) => compareId(a.id, b.id))) {
      const { id, collider, pose } = definition;
      if (this.bodies.has(id) || colliderIds.has(collider.id))
        throw new Error('Physics bodies and colliders must have unique IDs.');

      const dynamic = definition.type === 'dynamic';
      const body = this.world.createBody({
        type: definition.type,
        position: { x: pose.xM, y: pose.yM },
        angle: pose.rotationRad,
        ...(dynamic && {
          bullet: true,
          linearVelocity: { x: definition.velocity.xMps, y: definition.velocity.yMps },
          angularVelocity: definition.velocity.angularRadps,
          linearDamping: definition.linearDamping,
          angularDamping: definition.angularDamping,
        }),
      });
      const fixture = body.createFixture(
        dynamic
          ? new Circle(definition.collider.radiusM)
          : new Box(definition.collider.widthM / 2, definition.collider.heightM / 2),
        {
          density: dynamic ? definition.massKg / (Math.PI * definition.collider.radiusM ** 2) : 0,
          friction: definition.friction,
          restitution: definition.restitution,
        },
      );
      this.bodies.set(id, body);
      colliderIds.add(collider.id);
      this.fixtures.set(fixture, { bodyId: id, colliderId: collider.id });
    }

    this.world.on('begin-contact', (contact) => {
      const from = this.fixtures.get(contact.getFixtureA());
      const to = this.fixtures.get(contact.getFixtureB());
      if (!from || !to) return;
      const [a, b] = compareId(from.colliderId, to.colliderId) < 0 ? [from, to] : [to, from];
      this.began.set(JSON.stringify([a.colliderId, b.colliderId]), {
        bodyAId: a.bodyId,
        colliderAId: a.colliderId,
        bodyBId: b.bodyId,
        colliderBId: b.colliderId,
      });
    });
  }

  snapshot(): StudioPhysicsSnapshot {
    return {
      tick: this.tick,
      bodies: Array.from(this.bodies, ([id, body]) => {
        const position = body.getPosition();
        const velocity = body.getLinearVelocity();
        return {
          id,
          pose: { xM: position.x, yM: position.y, rotationRad: body.getAngle() },
          velocity: { xMps: velocity.x, yMps: velocity.y, angularRadps: body.getAngularVelocity() },
        };
      }),
    };
  }

  step(tick: number): StudioPhysicsContact[] {
    if (!Number.isSafeInteger(tick) || tick !== this.tick + studioPhysicsStepTicks)
      throw new RangeError(`Advance physics by exactly ${studioPhysicsStepTicks} Studio ticks.`);
    this.began.clear();
    const { stepSeconds, velocityIterations, positionIterations } = studioPhysicsSolver;
    this.world.step(stepSeconds, velocityIterations, positionIterations);
    this.tick = tick;
    return [...this.began.values()]
      .sort(
        (a, b) =>
          compareId(a.colliderAId, b.colliderAId) || compareId(a.colliderBId, b.colliderBId),
      )
      .map((pair) => ({ ...pair, kind: 'begin', tick }));
  }
}
