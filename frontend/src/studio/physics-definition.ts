import { StorageError } from '../model/errors';

export const studioPhysicsPixelsPerMetre = 100;
export const studioPhysicsGravityMps2 = 9.81;
export const studioPhysicsAdapterVersion = 'planck@1.4.2';
export const studioPhysicsStepTicks = 50;
export const studioPhysicsBodyLimit = 64;
export const studioPhysicsScenarioLimit = 64;
export const studioPhysicsScenarioNameLimit = 120;
export const studioPhysicsDefaultImpactThresholdNs = 0.1;
export const studioPhysicsDefaultCollision = {
  categoryBits: 1,
  maskBits: 0xffff,
  sensor: false,
} as const;

export const studioPhysicsLimits = {
  pixelsPerMetre: [1, 1_000],
  gravityMps2: [0, 100],
  positionM: [-10_000, 10_000],
  rotationRad: [-10_000, 10_000],
  colliderM: [0.01, 100],
  massKg: [0.001, 10_000],
  linearVelocityMps: [-100, 100],
  angularVelocityRadps: [-100, 100],
  collisionBits: [0, 0xffff],
  impactThresholdNs: [0, 1_000_000],
  forceN: [-100_000, 100_000],
  impulseNs: [-10_000, 10_000],
  restitution: [0, 1],
  friction: [0, 10],
  damping: [0, 100],
} as const;

export interface StudioPhysicsSettings {
  id: string;
  pixelsPerMetre: number;
  /** Magnitude of downward acceleration in metres per second squared. */
  gravityMps2: number;
  /** Omitted engine, step and impact threshold use the version 1 defaults. */
  engine?: typeof studioPhysicsAdapterVersion;
  stepTicks?: typeof studioPhysicsStepTicks;
  impactThresholdNs?: number;
}

/** Body centre in metres, with positive Y upwards and radians counterclockwise. */
export interface StudioPhysicsPose {
  xM: number;
  yM: number;
  rotationRad: number;
}

export interface StudioPhysicsVelocity {
  xMps: number;
  yMps: number;
  angularRadps: number;
}

export type StudioPhysicsCollider =
  | { id: string; kind: 'circle'; radiusM: number }
  | { id: string; kind: 'rectangle'; widthM: number; heightM: number };

export interface StudioPhysicsCollision {
  categoryBits: number;
  maskBits: number;
  sensor?: boolean;
}

interface StudioPhysicsBodyDefinition {
  id: string;
  pose: StudioPhysicsPose;
  collider: StudioPhysicsCollider;
  collision?: StudioPhysicsCollision;
  restitution: number;
  friction: number;
}

export interface StudioDynamicBody extends StudioPhysicsBodyDefinition {
  type: 'dynamic';
  massKg: number;
  velocity: StudioPhysicsVelocity;
  linearDamping: number;
  angularDamping: number;
}

export interface StudioStaticBody extends StudioPhysicsBodyDefinition {
  type: 'static';
}

export interface StudioKinematicBody extends StudioPhysicsBodyDefinition {
  type: 'kinematic';
  velocity: StudioPhysicsVelocity;
}

export type StudioPhysicsBody = StudioDynamicBody | StudioStaticBody | StudioKinematicBody;

export interface StudioPhysicsScenario {
  id: string;
  name: string;
  initialBodyIds: string[];
}

export function resolveStudioPhysicsScenario(
  scenarios: readonly StudioPhysicsScenario[] | undefined,
  id?: string,
): StudioPhysicsScenario | undefined {
  if (id === undefined) return;
  const scenario = scenarios?.find((item) => item.id === id);
  if (!scenario) throw new StorageError(422, 'Choose a saved Studio physics scenario.');
  return scenario;
}

/** Components are expressed in N·s, N or m/s as indicated by the command kind. */
export type StudioPhysicsCommand = { bodyId: string } & (
  | { kind: 'add' | 'remove' }
  | { kind: 'impulse' | 'force'; x: number; y: number; angularRadps?: never }
  | { kind: 'velocity'; x: number; y: number; angularRadps?: number }
  | { kind: 'force-start'; forceId: string; x: number; y: number }
  | { kind: 'force-stop'; forceId: string }
);

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

type StudioPhysicsVectorKind = 'impulse' | 'force' | 'velocity' | 'force-start';

export function validateStudioPhysicsComponent(
  kind: StudioPhysicsVectorKind,
  axis: 'x' | 'y' | 'angularRadps',
  value: unknown,
) {
  const [min, max] =
    axis === 'angularRadps'
      ? studioPhysicsLimits.angularVelocityRadps
      : kind === 'impulse'
        ? studioPhysicsLimits.impulseNs
        : kind === 'force' || kind === 'force-start'
          ? studioPhysicsLimits.forceN
          : studioPhysicsLimits.linearVelocityMps;
  const label = axis === 'angularRadps' ? 'Angular velocity' : `Physics ${axis} component`;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new StorageError(422, `${label} must be a finite number from ${min} to ${max}.`);
}

export function validateStudioPhysicsBodyType(
  kind: StudioPhysicsVectorKind | 'force-stop',
  body: StudioPhysicsBody,
) {
  if (kind === 'velocity' && body.type !== 'kinematic')
    throw new StorageError(422, 'A velocity command requires a kinematic body.');
  if (kind !== 'velocity' && body.type !== 'dynamic')
    throw new StorageError(422, 'An impulse or force command requires a dynamic body.');
}

export function validateStudioPhysicsCommand(
  command: unknown,
  bodies: readonly StudioPhysicsBody[],
): asserts command is StudioPhysicsCommand {
  if (!command || typeof command !== 'object' || Array.isArray(command))
    throw new StorageError(422, 'Expected a physics command.');
  const { kind, bodyId, x, y, angularRadps, forceId } = command as Record<string, unknown>;
  const membership = kind === 'add' || kind === 'remove';
  const heldForce = kind === 'force-start' || kind === 'force-stop';
  const vector =
    kind === 'impulse' || kind === 'force' || kind === 'velocity' || kind === 'force-start';
  if (!membership && !heldForce && !vector)
    throw new StorageError(422, 'Choose a supported physics command.');
  const required = ['kind', 'bodyId'];
  if (vector) required.push('x', 'y');
  if (heldForce) required.push('forceId');
  const fields = kind === 'velocity' ? [...required, 'angularRadps'] : required;
  if (
    !required.every((key) => Object.hasOwn(command, key)) ||
    Reflect.ownKeys(command).some((key) => typeof key !== 'string' || !fields.includes(key))
  )
    throw new StorageError(422, 'Unexpected or missing physics command fields.');
  if (typeof bodyId !== 'string' || !bodyId) throw new StorageError(422, 'Choose a physics body.');
  const body = bodies.find((body) => body.id === bodyId);
  if (!body) throw new StorageError(422, 'This physics body does not exist in the captured run.');
  if (membership) return;
  validateStudioPhysicsBodyType(kind, body);
  if (heldForce && (typeof forceId !== 'string' || !uuid.test(forceId)))
    throw new StorageError(422, 'A held force ID must be a UUID.');
  if (!vector) return;
  validateStudioPhysicsComponent(kind, 'x', x);
  validateStudioPhysicsComponent(kind, 'y', y);
  if (Object.hasOwn(command, 'angularRadps'))
    validateStudioPhysicsComponent(kind, 'angularRadps', angularRadps);
}
