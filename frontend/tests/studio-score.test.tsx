import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioScore } from '../src/studio/StudioScore';
import { emptyStudioProject } from '../src/studio/document';
import { studioCastDragType } from '../src/studio/StudioCastPanel';

const sceneId = 'opening';
const firstTrack = 'channel-one';
const nextTrack = 'channel-two';
const firstSpan = 'span-one';
const spriteId = 'sprite-whiteboard';

function scoreProps() {
  const project = emptyStudioProject();
  project.scenes = [{ id: sceneId, name: 'Opening', frameCount: 60 }];
  project.channels = [
    { id: firstTrack, name: 'Channel one', sceneId },
    { id: nextTrack, name: 'Channel two', sceneId },
  ];
  project.cast = [
    { id: 'cast-whiteboard', name: 'Whiteboard', content: { kind: 'text', text: 'Preview' } },
  ];
  project.sprites = [
    {
      id: spriteId,
      castId: 'cast-whiteboard',
      name: 'Whiteboard',
      transform: { xPx: 42, yPx: 16, widthPx: 20, heightPx: 35, rotationRad: 0 },
      opacity: 1,
    },
  ];
  project.spans = [
    { id: firstSpan, channelId: firstTrack, spriteId, firstFrame: 5, endFrame: 12 },
    { id: 'span-later', channelId: firstTrack, spriteId, firstFrame: 12, endFrame: 14 },
  ];
  return {
    project,
    sceneId,
    onSelect: vi.fn(),
    onAddChannel: vi.fn(),
    onUpdateSpan: vi.fn(),
    onDropCast: vi.fn(),
  };
}

function mockTrackBounds(container: HTMLElement, channel: string, top: number) {
  const track = container.querySelector(`[data-channel-id="${channel}"]`)!;
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: top, width: 1080, height: 32 }),
  );
  return track;
}

it('renders adjacent half-open spans and selects the same sprite as Stage', () => {
  const props = scoreProps();
  const { rerender } = render(<StudioScore {...props} />);
  const first = screen.getByRole('button', {
    name: /whiteboard, channel one, frames 5 through 11/i,
  });
  const later = screen.getByRole('button', {
    name: /whiteboard, channel one, frames 12 through 13/i,
  });
  expect(first.parentElement).toHaveStyle({ left: '90px', width: '126px' });
  expect(later.parentElement).toHaveStyle({ left: '216px', width: '36px' });
  fireEvent.click(first);
  expect(props.onSelect).toHaveBeenLastCalledWith(spriteId, firstSpan);
  rerender(<StudioScore {...props} selectedSpriteId={spriteId} selectedSpanId="span-later" />);
  expect(first).toHaveAttribute('aria-pressed', 'false');
  expect(later).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('spinbutton', { name: 'First frame' })).toHaveValue(12);
  expect(screen.getByRole('spinbutton', { name: 'End frame (exclusive)' })).toHaveValue(14);
  fireEvent.click(screen.getByRole('button', { name: 'Add channel' }));
  expect(props.onAddChannel).toHaveBeenCalledOnce();
});

it('previews a pointer move and commits one timed range in the targeted channel', () => {
  const props = scoreProps();
  const { container } = render(<StudioScore {...props} />);
  mockTrackBounds(container, firstTrack, 100);
  const target = mockTrackBounds(container, nextTrack, 132);
  const block = screen.getByRole('button', { name: /frames 5 through 11/ });
  const original = structuredClone(props.project);
  fireEvent.pointerDown(block, { pointerId: 7, button: 0, clientX: 208, clientY: 115 });
  fireEvent.pointerMove(block, { pointerId: 7, clientX: 262, clientY: 148 });
  expect(target.querySelector('.studio-score-span-preview')).toHaveStyle({
    left: '144px',
    width: '126px',
  });
  expect(props.onUpdateSpan).not.toHaveBeenCalled();
  fireEvent.pointerUp(block, { pointerId: 7, clientX: 262, clientY: 148 });
  expect(props.onUpdateSpan).toHaveBeenCalledExactlyOnceWith(firstSpan, {
    channelId: nextTrack,
    firstFrame: 8,
    endFrame: 15,
  });
  expect(container.querySelector('.studio-score-span-preview')).toBeNull();
  expect(props.project).toEqual(original);
});

