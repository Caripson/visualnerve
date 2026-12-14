import { SeededRandom } from '../src/simulation/random';
import { studioPhysicsBodyLimit, type StudioPhysicsBody } from '../src/studio/physics-definition';

export const physicsLoadObstacleCount = 3;
export const physicsLoadMaxCircles = studioPhysicsBodyLimit - physicsLoadObstacleCount;
export const physicsLoadId = (number: number) =>
  `fb353600-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;

export function createPhysicsLoad(circles: number, seed: number): StudioPhysicsBody[] {
  const random = new SeededRandom(seed);
  const obstacle = (
    index: number,
    xM: number,
    yM: number,
    widthM: number,
    heightM: number,
  ): StudioPhysicsBody => ({
    id: physicsLoadId(1000 + index),
    type: 'static',
    pose: { xM, yM, rotationRad: 0 },
    collider: { id: physicsLoadId(2000 + index), kind: 'rectangle', widthM, heightM },
    restitution: 0.6,
    friction: 0.5,
  });
  return [
    obstacle(0, 0, -0.15, 10, 0.3),
    obstacle(1, -4.7, 3.5, 0.3, 7),
    obstacle(2, 4.7, 3.5, 0.3, 7),
    ...Array.from(
      { length: circles },
      (_, i): StudioPhysicsBody => ({
        id: physicsLoadId(1003 + i),
        type: 'dynamic',
        pose: { xM: (i % 8) * 0.78 - 2.73, yM: 1.15 + Math.floor(i / 8) * 0.77, rotationRad: 0 },
        velocity: { xMps: random.next() * 0.4 - 0.2, yMps: 0, angularRadps: 0 },
        collider: { id: physicsLoadId(2003 + i), kind: 'circle', radiusM: 0.25 },
        massKg: 1 + (i % 3),
        restitution: 0.6,
        friction: 0.4,
        linearDamping: 0.03,
        angularDamping: 0.03,
      }),
    ),
  ];
}
