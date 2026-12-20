import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { emptyStudioProject } from '../src/studio/document';
import { StudioScore } from '../src/studio/StudioScore';

const sceneId = 'start';
const dialog = () => within(screen.getByRole('dialog', { name: 'Edit Score frames' }));
function props() {
  const project = emptyStudioProject();
  project.scenes = [
    { id: sceneId, name: 'Opening', frameCount: 60 },
    { id: 'next', name: 'End', frameCount: 10 },
  ];
  project.channels = ['Moon', 'Star', 'Sun'].map((name) => ({
    id: name.toLowerCase(),
    name,
    sceneId,
  }));
  return {
    project,
    sceneId,
    documentSession: 1,
    diagramId: 'one',
    playheadFrame: 7,
    onEditFrames: vi.fn().mockResolvedValue(undefined),
    onSelect: vi.fn(),
    onDropCast: vi.fn(),
    onPreviewFrame: vi.fn(),
    onEditScoreEntry: vi.fn(),
  };
}

const waitForDialog = () => screen.findByRole('dialog', { name: 'Edit Score frames' });
async function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit Score' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Frames…' }));
  await waitForDialog();
}

function change(name: string, value: string) {
  fireEvent.change(dialog().getByLabelText(name), { target: { value } });
}

function selectRow(name: string, label: string) {
  const row = dialog().getByLabelText(name);
  change(name, (within(row).getByRole('option', { name: label }) as HTMLOptionElement).value);
}

async function submit(name: string) {
  await act(async () => {
    fireEvent.click(dialog().getByRole('button', { name }));
  });
}

function rect<T extends Element>(track: T, top: number) {
  vi.spyOn(track as Element, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: top, width: 1080, height: 30 }),
  );
  return track;
}
function ruler() {
  return rect(screen.getByRole('slider', { name: 'Score playhead' }), 0);
}
function pointer(frame: number, y = 15) {
  return {
    clientX: 100 + 18 * frame + 5,
    clientY: y,
    button: 0,
    pointerId: 6,
    pointerType: 'mouse',
  };
}

it('opens whole frames from the playhead with Enter and inserts to its right', async () => {
  const score = props();
  render(<StudioScore {...score} />);
  const slider = ruler();
  slider.focus();
  fireEvent.keyDown(slider, { key: 'ArrowRight' });
  fireEvent.keyDown(slider, { key: 'Enter' });
  await waitForDialog();
  expect(dialog().getByLabelText('First frame')).toHaveValue(8);
  expect(dialog().getByLabelText('Last frame')).toHaveValue(8);
  expect(dialog().getByRole('option', { name: 'Paste Frames' })).toBeDisabled();
  expect(dialog().queryByRole('option', { name: 'Loop selected frames' })).toBeNull();
  change('Frame action', 'insert');
  expect(dialog().getByLabelText('After frame')).toHaveValue(8);
  change('Number of frames', '2.5');
  expect(dialog().getByRole('button', { name: 'Insert Frames' })).toBeDisabled();
  change('Number of frames', '4');
  await submit('Insert Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'insert',
    selection: { sceneId, firstFrame: 8, endFrame: 9 },
    count: 4,
  });
  expect(slider).toHaveFocus();
});

it('loops an inclusive ruler selection without scrubbing or editing and restores keyboard focus', async () => {
  const score = props();
  const onLoopFrames = vi.fn();
  render(<StudioScore {...score} onLoopFrames={onLoopFrames} />);
  const slider = ruler();
  fireEvent.pointerDown(slider, { ...pointer(12), shiftKey: true });
  fireEvent.pointerUp(slider, pointer(5));
  await waitForDialog();
  change('Frame action', 'loop');
  expect(dialog().getByRole('status')).toHaveTextContent('8 frames · All rows');
  expect(dialog().getByLabelText('Last frame')).toHaveValue(12);
  expect(dialog().queryByLabelText('Shift later frames')).toBeNull();
  await submit('Loop selected frames');
  expect(onLoopFrames).toHaveBeenCalledExactlyOnceWith({ sceneId, firstFrame: 5, endFrame: 13 });
  expect(score.onEditFrames).not.toHaveBeenCalled();
  expect(score.onPreviewFrame).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(slider).toHaveFocus();
});

