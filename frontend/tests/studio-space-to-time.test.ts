import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  saveStudioBehaviorDefinition,
  setStudioBehaviorBinding,
} from '../src/studio/behavior-authoring';
import { emptyStudioProject, getStudioProject, type StudioProjectV1 } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { reverseStudioSpanSequence } from '../src/studio/score-sequence';
import { spaceToTimeStudioSpans } from '../src/studio/space-to-time';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';
import { projectStudioStage } from '../src/studio/stage-projection';

const id = (): string => crypto.randomUUID();

function poses() {
  const p = emptyStudioProject();
  const sceneId = id();
  p.scenes.push({ id: sceneId, name: 'Hop', frameCount: 29 });
  for (const [i, name] of ['Takeoff', 'Flight', 'Landing'].entries()) {
    const channelId = id(),
      castId = id(),
      spriteId = id();
    p.cast.push({
      id: castId,
      name,
      content: {
        kind: 'shape',
        shape: i === 1 ? 'ellipse' : 'rectangle',
        style: { fill: i === 0 ? '#000000' : '#ffeeff' },
      },
    });
    p.sprites.push({
      id: spriteId,
      name,
      castId,
      opacity: 1 - i / 4,
      transform: {
        xPx: i * 80,
        yPx: i === 1 ? 10 : 50,
        widthPx: 40 + i * 20,
        heightPx: 20 + i * 10,
        rotationRad: i / 4,
      },
    });
    p.channels.push({ id: channelId, name, sceneId });
    p.spans.push({ id: id(), channelId, spriteId, firstFrame: 5, endFrame: 7 + i });
  }
  const input = { sceneId, spanIds: p.spans.map((s) => s.id).reverse(), separation: 3 };
  const source = () => withStudioProject(blankGraph('Hop'), p);
  return { p, input, source };
}

function sample(project: StudioProjectV1, frame: number) {
  const poses = projectStudioKeyframes(project, { sceneId: project.scenes[0].id, frame });
  const sprite = projectStudioStage(project, poses).sprites[0];
  const member = project.cast.find((member) => member.id === sprite.castId)!;
  const properties = projectStudioSpriteProperties(sprite, member.content, {
    animation: poses.get(sprite.id),
  })!;
  const { transform, scale, color, opacity } = properties;
  return {
    castId: member.id,
    color,
    opacity,
    rotation: transform.rotationRad,
    x: transform.xPx + ((1 - scale) * transform.widthPx) / 2,
    y: transform.yPx + ((1 - scale) * transform.heightPx) / 2,
    w: transform.widthPx * scale,
    h: transform.heightPx * scale,
  };
}

it('holds the original pose, then interpolates its center, rotation, size, tint and opacity through the gap', () => {
  const { p, input, source } = poses();
  p.sprites[1].color = '#ffffff';
  p.sprites[2].color = '#000000';
  p.spans.reverse();
  const before = source();
  const snapshot = structuredClone(before);
  const { graph, steps } = spaceToTimeStudioSpans(before, input);
  expect(before).toEqual(snapshot);
  const result = getStudioProject(graph)!;
  expect(steps.map(({ firstFrame, endFrame }) => [firstFrame, endFrame])).toEqual([
    [5, 7],
    [10, 13],
    [16, 20],
  ]);
  expect(result.tracks?.map((t) => t.property)).toEqual([
    'position',
    'scale',
    'rotation',
    'opacity',
    'color',
  ]);
  expect(sample(result, 6)).toMatchObject({
    castId: p.cast[0].id,
    x: 0,
    y: 50,
    w: 40,
    h: 20,
    color: '#000000',
  });
  expect(sample(result, 8)).toEqual({
    castId: p.cast[0].id,
    x: 40,
    y: 30,
    w: 50,
    h: 25,
    color: '#808080',
    opacity: 0.875,
    rotation: 0.125,
  });
  expect(sample(result, 12)).toEqual({
    castId: p.cast[1].id,
    x: 80,
    y: 10,
    w: 60,
    h: 30,
    color: '#ffffff',
    opacity: 0.75,
    rotation: 0.25,
  });
  expect(sample(result, 19)).toMatchObject({
    castId: p.cast[2].id,
    x: 160,
    y: 50,
    w: 80,
    h: 40,
    color: '#000000',
  });
});

