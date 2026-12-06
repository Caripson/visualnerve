import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { getBehaviorLibrary } from '../src/behaviors/document';
import { BEHAVIOR_STUDIO_VERSION } from '../src/behaviors/language-contract';
import { blankGraph, type Graph } from '../src/model/types';
import {
  addStudioChannel,
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  withStudioProject,
  type StudioStageScoreTarget,
} from '../src/studio/authoring';
import {
  removeStudioBehaviorBinding,
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
} from '../src/studio/behavior-authoring';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioGraph,
  type StudioAssetV1,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import {
  drawStudioShape,
  enableStudioSpritePhysics,
  removeStudioPhysicsBody,
  updateStudioPhysicsBody,
  updateStudioPhysicsGravity,
  updateStudioPhysicsMaterial,
  updateStudioPhysicsSettings,
  updateStudioSpriteWithBody,
  type StudioShape,
} from '../src/studio/physics-authoring';
import {
  studioPhysicsAdapterVersion,
  studioPhysicsStepTicks,
} from '../src/studio/physics-definition';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';

const bounds = { xPx: 20, yPx: 30, widthPx: 120, heightPx: 60 };

it('preserves sprite physics for a color edit and removes color during a combined geometry edit', () => {
  const drawn = drawStudioShape(blankGraph('Colored rectangle'), 'rectangle', bounds);
  const withBody = enableStudioSpritePhysics(drawn.graph, drawn.spriteId);
  const original = getStudioProject(withBody)!;
  const colored = updateStudioSpriteWithBody(withBody, drawn.spriteId, { color: '#005a9e' });
  expect(getStudioProject(colored)).toEqual({
    ...original,
    sprites: [{ ...original.sprites[0], color: '#005a9e' }],
  });

  const transform = { ...original.sprites[0].transform, widthPx: bounds.widthPx + 10 };
  const resized = updateStudioSpriteWithBody(colored, drawn.spriteId, { color: null, transform });
  expect(getStudioProject(resized)).toEqual(
    getStudioProject(updateStudioSpriteWithBody(withBody, drawn.spriteId, { transform })),
  );
});

it('draws into a selected Score gap and places lower channels behind active higher channels', () => {
  function draw(graph: Graph, shape: StudioShape, target: StudioStageScoreTarget) {
    const placed = drawStudioShape(graph, shape, bounds);
    return { ...placed, ...placeStudioSpriteAtPlayhead(placed.graph, placed.spriteId, target) };
  }
  const initial = draw(blankGraph('Drawing layers'), 'rectangle', { frame: 0 });
  const project = getStudioProject(initial.graph)!;
  const [scene] = project.scenes;
  const layers = addStudioChannel(addStudioChannel(initial.graph, scene.id), scene.id);
  const [, middle, foreground] = getStudioProject(layers)!.channels;
  const top = draw(layers, 'circle', {
    sceneId: scene.id,
    channelId: foreground.id,
    frame: 0,
  });
  const later = draw(top.graph, 'rectangle', {
    sceneId: scene.id,
    channelId: middle.id,
    frame: 20,
  });
  const drawn = draw(later.graph, 'rectangle', { sceneId: scene.id, frame: 5 });
  const saved = getStudioProject(drawn.graph)!;
  expect(saved.channels.map(({ id }) => id)).toEqual([
    project.channels[0].id,
    middle.id,
    foreground.id,
  ]);
  expect(saved.spans.find(({ id }) => id === drawn.spanId)).toMatchObject({
    spriteId: drawn.spriteId,
    channelId: middle.id,
    firstFrame: 5,
    endFrame: 20,
  });
  expect(saved.sprites.map(({ id }) => id)).toEqual([
    initial.spriteId,
    later.spriteId,
    drawn.spriteId,
    top.spriteId,
  ]);
  const preferred = draw(later.graph, 'rectangle', {
    sceneId: scene.id,
    channelId: middle.id,
    frame: 17,
    stillDurationFrames: 8,
  });
  expect(getStudioProject(preferred.graph)!.spans.at(-1)).toMatchObject({
    channelId: middle.id,
    firstFrame: 17,
    endFrame: 20,
  });
  const nearEnd = draw(later.graph, 'rectangle', {
    sceneId: scene.id,
    frame: scene.frameCount - 1,
    stillDurationFrames: 8,
  });
  expect(getStudioProject(nearEnd.graph)!.spans.at(-1)).toMatchObject({
    firstFrame: scene.frameCount - 1,
    endFrame: scene.frameCount,
  });
});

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