it('sets a loop across all rows from Edit Score and retains the range after a failed start', async () => {
  const score = props();
  const onLoopFrames = vi.fn().mockRejectedValueOnce(new Error('Stop the previous run.'));
  render(<StudioScore {...score} onLoopFrames={onLoopFrames} />);
  await openMenu();
  change('Frame scope', 'rows');
  change('Frame action', 'loop');
  expect(dialog().queryByLabelText('Frame scope')).toBeNull();
  expect(dialog().queryByLabelText('First row')).toBeNull();
  change('Last frame', '60');
  expect(dialog().getByRole('button', { name: 'Loop selected frames' })).toBeDisabled();
  change('Last frame', '59');
  await submit('Loop selected frames');
  expect(dialog().getByRole('alert')).toHaveTextContent('Stop the previous run.');
  expect(dialog().getByLabelText('Last frame')).toHaveValue(59);
  expect(onLoopFrames).toHaveBeenCalledExactlyOnceWith({ sceneId, firstFrame: 7, endFrame: 60 });
  change('First frame', '59');
  await submit('Loop selected frames');
  expect(onLoopFrames).toHaveBeenLastCalledWith({ sceneId, firstFrame: 59, endFrame: 60 });
  expect(score.onEditFrames).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Edit Score' })).toHaveFocus();
});

it('checks loop bounds against the current scene and uses the latest transport', async () => {
  const score = props();
  const original = vi.fn();
  const current = vi.fn();
  const { rerender } = render(<StudioScore {...score} onLoopFrames={original} />);
  const slider = ruler();
  slider.focus();
  fireEvent.keyDown(slider, { key: 'Enter' });
  await waitForDialog();
  change('Frame action', 'loop');
  change('Last frame', '56');
  rerender(<StudioScore {...score} />);
  expect(dialog().getByRole('button', { name: 'Loop selected frames' })).toBeDisabled();
  const scene = { ...score.project.scenes[0], frameCount: 30 };
  rerender(
    <StudioScore
      {...score}
      project={{ ...score.project, scenes: [scene] }}
      onLoopFrames={current}
    />,
  );
  expect(dialog().getByRole('alert')).toHaveTextContent('Choose a last frame from 7 to 29.');
  change('Last frame', '29');
  await submit('Loop selected frames');
  expect(current).toHaveBeenCalledExactlyOnceWith({ sceneId, firstFrame: 7, endFrame: 30 });
  expect(original).not.toHaveBeenCalled();
});

it('shows the loop on the right scene ruler at each zoom and hides it on clear', () => {
  const score = props();
  const loopRange = { sceneId, firstFrame: 3, endFrame: 10 };
  const { rerender } = render(<StudioScore {...score} loopRange={loopRange} />);
  const slider = screen.getByRole('slider', { name: 'Score playhead' });
  const band = () => slider.querySelector('.studio-score-loop-range');
  expect(band()).toHaveStyle({ left: '54px', width: '126px' });
  expect(slider).toHaveAccessibleDescription(/Loop frames 3 through 9\./);
  fireEvent.change(screen.getByLabelText('Score zoom'), { target: { value: '200' } });
  expect(band()).toHaveStyle({ left: '108px', width: '252px' });
  rerender(<StudioScore {...score} loopRange={{ ...loopRange, sceneId: 'next' }} />);
  expect(band()).toBeNull();
  rerender(<StudioScore {...score} loopRange={{ ...loopRange, endFrame: 61 }} />);
  expect(band()).toBeNull();
  rerender(<StudioScore {...score} />);
  expect(band()).toBeNull();
  expect(slider).not.toHaveAccessibleDescription(/Loop frames/);
});

it('scrubs normally and uses the second mouse-down to select whole frames backwards', async () => {
  const score = props();
  const { container } = render(<StudioScore {...score} />);
  const slider = ruler();
  fireEvent.pointerDown(slider, pointer(12));
  fireEvent.mouseDown(slider, { ...pointer(12), detail: 1 });
  fireEvent.pointerUp(slider, pointer(12));
  expect(score.onPreviewFrame).toHaveBeenLastCalledWith(12);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.pointerDown(slider, pointer(12));
  fireEvent.mouseDown(slider, { ...pointer(12), detail: 2 });
  fireEvent.pointerMove(slider, pointer(5));
  expect(container.querySelector('.studio-score-frame-range')).toHaveStyle({ width: '144px' });
  fireEvent.pointerUp(slider, pointer(5));
  await waitForDialog();
  expect(container.querySelector('.studio-score-frame-range')).toBeNull();
  expect(dialog().getByRole('status')).toHaveTextContent('8 frames · All rows');
  expect(dialog().getByLabelText('First frame')).toHaveValue(5);
  expect(dialog().getByLabelText('Last frame')).toHaveValue(12);
  await submit('Copy Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'copy',
    selection: { sceneId, firstFrame: 5, endFrame: 13 },
    shift: true,
  });
});

