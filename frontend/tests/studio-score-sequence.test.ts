import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject, validateStudioGraph } from '../src/studio/document';
import type { StudioKeyframe, StudioTrack } from '../src/studio/document';
import { evaluateStudioTrack, projectStudioKeyframes } from '../src/studio/keyframes';
import {
  reverseReviewedStudioSpanSequence,
  reverseStudioSpanSequence,
  reviewStudioSpanSequence,
} from '../src/studio/score-sequence';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

const id = () => crypto.randomUUID();
const key = (frame: number, value: StudioKeyframe['value'], easing?: StudioKeyframe['easing']) => ({
  id: id(),
  frame,
  value,
  ...(easing ? { easing } : {}),
});

function fixture() {
  const scene = { id: id(), name: 'Animation', frameCount: 48 };
  const channels = ['Artwork', 'Other'].map((name) => ({ id: id(), sceneId: scene.id, name }));
  const cast = {
    id: id(),
    name: 'Drawing',
    content: { kind: 'shape', shape: 'rectangle' },
  } as const;
  const sprite = {
    id: id(),
    castId: cast.id,
    name: 'Drawing',
    transform: { xPx: 20, yPx: -10, widthPx: 60, heightPx: 30, rotationRad: Math.PI },
    opacity: 0.8,
  };
  const otherSprite = { ...sprite, id: id(), name: 'Other drawing' };
  const leading = {
    id: id(),
    channelId: channels[0].id,
    spriteId: sprite.id,
    firstFrame: 10,
    endFrame: 22,
  };
  const trailing = {
    id: id(),
    channelId: channels[1].id,
    spriteId: otherSprite.id,
    firstFrame: 30,
    endFrame: 37,
  };
  const marker = { id: id(), sceneId: scene.id, name: 'Stay in place', frame: 15 };
  const tracks: StudioTrack[] = [
    {
      id: id(),
      spanId: leading.id,
      property: 'position',
      keyframes: [
        key(9, { xPx: 50, yPx: 5 }, 'linear'),
        key(2, { xPx: 10, yPx: 40 }, 'ease-in-out'),
        key(6, { xPx: 30, yPx: -15 }, 'ease-out'),
      ],
    },
    {
      id: id(),
      spanId: leading.id,
      property: 'scale',
      keyframes: [key(0, 0.5, 'ease-in'), key(11, 3)],
    },
    {
      id: id(),
      spanId: leading.id,
      property: 'rotation',
      keyframes: [key(3, -Math.PI * 4, 'ease-out'), key(10, Math.PI * 5)],
    },
    {
      id: id(),
      spanId: leading.id,
      property: 'opacity',
      keyframes: [key(5, 0.25, 'ease-in-out')],
    },
    {
      id: id(),
      spanId: leading.id,
      property: 'color',
      keyframes: [key(2, '#150000', 'ease-in'), key(8, '#030000')],
    },
  ];
  const graph = withStudioProject(blankGraph('Sequence'), {
    ...emptyStudioProject(),
    cast: [cast],
    sprites: [sprite, otherSprite],
    scenes: [scene],
    channels,
    spans: [leading, trailing],
    markers: [marker],
    cues: [
      { id: id(), sceneId: scene.id, frame: 6, action: { kind: 'goto', markerId: marker.id } },
    ],
    tracks,
  });
  return { graph, scene, leading, trailing, sprite, otherSprite, cast, channels, tracks };
}

it('keeps newer saved keyframes when a reviewed reversal retries', () => {
  const { graph, scene, leading } = fixture();
  const project = getStudioProject(graph)!;
  const review = reviewStudioSpanSequence(project, scene.id, [leading.id]);
  const newer = withStudioProject(graph, {
    ...project,
    tracks: project.tracks!.map((track) =>
      track.property === 'opacity'
        ? { ...track, keyframes: [{ ...track.keyframes[0], value: 0.6 }] }
        : track,
    ),
  });
  expect(() => reverseReviewedStudioSpanSequence(newer, review)).toThrow(
    'The selected Score sequence changed',
  );

  const unrelated = withStudioProject(graph, {
    ...project,
    markers: project.markers?.map((marker) => ({ ...marker, name: 'Renamed marker' })),
  });
  expect(getStudioProject(reverseReviewedStudioSpanSequence(unrelated, review))?.markers).toEqual(
    getStudioProject(unrelated)?.markers,
  );
});

