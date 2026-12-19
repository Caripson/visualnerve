import { expect, it } from 'vitest';
import { blankGraph, type Graph } from '../src/model/types';
import { addStudioKeyframe, withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  type ScoreSpan,
  type SpriteInstance,
} from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  enableStudioSpritePhysics,
  removeStudioPhysicsBody,
  setStudioSpritePhysicsBody,
} from '../src/studio/physics-authoring';
import { upsertStudioPropertyBinding } from '../src/studio/property-binding-authoring';
import type { StudioScorePosition } from '../src/studio/score-runtime';
import {
  arrangeStudioStageSprites,
  stageSpriteArrangementTarget,
  studioStageArrangementLimit,
  type StageSpriteArrangementTarget,
} from '../src/studio/stage-sprite-arrangement';

function fixture() {
  const castId = crypto.randomUUID();
  const sceneId = crypto.randomUUID();
  const transforms = [
    { xPx: 0, yPx: 0, widthPx: 20, heightPx: 10, rotationRad: Math.PI / 2 },
    { xPx: 20, yPx: 90, widthPx: 40, heightPx: 20, rotationRad: 0 },
    { xPx: 80, yPx: 20, widthPx: 60, heightPx: 20, rotationRad: 0 },
  ];
  const sprites: SpriteInstance[] = transforms.map((transform, index) => ({
    id: crypto.randomUUID(),
    castId,
    name: ['First', 'Middle', 'Last'][index],
    transform,
    opacity: 1,
  }));
  const channels = sprites.slice(0, 2).map(({ name }) => ({
    id: crypto.randomUUID(),
    sceneId,
    name,
  }));
  const spans: ScoreSpan[] = channels.map(({ id }, index) => ({
    id: crypto.randomUUID(),
    channelId: id,
    spriteId: sprites[index].id,
    firstFrame: 0,
    endFrame: 30,
  }));
  const graph = withStudioProject(blankGraph('Arrange Stage'), {
    ...emptyStudioProject(),
    cast: [{ id: castId, name: 'Shared artwork', content: { kind: 'shape', shape: 'rectangle' } }],
    sprites,
    scenes: [{ id: sceneId, name: 'Test scene', frameCount: 60 }],
    channels,
    spans,
  });
  return { graph, sprites, spans, position: { sceneId, frame: 10 } };
}

function targets(
  graph: Graph,
  position: StudioScorePosition,
  animate = true,
): StageSpriteArrangementTarget[] {
  const project = getStudioProject(graph)!;
  const pose = projectStudioKeyframes(project, position, animate);
  return project.sprites.map(({ id }) => stageSpriteArrangementTarget(project, id, pose, pose)!);
}

it('aligns the rotated and scaled visual group vertically while preserving authored references', () => {
  const { graph, sprites, spans, position } = fixture();
  const animated = addStudioKeyframe(graph, spans[0].id, 'scale', { frame: 0, value: 2 });
  const before = getStudioProject(animated)!;
  const arranged = arrangeStudioStageSprites(
    animated,
    'align-middle',
    targets(animated, position),
    position,
  );
  const after = getStudioProject(arranged)!;
  expect(after.sprites.map(({ transform }) => transform.yPx)).toEqual([42.5, 37.5, 37.5]);
  expect(after.sprites).toEqual(
    sprites.map((sprite, index) => ({
      ...sprite,
      transform: { ...sprite.transform, yPx: [42.5, 37.5, 37.5][index] },
    })),
  );
  expect({ ...after, sprites: before.sprites }).toEqual(before);
  expect(getStudioProject(animated)!.sprites).toEqual(sprites);
  expect(
    arrangeStudioStageSprites(arranged, 'align-middle', targets(arranged, position), position),
  ).toBe(arranged);
});

it('distributes horizontal centers in visual order and keeps the two outside sprites in place', () => {
  const { graph, sprites, position } = fixture();
  const reversed = targets(graph, position).reverse();
  const arranged = arrangeStudioStageSprites(graph, 'distribute-centers', reversed, position);
  const [first, middle, last] = getStudioProject(arranged)!.sprites;
  expect(first).toBe(sprites[0]);
  expect(middle).toEqual({ ...sprites[1], transform: { ...sprites[1].transform, xPx: 40 } });
  expect(last).toBe(sprites[2]);
  expect(
    arrangeStudioStageSprites(
      arranged,
      'distribute-centers',
      targets(arranged, position),
      position,
    ),
  ).toBe(arranged);
  expect(() =>
    arrangeStudioStageSprites(graph, 'distribute-centers', reversed.slice(0, 2), position),
  ).toThrow('Select at least 3 visible sprites');
});