it('selects a cell rectangle across channels and effect lanes from either direction', async () => {
  const score = props();
  const { container } = render(<StudioScore {...score} />);
  const tracks = Array.from(container.querySelectorAll('[data-frame-effect],[data-channel-id]'));
  tracks.forEach((track, i) => rect(track, 30 * i));
  const star = container.querySelector('[data-channel-id="star"]')!;
  const moon = container.querySelector('[data-channel-id="moon"]')!;
  const first = pointer(4, star.getBoundingClientRect().top + 10);
  const last = pointer(18, moon.getBoundingClientRect().top + 10);
  fireEvent.pointerDown(star, { ...first, shiftKey: true });
  fireEvent.pointerMove(star, last);
  expect(container.querySelector('.studio-score-frame-range')).toHaveStyle({
    width: '270px',
    height: '60px',
  });
  fireEvent.pointerUp(star, last);
  await waitForDialog();
  expect(dialog().getByLabelText('First row')).toHaveDisplayValue('Moon');
  expect(dialog().getByLabelText('Last row')).toHaveDisplayValue('Star');
  selectRow('First row', 'Tempo');
  change('Frame action', 'cut');
  fireEvent.click(dialog().getByLabelText('Shift later frames'));
  await submit('Cut Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'cut',
    selection: {
      sceneId,
      firstFrame: 4,
      endFrame: 19,
      effects: ['tempo', 'palette', 'transition', 'audio'],
      channelIds: ['moon', 'star'],
    },
    shift: false,
  });
  expect(score.onPreviewFrame).not.toHaveBeenCalled();
});

it('cancels a range selection on Escape or pointer cancel and ignores other pointers', () => {
  const score = props();
  const { container } = render(<StudioScore {...score} />);
  const slider = ruler();
  for (const escape of [true, false]) {
    fireEvent.pointerDown(slider, { ...pointer(2), shiftKey: true });
    fireEvent.pointerUp(slider, { ...pointer(5), pointerId: 8 });
    expect(container.querySelector('.studio-score-frame-range')).not.toBeNull();
    if (escape) fireEvent.keyDown(slider, { key: 'Escape' });
    else fireEvent.pointerCancel(slider, pointer(5));
    fireEvent.pointerUp(slider, pointer(6));
    expect(container.querySelector('.studio-score-frame-range')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  }
  expect(score.onPreviewFrame).not.toHaveBeenCalled();
  expect(score.onEditFrames).not.toHaveBeenCalled();
});

it('copies a single effect row from Edit Score and clears invalid ranges when corrected', async () => {
  const score = props();
  render(<StudioScore {...score} effectsLanesHidden />);
  await openMenu();
  change('Frame scope', 'rows');
  selectRow('First row', 'Frame code');
  selectRow('Last row', 'Frame code');
  change('Last frame', '5');
  expect(dialog().getByRole('alert')).toHaveTextContent('last frame');
  expect(dialog().getByRole('button', { name: 'Copy Frames' })).toBeDisabled();
  change('Last frame', '10');
  expect(dialog().queryByRole('alert')).toBeNull();
  await submit('Copy Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'copy',
    selection: { sceneId, firstFrame: 7, endFrame: 11, effects: ['frameCode'] },
    shift: true,
  });
});

it('allows appending and validates overwrite bounds and destination channels on paste', async () => {
  const score = props();
  render(<StudioScore {...score} frameClipboard={{ count: 10, channelCount: 2, whole: false }} />);
  await openMenu();
  change('Frame action', 'paste');
  change('Paste at frame', '60');
  selectRow('First destination channel', 'Sun');
  expect(dialog().getByRole('alert')).toHaveTextContent('enough sprite channels');
  selectRow('First destination channel', 'Star');
  expect(dialog().getByRole('button', { name: 'Paste Frames' })).toBeEnabled();
  fireEvent.click(dialog().getByLabelText('Shift later frames'));
  change('Paste at frame', '51');
  expect(dialog().getByRole('alert')).toHaveTextContent('do not fit');
  change('Paste at frame', '50');
  await submit('Paste Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'paste',
    sceneId,
    frame: 50,
    channelId: 'star',
    shift: false,
  });
});

it('allows fitting only the remaining empty frames without relaxing the start or channel bounds', async () => {
  const score = props();
  render(<StudioScore {...score} frameClipboard={{ count: 10, channelCount: 2, whole: false }} />);
  await openMenu();
  change('Frame action', 'paste');
  expect(dialog().queryByLabelText('Fit empty frames only')).toBeNull();
  fireEvent.click(dialog().getByLabelText('Shift later frames'));
  change('Paste at frame', '57');
  expect(dialog().getByRole('alert')).toHaveTextContent('do not fit');
  fireEvent.click(dialog().getByLabelText('Fit empty frames only'));
  expect(dialog().getByRole('status')).toHaveTextContent('Up to 3 frames · Copied rows');
  expect(dialog().getByRole('status')).toHaveTextContent(
    'first occupied frame in any destination row',
  );
  change('Paste at frame', '60');
  expect(dialog().getByRole('alert')).toHaveTextContent('Choose a frame from 0 to 59');
  expect(dialog().getByRole('button', { name: 'Paste Frames' })).toBeDisabled();
  change('Paste at frame', '59');
  expect(dialog().getByRole('status')).toHaveTextContent('Up to 1 frame · Copied rows');
  selectRow('First destination channel', 'Sun');
  expect(dialog().getByRole('alert')).toHaveTextContent('enough sprite channels');
  selectRow('First destination channel', 'Star');
  await submit('Paste Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'paste',
    sceneId,
    frame: 59,
    channelId: 'star',
    shift: false,
    truncate: true,
  });
});

