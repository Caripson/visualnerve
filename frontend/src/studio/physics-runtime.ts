import { Box, Circle, World, type Body, type Contact, type Fixture } from 'planck';
import { StorageError } from '../model/errors';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsBodyLimit,
  studioPhysicsDefaultCollision,
  studioPhysicsDefaultImpactThresholdNs,
  studioPhysicsLimits,
  studioPhysicsStepTicks,
  validateStudioPhysicsCommand,
} from './physics-definition';
import type {
  StudioPhysicsBody,
  StudioPhysicsCommand,
  StudioPhysicsPose,
  StudioPhysicsSettings,
  StudioPhysicsVelocity,
} from './physics-definition';

export { studioPhysicsAdapterVersion, studioPhysicsStepTicks };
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

export interface StudioPhysicsHeldForce {
  bodyId: string;
  forceId: string;
  x: number;
  y: number;
}

export interface StudioScheduledPhysicsCommand {
  tick: number;
  command: StudioPhysicsCommand;
}

interface ContactPair {
  id: string;
  bodyAId: string;
  colliderAId: string;
  bodyBId: string;
  colliderBId: string;
}

export interface StudioPhysicsContact extends ContactPair {
  tick: number;
  kind: 'begin' | 'impact' | 'end';
  normalImpulseNs?: number;
}

interface StepContact {
  pair: ContactPair;
  begin?: true;
  end?: true;
  normalImpulseNs?: number;
}

interface FixtureIdentity {
  bodyId: string;
  colliderId: string;
}

function compareId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function forceToken({ bodyId, forceId }: Pick<StudioPhysicsHeldForce, 'bodyId' | 'forceId'>) {
  return JSON.stringify([bodyId, forceId.toLowerCase()]);
}

function isApproaching(contact: Contact) {
  const manifold = contact.getWorldManifold(null);
  if (!manifold) return false;
  const { points, pointCount, normal } = manifold;
  const bodyA = contact.getFixtureA().getBody();
  const bodyB = contact.getFixtureB().getBody();
  for (let index = 0; index < pointCount; index++) {
    const point = points[index];
    const a = bodyA.getLinearVelocityFromWorldPoint(point);
    const b = bodyB.getLinearVelocityFromWorldPoint(point);
    // Sample before integration so a resting body's gravity support is not reported as an impact.
    if ((b.x - a.x) * normal.x + (b.y - a.y) * normal.y < -1e-6) return true;
  }
  return false;
}

/** Fixed-step owner for a validated Studio physics world captured in a run. */
export class StudioPhysicsRuntime {
  private readonly world: World;
  private readonly definitions: readonly StudioPhysicsBody[];
  private readonly impactThresholdNs: number;
  private readonly bodies = new Map<string, Body>();
  private forces = new Map<string, StudioPhysicsHeldForce>();
  private readonly retiredForceTokens = new Set<string>();
  private readonly fixtures = new WeakMap<Fixture, FixtureIdentity>();
  private readonly activePairs = new Set<string>();
  // CCD can call the same pair multiple times. Publish at most one row of each kind per step.
  private readonly stepContacts = new Map<string, StepContact>();
  private approaching = new WeakSet<Contact>();
  private tick = 0;