it('moves all projections by their own offsets and detaches them from a removed saved body', () => {
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const ball = project.sprites.find(({ name }) => name === 'Ball')!;
  const body = project.bodies!.find(({ id }) => id === ball.bodyId)!;
  const offset = {
    ...ball,
    id: crypto.randomUUID(),
    name: 'Offset',
    locked: true,
    transform: { ...ball.transform, xPx: ball.transform.xPx + 100, rotationRad: 0.25 },
  };
  const shared = withStudioProject(graph, { ...project, sprites: [...project.sprites, offset] });
  const changes = { pose: { xM: body.pose.xM + 1, rotationRad: Math.PI / 2 } };
  const moved = updateStudioPhysicsBody(shared, body.id, changes);
  const movedProject = getStudioProject(moved)!;
  const first = movedProject.sprites.find(({ id }) => id === ball.id)!;
  const second = movedProject.sprites.find(({ id }) => id === offset.id)!;
  expect(first.transform).toEqual({
    ...ball.transform,
    xPx: ball.transform.xPx + project.physics!.pixelsPerMetre,
    rotationRad: -Math.PI / 2,
  });
  expect(second).toMatchObject({
    name: 'Offset',
    locked: true,
    transform: { rotationRad: 0.25 - Math.PI / 2 },
  });
  expect(second.transform.xPx).toBeCloseTo(first.transform.xPx);
  expect(second.transform.yPx).toBeCloseTo(first.transform.yPx - 100);
  expect(movedProject.bodies!.find(({ id }) => id === body.id)).toEqual({
    ...body,
    pose: { ...body.pose, ...changes.pose },
  });
  expect(updateStudioPhysicsBody(moved, body.id, changes)).toBe(moved);

  const removed = removeStudioPhysicsBody(moved, body.id);
  const removedProject = getStudioProject(removed)!;
  for (const sprite of [first, second]) {
    const saved = removedProject.sprites.find(({ id }) => id === sprite.id)!;
    expect(saved).not.toHaveProperty('bodyId');
    expect(saved.transform).toEqual(sprite.transform);
  }
  expect(removedProject.bodies).toEqual(project.bodies!.filter(({ id }) => id !== body.id));
  expect(removedProject.physics).toEqual(project.physics);
  expect(removedProject.cast).toEqual(project.cast);
  expect(removedProject.spans).toEqual(project.spans);
  expect(getBehaviorLibrary(removed)).toEqual(getBehaviorLibrary(graph));
  expect(removeStudioPhysicsBody(removed, body.id)).toBe(removed);
  expect(first.bodyId).toBe(body.id);
});

