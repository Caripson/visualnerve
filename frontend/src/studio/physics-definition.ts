export const studioPhysicsPixelsPerMetre = 100;
export const studioPhysicsGravityMps2 = 9.81;
export const studioPhysicsStepTicks = 50;
export const studioPhysicsBodyLimit = 64;

export const studioPhysicsLimits = {
  pixelsPerMetre: [1, 1_000],
  gravityMps2: [0, 100],
  positionM: [-10_000, 10_000],
  rotationRad: [-10_000, 10_000],
  colliderM: [0.01, 100],
  massKg: [0.001, 10_000],
  linearVelocityMps: [-100, 100],
  angularVelocityRadps: [-100, 100],
  restitution: [0, 1],
  friction: [0, 10],
  damping: [0, 100],
} as const;

export interface StudioPhysicsSettings {
  id: string;
  pixelsPerMetre: number;
  /** Magnitude of downward acceleration in metres per second squared. */
  gravityMps2: number;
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

interface StudioPhysicsBodyDefinition {
  id: string;
  pose: StudioPhysicsPose;
  restitution: number;
  friction: number;
}

export interface StudioDynamicBody extends StudioPhysicsBodyDefinition {
  type: 'dynamic';
  collider: { id: string; kind: 'circle'; radiusM: number };
  massKg: number;
  velocity: StudioPhysicsVelocity;
  linearDamping: number;
  angularDamping: number;
}

export interface StudioStaticBody extends StudioPhysicsBodyDefinition {
  type: 'static';
  collider: { id: string; kind: 'rectangle'; widthM: number; heightM: number };
}

export type StudioPhysicsBody = StudioDynamicBody | StudioStaticBody;
