import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { emptyStudioProject } from '../src/studio/document';
import { withStudioProject } from '../src/studio/authoring';
import { StudioScore } from '../src/studio/StudioScore';
import StudioSpaceToTime from '../src/studio/StudioSpaceToTime';

function poses() {
  const uuid = () => crypto.randomUUID();
  const project = emptyStudioProject(),
    sceneId = uuid();
  project.scenes = [{ id: sceneId, name: 'Flight', frameCount: 200 }];
  project.stageFrame = { background: '#fff4db', widthPx: 640, heightPx: 360 };
  for (const [i, name] of ['Takeoff', 'Flight', 'Landing'].entries()) {
    const channelId = uuid(),
      castId = uuid(),
      spriteId = uuid();
    project.cast.push({
      id: castId,
      name: name + ' art',
      content: {
        kind: 'shape',
        shape: i === 1 ? 'ellipse' : 'rectangle',
        style: { fill: ['#f85e48', '#30bda1', '#3776fc'][i], stroke: '#192240', strokeWidthPx: 2 },
      },
    });
    project.sprites.push({
      id: spriteId,
      name: name + ' pose',
      castId,
      opacity: 1,
      transform: {
        xPx: 20 + i * 180,
        yPx: i === 1 ? 10 : 150,
        widthPx: i === 2 ? 130 : 86,
        heightPx: 86,
        rotationRad: i === 2 ? 0.25 : 0,
      },
    });
    project.channels.push({ id: channelId, name: 'Channel ' + (i + 1), sceneId });
    project.spans.push({
      id: uuid(),
      channelId,
      spriteId,
      firstFrame: 4,
      endFrame: 4 + (i + 1) * 3,
    });
  }
  const graph = withStudioProject(blankGraph('Motion', 'freeform'), project);
  const spanIds = project.spans.map((span) => span.id).reverse();
  return {
    graph,
    sceneId,
    project,
    spanIds,
    onSave: vi.fn().mockResolvedValue(undefined),
    onCancel: vi.fn(),
  };
}