  constructor(
    settings: StudioPhysicsSettings,
    definitions: readonly StudioPhysicsBody[],
    initialBodyIds?: readonly string[],
  ) {
    if (definitions.length > studioPhysicsRuntimeBodyLimit)
      throw new RangeError(
        `A Studio physics run supports up to ${studioPhysicsRuntimeBodyLimit} bodies.`,
      );
    if ((settings.engine ?? studioPhysicsAdapterVersion) !== studioPhysicsAdapterVersion)
      throw new Error('Unsupported Studio physics engine.');
    if ((settings.stepTicks ?? studioPhysicsStepTicks) !== studioPhysicsStepTicks)
      throw new Error('Unsupported Studio physics step size.');
    this.impactThresholdNs = settings.impactThresholdNs ?? studioPhysicsDefaultImpactThresholdNs;
    const [minImpact, maxImpact] = studioPhysicsLimits.impactThresholdNs;
    if (
      !Number.isFinite(this.impactThresholdNs) ||
      this.impactThresholdNs < minImpact ||
      this.impactThresholdNs > maxImpact
    )
      throw new RangeError(`Impact threshold must be from ${minImpact} to ${maxImpact} N·s.`);
    this.definitions = structuredClone(definitions);
    this.world = new World({
      gravity: { x: 0, y: -settings.gravityMps2 },
      allowSleep: false,
      continuousPhysics: true,
    });
    this.world.setAutoClearForces(true);
    const bodyIds = new Set<string>();
    const colliderIds = new Set<string>();
    for (const { id, collider } of this.definitions) {
      if (bodyIds.has(id) || colliderIds.has(collider.id))
        throw new Error('Physics bodies and colliders must have unique IDs.');
      bodyIds.add(id);
      colliderIds.add(collider.id);
    }
    const initialBodies = new Set(initialBodyIds);
    if (
      initialBodyIds !== undefined &&
      (initialBodies.size !== initialBodyIds.length ||
        initialBodyIds.some((id) => !bodyIds.has(id)))
    )
      throw new StorageError(422, 'Choose unique initial bodies from the captured physics world.');
    for (const definition of [...this.definitions].sort((a, b) => compareId(a.id, b.id))) {
      if (initialBodyIds === undefined || initialBodies.has(definition.id))
        this.createBody(definition);
    }

    this.world.on('begin-contact', (contact) => {
      const entry = this.contactAtStep(contact);
      if (!entry || this.activePairs.has(entry.pair.id)) return;
      this.activePairs.add(entry.pair.id);
      entry.begin = true;
    });
    this.world.on('end-contact', (contact) => {
      const entry = this.contactAtStep(contact);
      if (entry && this.activePairs.delete(entry.pair.id)) entry.end = true;
    });
    this.world.on('pre-solve', (contact) => {
      if (isApproaching(contact)) this.approaching.add(contact);
      else this.approaching.delete(contact);
    });
    this.world.on('post-solve', (contact, impulse) => {
      if (!this.approaching.has(contact)) return;
      const normalImpulseNs = impulse.normalImpulses.reduce((sum, component) => sum + component, 0);
      if (
        !Number.isFinite(normalImpulseNs) ||
        normalImpulseNs <= 0 ||
        normalImpulseNs < this.impactThresholdNs
      )
        return;
      const entry = this.contactAtStep(contact);
      if (entry) {
        // A later CCD callback may resample the same impulse; retain the largest solve.
        entry.normalImpulseNs = Math.max(entry.normalImpulseNs ?? 0, normalImpulseNs);
      }
    });
  }

  private createBody(definition: StudioPhysicsBody) {
    const { id, collider, pose } = definition;
    const dynamic = definition.type === 'dynamic';
    const body = this.world.createBody({
      type: definition.type,
      position: { x: pose.xM, y: pose.yM },
      angle: pose.rotationRad,
      ...(definition.type !== 'static' && {
        linearVelocity: { x: definition.velocity.xMps, y: definition.velocity.yMps },
        angularVelocity: definition.velocity.angularRadps,
      }),
      ...(dynamic && {
        bullet: true,
        linearDamping: definition.linearDamping,
        angularDamping: definition.angularDamping,
      }),
    });
    const circle = collider.kind === 'circle';
    const area = circle ? Math.PI * collider.radiusM ** 2 : collider.widthM * collider.heightM;
    const collision = definition.collision ?? studioPhysicsDefaultCollision;
    const fixture = body.createFixture(
      circle ? new Circle(collider.radiusM) : new Box(collider.widthM / 2, collider.heightM / 2),
      {
        density: dynamic ? definition.massKg / area : 0,
        friction: definition.friction,
        restitution: definition.restitution,
        filterCategoryBits: collision.categoryBits,
        filterMaskBits: collision.maskBits,
        isSensor: collision.sensor ?? false,
      },
    );
    this.bodies.set(id, body);
    this.fixtures.set(fixture, { bodyId: id, colliderId: collider.id });
  }

  private contactAtStep(contact: Contact): StepContact | undefined {
    const from = this.fixtures.get(contact.getFixtureA());
    const to = this.fixtures.get(contact.getFixtureB());
    if (!from || !to) return;
    const [a, b] = compareId(from.colliderId, to.colliderId) < 0 ? [from, to] : [to, from];
    const id = JSON.stringify([a.colliderId, b.colliderId]);
    let entry = this.stepContacts.get(id);
    if (!entry) {
      entry = {
        pair: {
          id,
          bodyAId: a.bodyId,
          colliderAId: a.colliderId,
          bodyBId: b.bodyId,
          colliderBId: b.colliderId,
        },
      };
      this.stepContacts.set(id, entry);
    }
    return entry;
  }

  snapshot(): StudioPhysicsSnapshot {
    return {
      tick: this.tick,
      bodies: [...this.bodies]
        .sort(([a], [b]) => compareId(a, b))
        .map(([id, body]) => {
          const position = body.getPosition();
          const velocity = body.getLinearVelocity();
          return {
            id,
            pose: { xM: position.x, yM: position.y, rotationRad: body.getAngle() },
            velocity: {
              xMps: velocity.x,
              yMps: velocity.y,
              angularRadps: body.getAngularVelocity(),
            },
          };
        }),
    };
  }

  hasBody(bodyId: string): boolean {
    return this.bodies.has(bodyId);
  }

  heldForces(): readonly StudioPhysicsHeldForce[] {
    return [...this.forces.values()]
      .sort((a, b) => compareId(a.bodyId, b.bodyId))
      .map((force) => ({ ...force }));
  }

