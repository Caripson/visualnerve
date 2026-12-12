import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  emptyStudioProject,
  type StudioKeyframeEasing,
  type StudioTrack,
} from '../src/studio/document';
import { evaluateStudioTrack, projectStudioKeyframes } from '../src/studio/keyframes';
import { StudioKeyframesPanel } from '../src/studio/StudioKeyframesPanel';

const sceneId = 'opening';
const spanId = 'entrance';
const spriteId = 'title-sprite';

function fixture() {
  const project = emptyStudioProject();
  project.scenes = [
    { id: sceneId, name: 'Opening', frameCount: 60 },
    { id: 'later', name: 'Later', frameCount: 60 },
  ];
  project.channels = [
    { id: 'title-channel', sceneId, name: 'Title' },
    { id: 'later-channel', sceneId: 'later', name: 'Later titles' },
  ];
  project.cast = [{ id: 'title', name: 'Intro', content: { kind: 'text', text: 'Start' } }];
  project.sprites = [
    {
      id: spriteId,
      name: 'Intro',
      castId: 'title',
      transform: { xPx: -10, yPx: 20, widthPx: 100, heightPx: 50, rotationRad: 0 },
      opacity: 0.8,
    },
  ];
  project.spans = [
    { id: spanId, channelId: 'title-channel', spriteId, firstFrame: 10, endFrame: 26 },
    { id: 'return', channelId: 'title-channel', spriteId, firstFrame: 30, endFrame: 40 },
    { id: 'other-scene', channelId: 'later-channel', spriteId, firstFrame: 10, endFrame: 26 },
  ];
  const track = (
    property: StudioTrack['property'],
    from: StudioTrack['keyframes'][number]['value'],
    to: StudioTrack['keyframes'][number]['value'],
  ): StudioTrack => ({
    id: `${property}-track`,
    spanId,
    property,
    keyframes: [
      { id: `${property}-last`, frame: 8, value: to },
      { id: `${property}-first`, frame: 2, value: from },
    ],
  });
  project.tracks = [
    track('position', { xPx: -20, yPx: 10 }, { xPx: 60, yPx: 42 }),
    track('scale', 0.5, 1.5),
    track('color', '#0011ff', '#ff4400'),
    track('opacity', 0.1, 0.9),
  ];
  return project;
}

const poseAt = (
  project: ReturnType<typeof fixture>,
  frame: number,
  enabled = true,
  scene = sceneId,
) => projectStudioKeyframes(project, { sceneId: scene, frame }, enabled).get(spriteId);

it('projects static defaults, linearly interpolates all four properties, and holds the last key through the span', () => {
  const project = fixture();
  const staticPose = {
    spanId,
    spriteId,
    position: { xPx: -10, yPx: 20 },
    scale: 1,
    rotationRad: 0,
    opacity: 0.8,
    drivers: {},
  };
  expect(poseAt(project, 9)).toBeUndefined();
  expect(poseAt(project, 11)).toEqual(staticPose);
  expect(poseAt(project, 12)).toMatchObject({
    position: { xPx: -20, yPx: 10 },
    scale: 0.5,
    opacity: 0.1,
    color: '#0011ff',
  });
  expect(poseAt(project, 15)).toEqual({
    spanId,
    spriteId,
    position: { xPx: 20, yPx: 26 },
    scale: 1,
    rotationRad: 0,
    opacity: 0.5,
    color: '#802b80',
    drivers: {
      position: 'position-track',
      scale: 'scale-track',
      color: 'color-track',
      opacity: 'opacity-track',
    },
  });
  expect(poseAt(project, 25)).toEqual(poseAt(project, 18));
  expect(poseAt(project, 26)).toBeUndefined();
  expect(poseAt(project, 35)).toEqual({ ...staticPose, spanId: 'return' });
  expect(poseAt(project, 15, true, 'later')).toEqual({ ...staticPose, spanId: 'other-scene' });
  expect(poseAt(project, 15, false)).toEqual(staticPose);
});

