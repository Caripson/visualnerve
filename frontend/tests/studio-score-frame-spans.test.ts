import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  type ScoreSpan,
  type StudioKeyframe,
  type StudioTrack,
} from '../src/studio/document';
import { evaluateStudioTrack, studioSpanCastFrameAt } from '../src/studio/keyframes';
import {
  closeScoreSpanFrames,
  insertScoreSpanFrames,
  sliceScoreSpan,
} from '../src/studio/score-frame-spans';

const id = () => crypto.randomUUID();
function key(
  frame: number,
  value: StudioKeyframe['value'],
  easing: StudioKeyframe['easing'] = 'linear',
) {
  return { id: id(), frame, value, easing };
}

function fixture(reversed = false) {
  const cast = ['A', 'B', 'C'].map((name) => ({
    id: id(),
    name,
    content: { kind: 'shape', shape: 'rectangle' } as const,
  }));
  const span: ScoreSpan = {
    id: id(),
    spriteId: id(),
    channelId: id(),
    moveable: true,
    firstFrame: 10,
    endFrame: 25,
    castFrames: [
      { frame: 0, castId: cast[1].id },
      { frame: 5, castId: cast[2].id, widthScale: 2, heightScale: 0.75 },
      { frame: 11, castId: cast[0].id },
    ],
  };
  const track = (
    property: StudioTrack['property'],
    ...keyframes: StudioKeyframe[]
  ): StudioTrack => ({
    id: id(),
    spanId: span.id,
    property,
    keyframes,
    ...(reversed && { reversedSampling: true }),
  });
  const tracks: StudioTrack[] = [
    {
      ...track(
        'position',
        key(1, { xPx: 20, yPx: 90 }, 'ease-in-out'),
        key(9, { xPx: -200, yPx: 65 }),
        { ...key(5, { xPx: 290, yPx: 72 }), curvature: 0.25 },
        key(12, { xPx: 20, yPx: 90 }),
      ),
      positionTween: { curvature: 1.2, continuous: true, smoothChanges: true },
    },
    track('color', key(12, '#884a33'), key(3, '#117733')),
    track('opacity', key(2, 0), key(10, 0.95)),
    track('scale', key(2, 1, 'ease-out'), key(9, 3, 'ease-in'), key(12, 2)),
    track('rotation', key(6, Math.PI)),
  ];
  const sceneId = id();
  function validate(spans: ScoreSpan[], tracks: StudioTrack[]) {
    withStudioProject(blankGraph('Drawing'), {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Intro', frameCount: 90 }],
      channels: [{ id: span.channelId, name: 'Artwork', sceneId }],
      sprites: [
        {
          id: span.spriteId,
          castId: cast[0].id,
          name: 'Card',
          opacity: 1,
          transform: { xPx: 20, yPx: 30, widthPx: 60, heightPx: 30, rotationRad: 0 },
        },
      ],
      cast,
      spans,
      tracks,
    });
  }
  return { span, tracks, validate };
}

function poses({ span, tracks }: { span: ScoreSpan; tracks: StudioTrack[] }) {
  return Array.from({ length: span.endFrame - span.firstFrame }, (_, frame) => {
    const change = studioSpanCastFrameAt(span, frame);
    return [
      change?.castId,
      change?.widthScale,
      change?.heightScale,
      ...tracks.map((track) => {
        const value = evaluateStudioTrack(track, frame);
        return typeof value === 'number' ? value.toFixed(9) : value;
      }),
    ];
  });
}

it.each([false, true])(
  'preserves every frame for all slices and internal cuts (reversed %s)',
  (reversed) => {
    const { span, tracks } = fixture(reversed);
    const original = structuredClone({ span, tracks });
    const before = poses(original);
    for (let start = 0; start < before.length; start++) {
      for (let end = start + 1; end <= before.length; end++) {
        const slice = sliceScoreSpan(span, tracks, 10 + start, 10 + end, 42);
        expect(poses(slice)).toEqual(before.slice(start, end));
        if (start > 0 && end < before.length) {
          const closed = closeScoreSpanFrames(span, tracks, 10 + start, 10 + end);
          expect(poses(closed)).toEqual([...before.slice(0, start), ...before.slice(end)]);
        }
      }
    }
    expect({ span, tracks }).toEqual(original);
  },
);

it('retains authored IDs and segment settings while closing a cut through a Cast switch', () => {
  const { span, tracks, validate } = fixture();
  const closed = closeScoreSpanFrames(span, tracks, 14, 18);
  expect(closed.span).toMatchObject({ id: span.id, firstFrame: 10, endFrame: 21, moveable: true });
  expect(closed.span.castFrames).toEqual([
    span.castFrames![0],
    { ...span.castFrames![1], frame: 4 },
    { ...span.castFrames![2], frame: 7 },
  ]);
  for (const [i, track] of tracks.entries()) {
    expect(closed.tracks[i].id).toBe(track.id);
    for (const key of track.keyframes) {
      if (key.frame >= 4 && key.frame < 8) continue;
      expect(closed.tracks[i].keyframes).toContainEqual({
        ...key,
        frame: key.frame < 4 ? key.frame : key.frame - 4,
      });
    }
  }
  validate([closed.span], closed.tracks);
});

