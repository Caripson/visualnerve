import { StorageError } from '../model/errors';

export const studioPhysicsPixelsPerMetre = 100;
export const studioPhysicsGravityMps2 = 9.81;
export const studioPhysicsAdapterVersion = 'planck@1.4.2';
export const studioPhysicsStepTicks = 50;
export const studioPhysicsBodyLimit = 64;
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

/** Components are expressed in N·s, N or m/s as indicated by the command kind. */
export type StudioPhysicsCommand = {
  bodyId: string;
  x: number;
  y: number;
} & (
  | { kind: 'impulse' | 'force'; angularRadps?: never }
  | { kind: 'velocity'; angularRadps?: number }
);

function commandComponent(value: unknown, [min, max]: readonly [number, number], label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new StorageError(422, `${label} must be a finite number from ${min} to ${max}.`);
}

export function validateStudioPhysicsCommand(
  command: unknown,
  bodies: readonly StudioPhysicsBody[],
): asserts command is StudioPhysicsCommand {
  if (!command || typeof command !== 'object' || Array.isArray(command))
    throw new StorageError(422, 'Expected a physics command.');
  const { kind, bodyId, x, y, angularRadps } = command as Record<string, unknown>;
  if (kind !== 'impulse' && kind !== 'force' && kind !== 'velocity')
    throw new StorageError(422, 'Choose an impulse, force or velocity physics command.');
  const fields =
    kind === 'velocity'
      ? ['kind', 'bodyId', 'x', 'y', 'angularRadps']
      : ['kind', 'bodyId', 'x', 'y'];
  if (
    !['kind', 'bodyId', 'x', 'y'].every((key) => Object.hasOwn(command, key)) ||
    Reflect.ownKeys(command).some((key) => typeof key !== 'string' || !fields.includes(key))
  )
    throw new StorageError(422, 'Unexpected or missing physics command fields.');
  if (typeof bodyId !== 'string' || !bodyId) throw new StorageError(422, 'Choose a physics body.');
  const body = bodies.find((body) => body.id === bodyId);
  if (!body) throw new StorageError(422, 'This physics body does not exist in the captured run.');
  if (kind === 'velocity' && body.type !== 'kinematic')
    throw new StorageError(422, 'A velocity command requires a kinematic body.');
  if (kind !== 'velocity' && body.type !== 'dynamic')
    throw new StorageError(422, 'An impulse or force command requires a dynamic body.');
  const limits =
    kind === 'impulse'
      ? studioPhysicsLimits.impulseNs
      : kind === 'force'
        ? studioPhysicsLimits.forceN
        : studioPhysicsLimits.linearVelocityMps;
  commandComponent(x, limits, 'Physics x component');
  commandComponent(y, limits, 'Physics y component');
  if (Object.hasOwn(command, 'angularRadps'))
    commandComponent(angularRadps, studioPhysicsLimits.angularVelocityRadps, 'Angular velocity');
}