it('uses saved sprite order as the horizontal tie-breaker regardless of selection order', () => {
  const { graph, sprites, position } = fixture();
  const middle = { ...sprites[1], transform: { ...sprites[1].transform, xPx: -10 } };
  const tied = withStudioProject(graph, {
    ...getStudioProject(graph)!,
    sprites: [sprites[0], middle, sprites[2]],
  });
  const stage = targets(tied, position);
  const forward = arrangeStudioStageSprites(tied, 'distribute-centers', stage, position);
  const reversed = arrangeStudioStageSprites(tied, 'distribute-centers', stage.reverse(), position);
  expect(getStudioProject(forward)!.sprites.map(({ transform }) => transform.xPx)).toEqual([
    0, 40, 80,
  ]);
  expect(reversed).toEqual(forward);
});

it('rejects a locked sprite, a stale span and a stale projection before moving the group', () => {
  const { graph, sprites, position } = fixture();
  const initial = getStudioProject(graph)!;
  const locked = withStudioProject(graph, {
    ...initial,
    sprites: [sprites[0], { ...sprites[1], locked: true }, sprites[2]],
  });
  expect(() =>
    arrangeStudioStageSprites(locked, 'align-middle', targets(locked, position), position),
  ).toThrow('Unlock “Middle”');
  const selection = targets(graph, position);
  expect(() =>
    arrangeStudioStageSprites(graph, 'align-middle', selection, { ...position, frame: 30 }),
  ).toThrow('active Score span');
  expect(() =>
    arrangeStudioStageSprites(
      graph,
      'align-middle',
      [{ ...selection[0], transform: { ...selection[0].transform, xPx: 1 } }, selection[1]],
      position,
    ),
  ).toThrow('displayed geometry of “First” changed');
  expect(getStudioProject(graph)!.sprites).toEqual(sprites);
});

it('checks position animation on the active span even when animation display is off', () => {
  const { graph, sprites, spans, position } = fixture();
  const animated = addStudioKeyframe(graph, spans[0].id, 'position', {
    frame: 15,
    value: { xPx: 50, yPx: 60 },
  });
  const projectedWithoutAnimation = targets(animated, position, false);
  expect(projectedWithoutAnimation[0].transform).toEqual(sprites[0].transform);
  expect(() =>
    arrangeStudioStageSprites(animated, 'align-middle', projectedWithoutAnimation, position),
  ).toThrow('“First” has position keyframes in its active span');

  const initial = getStudioProject(graph)!;
  const later = { ...spans[0], id: crypto.randomUUID(), firstFrame: 30, endFrame: 60 };
  const withLaterSpan = withStudioProject(graph, { ...initial, spans: [...spans, later] });
  const after = addStudioKeyframe(withLaterSpan, later.id, 'position', {
    frame: 0,
    value: { xPx: 10, yPx: 20 },
  });
  const arranged = arrangeStudioStageSprites(
    after,
    'align-middle',
    targets(after, position),
    position,
  );
  expect(getStudioProject(arranged)!.tracks).toEqual(getStudioProject(after)!.tracks);
  expect(getStudioProject(arranged)!.sprites[0].transform.yPx).not.toBe(sprites[0].transform.yPx);
});

it('projects only visible arrangement targets and enforces the selection limit', () => {
  const { graph, sprites, spans, position } = fixture();
  const animated = addStudioKeyframe(graph, spans[0].id, 'opacity', { frame: 0, value: 0 });
  const project = getStudioProject(animated)!;
  const pose = projectStudioKeyframes(project, position);
  expect(stageSpriteArrangementTarget(project, sprites[0].id, pose, pose)).toBeUndefined();
  expect(stageSpriteArrangementTarget(project, sprites[0].id, pose)).toEqual({
    spriteId: sprites[0].id,
    spanId: spans[0].id,
    transform: sprites[0].transform,
    scale: 1,
  });
  expect(stageSpriteArrangementTarget(project, sprites[0].id)).toBeUndefined();
  const untimed = stageSpriteArrangementTarget(project, sprites[2].id)!;
  expect(untimed.spriteId).toBe(sprites[2].id);
  expect(() =>
    arrangeStudioStageSprites(
      graph,
      'align-middle',
      Array(studioStageArrangementLimit + 1).fill(untimed),
    ),
  ).toThrow(`Select at most ${studioStageArrangementLimit}`);
});