it('mirrors selected Score spans and exactly replays their authored artwork in reverse', () => {
  const { graph, scene, leading, trailing, sprite, cast, tracks } = fixture();
  const original = getStudioProject(graph)!;
  const snapshot = structuredClone(graph);
  const changed = reverseStudioSpanSequence(graph, scene.id, [trailing.id, leading.id]);
  const reversed = getStudioProject(changed)!;
  expect(graph).toEqual(snapshot);
  expect(reversed.spans).toEqual([
    { ...leading, firstFrame: 25, endFrame: 37 },
    { ...trailing, firstFrame: 10, endFrame: 17 },
  ]);
  expect(reversed.sprites).toBe(original.sprites);
  expect(reversed.channels).toBe(original.channels);
  expect(reversed.markers).toBe(original.markers);
  expect(reversed.cues).toBe(original.cues);
  expect(reversed.tracks?.map(({ id }) => id)).toEqual(tracks.map(({ id }) => id));
  for (const [index, track] of reversed.tracks!.entries()) {
    const saved = tracks[index];
    expect(track.reversedSampling).toBe(true);
    for (const frame of track.keyframes)
      expect(frame.frame).toBe(11 - saved.keyframes.find(({ id }) => id === frame.id)!.frame);
    for (let frame = 0; frame < 12; frame++)
      expect(evaluateStudioTrack(track, frame)).toEqual(evaluateStudioTrack(saved, 11 - frame));
  }
  expect(reversed.tracks![0].keyframes).toMatchObject([
    { frame: 2, easing: 'ease-in' },
    { frame: 9, easing: 'linear' },
    { frame: 5, easing: 'ease-in-out' },
  ]);
  const color = reversed.tracks!.find(({ property }) => property === 'color')!;
  expect(evaluateStudioTrack(color, 4)).toBe('#080000');

  for (let frame = 25; frame < 37; frame++) {
    const oldPose = projectStudioKeyframes(original, { sceneId: scene.id, frame: 46 - frame }).get(
      sprite.id,
    );
    const nextPose = projectStudioKeyframes(reversed, { sceneId: scene.id, frame }).get(sprite.id);
    expect(projectStudioSpriteProperties(sprite, cast.content, { animation: nextPose })).toEqual(
      projectStudioSpriteProperties(sprite, cast.content, { animation: oldPose }),
    );
  }
  expect(
    projectStudioSpriteProperties(sprite, cast.content, {
      animation: projectStudioKeyframes(reversed, { sceneId: scene.id, frame: 36 }).get(sprite.id),
    }),
  ).toMatchObject({ colorFallback: 'theme', color: undefined, opacity: sprite.opacity });

  const savedAgain = JSON.parse(JSON.stringify(changed));
  validateStudioGraph(savedAgain);
  expect(reverseStudioSpanSequence(savedAgain, scene.id, [leading.id, trailing.id])).toEqual(graph);
});

it.each(['channel', 'sprite'] as const)(
  'rejects a mirrored collision on the same %s atomically',
  (scope) => {
    const { graph, scene, leading, trailing, sprite, otherSprite, channels } = fixture();
    const studio = getStudioProject(graph)!;
    studio.spans.push({
      id: id(),
      channelId: channels[scope === 'channel' ? 0 : 1].id,
      spriteId: scope === 'channel' ? otherSprite.id : sprite.id,
      firstFrame: 26,
      endFrame: 29,
    });
    validateStudioGraph(graph);
    const original = structuredClone(graph);
    expect(() => reverseStudioSpanSequence(graph, scene.id, [leading.id, trailing.id])).toThrow(
      /overlap/,
    );
    expect(graph).toEqual(original);
  },
);

it('validates selection and preserves identity for an unchanged operation', () => {
  const { graph, scene, leading, trailing } = fixture();
  expect(reverseStudioSpanSequence(graph, scene.id, [])).toBe(graph);
  expect(reverseStudioSpanSequence(graph, scene.id, [trailing.id])).toBe(graph);
  expect(() => reverseStudioSpanSequence(graph, scene.id, [leading.id, leading.id])).toThrow(
    expect.objectContaining({
      code: 'STUDIO_INVALID_INPUT',
      issues: [expect.objectContaining({ path: 'spanSequence.spanIds.1' })],
    }),
  );
  const invalid = structuredClone(graph);
  Object.assign(getStudioProject(invalid)!.tracks![0], { reversedSampling: false });
  expect(() => validateStudioGraph(invalid)).toThrow('Use true for reversed sampling.');
});