it('protects body targets through parameters, locals, properties and a linked sprite context', () => {
  const graph = createStudioPhysicsExample('impulse');
  const project = getStudioProject(graph)!;
  const binding = project.behaviorInstances![0];
  const sprite = project.sprites.find(({ id }) => id === binding.spriteId)!;
  const bodyId = sprite.bodyId!;
  expect(() => removeStudioPhysicsBody(graph, bodyId)).toThrow(
    expect.objectContaining({
      code: 'STUDIO_BODY_IN_USE',
      message: expect.stringContaining('Same impulse'),
    }),
  );
  const detached = removeStudioBehaviorBinding(graph, { spriteId: sprite.id }, binding.id);
  const target = { sceneId: project.scenes[0].id, frame: 0 };
  const definition = {
    id: crypto.randomUUID(),
    name: 'Kick a saved body',
    version: BEHAVIOR_STUDIO_VERSION,
    source: `parameter favorite as text = "${bodyId}"
parameter caption as text = "${bodyId}"
property remembered as text = "none"
on frameEntered
  local choice as text = favorite
  set remembered to choice
  signal score caption
  apply impulse 1 0 to body remembered
end`,
  };
  const withDefinition = saveStudioBehaviorDefinition(detached, 'frame', definition);
  const frameBinding = {
    id: crypto.randomUUID(),
    definitionId: definition.id,
    enabled: true,
    parameters: { caption: bodyId },
  };
  const attached = setStudioBehaviorBinding(withDefinition, target, frameBinding);
  expect(() => removeStudioPhysicsBody(attached, bodyId)).toThrow(
    expect.objectContaining({
      code: 'STUDIO_BODY_IN_USE',
      message: expect.stringContaining(definition.name),
    }),
  );
  const copied = remapStudioGraph(attached, new Map(), { clone: true });
  const copiedProject = getStudioProject(copied)!;
  const copiedBody = copiedProject.sprites.find(({ name }) => name === sprite.name)?.bodyId;
  expect(copiedBody).toBeDefined();
  expect(copiedBody).not.toBe(bodyId);
  expect(copiedProject.frameBehaviors![0].parameters).toEqual({
    caption: bodyId,
    favorite: copiedBody,
  });
  expect(getBehaviorLibrary(copied)).toEqual(getBehaviorLibrary(attached));
  const retargeted = setStudioBehaviorBinding(attached, target, {
    ...frameBinding,
    parameters: { favorite: project.bodies!.find(({ id }) => id !== bodyId)!.id },
  });
  const removed = removeStudioPhysicsBody(retargeted, bodyId);
  expect(getStudioProject(removed)!.bodies).toHaveLength(1);
  expect(getStudioProject(removed)!.frameBehaviors).toEqual(
    getStudioProject(retargeted)!.frameBehaviors,
  );
});

it.each([
  ['otherBodyId', true],
  ['otherColliderId', false],
] as const)('protects a saved contact predicate on %s', (field, enabled) => {
  const graph = createStudioPhysicsExample('bounce');
  const project = getStudioProject(graph)!;
  const floor = project.bodies!.find(({ type }) => type === 'static')!;
  const ball = project.bodies!.find(({ type }) => type === 'dynamic')!;
  const binding = project.behaviorInstances![0];
  const definition = getBehaviorLibrary(graph).definitions[0];
  const target = { spriteId: binding.spriteId };
  const contactId = field === 'otherBodyId' ? floor.id : floor.collider.id;
  const otherId = field === 'otherBodyId' ? ball.id : ball.collider.id;
  const condition =
    field === 'otherBodyId' ? `event.${field} == "${contactId}"` : 'counterpart == filter';
  const alias =
    field === 'otherBodyId'
      ? ''
      : `  local counterpart as text = event.${field}
  if event.tick > 3000 then
    set counterpart to "late contact"
  end if
`;
  const source = `parameter filter as text = "${contactId}"
on spriteContactBegin
${alias}  if ${condition} then
    signal score "${floor.id}"
  end if
end`;
  const saved = saveStudioBehaviorDefinition(graph, 'sprite', { ...definition, source });
  const attached = setStudioBehaviorBinding(saved, target, { ...binding, enabled });

  expect(() => removeStudioPhysicsBody(attached, floor.id)).toThrow(
    expect.objectContaining({
      status: 422,
      code: 'STUDIO_BODY_IN_USE',
      message: expect.stringContaining(definition.name),
      issues: [
        expect.objectContaining({
          path: `diagram.settings.studio.bodies.${project.bodies!.indexOf(floor)}`,
        }),
      ],
    }),
  );

  const retargeted =
    field === 'otherBodyId'
      ? saveStudioBehaviorDefinition(attached, 'sprite', {
          ...definition,
          source: source.replace(condition, `event.${field} == "${otherId}"`),
          draftSource: source,
        })
      : setStudioBehaviorBinding(attached, target, {
          ...binding,
          enabled,
          parameters: { filter: otherId },
        });
  const removed = removeStudioPhysicsBody(retargeted, floor.id);

  expect(getStudioProject(removed)?.bodies).toEqual([ball]);
  expect(getStudioProject(removed)?.behaviorInstances).toEqual(
    getStudioProject(retargeted)?.behaviorInstances,
  );
  expect(getBehaviorLibrary(removed)).toEqual(getBehaviorLibrary(retargeted));
});