it('keeps linked-body geometry synchronized and rejects a position binding with a missing source', () => {
  const { graph, sprites, position } = fixture();
  const physical = enableStudioSpritePhysics(graph, sprites[1].id);
  const before = getStudioProject(physical)!;
  const body = before.bodies![0];
  const arranged = arrangeStudioStageSprites(
    physical,
    'distribute-centers',
    targets(physical, position),
    position,
  );
  const after = getStudioProject(arranged)!;
  expect(after.sprites[1]).toMatchObject({ id: sprites[1].id, bodyId: body.id });
  const movedBody = after.bodies![0];
  expect({ ...movedBody, pose: body.pose }).toEqual(body);
  expect(movedBody.pose.xM).toBeCloseTo(body.pose.xM + 20 / before.physics!.pixelsPerMetre);
  expect(movedBody.pose.yM).toBe(body.pose.yM);
  expect(movedBody.pose.rotationRad).toBeCloseTo(body.pose.rotationRad);

  const bound = upsertStudioPropertyBinding(physical, {
    id: crypto.randomUUID(),
    spriteId: sprites[0].id,
    source: { kind: 'body', bodyId: body.id, metric: 'xM' },
    min: 0,
    max: 1,
    target: { kind: 'position', from: { xPx: 0, yPx: 0 }, to: { xPx: 60, yPx: 70 } },
  });
  const unavailable = removeStudioPhysicsBody(bound, body.id);
  expect(() =>
    arrangeStudioStageSprites(
      unavailable,
      'align-middle',
      targets(unavailable, position),
      position,
    ),
  ).toThrow('“First” has a saved position binding');
});

it('preserves exact near-square sprite dimensions, collider and orientation during translation', () => {
  const { graph, sprites, position } = fixture();
  const project = getStudioProject(graph)!;
  const member = { ...project.cast[0], content: { kind: 'shape', shape: 'ellipse' } } as const;
  const circle = {
    ...sprites[1],
    transform: { ...sprites[1].transform, heightPx: 40 + 5e-9, rotationRad: Math.PI },
  };
  const ellipses = withStudioProject(graph, {
    ...project,
    cast: [member],
    sprites: [sprites[0], circle, sprites[2]],
  });
  const physical = enableStudioSpritePhysics(ellipses, circle.id);
  const before = getStudioProject(physical)!;
  const body = before.bodies![0];
  const angledBody = { ...body, pose: { ...body.pose, rotationRad: 0.1 } };
  const angled = withStudioProject(physical, { ...before, bodies: [angledBody] });
  const distribute = (source: Graph) =>
    arrangeStudioStageSprites(source, 'distribute-centers', targets(source, position), position);
  const moved = getStudioProject(distribute(angled))!;
  const movedBody = moved.bodies![0];
  expect(moved.sprites[1]).toEqual({
    ...before.sprites[1],
    transform: { ...circle.transform, xPx: 40 },
  });
  expect(movedBody.collider).toBe(angledBody.collider);
  expect(movedBody.pose.rotationRad).toBe(0.1);
  expect(movedBody.pose.yM).toBe(angledBody.pose.yM);
  expect(movedBody.pose.xM).toBeCloseTo(angledBody.pose.xM + 20 / before.physics!.pixelsPerMetre);

  const shared = setStudioSpritePhysicsBody(angled, sprites[2].id, body.id);
  const grouped = getStudioProject(distribute(shared))!;
  expect(grouped.sprites[1].transform.xPx).toBe(40);
  expect(grouped.sprites.slice(1).map(({ bodyId }) => bodyId)).toEqual([body.id, body.id]);
  expect(grouped.bodies![0]).toBe(angledBody);
});

it('aligns the visible centers of sprites with different pivots, including a scaled quarter turn', () => {
  const { graph, spans, position } = fixture();
  const project = getStudioProject(graph)!;
  project.sprites[0].pivot = { x: 0, y: 0 };
  const animated = addStudioKeyframe(withStudioProject(graph, project), spans[0].id, 'scale', {
    frame: 0,
    value: 2,
  });
  const align = (graph: Graph, operation: 'align-middle' | 'distribute-centers') =>
    arrangeStudioStageSprites(graph, operation, targets(graph, position), position);
  const result = align(align(animated, 'align-middle'), 'distribute-centers');
  const centers = targets(result, position).map(({ transform: t }) => [
    t.xPx + t.widthPx / 2,
    t.yPx + t.heightPx / 2,
  ]);
  expect(centers[0][0]).toBeCloseTo(-10);
  expect(centers[1][0]).toBeCloseTo(50);
  expect(centers[2][0]).toBeCloseTo(110);
  for (const [, y] of centers) expect(y).toBeCloseTo(55);
  expect(getStudioProject(result)!.sprites[0].pivot).toEqual({ x: 0, y: 0 });
});

it('aligns the visible margins of oblique poses and skips a collapsed placement', () => {
  const { graph, sprites, position } = fixture();
  sprites[0].transform.skewDeg = 30;
  sprites[0].transform.flipH = true;
  sprites[1].transform.skewDeg = 60;
  const result = arrangeStudioStageSprites(
    graph,
    'align-middle',
    targets(graph, position),
    position,
  );
  const [first, second, third] = getStudioProject(result)!.sprites;
  // Top of the first is 5 − (20 + 10 sin 30°) / 2. Bottom of middle is 100 + 10 cos 60°.
  for (const { transform: t } of [first, second, third])
    expect(t.yPx + t.heightPx / 2).toBeCloseTo(48.75);
  sprites[2].transform.skewDeg = 90;
  expect(stageSpriteArrangementTarget(getStudioProject(graph)!, sprites[2].id)).toBeUndefined();
});
