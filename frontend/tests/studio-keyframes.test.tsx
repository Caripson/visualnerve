import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { emptyStudioProject, type StudioTrack } from '../src/studio/document';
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

function panelProps() {
  return {
    project: fixture(),
    spanId,
    onAddKeyframe: vi.fn(),
    onUpdateKeyframe: vi.fn(),
    onRemoveKeyframe: vi.fn(),
  };
}

it('adds a position key at the span-relative offset and leaves edits stable while playback moves', () => {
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
  fireEvent.click(add.getByRole('button', { name: 'Add keyframe' }));
  expect(props.onAddKeyframe).toHaveBeenCalledExactlyOnceWith(spanId, 'position', {
    frame: 6,
    value: { xPx: -13.5, yPx: 18.5 },
  });
});

it('edits and removes stable keyframe IDs and displays the effective animation source', () => {
  const props = panelProps();
  const { rerender } = render(
    <StudioKeyframesPanel {...props} position={{ sceneId, frame: 15 }} />,
  );
  expect(screen.getByText('Animation')).toBeVisible();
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
  fireEvent.click(edit.getByRole('button', { name: 'Save keyframe' }));
  expect(props.onUpdateKeyframe).toHaveBeenCalledExactlyOnceWith(
    'position-track',
    'position-first',
    { frame: 0, value: { xPx: -20, yPx: 10 } },
  );
  fireEvent.click(edit.getByRole('button', { name: 'Remove keyframe' }));
  expect(props.onRemoveKeyframe).toHaveBeenCalledExactlyOnceWith(
    'position-track',
    'position-first',
  );
  rerender(<StudioKeyframesPanel {...props} position={{ sceneId, frame: 15 }} enabled={false} />);
  expect(screen.getByText('Static')).toBeVisible();
  rerender(<StudioKeyframesPanel {...props} position={{ sceneId, frame: 11 }} />);
  expect(screen.getByText('Static')).toBeVisible();
});

it('uses typed color and numeric inputs and rejects invalid offsets and scale factors', () => {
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
  expect(props.onAddKeyframe).not.toHaveBeenCalled();
  fireEvent.change(property, { target: { value: 'color' } });
  add = screen.getByRole('form', { name: 'Add keyframe' });
  fireEvent.change(within(add).getByLabelText('Color'), { target: { value: '#123456' } });
  fireEvent.submit(add);
  expect(props.onAddKeyframe).toHaveBeenCalledExactlyOnceWith(spanId, 'color', {
    frame: 0,
    value: '#123456',
  });
});
