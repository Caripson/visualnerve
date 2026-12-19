import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject } from '../src/studio/document';
import { withStudioProject } from '../src/studio/authoring';
import { StudioScore } from '../src/studio/StudioScore';
import { StudioKeyframeDialog } from '../src/studio/StudioKeyframeDialog';
import StudioPositionTweenDialog from '../src/studio/StudioPositionTweenDialog';

function flight() {
  const uuid = () => crypto.randomUUID();
  const project = emptyStudioProject(),
    sceneId = uuid(),
    trackId = uuid();
  project.scenes = [{ id: sceneId, name: 'Flight', frameCount: 200 }];
  const channelId = uuid(),
    castId = uuid(),
    spriteId = uuid(),
    spanId = uuid();
  project.cast.push({
    id: castId,
    name: 'Plane',
    content: { kind: 'shape', shape: 'ellipse', style: { fill: '#3355bb' } },
  });
  project.sprites.push({
    id: spriteId,
    name: 'Takeoff pose',
    castId,
    opacity: 1,
    transform: { xPx: 10, yPx: 10, widthPx: 40, heightPx: 40, rotationRad: 0 },
  });
  project.channels.push({ id: channelId, name: 'Plane', sceneId });
  project.spans.push({ id: spanId, channelId, spriteId, firstFrame: 4, endFrame: 96 });
  const keys = [
    [0, 150],
    [120, 30],
    [350, 175],
    [490, 5],
  ].map(([xPx, yPx], i) => ({ id: uuid(), frame: i * 16, value: { xPx, yPx } }));
  project.tracks = [
    { id: trackId, spanId, property: 'position', keyframes: keys, positionTween: { curvature: 1 } },
  ];
  const graph = withStudioProject(blankGraph('Motion', 'freeform'), project);
  return {
    graph,
    project,
    trackId,
    sceneId,
    spriteId,
    spanId,
    keys,
    onSave: vi.fn().mockResolvedValue(undefined),
    onCancel: vi.fn(),
  };
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const toggle = (name: string) => fireEvent.click(screen.getByLabelText(name));
const line = (index: number) =>
  screen
    .getByRole('img', { name: 'Motion path' })
    .querySelector(`[data-tween-segment="${index}"]`)!;
afterEach(() => vi.useRealTimers());

it('opens the same saved position track from the Score menus and the keyframe dialog', () => {
  const { project, spanId, spriteId, trackId, sceneId, keys } = flight();
  const onTweenPosition = vi.fn();
  const view = render(
    <StudioScore
      project={project}
      sceneId={sceneId}
      onSelect={vi.fn()}
      onDropCast={vi.fn()}
      selectedSpanId={spanId}
      selectedSpriteId={spriteId}
      onTweenPosition={onTweenPosition}
    />,
  );
  click('Edit Score');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Tweening…' }));
  expect(onTweenPosition).toHaveBeenLastCalledWith(trackId);
  fireEvent.contextMenu(screen.getByRole('button', { name: /Takeoff pose, Plane/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Tweening…' }));
  expect(onTweenPosition).toHaveBeenCalledTimes(2);
  view.unmount();
  render(
    <StudioKeyframeDialog
      project={project}
      request={{
        sceneId,
        spanId,
        origin: 'score',
        sceneFrame: 4,
        keyframeId: keys[0].id,
        property: 'position',
      }}
      close={vi.fn()}
      edit={vi.fn()}
      onTweenPosition={onTweenPosition}
    />,
  );
  click('Tweening…');
  expect(onTweenPosition).toHaveBeenCalledTimes(3);
  expect(onTweenPosition).toHaveBeenLastCalledWith(trackId);
});

it('edits an outgoing segment from the diagram and preserves separate overrides when switching segments', () => {
  const props = flight();
  const original = structuredClone(props.graph);
  render(<StudioPositionTweenDialog {...props} />);
  expect(screen.getByLabelText('Curvature')).toHaveFocus();
  expect(screen.getByLabelText('Continuous at endpoints')).toBeDisabled();
  const before = line(1).getAttribute('points');
  change('Curvature', '1.75');
  expect(line(1)).not.toHaveAttribute('points', before!);
  toggle('Smooth changes');
  fireEvent.click(line(2));
  expect(screen.getByLabelText('Segment')).toHaveValue(props.keys[1].id);
  expect(screen.getByLabelText('Preview frame')).toHaveValue('20');
  toggle('Override curvature');
  change('Segment curvature', '0');
  expect(line(2).getAttribute('points')?.split(' ')).toHaveLength(2);
  change('Segment', props.keys[2].id);
  expect(screen.getByLabelText('Override curvature')).not.toBeChecked();
  change('Segment', props.keys[1].id);
  expect(screen.getByLabelText('Segment curvature')).toHaveValue('0');
  click('Apply tweening');
  expect(props.onSave).toHaveBeenCalledWith({ curvature: 1.75, smoothChanges: true }, [
    { keyframeId: props.keys[1].id, curvature: 0 },
  ]);
  expect(props.graph).toEqual(original);
});

it('joins the ends only on closed paths and shows the updated tangent before saving', () => {
  const props = flight();
  props.keys[3].value = { ...props.keys[0].value };
  render(<StudioPositionTweenDialog {...props} />);
  const start = line(1).getAttribute('points');
  toggle('Continuous at endpoints');
  expect(line(1)).not.toHaveAttribute('points', start!);
  click('Apply tweening');
  expect(props.onSave).toHaveBeenCalledWith({ curvature: 1, continuous: true }, []);
});

it('clears only stored overrides when resetting the track to a straight path', () => {
  const props = flight();
  props.project.tracks![0].keyframes[1].curvature = 0.25;
  render(<StudioPositionTweenDialog {...props} />);
  change('Segment', props.keys[1].id);
  expect(screen.getByLabelText('Segment curvature')).toHaveValue('0.25');
  click('Reset tweening');
  expect(screen.getByLabelText('Curvature')).toHaveValue('0');
  expect(screen.getByLabelText('Override curvature')).not.toBeChecked();
  click('Apply tweening');
  expect(props.onSave).toHaveBeenCalledWith(null, [
    { keyframeId: props.keys[1].id, curvature: null },
  ]);
});

it('samples on the Score clock and pauses playback when scrubbing', () => {
  vi.useFakeTimers();
  const props = flight();
  const { unmount } = render(<StudioPositionTweenDialog {...props} />);
  click('Play preview');
  act(() => vi.advanceTimersByTime(110));
  expect(screen.getByLabelText('Preview frame')).toHaveValue('7');
  change('Preview frame', '29');
  act(() => vi.advanceTimersByTime(120));
  expect(screen.getByLabelText('Preview frame')).toHaveValue('29');
  expect(props.onSave).not.toHaveBeenCalled();
  click('Play preview');
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('follows a tempo change at the absolute Score frame during preview', () => {
  vi.useFakeTimers();
  const props = flight();
  props.project.tempoPoints = [
    { id: crypto.randomUUID(), sceneId: props.sceneId, frame: 5, rate: 0.25 },
  ];
  props.graph = withStudioProject(props.graph, props.project);
  const { unmount } = render(<StudioPositionTweenDialog {...props} />);
  click('Play preview');
  act(() => vi.advanceTimersByTime(110));
  expect(screen.getByLabelText('Preview frame')).toHaveValue('5');
  act(() => vi.advanceTimersByTime(60));
  expect(screen.getByLabelText('Preview frame')).toHaveValue('6');
  unmount();
});

it('retains the draft after failed storage and blocks dismissal while the save is pending', async () => {
  const props = flight();
  let reject!: (error: Error) => void;
  props.onSave.mockImplementationOnce(
    () =>
      new Promise<void>((_, fail) => {
        reject = fail;
      }),
  );
  render(<StudioPositionTweenDialog {...props} />);
  change('Curvature', '1.5');
  click('Apply tweening');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(props.onCancel).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await act(async () => reject(new Error('The saved animation changed.')));
  expect(screen.getByRole('alert')).toHaveTextContent('The saved animation changed.');
  expect(screen.getByLabelText('Curvature')).toHaveValue('1.5');
  click('Apply tweening');
  expect(props.onSave).toHaveBeenCalledTimes(2);
});

it('does not open a stale track as a different animation', () => {
  const props = flight();
  render(<StudioPositionTweenDialog {...props} trackId="missing" />);
  expect(screen.getByRole('status')).toHaveTextContent('Choose a saved position track');
  expect(screen.queryByRole('button', { name: 'Apply tweening' })).toBeNull();
});

it('keeps dense recordings selectable without creating a separate SVG handle for every segment', () => {
  const props = flight();
  props.project.scenes[0].frameCount = 900;
  props.project.spans[0].endFrame = 900;
  const keys = Array.from({ length: 800 }, (_, i) => ({
    id: crypto.randomUUID(),
    frame: i,
    value: { xPx: i, yPx: i % 10 },
  }));
  props.project.tracks![0].keyframes = keys;
  render(<StudioPositionTweenDialog {...props} />);
  const svg = screen.getByRole('img', { name: 'Motion path' });
  expect(svg.querySelectorAll('*').length).toBeLessThan(80);
  expect(svg.querySelector('[data-tween-segment="all"]')).not.toBeNull();
  change('Segment', keys[798].id);
  expect(screen.getByLabelText('Preview frame')).toHaveValue('802');
  expect(screen.getByText('Linear easing · 1 frame')).toBeVisible();
  toggle('Override curvature');
  change('Segment curvature', '0.5');
  click('Apply tweening');
  expect(props.onSave).toHaveBeenCalledWith({ curvature: 1 }, [
    { keyframeId: keys[798].id, curvature: 0.5 },
  ]);
});