it('resizes whole-frame boundaries without changing channels and cancels abandoned drags', () => {
  const props = scoreProps();
  const { container } = render(<StudioScore {...props} />);
  mockTrackBounds(container, firstTrack, 100);
  mockTrackBounds(container, nextTrack, 132);
  const block = screen.getByRole('button', { name: /frames 5 through 11/ }).parentElement!;
  const start = block.querySelector('.studio-score-grip-start')!;
  const end = block.querySelector('.studio-score-grip-end')!;
  fireEvent.pointerDown(start, { pointerId: 1, button: 0, clientX: 190, clientY: 113 });
  fireEvent.pointerUp(start, { pointerId: 1, clientX: 390, clientY: 147 });
  expect(props.onUpdateSpan).toHaveBeenLastCalledWith(firstSpan, {
    channelId: firstTrack,
    firstFrame: 11,
    endFrame: 12,
  });
  fireEvent.pointerDown(end, { pointerId: 2, button: 0, clientX: 316, clientY: 113 });
  fireEvent.pointerMove(end, { pointerId: 2, clientX: 352, clientY: 113 });
  expect(container.querySelector('.studio-score-span-preview')).toBeInTheDocument();
  fireEvent.pointerCancel(end, { pointerId: 2, clientX: 352, clientY: 113 });
  expect(props.onUpdateSpan).toHaveBeenCalledOnce();
  expect(container.querySelector('.studio-score-span-preview')).toBeNull();
});

it('submits one explicit range from a selected sprite and supports keyboard moves', () => {
  const props = scoreProps();
  render(<StudioScore {...props} selectedSpriteId={spriteId} />);
  const form = screen.getByRole('form', { name: 'Selected Score span' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Channel' }), {
    target: { value: nextTrack },
  });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'First frame' }), {
    target: { value: '24' },
  });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'End frame (exclusive)' }), {
    target: { value: '30' },
  });
  expect(props.onUpdateSpan).not.toHaveBeenCalled();
  fireEvent.submit(form);
  expect(props.onUpdateSpan).toHaveBeenCalledExactlyOnceWith(firstSpan, {
    channelId: nextTrack,
    firstFrame: 24,
    endFrame: 30,
  });
  const block = screen.getByRole('button', { name: /frames 5 through 11/ });
  fireEvent.keyDown(block, { key: 'ArrowDown' });
  expect(props.onSelect).toHaveBeenLastCalledWith(spriteId, firstSpan);
  expect(props.onUpdateSpan).toHaveBeenLastCalledWith(firstSpan, {
    channelId: nextTrack,
    firstFrame: 5,
    endFrame: 12,
  });
  fireEvent.keyDown(block, { key: 'ArrowRight' });
  expect(props.onUpdateSpan).toHaveBeenLastCalledWith(firstSpan, {
    channelId: firstTrack,
    firstFrame: 6,
    endFrame: 13,
  });
});

it('places a dragged Cast original at the zero-based frame within its channel', () => {
  const props = scoreProps();
  const { container } = render(<StudioScore {...props} />);
  const target = mockTrackBounds(container, nextTrack, 132);
  const transfer = {
    types: [studioCastDragType],
    dropEffect: 'none',
    getData: vi.fn(() => 'cast-whiteboard'),
  };
  const drag = (type: 'dragover' | 'drop') => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 408 });
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    fireEvent(target, event);
  };
  drag('dragover');
  expect(transfer.dropEffect).toBe('copy');
  expect(target.querySelector('.studio-score-cast-target')).toHaveStyle({ left: '306px' });
  drag('drop');
  expect(transfer.getData).toHaveBeenCalledExactlyOnceWith(studioCastDragType);
  expect(props.onDropCast).toHaveBeenCalledExactlyOnceWith('cast-whiteboard', {
    channelId: nextTrack,
    firstFrame: 17,
  });
  expect(target.querySelector('.studio-score-cast-target')).toBeNull();
});