  releaseForces(): void {
    for (const force of this.forces.values()) this.retiredForceTokens.add(forceToken(force));
    this.forces.clear();
  }

  /** Check ordered future commands against projected body membership and held forces. */
  validateCommands(commands: readonly StudioScheduledPhysicsCommand[]): void {
    this.projectCommands(commands);
  }

  private projectCommands(commands: readonly StudioScheduledPhysicsCommand[]) {
    const active = new Set(this.bodies.keys());
    const forces = new Map(this.forces);
    const retired = new Set<string>();
    const transitioned = new Set<string>();
    let previousTick = this.tick;
    for (const { tick, command } of commands) {
      if (
        !Number.isSafeInteger(tick) ||
        tick <= this.tick ||
        tick < previousTick ||
        tick % studioPhysicsStepTicks !== 0
      )
        throw new StorageError(422, 'Schedule physics commands in order on future fixed steps.');
      if (tick !== previousTick) transitioned.clear();
      previousTick = tick;
      validateStudioPhysicsCommand(command, this.definitions);
      const { bodyId, kind } = command;
      if (kind === 'add' || kind === 'remove') {
        if (transitioned.has(bodyId))
          throw new StorageError(409, 'A physics body can be added or removed only once per step.');
        if (kind === 'add') {
          if (active.has(bodyId))
            throw new StorageError(409, 'This physics body is already active.');
          active.add(bodyId);
        } else {
          if (!active.delete(bodyId)) throw new StorageError(409, 'This physics body is inactive.');
          const force = forces.get(bodyId);
          if (force) retired.add(forceToken(force));
          forces.delete(bodyId);
        }
        transitioned.add(bodyId);
      } else if (kind === 'force-stop') {
        const token = forceToken(command);
        // A release can reach the worker before the start for the same gesture.
        retired.add(token);
        const force = forces.get(bodyId);
        if (force && forceToken(force) === token) forces.delete(bodyId);
      } else {
        if (!active.has(bodyId)) throw new StorageError(409, 'This physics body is inactive.');
        if (kind === 'force-start') {
          const token = forceToken(command);
          if (retired.has(token) || this.retiredForceTokens.has(token))
            throw new StorageError(409, 'This held force has already been released.');
          if (forces.has(bodyId))
            throw new StorageError(409, 'This physics body already has a held force.');
          const { forceId, x, y } = command;
          forces.set(bodyId, { bodyId, forceId, x, y });
        }
      }
    }
    return { forces, retired };
  }

  step(tick: number, commands: readonly StudioPhysicsCommand[] = []): StudioPhysicsContact[] {
    if (!Number.isSafeInteger(tick) || tick !== this.tick + studioPhysicsStepTicks)
      throw new RangeError(`Advance physics by exactly ${studioPhysicsStepTicks} Studio ticks.`);
    if (commands.length) {
      const { forces, retired } = this.projectCommands(
        commands.map((command) => ({ tick, command })),
      );
      this.forces = forces;
      for (const token of retired) this.retiredForceTokens.add(token);
    }
    this.stepContacts.clear();
    this.approaching = new WeakSet();
    for (const command of commands) {
      const { kind, bodyId } = command;
      if (kind === 'add') {
        this.createBody(this.definitions.find(({ id }) => id === bodyId)!);
      } else if (kind === 'remove') {
        // Planck emits end-contact during destruction and the same buffer orders those events.
        this.world.destroyBody(this.bodies.get(bodyId)!);
        this.bodies.delete(bodyId);
      } else if (kind === 'impulse' || kind === 'force' || kind === 'velocity') {
        const body = this.bodies.get(bodyId)!;
        const vector = { x: command.x, y: command.y };
        if (kind === 'impulse') body.applyLinearImpulse(vector, body.getWorldCenter(), true);
        else if (kind === 'force') body.applyForceToCenter(vector, true);
        else {
          body.setLinearVelocity(vector);
          if (command.angularRadps !== undefined) body.setAngularVelocity(command.angularRadps);
        }
      }
    }
    for (const { bodyId, x, y } of this.forces.values())
      this.bodies.get(bodyId)!.applyForceToCenter({ x, y }, true);
    const { stepSeconds, velocityIterations, positionIterations } = studioPhysicsSolver;
    this.world.step(stepSeconds, velocityIterations, positionIterations);
    this.tick = tick;
    const contacts: StudioPhysicsContact[] = [];
    for (const { pair, begin, end, normalImpulseNs } of [...this.stepContacts.values()].sort(
      ({ pair: a }, { pair: b }) =>
        compareId(a.colliderAId, b.colliderAId) || compareId(a.colliderBId, b.colliderBId),
    )) {
      if (begin) contacts.push({ ...pair, kind: 'begin', tick });
      if (normalImpulseNs !== undefined)
        contacts.push({ ...pair, kind: 'impact', tick, normalImpulseNs });
      if (end) contacts.push({ ...pair, kind: 'end', tick });
    }
    return contacts;
  }
}