function score() {
  const { project, spanIds, sceneId } = poses();
  const onSpaceToTime = vi.fn();
  const props = {
    project,
    sceneId,
    onSelect: vi.fn(),
    onEditSpans: vi.fn(),
    onDropCast: vi.fn(),
    onSpaceToTime,
    onSpanSelectionChange: vi.fn(),
    spanSelection: { sceneId, primaryId: spanIds[0], ids: spanIds },
  };
  const view = render(<StudioScore {...props} />);
  return { props, ...view };
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const action = () => screen.getByRole('menuitem', { name: 'Space to Time…' });
const preview = () => screen.getByRole('img', { name: 'Motion preview' });
afterEach(() => vi.useRealTimers());

it('opens Space to Time from Edit Score and the selected span context menu only for multi-selection', () => {
  const { props, rerender } = score();
  click('Edit Score');
  fireEvent.click(action());
  expect(props.onSpaceToTime).toHaveBeenLastCalledWith(props.spanSelection.ids);
  const span = screen.getByRole('button', { name: /Takeoff pose, Channel 1/ });
  fireEvent.contextMenu(span);
  fireEvent.click(action());
  expect(props.onSpaceToTime).toHaveBeenCalledTimes(2);
  rerender(<StudioScore {...props} scoreSequenceSaving />);
  fireEvent.contextMenu(span);
  expect(action()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(action());
  expect(props.onSpaceToTime).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(action(), { key: 'Escape' });
  rerender(
    <StudioScore
      {...props}
      selectedSpanId={props.spanSelection.ids[0]}
      spanSelection={undefined}
    />,
  );
  click('Edit Score');
  expect(screen.queryByRole('menuitem', { name: 'Space to Time…' })).toBeNull();
});

it('previews in channel order, preserves original lengths and leaves the source untouched', () => {
  const props = poses();
  const original = structuredClone(props.graph);
  render(<StudioSpaceToTime {...props} />);
  expect(screen.getByRole('dialog', { name: 'Space to Time' })).toBeVisible();
  expect(screen.getByLabelText('Separation (frames)')).toHaveFocus();
  expect(screen.getByLabelText('Exposure')).toHaveValue('original');
  const rows = within(screen.getByRole('table', { name: 'Source order' })).getAllByRole('row');
  expect(rows[1]).toHaveTextContent('Takeoff pose');
  expect(rows[1]).toHaveTextContent('4–6');
  expect(rows[2]).toHaveTextContent('7–12');
  expect(rows[3]).toHaveTextContent('13–21');
  expect(preview().querySelector('rect')).toHaveAttribute('fill', '#f85e48');
  click('Preview step 2');
  expect(screen.getByLabelText('Preview frame')).toHaveValue('7');
  expect(preview().querySelector('ellipse')).toHaveAttribute('fill', '#30bda1');
  click('Preview step 3');
  expect(preview().querySelector('rect')).toHaveAttribute('width', '128');
  click('Space to Time');
  expect(props.onSave).toHaveBeenCalledWith({
    sceneId: props.sceneId,
    spanIds: props.spanIds,
    separation: 0,
  });
  expect(props.graph).toEqual(original);
});

it('samples the converted Score between exposures and changes Cast exactly on the next pose', () => {
  const props = poses();
  render(<StudioSpaceToTime {...props} />);
  change('Exposure', 'fixed');
  expect(screen.getByLabelText('Frames per step')).toHaveValue(1);
  change('Separation (frames)', '3');
  expect(screen.getByText('9 Score frames · 0.30 s at 30 fps')).toBeVisible();
  change('Preview frame', '6');
  expect(preview().querySelector('[data-preview-cast]')).toHaveAttribute(
    'transform',
    expect.stringContaining('translate(153 123)'),
  );
  expect(preview().querySelector('rect')).toHaveAttribute('fill', '#f85e48');
  change('Preview frame', '8');
  expect(preview().querySelector('ellipse')).toHaveAttribute('fill', '#30bda1');
  click('Space to Time');
  expect(props.onSave).toHaveBeenCalledWith({
    sceneId: props.sceneId,
    spanIds: props.spanIds,
    separation: 3,
    exposure: 1,
  });
});

it('pauses and resumes the local preview without starting a movie', () => {
  vi.useFakeTimers();
  const props = poses();
  const { unmount } = render(<StudioSpaceToTime {...props} />);
  click('Play preview');
  act(() => vi.advanceTimersByTime(110));
  expect(preview().querySelector('ellipse')).toBeInTheDocument();
  click('Pause preview');
  act(() => vi.advanceTimersByTime(300));
  expect(preview().querySelector('ellipse')).toBeInTheDocument();
  expect(props.onSave).not.toHaveBeenCalled();
  click('Play preview');
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps edits after failed storage and blocks invalid values and duplicate saves', async () => {
  const props = poses();
  let reject!: (error: Error) => void;
  props.onSave.mockImplementationOnce(
    () =>
      new Promise<void>((_, fail) => {
        reject = fail;
      }),
  );
  render(<StudioSpaceToTime {...props} />);
  change('Separation (frames)', '-1');
  expect(screen.getByRole('button', { name: 'Space to Time' })).toBeDisabled();
  change('Separation (frames)', '5');
  change('Exposure', 'fixed');
  change('Frames per step', '0');
  expect(screen.getByRole('alert')).toHaveTextContent(/one whole frame/);
  change('Frames per step', '2');
  click('Space to Time');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(props.onCancel).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await act(async () => reject(new Error('The saved selection changed.')));
  expect(screen.getByRole('alert')).toHaveTextContent('The saved selection changed.');
  expect(screen.getByLabelText('Frames per step')).toHaveValue(2);
  expect(screen.getByLabelText('Separation (frames)')).toHaveValue(5);
  click('Space to Time');
  expect(props.onSave).toHaveBeenCalledTimes(2);
});

it('shows why a locked selection is ineligible before saving', () => {
  const props = poses();
  props.project.sprites[0].locked = true;
  render(<StudioSpaceToTime {...props} />);
  expect(screen.getByRole('alert')).toHaveTextContent(/unlocked/);
  expect(screen.getByRole('button', { name: 'Space to Time' })).toBeDisabled();
  click('Cancel');
  expect(props.onCancel).toHaveBeenCalledOnce();
});