it('samples unordered keys without aliasing the project or overflowing signed interpolation', () => {
  const project = fixture();
  const before = structuredClone(project);
  const exact = poseAt(project, 12)!;
  exact.position.xPx = 9999;
  projectStudioKeyframes(project, { sceneId, frame: 15 }, false);
  expect(project).toEqual(before);
  expect(projectStudioKeyframes(project, { sceneId, frame: 60 })).toHaveProperty('size', 0);
  const span: StudioTrack = {
    id: 'extremes',
    spanId,
    property: 'position',
    keyframes: [
      { id: 'a', frame: 0, value: { xPx: -1e308, yPx: 1e308 } },
      { id: 'b', frame: 2, value: { xPx: 1e308, yPx: -1e308 } },
    ],
  };
  expect(evaluateStudioTrack(span, 1)).toEqual({ xPx: 0, yPx: 0 });
});

it.each(['ease-out', 'ease-in-out'] as const)(
  'returns finite exact endpoints when %s rounds to the end of a long segment',
  (easing) => {
    const frame = 1_000_000_000;
    const from = 3 * 2 ** 970;
    const to = Number.MAX_VALUE;
    const track: StudioTrack = {
      id: 'large-position',
      spanId,
      property: 'position',
      keyframes: [
        { id: 'origin', frame: 0, value: { xPx: from, yPx: -from }, easing },
        { id: 'destination', frame, value: { xPx: to, yPx: -to } },
      ],
    };
    expect(evaluateStudioTrack(track, frame - 1)).toEqual({ xPx: to, yPx: -to });

    const scale: StudioTrack = {
      ...track,
      property: 'scale',
      keyframes: [
        { id: 'origin', frame: 0, value: to, easing },
        { id: 'destination', frame, value: Number.MIN_VALUE },
      ],
    };
    expect(evaluateStudioTrack(scale, frame - 1)).toBe(Number.MIN_VALUE);
  },
);

it('keeps ease-out in order at the last frames of a maximum-length segment', () => {
  const end = Number.MAX_SAFE_INTEGER - 1;
  const track: StudioTrack = {
    id: 'maximum-rotation',
    spanId,
    property: 'rotation',
    keyframes: [
      { id: 'origin', frame: 0, value: 0, easing: 'ease-out' },
      { id: 'destination', frame: end, value: 8 },
    ],
  };
  expect(evaluateStudioTrack(track, end - 4)).toBe(8);
  expect(evaluateStudioTrack(track, end - 1)).toBe(8);
});

it.each<{ easing: StudioKeyframeEasing | undefined; firstQuarter: number; thirdQuarter: number }>([
  { easing: undefined, firstQuarter: 2, thirdQuarter: 6 },
  { easing: 'linear', firstQuarter: 2, thirdQuarter: 6 },
  { easing: 'ease-in', firstQuarter: 0.5, thirdQuarter: 4.5 },
  { easing: 'ease-out', firstQuarter: 3.5, thirdQuarter: 7.5 },
  { easing: 'ease-in-out', firstQuarter: 1, thirdQuarter: 7 },
])(
  'uses $easing on the outgoing key with exact endpoints',
  ({ easing, firstQuarter, thirdQuarter }) => {
    const track: StudioTrack = {
      id: 'rotation',
      spanId,
      property: 'rotation',
      keyframes: [
        { id: 'last', frame: 9, value: 8, easing: 'ease-out' },
        { id: 'first', frame: 1, value: 0, ...(easing ? { easing } : {}) },
      ],
    };
    expect(evaluateStudioTrack(track, 0)).toBeUndefined();
    expect(evaluateStudioTrack(track, 1)).toBe(0);
    expect(evaluateStudioTrack(track, 3)).toBe(firstQuarter);
    expect(evaluateStudioTrack(track, 7)).toBe(thirdQuarter);
    expect(evaluateStudioTrack(track, 9)).toBe(8);
    expect(evaluateStudioTrack(track, 15)).toBe(8);
  },
);

