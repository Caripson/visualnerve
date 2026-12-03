import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { placeStudioMember, withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioGraph,
  type StudioAssetV1,
} from '../src/studio/document';
import {
  drawStudioShape,
  enableStudioSpritePhysics,
  updateStudioPhysicsBody,
  updateStudioPhysicsGravity,
  updateStudioPhysicsMaterial,
  updateStudioPhysicsSettings,
  updateStudioSpriteWithBody,
} from '../src/studio/physics-authoring';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsStepTicks,
} from '../src/studio/physics-definition';

const bounds = { xPx: 20, yPx: 30, widthPx: 120, heightPx: 60 };

it('authors an image body with a stable editable collider and saves its filters and world', () => {
  const data =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQDJ0JAAF6AQArmWdNAAAAAElFTkSuQmCC';
  const bytes = Buffer.from(data, 'base64');
  const asset: StudioAssetV1 = {
    id: crypto.randomUUID(),
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data,
    widthPx: 1,
    heightPx: 1,
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const castId = crypto.randomUUID();
  const source = withStudioProject(blankGraph('Image physics'), {
    ...emptyStudioProject(),
    cast: [{ id: castId, name: 'Image', content: { kind: 'asset', assetId: asset.id } }],
    assets: [asset],
  });
  const placed = placeStudioMember(source, castId, bounds);
  const graph = enableStudioSpritePhysics(placed.graph, placed.spriteId);
  const initial = getStudioProject(graph)!;
  const [body] = initial.bodies!;
  expect(body).toMatchObject({
    type: 'static',
    collider: { kind: 'rectangle', widthM: 1.2, heightM: 0.6 },
  });
  expect(initial.physics).toMatchObject({
    engine: studioPhysicsAdapterVersion,
    stepTicks: studioPhysicsStepTicks,
  });
  expect(enableStudioSpritePhysics(graph, placed.spriteId)).toBe(graph);

  const dynamic = updateStudioPhysicsBody(graph, body.id, {
    type: 'dynamic',
    massKg: 4,
    angularDamping: 0.2,
    collision: { categoryBits: 4, maskBits: 2, sensor: true },
    velocity: { xMps: 2 },
    collider: { kind: 'rectangle', widthM: 0.4 },
  });
  const moved = updateStudioSpriteWithBody(dynamic, placed.spriteId, {
    transform: { ...bounds, xPx: 50, widthPx: 150, rotationRad: 0.1 },
  });
  const saved = updateStudioPhysicsSettings(moved, { gravityMps2: 12, impactThresholdNs: 0.4 });
  const reopened = JSON.parse(JSON.stringify(saved));
  validateStudioGraph(reopened);
  const project = getStudioProject(reopened)!;
  expect(project.physics).toMatchObject({
    id: initial.physics!.id,
    gravityMps2: 12,
    impactThresholdNs: 0.4,
  });
  expect(project.sprites[0]).toMatchObject({
    bodyId: body.id,
    transform: { widthPx: 150, rotationRad: 0.1 },
  });
  expect(project.bodies![0]).toMatchObject({
    id: body.id,
    type: 'dynamic',
    pose: { xM: 1.25, yM: -0.6, rotationRad: -0.1 },
    velocity: { xMps: 2, yMps: 0, angularRadps: 0 },
    massKg: 4,
    angularDamping: 0.2,
    collider: { id: body.collider.id, kind: 'rectangle', widthM: 0.4, heightM: 0.6 },
    collision: { categoryBits: 4, maskBits: 2, sensor: true },
  });
  expect(updateStudioPhysicsBody(saved, body.id, {})).toBe(saved);
  expect(updateStudioPhysicsGravity(saved, 12)).toBe(saved);
  expect(updateStudioPhysicsMaterial(saved, body.id, { massKg: 4 })).toBe(saved);
});

it('switches moving types using their shared state and drops values that cannot apply to the next type', () => {
  const drawn = drawStudioShape(blankGraph('Physics ball'), 'circle', {
    ...bounds,
    widthPx: 60,
    heightPx: 60,
  });
  const ball = enableStudioSpritePhysics(drawn.graph, drawn.spriteId);
  const [body] = getStudioProject(ball)!.bodies!;
  expect(body).toMatchObject({
    type: 'dynamic',
    massKg: 1,
    collider: { kind: 'circle', radiusM: 0.3 },
  });
  const moving = updateStudioPhysicsBody(ball, body.id, {
    massKg: 2,
    velocity: { xMps: 2.5, angularRadps: 1 },
  });
  const platform = updateStudioPhysicsBody(moving, body.id, {
    type: 'kinematic',
    collider: { kind: 'rectangle' },
  });
  const [kinematic] = getStudioProject(platform)!.bodies!;
  expect(kinematic).toMatchObject({
    id: body.id,
    type: 'kinematic',
    pose: body.pose,
    collider: { id: body.collider.id, kind: 'rectangle', widthM: 0.6, heightM: 0.6 },
    velocity: { xMps: 2.5, yMps: 0, angularRadps: 1 },
  });
  expect(kinematic).not.toHaveProperty('massKg');
  expect(kinematic).not.toHaveProperty('angularDamping');
  const fixed = updateStudioPhysicsBody(platform, body.id, { type: 'static' });
  expect(getStudioProject(fixed)!.bodies![0]).not.toHaveProperty('velocity');
  const again = updateStudioPhysicsBody(fixed, body.id, {
    type: 'dynamic',
    collider: { kind: 'circle' },
  });
  expect(getStudioProject(again)!.bodies![0]).toMatchObject({
    id: body.id,
    type: 'dynamic',
    velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
    massKg: 1,
    collider: { id: body.collider.id, kind: 'circle', radiusM: 0.3 },
  });
  expect(() => updateStudioPhysicsBody(again, body.id, { massKg: 0 })).toThrow();
  expect(() => updateStudioPhysicsBody(again, body.id, { collision: { maskBits: 2.5 } })).toThrow();
  expect(() => updateStudioPhysicsSettings(again, { impactThresholdNs: -1 })).toThrow();
});

it('keeps the existing fitted circle resize and does not change shared collider artwork directly', () => {
  const drawn = drawStudioShape(blankGraph('Resize ball'), 'circle', { ...bounds, widthPx: 60 });
  const graph = enableStudioSpritePhysics(drawn.graph, drawn.spriteId);
  const original = getStudioProject(graph)!;
  const resized = updateStudioSpriteWithBody(graph, drawn.spriteId, {
    transform: { ...original.sprites[0].transform, widthPx: 80 },
  });
  const fitted = getStudioProject(resized)!;
  expect(fitted.sprites[0].transform).toMatchObject({ widthPx: 80, heightPx: 80 });
  expect(fitted.bodies![0].collider).toMatchObject({ radiusM: 0.4 });
  const adjusted = updateStudioPhysicsBody(resized, fitted.bodies![0].id, {
    collider: { kind: 'circle', radiusM: 0.25 },
  });
  expect(getStudioProject(adjusted)!.sprites[0].transform).toEqual(fitted.sprites[0].transform);
});