it('copies partial animation into independent editable spans with original Cast and sprite references', () => {
  const { span, tracks, validate } = fixture(true);
  const copy = sliceScoreSpan(span, tracks, 18, 24, 50, true);
  expect(copy.span).toMatchObject({
    spriteId: span.spriteId,
    channelId: span.channelId,
    firstFrame: 50,
    endFrame: 56,
  });
  expect(copy.span.castFrames![0]).toEqual({ ...span.castFrames![1], frame: 0 });
  expect(copy.tracks.every((track) => track.spanId === copy.span.id)).toBe(true);
  // Full project validation catches duplicate span, track and keyframe IDs.
  validate([span, copy.span], [...tracks, ...copy.tracks]);
  const uncut = sliceScoreSpan(span, tracks, 11, 23, 48);
  expect(uncut.tracks[0].keyframes).toEqual(
    tracks[0].keyframes.map((k) => ({ ...k, frame: k.frame - 1 })),
  );
});

it('preserves all authored keys on a whole-span copy without sampling', () => {
  const { span, tracks, validate } = fixture(true);
  const budget = { remaining: 0 };
  const moved = sliceScoreSpan(span, tracks, 10, 25, 30, false, budget);
  expect(moved.tracks[0]).toBe(tracks[0]);
  const copied = sliceScoreSpan(span, tracks, 10, 25, 30, true, budget);
  expect(copied.span.castFrames).toEqual(span.castFrames);
  const authored = (track: StudioTrack) => track.keyframes.map(({ id: _id, ...key }) => key);
  expect(copied.tracks.map(authored)).toEqual(tracks.map(authored));
  validate([span, copied.span], [...tracks, ...copied.tracks]);
});

it('stretches crossing tweens and holds the last visible Cast frame on insertion', () => {
  const { span, tracks, validate } = fixture();
  const expanded = insertScoreSpanFrames(span, tracks, 15, 4);
  expect(expanded.span.endFrame).toBe(29);
  expect(expanded.span.castFrames!.map((k) => k.frame)).toEqual([0, 9, 15]);
  expect(expanded.tracks[2].keyframes).toEqual([
    tracks[2].keyframes[0],
    { ...tracks[2].keyframes[1], frame: 14 },
  ]);
  expect(evaluateStudioTrack(expanded.tracks[2], 8)).toBeCloseTo(0.475);
  validate([expanded.span], expanded.tracks);
  const extended = insertScoreSpanFrames(span, tracks, 25, 5);
  expect(poses(extended).slice(-5)).toEqual(Array(5).fill(poses({ span, tracks }).at(-1)));
});

it('extends a terminal key of a reversed track, retaining the static tail beyond the insertion', () => {
  const { span, tracks } = fixture(true);
  const expanded = insertScoreSpanFrames(span, tracks, 17, 3);
  expect([6, 7, 8, 9, 10].map((i) => evaluateStudioTrack(expanded.tracks[4], i))).toEqual([
    Math.PI,
    Math.PI,
    Math.PI,
    Math.PI,
    undefined,
  ]);
});

it('holds a reversed path without changing the last tangent before insertion', () => {
  const { span, tracks } = fixture(true);
  const before = poses({ span, tracks });
  const expanded = insertScoreSpanFrames(span, tracks, 23, 2);
  expect(poses(expanded)).toEqual([
    ...before.slice(0, 13),
    before[12],
    before[12],
    ...before.slice(13),
  ]);
});

it('bounds generated keys across spans and keeps long linear cuts sparse', () => {
  const { span, tracks } = fixture();
  const enormous = { ...span, endFrame: Number.MAX_SAFE_INTEGER };
  const end = Number.MAX_SAFE_INTEGER - 30;
  const line = { ...tracks[2], keyframes: [key(0, 0), key(end, 1)] };
  const budget = { remaining: 3 };
  const slice = sliceScoreSpan(enormous, [line], 20, end, 0, false, budget);
  expect(slice.tracks[0].keyframes).toHaveLength(2);
  expect(budget.remaining).toBe(1);
  const curve = { ...line, keyframes: [key(0, 0, 'ease-in-out'), key(end, 1)] };
  expect(() => closeScoreSpanFrames(enormous, [curve], end - 4, end, budget)).toThrow(
    /sampled keyframes/,
  );
  expect(() => insertScoreSpanFrames(enormous, tracks, 20, 1)).toThrow(/insertion/);
  expect(() => sliceScoreSpan(span, tracks, 3, 20, 0)).toThrow(/range/);
  expect(() => closeScoreSpanFrames(span, tracks, 11, 25)).toThrow(/interior/);
});