it('projects authored rotation and eased visual values without changing a body-linked transform', () => {
  const project = fixture();
  const sprite = project.sprites[0];
  sprite.transform.rotationRad = -1;
  const rotation: StudioTrack = {
    id: 'rotation-track',
    spanId,
    property: 'rotation',
    keyframes: [
      { id: 'from', frame: 2, value: 0, easing: 'ease-in' },
      { id: 'to', frame: 10, value: 2 * Math.PI },
    ],
  };
  project.tracks!.push(rotation);
  const [position, scale, color, opacity] = project.tracks!;
  for (const track of [position, scale, color, opacity])
    track.keyframes.find(({ frame }) => frame === 2)!.easing = 'ease-in';
  const before = structuredClone(project);
  const sampled = poseAt(project, 14);
  expect(sampled?.position.xPx).toBeCloseTo(-20 + 80 / 9);
  expect(sampled?.position.yPx).toBeCloseTo(10 + 32 / 9);
  expect(sampled).toMatchObject({
    scale: 0.5 + 1 / 9,
    color: '#1c17e3',
    rotationRad: Math.PI / 8,
    opacity: 0.1 + 0.8 / 9,
    drivers: { rotation: rotation.id },
  });
  expect(poseAt(project, 17)?.rotationRad).toBeCloseTo((2 * Math.PI * 25) / 64);
  expect(poseAt(project, 14)).toEqual(sampled);
  expect(poseAt(project, 14, false)?.rotationRad).toBe(-1);
  expect(project).toEqual(before);

  sprite.bodyId = 'body';
  expect(poseAt(project, 14)).toMatchObject({
    position: { xPx: -10, yPx: 20 },
    scale: 1,
    rotationRad: -1,
    color: sampled?.color,
    opacity: sampled?.opacity,
    drivers: { color: color.id, opacity: opacity.id },
  });
  expect(Object.keys(poseAt(project, 14)!.drivers)).toEqual(['color', 'opacity']);
});

function panelProps() {
  return {
    project: fixture(),
    spanId,
    onEditKeyframe: vi.fn().mockResolvedValue(undefined),
  };
}

it('adds a position key at the span-relative offset and leaves edits stable while playback moves', async () => {
  const props = panelProps();
  const { rerender } = render(
    <StudioKeyframesPanel {...props} position={{ sceneId, frame: 13 }} />,
  );
  const add = within(screen.getByRole('form', { name: 'Add keyframe' }));
  expect(add.getByRole('spinbutton', { name: 'Frame offset' })).toHaveValue(3);
  expect(add.getByRole('spinbutton', { name: 'X position (px)' })).toHaveValue(-10);
  fireEvent.change(add.getByRole('spinbutton', { name: 'Frame offset' }), {
    target: { value: '6' },
  });
  fireEvent.change(add.getByRole('spinbutton', { name: 'X position (px)' }), {
    target: { value: '-13.5' },
  });
  fireEvent.change(add.getByRole('spinbutton', { name: 'Y position (px)' }), {
    target: { value: '18.5' },
  });
  rerender(<StudioKeyframesPanel {...props} position={{ sceneId, frame: 21 }} />);
  expect(add.getByRole('spinbutton', { name: 'Frame offset' })).toHaveValue(6);
  await act(async () => {
    fireEvent.click(add.getByRole('button', { name: 'Add keyframe' }));
  });
  expect(props.onEditKeyframe).toHaveBeenCalledExactlyOnceWith(
    { span: expect.objectContaining({ id: spanId }), sceneId, property: 'position' },
    {
      frame: 6,
      value: { xPx: -13.5, yPx: 18.5 },
    },
  );
});