it('limits the fit preview to the clipboard length and omits truncation when shifting again', async () => {
  const score = props();
  render(<StudioScore {...score} frameClipboard={{ count: 4, channelCount: 3, whole: true }} />);
  await openMenu();
  change('Frame action', 'paste');
  fireEvent.click(dialog().getByLabelText('Shift later frames'));
  fireEvent.click(dialog().getByLabelText('Fit empty frames only'));
  expect(dialog().getByRole('status')).toHaveTextContent('Up to 4 frames · All rows');
  fireEvent.click(dialog().getByLabelText('Shift later frames'));
  expect(dialog().queryByLabelText('Fit empty frames only')).toBeNull();
  expect(dialog().getByRole('status')).not.toHaveTextContent('Up to');
  change('Paste at frame', '60');
  await submit('Paste Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'paste',
    sceneId,
    frame: 60,
    shift: true,
  });
});

it('freezes the reviewed edit across rerenders and keeps rejected entries open for correction', async () => {
  const score = props();
  const { rerender } = render(<StudioScore {...score} />);
  score.onEditFrames.mockRejectedValueOnce(new Error('The saved frames changed.'));
  await openMenu();
  change('Frame action', 'delete');
  change('Last frame', '11');
  const next = vi.fn();
  rerender(<StudioScore {...score} onEditFrames={next} />);
  await submit('Delete Frames');
  expect(next).not.toHaveBeenCalled();
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'delete',
    selection: { sceneId, firstFrame: 7, endFrame: 12 },
    shift: true,
  });
  expect(dialog().getByRole('alert')).toHaveTextContent('The saved frames changed.');
  expect(dialog().getByLabelText('Last frame')).toHaveValue(11);
  change('Last frame', '9');
  expect(dialog().queryByRole('alert')).toBeNull();
  rerender(<StudioScore {...score} documentSession={2} />);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('closes on scene or diagram change and never offers authoring when read-only', async () => {
  const score = props();
  const { rerender } = render(<StudioScore {...score} />);
  fireEvent.doubleClick(ruler(), pointer(10));
  await waitForDialog();
  expect(dialog().getByLabelText('First frame')).toHaveValue(10);
  rerender(<StudioScore {...score} sceneId="next" />);
  expect(screen.queryByRole('dialog')).toBeNull();
  await openMenu();
  rerender(<StudioScore {...score} sceneId="next" diagramId="two" />);
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(<StudioScore {...score} onEditFrames={undefined} />);
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'Enter' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit Score' })).toBeNull();
});

it('opens a cell menu on its own row and uses that channel when pasting', async () => {
  const score = props();
  const { container } = render(
    <StudioScore
      {...score}
      onPasteSprites={vi.fn()}
      frameClipboard={{ count: 3, channelCount: 1, whole: false }}
    />,
  );
  const target = rect(container.querySelector('[data-channel-id="sun"]')!, 132);
  fireEvent.contextMenu(target, pointer(9, 147));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Frames…' }));
  await waitForDialog();
  expect(dialog().getByLabelText('First frame')).toHaveValue(9);
  expect(dialog().getByLabelText('First row')).toHaveDisplayValue('Sun');
  expect(dialog().getByLabelText('Last row')).toHaveDisplayValue('Sun');
  change('Frame action', 'paste');
  await submit('Paste Frames');
  expect(score.onEditFrames).toHaveBeenCalledExactlyOnceWith({
    kind: 'paste',
    sceneId,
    frame: 9,
    channelId: 'sun',
    shift: true,
  });
});

it('preserves the ruler position between clicks when preview controls grow', () => {
  const score = props();
  const widget = (preview?: number) => (
    <div className="studio-score-workspace">
      <StudioScore {...score} previewFrame={preview} />
    </div>
  );
  const { container, rerender } = render(widget());
  const workspace = container.querySelector<HTMLElement>('.studio-score-workspace')!;
  const slider = screen.getByRole('slider');
  const box = vi
    .spyOn(slider, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ x: 100, y: 45 }));
  workspace.scrollTop = 13;
  fireEvent.pointerDown(slider, pointer(5, 60));
  box.mockReturnValue(DOMRect.fromRect({ x: 100, y: 80 }));
  rerender(widget(5));
  expect(workspace.scrollTop).toBe(48);
  fireEvent.pointerUp(slider, pointer(5, 60));
  rerender(widget(6));
  expect(workspace.scrollTop).toBe(48);
});
