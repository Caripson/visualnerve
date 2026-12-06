import { expect, it } from 'vitest';
import { emptyStudioProject, type CastContent, type SpriteInstance } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import type { StudioPhysicsBody } from '../src/studio/physics-definition';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

const sprite: SpriteInstance = {
  id: 'sprite',
  castId: 'shape',
  name: 'Shape',
  opacity: 0.8,
  transform: { xPx: 40, yPx: -25, widthPx: 24, heightPx: 36, rotationRad: 0.125 },
};
const content: CastContent = { kind: 'shape', shape: 'rectangle', style: { fill: '#eef0ed' } };
const opacityOverride = { spriteId: sprite.id, spanId: '', instanceId: 'dim', percent: 0 };
const colorOverride = { spriteId: sprite.id, spanId: '', instanceId: 'paint', color: '#34adc8' };

it('uses the saved color on shapes, images and videos', () => {
  const colored = { ...sprite, color: '#6A3525' };
  const stillImage: CastContent = { kind: 'asset', assetId: 'original-image' };
  const video: CastContent = { kind: 'media', assetId: 'original-video' };
  for (const artwork of [content, stillImage, video]) {
    expect(projectStudioSpriteProperties(colored, artwork)).toMatchObject({
      color: '#6A3525',
      sources: { color: { kind: 'static' } },
    });
  }
  const text: CastContent = { kind: 'text', text: 'Replacement' };
  expect(projectStudioSpriteProperties(colored, text)).toMatchObject({ color: undefined });
});

it('uses the captured authored color as fallback under bindings, Score and the current Behavior', () => {
  const captured = { ...sprite, color: '#6A3525' };
  const animation = {
    spriteId: sprite.id,
    spanId: 'span',
    position: sprite.transform,
    rotationRad: sprite.transform.rotationRad,
    opacity: sprite.opacity,
    scale: 1,
    color: '#809ac4',
    drivers: { color: 'track' },
  };
  const effect = { ...colorOverride, spanId: animation.spanId };
  const binding = { id: 'blend', value: '#abc123' };
  expect(
    projectStudioSpriteProperties(captured, content, {
      animation,
      colorOverride: effect,
      binding: { color: binding },
    }),
  ).toMatchObject({
    color: binding.value,
    sources: { color: { kind: 'binding', id: binding.id } },
  });
  expect(
    projectStudioSpriteProperties(captured, content, { animation, colorOverride: effect }),
  ).toMatchObject({
    color: animation.color,
    sources: { color: { kind: 'animation', id: 'track' } },
  });
  expect(projectStudioSpriteProperties(captured, content, { colorOverride })).toMatchObject({
    color: colorOverride.color,
    sources: { color: { kind: 'behavior', id: 'paint' } },
  });
  expect(projectStudioSpriteProperties(captured, content, { colorOverride: effect })).toMatchObject(
    { color: captured.color, sources: { color: { kind: 'static' } } },
  );
});

it('projects unscheduled Behavior effects and uses the captured static values in read-only preview', () => {
  const live = projectStudioSpriteProperties(sprite, content, { opacityOverride, colorOverride });
  expect(live).toMatchObject({
    transform: sprite.transform,
    scale: 1,
    opacity: 0,
    color: '#34adc8',
    colorFallback: 'theme',
    sources: {
      position: { kind: 'static' },
      rotation: { kind: 'static' },
      scale: { kind: 'static' },
      color: { kind: 'behavior', id: 'paint' },
      opacity: { kind: 'behavior', id: 'dim' },
    },
  });
  expect(projectStudioSpriteProperties(sprite, content)).toMatchObject({
    opacity: 0.8,
    color: '#eef0ed',
    sources: { color: { kind: 'static' }, opacity: { kind: 'static' } },
  });
  expect(
    projectStudioSpriteProperties(sprite, { kind: 'media', assetId: 'original' }),
  ).toMatchObject({ colorFallback: 'original', color: undefined });
});

it('reports sampled keyframes and accepts only Behavior effects scoped to the displayed span', () => {
  const project = {
    ...emptyStudioProject(),
    sprites: [sprite],
    scenes: [{ id: 'scene', name: 'Intro', frameCount: 20 }],
    channels: [{ id: 'channel', sceneId: 'scene', name: 'Titles' }],
    spans: [{ id: 'span', spriteId: sprite.id, channelId: 'channel', firstFrame: 0, endFrame: 20 }],
    tracks: [
      {
        id: 'fade',
        spanId: 'span',
        property: 'opacity' as const,
        keyframes: [
          { id: 'key-10', frame: 10, value: 0.1 },
          { id: 'key-14', frame: 14, value: 0.9 },
        ],
      },
    ],
  };
  const at = (frame: number, enabled = true) =>
    projectStudioKeyframes(project, { sceneId: 'scene', frame }, enabled).get(sprite.id);
  const tint = { ...colorOverride, spanId: 'span' };
  const before = projectStudioSpriteProperties(sprite, content, {
    animation: at(9),
    colorOverride: tint,
    opacityOverride,
  });
  expect(before).toMatchObject({
    opacity: 0.8,
    color: '#34adc8',
    sources: { color: { kind: 'behavior', id: 'paint' }, opacity: { kind: 'static' } },
  });
  const playing = projectStudioSpriteProperties(sprite, content, {
    animation: at(12),
    colorOverride: tint,
    opacityOverride: { ...opacityOverride, spanId: 'span' },
  });
  expect(playing).toMatchObject({
    opacity: 0.5,
    color: '#34adc8',
    sources: {
      color: { kind: 'behavior', id: 'paint' },
      opacity: { kind: 'animation', id: 'fade' },
    },
  });
  const animationsOff = projectStudioSpriteProperties(sprite, content, {
    animation: at(12, false),
    colorOverride: tint,
  });
  expect(animationsOff).toEqual(before);
});

it('reports live body geometry and authored geometry when preview samples without physics', () => {
  const body: StudioPhysicsBody = {
    id: 'body',
    type: 'kinematic',
    pose: { xM: 0.52, yM: 0.07, rotationRad: 0 },
    velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
    collider: { id: 'collider', kind: 'circle', radiusM: 0.12 },
    restitution: 0,
    friction: 0.2,
  };
  const linked = { ...sprite, bodyId: body.id };
  const pose = { xM: 1.52, yM: 0.07, rotationRad: 0.125 };
  expect(
    projectStudioSpriteProperties(linked, content, {
      body,
      physics: { bodyPose: pose, pixelsPerMetre: 100 },
      colorOverride,
    }),
  ).toMatchObject({
    transform: { xPx: 140, yPx: -25, rotationRad: 0 },
    scale: 1,
    sources: {
      position: { kind: 'physics', id: 'body' },
      rotation: { kind: 'physics', id: 'body' },
      scale: { kind: 'physics', id: 'body' },
      color: { kind: 'behavior', id: 'paint' },
    },
  });
  expect(projectStudioSpriteProperties(linked, content, { body })).toMatchObject({
    transform: sprite.transform,
    sources: {
      position: { kind: 'static' },
      rotation: { kind: 'static' },
      scale: { kind: 'static' },
    },
  });
  expect(
    projectStudioSpriteProperties(linked, content, { body, physics: { pixelsPerMetre: 100 } }),
  ).toBeUndefined();
});