it('tweens proportional sizes when independent divisions round differently', () => {
  const { p, input, source } = poses();
  for (const [i, s] of [0.5, 0.57, 1.05].entries()) {
    p.sprites[i].transform.widthPx = 230 * s;
    p.sprites[i].transform.heightPx = 200 * s;
  }
  const result = getStudioProject(spaceToTimeStudioSpans(source(), input).graph)!;
  expect(result.tracks?.some((t) => t.property === 'scale')).toBe(true);
  expect(sample(result, 8).w).toBeCloseTo(230 * 0.535);
});

it('preserves independent box dimensions and a tint equal to the first fill across reversal', () => {
  const { p, input, source } = poses();
  p.sprites[1].transform.heightPx = 60;
  p.sprites[1].color = p.sprites[2].color = '#000000';
  const { graph, spanId } = spaceToTimeStudioSpans(source(), { ...input, exposure: 1 });
  const result = getStudioProject(graph)!;
  const reversed = getStudioProject(reverseStudioSpanSequence(graph, input.sceneId, [spanId]))!;
  expect(sample(result, 9)).toMatchObject({ x: 80, y: 10, w: 60, h: 60, color: '#000000' });
  for (let i = 0; i < 9; i++) expect(sample(reversed, 5 + i)).toEqual(sample(result, 13 - i));
});

it('preserves the first script but refuses to discard other scripts or their message recipients', () => {
  const { p, input, source } = poses();
  const definition = {
    id: id(),
    name: 'Relay',
    version: 4,
    source: 'parameter target as text\non spriteActivated\n  send "ready" to sprite target\nend',
  };
  const saved = saveStudioBehaviorDefinition(source(), 'sprite', definition);
  function attach(sender: number, target: number) {
    return setStudioBehaviorBinding(
      saved,
      { spanId: p.spans[sender].id },
      {
        id: id(),
        definitionId: definition.id,
        enabled: false,
        parameters: { target: p.sprites[target].id },
      },
    );
  }
  const retained = attach(0, 0);
  expect(
    getStudioProject(spaceToTimeStudioSpans(retained, input).graph)?.behaviorInstances,
  ).toEqual(getStudioProject(retained)?.behaviorInstances);
  expect(() => spaceToTimeStudioSpans(attach(1, 0), input)).toThrow(/Behaviors on “Flight”/);
  expect(() => spaceToTimeStudioSpans(attach(0, 2), input)).toThrow(/Relay.*references/);
});

it('allows an exact fit but never overwrites a later span or leaves a shared sprite untimed', () => {
  const { p, input, source } = poses();
  const other = { ...p.sprites[0], id: id(), name: 'Other' };
  const span = { ...p.spans[0], id: id(), spriteId: other.id, firstFrame: 20, endFrame: 27 };
  p.sprites.push(other);
  p.spans.push(span);
  const graph = source();
  const result = getStudioProject(spaceToTimeStudioSpans(graph, input).graph)!;
  expect(result.spans[1]).toEqual(span);
  expect(result.sprites[1]).toEqual(other);
  expect(() => spaceToTimeStudioSpans(graph, { ...input, separation: 4 })).toThrow(/occupies/);
  span.spriteId = p.sprites[1].id;
  expect(() => spaceToTimeStudioSpans(source(), input)).toThrow(/only one Score span/);
});

it('keeps the selection intact when a pose cannot be combined', () => {
  const { p, input, source } = poses();
  const run = () => spaceToTimeStudioSpans(source(), input);
  p.sprites[0].locked = true;
  expect(run).toThrow(/unlocked/);
  delete p.sprites[0].locked;
  p.sprites[2].matte = true;
  expect(run).toThrow(/matte/);
  delete p.sprites[2].matte;
  p.spans[0].firstFrame++;
  expect(run).toThrow(/same frame/);
  p.spans[0].firstFrame--;
  p.spans[1].castFrames = [{ frame: 1, castId: p.cast[0].id }];
  expect(run).toThrow(/Cast changes/);
  expect(p.sprites).toHaveLength(3);
  expect(p.spans).toHaveLength(3);
});

it('retains matching flips and skew and flags incompatible poses', () => {
  const { p, input, source } = poses();
  p.sprites[1].transform.flipV = true;
  expect(() => spaceToTimeStudioSpans(source(), input)).toThrow(/flip/);
  for (const sprite of p.sprites) Object.assign(sprite.transform, { flipV: true, skewDeg: 24 });
  expect(
    getStudioProject(spaceToTimeStudioSpans(source(), input).graph)!.sprites[0].transform,
  ).toMatchObject({ flipV: true, skewDeg: 24 });
});