it('edits and removes stable keyframe IDs', async () => {
  const props = panelProps();
  render(<StudioKeyframesPanel {...props} position={{ sceneId, frame: 15 }} />);
  const choices = screen.getByRole('combobox', { name: 'Keyframe' });
  expect(
    within(choices)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['New keyframe', 'Offset 2', 'Offset 8']);
  fireEvent.change(choices, { target: { value: 'position-first' } });
  const edit = within(screen.getByRole('form', { name: 'Edit keyframe' }));
  fireEvent.change(edit.getByRole('spinbutton', { name: 'Frame offset' }), {
    target: { value: '0' },
  });
  await act(async () => {
    fireEvent.click(edit.getByRole('button', { name: 'Save keyframe' }));
  });
  const target = {
    span: expect.objectContaining({ id: spanId }),
    sceneId,
    property: 'position',
    trackId: 'position-track',
  };
  const value = { xPx: -20, yPx: 10 };
  expect(props.onEditKeyframe).toHaveBeenNthCalledWith(
    1,
    { ...target, original: { id: 'position-first', frame: 2, value } },
    { frame: 0, value },
  );
  const updated = within(screen.getByRole('form', { name: 'Edit keyframe' }));
  await act(async () => {
    fireEvent.click(updated.getByRole('button', { name: 'Remove keyframe' }));
  });
  expect(props.onEditKeyframe).toHaveBeenNthCalledWith(
    2,
    { ...target, original: { id: 'position-first', frame: 0, value } },
    undefined,
  );
});

it('uses typed color and numeric inputs and rejects invalid offsets and scale factors', async () => {
  const props = panelProps();
  render(<StudioKeyframesPanel {...props} />);
  const property = screen.getByRole('combobox', { name: 'Animated property' });
  fireEvent.change(property, { target: { value: 'scale' } });
  let add = screen.getByRole('form', { name: 'Add keyframe' });
  fireEvent.change(within(add).getByRole('spinbutton', { name: 'Scale factor' }), {
    target: { value: '0' },
  });
  fireEvent.submit(add);
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a scale greater than zero.');
  fireEvent.change(within(add).getByRole('spinbutton', { name: 'Frame offset' }), {
    target: { value: '16' },
  });
  fireEvent.submit(add);
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole frame offset from 0 to 15.');
  expect(props.onEditKeyframe).not.toHaveBeenCalled();
  fireEvent.change(property, { target: { value: 'color' } });
  add = screen.getByRole('form', { name: 'Add keyframe' });
  fireEvent.change(within(add).getByLabelText('Color'), { target: { value: '#123456' } });
  await act(async () => {
    fireEvent.submit(add);
  });
  expect(props.onEditKeyframe).toHaveBeenCalledExactlyOnceWith(
    { span: expect.objectContaining({ id: spanId }), sceneId, property: 'color' },
    {
      frame: 0,
      value: '#123456',
    },
  );
});

it('authors signed rotation and eases from the selected key, while protecting a body-linked sprite', async () => {
  const props = panelProps();
  props.project.sprites[0].transform.rotationRad = -0.5;
  const { rerender } = render(<StudioKeyframesPanel {...props} />);
  const property = screen.getByRole('combobox', { name: 'Animated property' });
  fireEvent.change(property, { target: { value: 'rotation' } });
  const add = screen.getByRole('form', { name: 'Add keyframe' });
  const rotation = within(add).getByRole('spinbutton', { name: 'Rotation (rad)' });
  expect(rotation).toHaveValue(-0.5);
  fireEvent.change(rotation, { target: { value: '-6.25' } });
  fireEvent.change(within(add).getByRole('combobox', { name: 'Easing to next keyframe' }), {
    target: { value: 'ease-out' },
  });
  await act(async () => {
    fireEvent.submit(add);
  });
  expect(props.onEditKeyframe).toHaveBeenCalledExactlyOnceWith(
    { span: expect.objectContaining({ id: spanId }), sceneId, property: 'rotation' },
    {
      frame: 0,
      value: -6.25,
      easing: 'ease-out',
    },
  );

  props.project.sprites[0].bodyId = 'physical';
  rerender(<StudioKeyframesPanel {...props} />);
  for (const name of ['Position', 'Scale', 'Rotation'])
    expect(within(property).getByRole('option', { name })).toBeDisabled();
  expect(property).toHaveValue('opacity');
  expect(
    screen.getByText('Sprites linked to a physics body can animate color and opacity.'),
  ).toBeVisible();
});
