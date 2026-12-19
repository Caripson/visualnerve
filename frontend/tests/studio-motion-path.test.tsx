import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import type { StudioTrack } from '../src/studio/document';
import { evaluateStudioTrack } from '../src/studio/keyframes';
import { motionOffsets, sampleMotionPath } from '../src/studio/motion-path';
import {
  StudioStageMotionPath,
  type StudioStageMotionPathProps,
} from '../src/studio/StudioStageMotionPath';

vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: ReactNode }) => children,
  useStore: () => 2,
  useReactFlow: () => ({
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x / 2, y: y / 2 }),
  }),
}));

function motion() {
  const track: StudioTrack = {
    id: 'track',
    spanId: 'travel',
    property: 'position',
    keyframes: [
      { id: 'turn', frame: 8, value: { xPx: 160, yPx: 112 }, easing: 'ease-out' },
      { id: 'end', frame: 16, value: { xPx: 224, yPx: 160 } },
      { id: 'start', frame: 0, value: { xPx: 64, yPx: 64 }, easing: 'ease-in' },
    ],
  };
  return {
    track,
    cast: [],
    sprite: {
      id: 'plane',
      castId: 'wings',
      name: 'Plane',
      opacity: 1,
      transform: { xPx: 100, yPx: 100, widthPx: 55, heightPx: 36, rotationRad: 0 },
    },
    span: { id: 'travel', spriteId: 'plane', channelId: 'ch', firstFrame: 5, endFrame: 26 },
    choose: vi.fn(),
    move: vi.fn(),
    editable: true,
    playhead: { sceneId: 'scene', frame: 7 },
  } satisfies StudioStageMotionPathProps;
}

it('keeps straight key-to-key geometry while easing dots, then follows sampled curves and overrides', () => {
  const props = motion();
  const { container, rerender } = render(<StudioStageMotionPath {...props} />);
  const points = () => container.querySelector('.studio-motion-path-line')!.getAttribute('points')!;
  expect(points()).toBe('91.5,82 187.5,130 251.5,178');
  expect(container.querySelector('[data-motion-path-sample][cx="115.5"][cy="94"]')).not.toBeNull();
  const track = structuredClone(props.track);
  track.positionTween = { curvature: 1.75, smoothChanges: true };
  track.keyframes[0].curvature = 0;
  rerender(<StudioStageMotionPath {...props} track={track} />);
  expect(screen.getAllByRole('button')).toHaveLength(3);
  expect(points().endsWith('187.5,130 251.5,178')).toBe(true);
  const halfway = evaluateStudioTrack(track, 4) as { xPx: number; yPx: number };
  const x = halfway.xPx + 27.5,
    y = halfway.yPx + 18;
  expect(points()).toContain(`${x},${y}`);
  expect(container.querySelector(`[data-motion-path-sample][cx="${x}"][cy="${y}"]`)).not.toBeNull();
});

it('rebuilds the draft curve during drag, commits once at the right zoom and cancels after a scrub', () => {
  const props = motion();
  props.track.positionTween = { curvature: 1 };
  const { container, rerender } = render(<StudioStageMotionPath {...props} />);
  const key = screen.getByRole('button', { name: 'Position keyframe at frame 13' });
  const points = () => container.querySelector('.studio-motion-path-line')!.getAttribute('points');
  const before = points();
  const start = { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 100 };
  const end = { ...start, clientX: 200, clientY: 120, shiftKey: true };
  fireEvent.pointerDown(key, start);
  fireEvent.pointerMove(key, end);
  expect(points()).not.toBe(before);
  expect(points()).toContain('237.5,130');
  expect(props.move).not.toHaveBeenCalled();
  fireEvent.pointerUp(key, end);
  expect(props.move).toHaveBeenCalledExactlyOnceWith(props.track.keyframes[0], {
    xPx: 210,
    yPx: 112,
  });
  expect(points()).toBe(before);
  fireEvent.pointerDown(key, start);
  fireEvent.pointerMove(key, end);
  rerender(<StudioStageMotionPath {...props} playhead={{ ...props.playhead, frame: 8 }} />);
  fireEvent.pointerUp(key, end);
  expect(props.move).toHaveBeenCalledTimes(1);
  expect(points()).toBe(before);
});

it('keeps every key and bounds extra samples on very long dense curves', () => {
  const { track, sprite, span } = motion();
  const keys = Array.from({ length: 3000 }, (_, i) => ({
    id: String(i),
    frame: i * 1_000_000,
    value: { xPx: i, yPx: i % 2 },
  }));
  const path = sampleMotionPath(
    { ...track, keyframes: keys, positionTween: { curvature: 2 } },
    motionOffsets([], sprite, span),
  );
  expect(path.waypoints).toHaveLength(keys.length);
  expect(path.segments).toHaveLength(keys.length - 1);
  expect(path.vertices.length).toBeLessThanOrEqual(keys.length + 1024);
  expect(path.samples.length).toBeLessThanOrEqual(48);
  expect(path.vertices.at(-1)).toEqual({ x: 3026.5, y: 19 });
});

it('uses each frame’s current artwork when projecting the anchor of a shape and a bitmap', () => {
  const { sprite, span, track } = motion();
  const offset = motionOffsets(
    [{ id: 'bitmap', name: 'Photo', content: { kind: 'asset', assetId: 'asset' } }],
    { ...sprite, pivot: { x: 1, y: 0 } },
    {
      ...span,
      castFrames: [
        { castId: 'bitmap', frame: 8, widthScale: 2 },
        { castId: 'wings', frame: 16, widthScale: 2, heightScale: 0.5 },
      ],
    },
  );
  const { waypoints } = sampleMotionPath({ ...track, positionTween: { curvature: 1 } }, offset);
  expect(waypoints.map(({ point }) => point)).toEqual([
    { x: 119, y: 64 },
    { x: 187.5, y: 130 },
    { x: 306.5, y: 169 },
  ]);
});
