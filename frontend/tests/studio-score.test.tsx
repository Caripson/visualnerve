import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { StudioSpanRangeEdit } from '../src/studio/authoring';
import { StudioScore } from '../src/studio/StudioScore';
import { StudioPlayerScoreReview } from '../src/studio/StudioPlayerPlaybackReview';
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
    onEditChannel: vi.fn().mockResolvedValue(undefined),
    onEditSpans: vi.fn().mockResolvedValue(undefined),
    onDropCast: vi.fn(),
    onPreviewFrame: vi.fn(),
    onSelectFrameBehavior: vi.fn(),
  };
}

function expectedEdit(props: ReturnType<typeof scoreProps>, edits: StudioSpanRangeEdit[]) {
  return {
    sceneId,
    originals: edits.map(({ spanId }) => props.project.spans.find(({ id }) => id === spanId)),
    edits,
  };
}

function mockTrackBounds(container: HTMLElement, channel: string, top: number) {
  const track = container.querySelector(`[data-channel-id="${channel}"]`)!;
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: top, width: 1080, height: 32 }),
  );
  return track;
}

it('renders adjacent half-open spans and selects the same sprite as Stage', async () => {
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
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add channel' }));
  });
  expect(props.onEditChannel).toHaveBeenCalledExactlyOnceWith({
    kind: 'add',
    id: expect.any(String),
    sceneId,
  });
});

it('opens editing from a keyframe marker or the current playhead in the selected span', () => {
  const props = scoreProps();
  props.project.tracks = [
    {
      id: 'position',
      spanId: firstSpan,
      property: 'position',
      keyframes: [{ id: 'position-at-eight', frame: 3, value: { xPx: 42, yPx: 16 } }],
    },
    {
      id: 'rotation',
      spanId: 'span-later',
      property: 'rotation',
      keyframes: [{ id: 'rotation-at-twelve', frame: 0, value: Math.PI }],
    },
  ];
  const onEditKeyframe = vi.fn();
  const { rerender } = render(
    <StudioScore
      {...props}
      selectedSpanId={firstSpan}
      previewFrame={8}
      onEditKeyframe={onEditKeyframe}
    />,
  );
  const lane = screen.getByRole('group', { name: 'Position keyframes for Whiteboard' });
  const point = within(lane).getByRole('button', { name: 'Edit Position keyframe at frame 8' });
  expect(point).toHaveStyle({ left: '144px' });
  expect(screen.queryByRole('group', { name: 'Rotation keyframes for Whiteboard' })).toBeNull();
  fireEvent.click(point);
  expect(point).toHaveAttribute('aria-pressed', 'true');
  expect(onEditKeyframe).toHaveBeenLastCalledWith(firstSpan, 'position', 'position-at-eight', 8);
  fireEvent.click(screen.getByRole('button', { name: 'Edit keyframe at frame 8' }));
  expect(onEditKeyframe).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByRole('combobox', { name: 'Score keyframe property' }), {
    target: { value: 'opacity' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add keyframe at frame 8' }));
  expect(onEditKeyframe).toHaveBeenLastCalledWith(firstSpan, 'opacity', undefined, 8);
  expect(props.onPreviewFrame).not.toHaveBeenCalled();

  rerender(
    <StudioScore
      {...props}
      selectedSpanId={firstSpan}
      previewFrame={12}
      onEditKeyframe={onEditKeyframe}
    />,
  );
  expect(screen.getByRole('button', { name: 'Add keyframe at frame 12' })).toBeDisabled();
});

it('reveals the Stage-selected position keyframe when a Score audio clip was selected', () => {
  const props = scoreProps();
  props.project.audioClips = [
    {
      id: 'audio-clip',
      name: 'Narration',
      sceneId,
      castId: 'narration-cast',
      firstFrame: 5,
      endFrame: 12,
      volume: 1,
    },
  ];
  props.project.tracks = [
    {
      id: 'position',
      spanId: firstSpan,
      property: 'position',
      keyframes: [{ id: 'position-at-eight', frame: 3, value: { xPx: 42, yPx: 16 } }],
    },
  ];
  const score = {
    ...props,
    selectedSpanId: firstSpan,
    onEditKeyframe: vi.fn(),
    onKeyframeSelectionChange: vi.fn(),
  };
  const { rerender } = render(<StudioScore {...score} />);
  const narration = screen.getByRole('button', { name: 'Audio clip Narration, frames 5 to 12' });
  fireEvent.click(narration);
  expect(narration).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: 'Edit Position keyframe at frame 8' })).toBeNull();

  rerender(
    <StudioScore
      {...score}
      keyframeSelection={{
        origin: 'stage',
        sceneId,
        spanId: firstSpan,
        keyframeId: 'position-at-eight',
      }}
    />,
  );
  const keyframe = screen.getByRole('button', { name: 'Edit Position keyframe at frame 8' });
  expect(keyframe).toHaveAttribute('aria-pressed', 'true');
  expect(narration).toHaveAttribute('aria-pressed', 'false');
  expect(score.onEditKeyframe).not.toHaveBeenCalled();
  expect(keyframe).not.toHaveFocus();

  fireEvent.click(narration);
  expect(narration).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: 'Edit Position keyframe at frame 8' })).toBeNull();
});

it('retimes a keyframe only after drop, preserves keyboard focus and cancels abandoned drags', () => {
  const props = scoreProps();
  props.project.tracks = [
    {
      id: 'position',
      spanId: firstSpan,
      property: 'position',
      keyframes: [
        { id: 'first', frame: 0, value: { xPx: 42, yPx: 16 } },
        { id: 'second', frame: 3, value: { xPx: 48, yPx: 16 } },
      ],
    },
  ];
  const onMoveKeyframe = vi.fn();
  const onEditKeyframe = vi.fn();
  const { container } = render(
    <StudioScore
      {...props}
      selectedSpanId={firstSpan}
      onEditKeyframe={onEditKeyframe}
      onMoveKeyframe={onMoveKeyframe}
    />,
  );
  const first = screen.getByRole('button', { name: 'Edit Position keyframe at frame 5' });
  fireEvent.pointerDown(first, { pointerId: 2, button: 0, clientX: 90, isPrimary: true });
  fireEvent.pointerMove(first, { pointerId: 2, clientX: 144 });
  expect(container.querySelector('[data-keyframe-preview-frame="8"]')).toHaveAttribute(
    'data-occupied',
    'true',
  );
  expect(onMoveKeyframe).not.toHaveBeenCalled();
  fireEvent.pointerUp(first, { pointerId: 2, clientX: 162 });
  expect(onMoveKeyframe).toHaveBeenCalledExactlyOnceWith('position', 'first', 4);
  expect(onEditKeyframe).not.toHaveBeenCalled();
  expect(container.querySelector('[data-keyframe-preview-frame]')).toBeNull();
  expect(first).toHaveFocus();

  fireEvent.keyDown(first, { key: 'ArrowRight', shiftKey: true });
  expect(onMoveKeyframe).toHaveBeenLastCalledWith('position', 'first', 6);
  fireEvent.pointerDown(first, { pointerId: 3, button: 0, clientX: 90, isPrimary: true });
  fireEvent.pointerMove(first, { pointerId: 3, clientX: 162 });
  fireEvent.keyDown(first, { key: 'Escape' });
  fireEvent.pointerUp(first, { pointerId: 3, clientX: 162 });
  expect(onMoveKeyframe).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[data-keyframe-preview-frame]')).toBeNull();
});

it('toggles channel preview state separately from channel and span selection', () => {
  const props = {
    ...scoreProps(),
    onRemoveChannel: vi.fn(),
    onToggleChannelHidden: vi.fn(),
    onToggleChannelSolo: vi.fn(),
  };
  const { rerender } = render(<StudioScore {...props} />);
  const select = screen.getByRole('button', { name: 'Select channel Channel one' });
  const hide = screen.getByRole('button', { name: 'Hide channel Channel one' });
  const solo = screen.getByRole('button', { name: 'Solo channel Channel one' });
  const secondSolo = screen.getByRole('button', { name: 'Solo channel Channel two' });
  fireEvent.click(select);
  expect(select).toHaveAttribute('aria-pressed', 'true');
  expect(hide).toHaveAttribute('aria-pressed', 'false');
  expect(hide).toHaveAttribute(
    'title',
    'Toggle channel visibility in the Stage editor (Alt/Option-click to solo)',
  );
  expect(solo).toHaveAttribute('aria-pressed', 'false');
  expect(solo).toHaveAttribute('title', 'Solo channel in the Stage editor');

  hide.focus();
  fireEvent.click(hide);
  expect(props.onToggleChannelHidden).toHaveBeenCalledExactlyOnceWith(firstTrack);
  expect(props.onToggleChannelSolo).not.toHaveBeenCalled();
  const hidden = new Set([firstTrack]);
  rerender(<StudioScore {...props} hiddenChannelIds={hidden} />);
  expect(hide).toHaveFocus();
  expect(hide).toHaveAttribute('aria-pressed', 'true');
  expect(hide.parentElement).toHaveAttribute('data-preview-hidden', 'true');
  expect(select).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /frames 5 through 11/ })).toBeVisible();

  fireEvent.click(solo);
  expect(props.onToggleChannelSolo).toHaveBeenCalledExactlyOnceWith(firstTrack);
  rerender(<StudioScore {...props} hiddenChannelIds={hidden} soloChannelId={firstTrack} />);
  expect(solo).toHaveAttribute('aria-pressed', 'true');
  expect(hide).toHaveAttribute('aria-pressed', 'true');
  expect(hide.parentElement).not.toHaveAttribute('data-preview-hidden');
  expect(secondSolo).toHaveAttribute('aria-pressed', 'false');
  expect(secondSolo.parentElement).toHaveAttribute('data-preview-hidden', 'true');

  fireEvent.click(hide, { altKey: true });
  expect(props.onToggleChannelSolo).toHaveBeenNthCalledWith(2, firstTrack);
  expect(props.onToggleChannelHidden).toHaveBeenCalledExactlyOnceWith(firstTrack);
  rerender(<StudioScore {...props} hiddenChannelIds={hidden} />);
  expect(hide.parentElement).toHaveAttribute('data-preview-hidden', 'true');
  expect(secondSolo.parentElement).not.toHaveAttribute('data-preview-hidden');
  expect(props.onSelect).not.toHaveBeenCalled();
  expect(props.onEditSpans).not.toHaveBeenCalled();
  expect(props.onRemoveChannel).not.toHaveBeenCalled();
});

it('previews a pointer move and commits one timed range in the targeted channel', async () => {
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
  expect(props.onEditSpans).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.pointerUp(block, { pointerId: 7, clientX: 262, clientY: 148 });
  });
  expect(props.onEditSpans).toHaveBeenCalledExactlyOnceWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: nextTrack, firstFrame: 8, endFrame: 15 },
    ]),
  });
  expect(container.querySelector('.studio-score-span-preview')).toBeNull();
  expect(props.onPreviewFrame).not.toHaveBeenCalled();
  expect(props.project).toEqual(original);
});

it('resizes whole-frame boundaries without changing channels and cancels abandoned drags', async () => {
  const props = scoreProps();
  const { container } = render(<StudioScore {...props} />);
  mockTrackBounds(container, firstTrack, 100);
  mockTrackBounds(container, nextTrack, 132);
  const block = screen.getByRole('button', { name: /frames 5 through 11/ }).parentElement!;
  const start = block.querySelector('.studio-score-grip-start')!;
  const end = block.querySelector('.studio-score-grip-end')!;
  fireEvent.pointerDown(start, { pointerId: 1, button: 0, clientX: 190, clientY: 113 });
  await act(async () => {
    fireEvent.pointerUp(start, { pointerId: 1, clientX: 390, clientY: 147 });
  });
  expect(props.onEditSpans).toHaveBeenLastCalledWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: firstTrack, firstFrame: 11, endFrame: 12 },
    ]),
  });
  fireEvent.pointerDown(end, { pointerId: 2, button: 0, clientX: 316, clientY: 113 });
  fireEvent.pointerMove(end, { pointerId: 2, clientX: 352, clientY: 113 });
  expect(container.querySelector('.studio-score-span-preview')).toBeInTheDocument();
  fireEvent.pointerCancel(end, { pointerId: 2, clientX: 352, clientY: 113 });
  expect(props.onEditSpans).toHaveBeenCalledOnce();
  expect(container.querySelector('.studio-score-span-preview')).toBeNull();
});

it.each(['ctrlKey', 'metaKey'])(
  'extends a selected sprite through the displayed frame with %s+B, leaving inputs alone',
  async (modifier) => {
    const props = scoreProps();
    props.project.spans.pop();
    const { rerender } = render(
      <StudioScore {...props} selectedSpanId={firstSpan} previewFrame={21} />,
    );
    const ruler = screen.getByRole('slider', { name: 'Score playhead' });
    const input = screen.getByRole('spinbutton', { name: 'First frame' });
    const shortcut = { key: 'b', [modifier]: true };
    expect(fireEvent.keyDown(input, shortcut)).toBe(true);
    expect(fireEvent.keyDown(ruler, { ...shortcut, isComposing: true })).toBe(true);
    fireEvent.keyDown(ruler, { ...shortcut, repeat: true });
    expect(props.onEditSpans).not.toHaveBeenCalled();
    await act(async () => {
      expect(fireEvent.keyDown(ruler, shortcut)).toBe(false);
    });
    expect(props.onEditSpans).toHaveBeenCalledExactlyOnceWith({
      kind: 'range',
      ...expectedEdit(props, [
        { spanId: firstSpan, channelId: firstTrack, firstFrame: 5, endFrame: 22 },
      ]),
    });
    rerender(<StudioScore {...props} selectedSpanId={firstSpan} previewFrame={4} />);
    fireEvent.keyDown(ruler, shortcut);
    expect(props.onEditSpans).toHaveBeenCalledOnce();
    rerender(
      <StudioScore
        {...props}
        selectedSpanId={firstSpan}
        previewFrame={9}
        onEditSpans={undefined}
      />,
    );
    expect(fireEvent.keyDown(ruler, shortcut)).toBe(true);
    expect(props.onEditSpans).toHaveBeenCalledOnce();
  },
);

it('scales a right-edge extension up to the next placement and trims only to the last key', async () => {
  const props = scoreProps();
  props.project.spans[1] = {
    ...props.project.spans[1],
    channelId: nextTrack,
    firstFrame: 16,
    endFrame: 19,
  };
  props.project.tracks = [
    {
      id: 'fade',
      spanId: firstSpan,
      property: 'opacity',
      keyframes: [
        { id: 'last', frame: 4, value: 1 },
        { id: 'first', frame: 0, value: 0 },
      ],
    },
  ];
  const original = structuredClone(props.project);
  const { container } = render(<StudioScore {...props} selectedSpanId={firstSpan} />);
  const grip = container.querySelector('.studio-score-grip-end')!;
  const drag = async (delta: number, last: number, modifier?: 'altKey' | 'ctrlKey' | 'metaKey') => {
    fireEvent.pointerDown(grip, {
      pointerId: 7,
      button: 0,
      clientX: 310,
      clientY: 115,
      ...(modifier && { [modifier]: true }),
    });
    const pointer = { pointerId: 7, clientX: 310 + delta * 18, clientY: 115 };
    fireEvent.pointerMove(grip, pointer);
    expect(container.querySelector('.studio-score-end-preview')).toHaveTextContent(
      `End ${last} · ${last - 4} frames`,
    );
    await act(async () => {
      fireEvent.pointerUp(grip, pointer);
    });
    expect(props.onEditSpans).toHaveBeenLastCalledWith({
      ...(delta > 0 && !modifier
        ? { kind: 'scale', tracks: props.project.tracks }
        : { kind: 'range' }),
      ...expectedEdit(props, [
        { spanId: firstSpan, channelId: firstTrack, firstFrame: 5, endFrame: last + 1 },
      ]),
    });
  };
  await drag(7, 15);
  await drag(7, 15, 'altKey');
  await drag(7, 15, 'ctrlKey');
  await drag(7, 15, 'metaKey');
  await drag(-6, 9);
  expect(props.onEditSpans).toHaveBeenCalledTimes(5);
  expect(props.project).toEqual(original);
});

it('extends a one-frame sprite with Alt and keeps unrelated animation out of the edit', async () => {
  const props = scoreProps();
  const [first, later] = props.project.spans;
  later.endFrame = later.firstFrame + 1;
  props.project.tracks = [
    {
      id: 'fade',
      spanId: first.id,
      property: 'opacity',
      keyframes: [{ id: 'first', frame: 2, value: 0.25 }],
    },
  ];
  render(<StudioScore {...props} selectedSpanId={first.id} />);
  const grip = screen
    .getByRole('button', { name: /frames 12 through 12/ })
    .parentElement!.querySelector('.studio-score-grip-end')!;
  for (const altKey of [true, false]) {
    fireEvent.pointerDown(grip, { pointerId: 7, button: 0, clientX: 332, altKey });
    await act(async () => {
      fireEvent.pointerUp(grip, { pointerId: 7, clientX: 386, altKey });
    });
  }
  const change = {
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: later.id, channelId: firstTrack, firstFrame: 12, endFrame: 16 },
    ]),
  };
  expect(props.onEditSpans.mock.calls).toEqual([[change], [change]]);
});

it('queues Shift+Arrow trims on the committed range and stops at adjacent artwork', async () => {
  const props = scoreProps();
  let release!: () => void;
  props.onEditSpans.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      release = resolve;
    }),
  );
  const { rerender } = render(<StudioScore {...props} selectedSpanId={firstSpan} />);
  const button = screen.getByRole('button', { name: /frames 5 through 11/ });
  fireEvent.keyDown(button, { key: 'ArrowRight', shiftKey: true });
  expect(props.onEditSpans).not.toHaveBeenCalled();
  fireEvent.keyDown(button, { key: 'ArrowLeft', shiftKey: true });
  fireEvent.keyDown(button, { key: 'ArrowLeft', shiftKey: true });
  expect(props.onEditSpans).toHaveBeenCalledExactlyOnceWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: firstTrack, firstFrame: 5, endFrame: 11 },
    ]),
  });
  props.project.spans = [{ ...props.project.spans[0], endFrame: 11 }, props.project.spans[1]];
  rerender(<StudioScore {...props} selectedSpanId={firstSpan} />);
  await act(async () => {
    release();
  });
  expect(props.onEditSpans).toHaveBeenCalledTimes(2);
  expect(props.onEditSpans).toHaveBeenLastCalledWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: firstTrack, firstFrame: 5, endFrame: 10 },
    ]),
  });
});

it('submits one explicit range from a selected sprite and supports keyboard moves', async () => {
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
  expect(props.onEditSpans).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(props.onEditSpans).toHaveBeenCalledExactlyOnceWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: nextTrack, firstFrame: 24, endFrame: 30 },
    ]),
  });
  const block = screen.getByRole('button', { name: /frames 5 through 11/ });
  await act(async () => {
    fireEvent.keyDown(block, { key: 'ArrowDown' });
  });
  expect(props.onSelect).toHaveBeenLastCalledWith(spriteId, firstSpan);
  expect(props.onEditSpans).toHaveBeenLastCalledWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: nextTrack, firstFrame: 5, endFrame: 12 },
    ]),
  });
  await act(async () => {
    fireEvent.keyDown(block, { key: 'ArrowRight' });
  });
  expect(props.onEditSpans).toHaveBeenLastCalledWith({
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: firstTrack, firstFrame: 6, endFrame: 13 },
    ]),
  });
});

it('offers a separate animation scale for a changed duration on a keyframed span', async () => {
  const props = scoreProps();
  props.project.tracks = [
    {
      id: 'fade',
      spanId: firstSpan,
      property: 'opacity',
      keyframes: [
        { id: 'dim', frame: 0, value: 0.25 },
        { id: 'bright', frame: 6, value: 1 },
      ],
    },
  ];
  const { rerender } = render(<StudioScore {...props} selectedSpanId={firstSpan} />);
  const form = within(screen.getByRole('form', { name: 'Selected Score span' }));
  const firstFrame = form.getByRole('spinbutton', { name: 'First frame' });
  const endFrame = form.getByRole('spinbutton', { name: 'End frame (exclusive)' });
  const animate = form.getByRole('button', { name: 'Scale animation' });
  expect(animate).toBeDisabled();
  fireEvent.change(firstFrame, { target: { value: '6' } });
  fireEvent.change(endFrame, { target: { value: '13' } });
  expect(animate).toBeDisabled();
  fireEvent.change(endFrame, { target: { value: '10' } });

  expect(animate).toBeEnabled();
  await act(async () => {
    fireEvent.click(animate);
  });
  const edits = [{ spanId: firstSpan, channelId: firstTrack, firstFrame: 6, endFrame: 10 }];
  expect(props.onEditSpans).toHaveBeenCalledExactlyOnceWith({
    kind: 'scale',
    ...expectedEdit(props, edits),
    tracks: props.project.tracks,
  });
  fireEvent.change(firstFrame, { target: { value: '6' } });
  fireEvent.change(endFrame, { target: { value: '10' } });
  await act(async () => {
    fireEvent.click(form.getByRole('button', { name: 'Apply range' }));
  });
  expect(props.onEditSpans).toHaveBeenNthCalledWith(2, {
    kind: 'range',
    ...expectedEdit(props, edits),
  });

  rerender(<StudioScore {...props} selectedSpanId="span-later" />);
  const otherForm = within(screen.getByRole('form', { name: 'Selected Score span' }));
  fireEvent.change(otherForm.getByRole('spinbutton', { name: 'End frame (exclusive)' }), {
    target: { value: '15' },
  });
  expect(otherForm.queryByRole('button', { name: 'Scale animation' })).not.toBeInTheDocument();
});

it('sends an exact Scale delta for all selected spans and keeps group trim separate', async () => {
  const props = scoreProps();
  props.project.tracks = [
    {
      id: 'fade',
      spanId: firstSpan,
      property: 'opacity',
      keyframes: [{ id: 'dim', frame: 0, value: 0.25 }],
    },
  ];
  const { rerender } = render(<StudioScore {...props} selectedSpanId={firstSpan} />);
  fireEvent.click(screen.getByRole('button', { name: /frames 12 through 13/ }), { shiftKey: true });
  rerender(<StudioScore {...props} selectedSpanId="span-later" />);
  const group = within(screen.getByRole('group', { name: 'Selected Score spans' }));
  const scale = group.getByRole('button', { name: 'Apply scale' });
  fireEvent.click(scale);
  expect(props.onEditSpans).not.toHaveBeenCalled();

  fireEvent.change(group.getByRole('combobox', { name: 'Scale edge' }), {
    target: { value: 'end' },
  });
  fireEvent.change(group.getByRole('spinbutton', { name: 'Scale by frames' }), {
    target: { value: '-3' },
  });
  await act(async () => {
    fireEvent.click(scale);
  });
  expect(props.onEditSpans).toHaveBeenCalledExactlyOnceWith({
    kind: 'scale',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: firstTrack, firstFrame: 5, endFrame: 9 },
      { spanId: 'span-later', channelId: firstTrack, firstFrame: 12, endFrame: 11 },
    ]),
    tracks: props.project.tracks,
  });

  fireEvent.change(group.getByRole('combobox', { name: 'Trim edge' }), {
    target: { value: 'end' },
  });
  fireEvent.change(group.getByRole('spinbutton', { name: 'Trim by frames' }), {
    target: { value: '-3' },
  });
  await act(async () => {
    fireEvent.click(group.getByRole('button', { name: 'Apply trim' }));
  });
  expect(props.onEditSpans).toHaveBeenNthCalledWith(2, {
    kind: 'range',
    ...expectedEdit(props, [
      { spanId: firstSpan, channelId: firstTrack, firstFrame: 5, endFrame: 11 },
      { spanId: 'span-later', channelId: firstTrack, firstFrame: 12, endFrame: 13 },
    ]),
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
  expect(props.onPreviewFrame).not.toHaveBeenCalled();
});

it('scrubs exact zero-based frames with pointer capture and renders the live and preview cursors separately', () => {
  const props = scoreProps();
  const { container, rerender } = render(<StudioScore {...props} playheadFrame={31} />);
  const ruler = screen.getByRole('slider', { name: 'Score playhead' });
  vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 80, width: 1080, height: 24 }),
  );
  const original = structuredClone(props.project);
  fireEvent.pointerDown(ruler, { pointerId: 7, button: 0, clientX: 191 });
  fireEvent.pointerMove(ruler, { pointerId: 7, clientX: 193 });
  fireEvent.pointerMove(ruler, { pointerId: 8, clientX: 340 });
  fireEvent.pointerMove(ruler, { pointerId: 7, clientX: 321 });
  fireEvent.pointerUp(ruler, { pointerId: 7, clientX: 1410 });
  fireEvent.pointerMove(ruler, { pointerId: 7, clientX: 110 });
  expect(props.onPreviewFrame.mock.calls).toEqual([[5], [12], [59]]);
  expect(ruler).toHaveFocus();
  rerender(<StudioScore {...props} playheadFrame={31} previewFrame={59} />);
  expect(ruler).toHaveAttribute('aria-valuenow', '59');
  expect(ruler).toHaveAttribute('aria-valuetext', 'Preview frame 59');
  expect(container.querySelector('[data-playhead-frame="31"]')).toHaveStyle({ left: '558px' });
  expect(container.querySelector('[data-preview-frame="59"]')).toHaveStyle({ left: '1062px' });
  expect(props.onSelect).not.toHaveBeenCalled();
  expect(props.onEditSpans).not.toHaveBeenCalled();
  expect(props.project).toEqual(original);
});

it('previews by keyboard and retains the logical scroll position when zoom changes', () => {
  const props = scoreProps();
  const { container } = render(<StudioScore {...props} playheadFrame={20} />);
  const ruler = screen.getByRole('slider', { name: 'Score playhead' });
  fireEvent.keyDown(ruler, { key: 'ArrowRight' });
  fireEvent.keyDown(ruler, { key: 'ArrowRight' });
  fireEvent.keyDown(ruler, { key: 'PageDown' });
  fireEvent.keyDown(ruler, { key: 'End' });
  fireEvent.keyDown(ruler, { key: 'Home' });
  fireEvent.keyDown(ruler, { key: 'ArrowLeft', altKey: true });
  expect(props.onPreviewFrame.mock.calls).toEqual([[21], [22], [12], [59], [0]]);

  const scrollport = screen.getByRole('region', { name: 'Score channels and frames' });
  scrollport.scrollLeft = 100;
  fireEvent.change(screen.getByRole('combobox', { name: 'Score zoom' }), {
    target: { value: '200' },
  });
  expect(scrollport.scrollLeft).toBe(200);
  expect(container.querySelector('[data-playhead-frame="20"]')).toHaveStyle({ left: '720px' });
  const span = screen.getByRole('button', { name: /frames 5 through 11/ });
  expect(span.parentElement).toHaveStyle({ left: '180px', width: '252px' });
  expect(props.onEditSpans).not.toHaveBeenCalled();
});

it('shows frame-aligned, individually selectable marker and cue points alongside frame code', () => {
  const props = scoreProps();
  props.project.channels = [];
  props.project.markers = [
    { id: 'outside', sceneId: 'other', name: 'Other scene', frame: 2 },
    { id: 'first', sceneId, name: 'Open', frame: 5 },
    { id: 'coincident', sceneId, name: 'Start', frame: 5 },
  ];
  props.project.cues = [
    { id: 'wait', sceneId, frame: 9, action: { kind: 'wait', signal: 'queue', markerId: 'first' } },
  ];
  props.project.frameBehaviors = ['a', 'b'].map((id) => ({
    id,
    sceneId,
    frame: 11,
    definitionId: 'example',
    enabled: true,
    parameters: {},
  }));
  render(<StudioScore {...props} />);
  const markers = within(screen.getByRole('group', { name: 'Score markers' }));
  const open = markers.getByRole('button', { name: 'Marker Open at frame 5' });
  const start = markers.getByRole('button', { name: 'Marker Start at frame 5' });
  const cue = screen.getByRole('button', {
    name: 'Cue at frame 9, Wait for queue, then go to Open',
  });
  const code = screen.getByRole('button', { name: 'Frame code at frame 11' });
  expect(markers.queryByRole('button', { name: /Other scene/ })).not.toBeInTheDocument();
  expect(open).toHaveStyle({ left: '90px', top: '0px' });
  expect(start).toHaveStyle({ left: '90px', top: '24px' });
  expect(cue).toHaveStyle({ left: '162px' });
  expect(code).toHaveStyle({ left: '198px' });
  fireEvent.click(start);
  expect(start).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(cue);
  expect(start).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(code);
  expect(props.onPreviewFrame.mock.calls).toEqual([[5], [9]]);
  expect(props.onSelectFrameBehavior).toHaveBeenCalledExactlyOnceWith(11);
  expect(props.onEditSpans).not.toHaveBeenCalled();
});

it('opens Frame code at an exact empty frame or at the current playhead', () => {
  const props = scoreProps();
  render(<StudioScore {...props} playheadFrame={3} previewFrame={21} />);
  const lane = screen.getByRole('group', { name: 'Score frame code' });
  const surface = within(lane).getByRole('button', { name: 'Open frame code on timeline' });
  expect(within(lane).queryByRole('button', { name: /Frame code at frame/ })).toBeNull();
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 0, width: 1080, height: 24 }),
  );
  const selection = { button: 0, pointerId: 1, isPrimary: true, clientX: 100 + 8.5 * 18 };
  fireEvent.pointerDown(surface, selection);
  fireEvent.pointerUp(surface, selection);
  expect(props.onSelectFrameBehavior).toHaveBeenCalledExactlyOnceWith(8);

  surface.focus();
  fireEvent.click(surface);
  fireEvent.keyDown(surface, { key: 'ArrowRight' });
  fireEvent.click(surface);
  expect(props.onSelectFrameBehavior.mock.calls).toEqual([[8], [21], [22]]);
  expect(props.onPreviewFrame).not.toHaveBeenCalled();
});

it('retimes marker and cue points without previewing playback and discards cancelled moves', async () => {
  const props = {
    ...scoreProps(),
    onEditScoreEntry: vi.fn().mockResolvedValue(undefined),
  };
  props.project.markers = [{ id: 'opening-marker', sceneId, name: 'Open', frame: 5 }];
  props.project.cues = [
    { id: 'wait', sceneId, frame: 58, action: { kind: 'wait', signal: 'queue' } },
  ];
  render(<StudioScore {...props} />);
  const marker = screen.getByRole('button', { name: 'Marker Open at frame 5' });
  const cue = screen.getByRole('button', { name: 'Cue at frame 58, Wait for queue' });

  async function nudge(point: HTMLElement, key: string, shiftKey = false) {
    await act(async () => {
      fireEvent.keyDown(point, { key, shiftKey });
    });
  }
  await nudge(marker, 'ArrowRight');
  await nudge(marker, 'ArrowRight', true);
  await nudge(marker, 'ArrowLeft', true);
  await nudge(cue, 'ArrowRight', true);
  const [originalMarker] = props.project.markers;
  const [originalCue] = props.project.cues;
  expect(props.onEditScoreEntry.mock.calls).toEqual([
    ...[6, 15, 0].map((frame) => [
      {
        kind: 'marker',
        move: true,
        edit: { original: originalMarker, point: { ...originalMarker, frame } },
      },
    ]),
    [
      {
        kind: 'cue',
        move: true,
        edit: { original: originalCue, point: { ...originalCue, frame: 59 } },
      },
    ],
  ]);
  props.onEditScoreEntry.mockClear();

  fireEvent.pointerDown(marker, { pointerId: 1, button: 0, clientX: 90, isPrimary: true });
  fireEvent.pointerMove(marker, { pointerId: 1, clientX: 144 });
  expect(marker).toHaveAttribute('data-point-moving', 'true');
  expect(marker).toHaveStyle({ left: '144px' });
  fireEvent.keyDown(marker, { key: 'Escape' });
  fireEvent.pointerUp(marker, { pointerId: 1, clientX: 144 });
  expect(marker).not.toHaveAttribute('data-point-moving');
  expect(marker).toHaveStyle({ left: '90px' });

  fireEvent.pointerDown(cue, { pointerId: 2, button: 0, clientX: 1044, isPrimary: true });
  fireEvent.pointerMove(cue, { pointerId: 2, clientX: 954 });
  expect(cue).toHaveStyle({ left: '954px' });
  fireEvent.pointerCancel(cue, { pointerId: 2 });
  fireEvent.pointerUp(cue, { pointerId: 2, clientX: 954 });
  expect(cue).not.toHaveAttribute('data-point-moving');
  expect(cue).toHaveStyle({ left: '1044px' });
  expect(props.onEditScoreEntry).not.toHaveBeenCalled();

  fireEvent.pointerDown(cue, { pointerId: 3, button: 0, clientX: 1044, isPrimary: true });
  fireEvent.pointerMove(cue, { pointerId: 3, clientX: 954 });
  expect(props.onEditScoreEntry).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.pointerUp(cue, { pointerId: 3, clientX: 954 });
    fireEvent.click(cue, { detail: 1 });
  });
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'cue',
    move: true,
    edit: { original: originalCue, point: { ...originalCue, frame: 53 } },
  });
  expect(cue).toHaveAttribute('aria-pressed', 'true');
  expect(cue).toHaveFocus();
  expect(props.onPreviewFrame).not.toHaveBeenCalled();
  expect(screen.queryByRole('form', { name: 'Edit Score cue' })).not.toBeInTheDocument();
});

it('authors a tempo point at the visible cursor and retains its draft on rejected save', async () => {
  const props = {
    ...scoreProps(),
    onEditScoreEntry: vi
      .fn()
      .mockResolvedValue(undefined)
      .mockRejectedValueOnce(new Error('That frame already has a tempo point.')),
  };
  const { rerender } = render(<StudioScore {...props} playheadFrame={10} previewFrame={14} />);
  const lane = screen.getByRole('group', { name: 'Score tempo' });
  const add = within(lane).getByRole('button', { name: 'Add tempo point at playhead' });
  expect(lane).toBeVisible();
  fireEvent.click(add);
  const dialog = screen.getByRole('dialog', { name: 'Add tempo point' });
  const form = within(dialog).getByRole('form', { name: 'Tempo point' });
  const frame = within(form).getByRole('spinbutton', { name: 'Tempo frame' });
  const rate = within(form).getByRole('combobox', { name: 'Tempo rate' });
  const save = within(form).getByRole('button', { name: 'Save tempo point' });
  expect(frame).toHaveFocus();
  expect(frame).toHaveValue(14);
  expect(rate).toHaveValue('1');
  expect(
    within(rate)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual([
    '0.25× · 7.5 fps',
    '0.5× · 15 fps',
    '1× · 30 fps',
    '1.25× · 37.5 fps',
    '2× · 60 fps',
    '4× · 120 fps',
    'Custom fps',
  ]);
  fireEvent.change(rate, { target: { value: '1.25' } });
  rerender(<StudioScore {...props} playheadFrame={20} previewFrame={23} />);
  expect(frame).toHaveValue(14);
  fireEvent.change(frame, { target: { value: '60' } });
  expect(save).toBeDisabled();
  fireEvent.change(frame, { target: { value: '16' } });
  fireEvent.click(save);
  expect(form).toBeVisible();
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'That frame already has a tempo point.',
  );
  expect(frame).toHaveValue(16);
  expect(rate).toHaveValue('1.25');
  const [submitted] = props.onEditScoreEntry.mock.calls[0];
  expect(submitted).toEqual({
    kind: 'tempo',
    edit: { point: { id: expect.any(String), sceneId, frame: 16, rate: 1.25 } },
  });
  fireEvent.click(save);
  expect(props.onEditScoreEntry).toHaveBeenNthCalledWith(2, submitted);
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(add).toHaveFocus();
});

it('saves a decimal frame rate from Tempo, blocks invalid drafts and reviews the saved speed', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  const { rerender } = render(<StudioScore {...props} previewFrame={14} />);
  const add = screen.getByRole('button', { name: 'Add tempo point at playhead' });
  fireEvent.click(add);
  const rate = screen.getByLabelText('Tempo rate');
  const save = screen.getByRole('button', { name: 'Save tempo point' });
  const wait = screen.getByLabelText('Wait cue');
  expect(screen.queryByLabelText('Frames per second')).toBeNull();
  fireEvent.change(rate, { target: { value: 'custom' } });
  const fps = screen.getByLabelText('Frames per second');
  expect(fps).toHaveValue('30');
  expect(fps).toHaveAttribute('inputmode', 'decimal');
  expect(wait).toBeDisabled();
  for (const value of ['', '0.999', '3000.01', '2e1', '29,9.7', '24fps']) {
    fireEvent.change(fps, { target: { value } });
    expect(fps).toBeInvalid();
    expect(fps).toHaveAccessibleDescription('Enter a frame rate from 1 to 3000 fps.');
    expect(save).toBeDisabled();
    expect(wait).toBeDisabled();
  }
  for (const value of ['1', '3000', '29.97', '29,97']) {
    fireEvent.change(fps, { target: { value } });
    expect(fps).toBeValid();
    expect(save).toBeEnabled();
  }
  fireEvent.change(rate, { target: { value: '1' } });
  expect(wait).toBeEnabled();
  fireEvent.change(rate, { target: { value: 'custom' } });
  expect(screen.getByLabelText('Frames per second')).toHaveValue('29,97');
  fireEvent.click(save);
  await waitFor(() => expect(add).toHaveFocus());
  const point = props.onEditScoreEntry.mock.calls[0][0].edit.point;
  expect(point).toStrictEqual({ id: expect.any(String), sceneId, frame: 14, fps: 29.97 });
  const project = { ...props.project, tempoPoints: [point] };
  rerender(<StudioPlayerScoreReview project={project} />);
  fireEvent.click(screen.getByText('Included Score scenes and timing'));
  expect(await screen.findByRole('list', { name: 'Opening tempo' })).toHaveTextContent(
    'Frame 14 · 29.97 fps',
  );
});

it('reopens a custom fps point, protects pending changes and replaces fps when saving a preset', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  const point = { id: 'cinema', sceneId, frame: 6, fps: 24 };
  props.project.tempoPoints = [point];
  render(<StudioScore {...props} />);
  const mark = screen.getByRole('button', { name: 'Tempo 24 fps at frame 6' });
  fireEvent.click(mark);
  const rate = screen.getByLabelText('Tempo rate');
  const fps = screen.getByLabelText('Frames per second');
  const save = screen.getByRole('button', { name: 'Save tempo point' });
  const wait = screen.getByLabelText('Wait cue');
  expect(rate).toHaveValue('custom');
  expect(fps).toHaveValue('24');
  expect(save).toBeDisabled();
  expect(wait).toBeEnabled();
  fireEvent.change(fps, { target: { value: '25' } });
  expect(wait).toBeDisabled();
  expect(save).toBeEnabled();
  fireEvent.change(fps, { target: { value: '24,0' } });
  expect(wait).toBeEnabled();
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Tempo frame'), { target: { value: '8' } });
  expect(wait).toBeDisabled();
  expect(save).toBeEnabled();
  fireEvent.change(rate, { target: { value: '1.25' } });
  expect(screen.queryByLabelText('Frames per second')).toBeNull();
  fireEvent.click(save);
  await waitFor(() => expect(mark).toHaveFocus());
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'tempo',
    edit: { original: point, point: { id: point.id, sceneId, frame: 8, rate: 1.25 } },
  });
});

it('opens Palette from the timeline and commits a valid fade or cycle with its movie palette', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  const { rerender } = render(<StudioScore {...props} previewFrame={14} />);
  const button = (name: string) => screen.getByRole('button', { name });
  const save = () => button('Save palette point');
  const lane = screen.getByRole('group', { name: 'Score palette' });
  const timeline = within(lane).getByRole('button', { name: 'Add palette point on timeline' });
  fireEvent.click(timeline);
  expect(await screen.findByRole('dialog', { name: 'Add palette point' })).toHaveTextContent(
    'Create a palette in Cast first',
  );
  expect(save()).toBeDisabled();
  fireEvent.click(button('Cancel palette edit'));
  expect(timeline).toHaveFocus();

  const colors = ['#112233', '#667788', '#ddeeff'];
  const palettes = [
    { id: 'day', name: 'Day', content: { kind: 'palette', colors } },
    { id: 'night', name: 'Night', content: { kind: 'palette', colors: [...colors].reverse() } },
  ] as const;
  const project = { ...props.project, cast: [...props.project.cast, ...palettes] };
  rerender(<StudioScore {...props} project={project} previewFrame={14} />);
  const add = button('Add palette point at playhead');
  fireEvent.click(add);
  const number = (name: string) => screen.getByRole('spinbutton', { name });
  const combo = (name: string) => screen.getByRole('combobox', { name });
  const input = (element: HTMLElement, value: string) =>
    fireEvent.change(element, { target: { value } });
  expect(number('Palette frame')).toHaveValue(14);
  expect(combo('Movie palette')).toHaveValue('day');
  expect(combo('Palette')).toHaveValue('night');
  expect(combo('Palette effect')).toHaveValue('switch');
  input(combo('Palette effect'), 'fade');
  input(number('Fade duration (frames)'), '46');
  expect(save()).toBeDisabled();
  input(number('Fade duration (frames)'), '3');
  fireEvent.click(save());
  await waitFor(() => expect(add).toHaveFocus());
  const point = props.onEditScoreEntry.mock.calls[0][0].edit.point;
  expect(point).toEqual({
    id: expect.any(String),
    sceneId,
    frame: 14,
    castId: 'night',
    fadeFrames: 3,
  });
  expect(props.onEditScoreEntry).toHaveBeenLastCalledWith({
    kind: 'palette',
    palettes,
    baseCastId: 'day',
    edit: { point },
  });

  const authored = { ...project, paletteCastId: 'day', palettePoints: [point] };
  rerender(<StudioScore {...props} project={authored} />);
  const saved = button('Palette Night at frame 14, fade');
  fireEvent.click(saved);
  expect(screen.getByRole('dialog', { name: 'Edit palette point' })).toBeVisible();
  expect(save()).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Clear movie palette' })).toBeNull();
  input(combo('Palette effect'), 'cycle');
  input(number('First index'), '2');
  expect(save()).toBeDisabled();
  input(number('First index'), '1');
  input(number('Interval (frames)'), '2');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Reverse' }));
  fireEvent.click(save());
  await waitFor(() => expect(saved).toHaveFocus());
  const cycled = props.onEditScoreEntry.mock.calls[1][0].edit.point;
  expect(cycled).toEqual({
    id: point.id,
    sceneId,
    frame: 14,
    castId: 'night',
    cycle: { first: 1, last: 2, intervalFrames: 2, reverse: true },
  });
  fireEvent.click(saved);
  fireEvent.click(button('Remove palette point'));
  await waitFor(() => expect(add).toHaveFocus());
  expect(props.onEditScoreEntry).toHaveBeenLastCalledWith({
    kind: 'palette',
    expectedBase: 'day',
    palettes,
    edit: { original: point },
  });

  rerender(<StudioScore {...props} project={{ ...project, paletteCastId: 'day' }} />);
  fireEvent.click(add);
  fireEvent.click(button('Clear movie palette'));
  await waitFor(() => expect(add).toHaveFocus());
  expect(props.onEditScoreEntry).toHaveBeenLastCalledWith({
    kind: 'clearPalette',
    expectedBase: 'day',
  });

  rerender(<StudioPlayerScoreReview project={{ ...authored, palettePoints: [cycled] }} />);
  fireEvent.click(screen.getByText('Included Score scenes and timing'));
  expect(await screen.findByRole('list', { name: 'Opening palettes' })).toHaveTextContent(
    'Frame 14 · Night · Cycle 1–2 every 2 frames in reverse',
  );
  expect(screen.getByText('Movie palette · Day')).toBeVisible();
});

function paletteScoreProps() {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  props.project.cast.push(
    { id: 'day', name: 'Day', content: { kind: 'palette', colors: ['#ffaa11', '#ccddee'] } },
    { id: 'night', name: 'Night', content: { kind: 'palette', colors: ['#151923', '#556677'] } },
  );
  props.project.paletteCastId = 'day';
  return props;
}

it('holds a final frame for a timed palette change and accepts milliseconds with either separator', async () => {
  const props = paletteScoreProps();
  const { rerender } = render(<StudioScore {...props} previewFrame={59} />);
  const add = screen.getByRole('button', { name: 'Add palette point at playhead' });
  fireEvent.click(add);
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  change('Palette effect', 'between');
  const save = screen.getByRole('button', { name: 'Save palette point' });
  const duration = screen.getByRole('textbox', { name: 'Duration (seconds)' });
  expect(duration).toHaveAttribute('inputmode', 'decimal');
  expect(duration).toHaveValue('1');
  expect(screen.getByLabelText('Fade through')).toHaveValue('direct');
  expect(screen.getByText(/Scrubbing shows the final colors/)).toBeVisible();
  for (const invalid of ['', '0', '-1', '0.0001', '1e2', '1,5.1', '3600,001']) {
    fireEvent.change(duration, { target: { value: invalid } });
    expect(save).toBeDisabled();
    expect(duration).toHaveAccessibleDescription(/0.001–3600 seconds/);
  }
  for (const valid of ['0.001', '3600', '1.001', '1,001']) {
    fireEvent.change(duration, { target: { value: valid } });
    expect(save).toBeEnabled();
  }
  change('Fade through', 'white');
  fireEvent.click(save);
  await waitFor(() => expect(add).toHaveFocus());
  const point = props.onEditScoreEntry.mock.calls[0][0].edit.point;
  expect(point).toStrictEqual({
    id: expect.any(String),
    sceneId,
    frame: 59,
    castId: 'night',
    betweenMs: 1001,
    fadeVia: 'white',
  });
  const project = { ...props.project, palettePoints: [point] };
  rerender(<StudioScore {...props} project={project} />);
  const mark = screen.getByRole('button', {
    name: 'Palette Night at frame 59, between frames, 1.001 s through white',
  });
  fireEvent.click(mark);
  expect(screen.getByLabelText('Duration (seconds)')).toHaveValue('1.001');
  expect(screen.getByLabelText('Fade through')).toHaveValue('white');
  expect(screen.getByRole('button', { name: 'Save palette point' })).toBeDisabled();
  change('Fade through', 'direct');
  fireEvent.click(screen.getByRole('button', { name: 'Save palette point' }));
  await waitFor(() => expect(mark).toHaveFocus());
  expect(props.onEditScoreEntry.mock.calls[1][0].edit.point).toStrictEqual({
    id: point.id,
    sceneId,
    frame: 59,
    castId: 'night',
    betweenMs: 1001,
  });
  rerender(<StudioPlayerScoreReview project={project} />);
  fireEvent.click(screen.getByText('Included Score scenes and timing'));
  expect(await screen.findByRole('list', { name: 'Opening palettes' })).toHaveTextContent(
    'Frame 59 · Night · Between frames, 1.001 s through white',
  );
});

it('preserves the middle color when switching fade timing and clears both fields on a switch', async () => {
  const props = paletteScoreProps();
  const original = { id: 'sky', sceneId, frame: 14, castId: 'night', betweenMs: 750 };
  const next = { id: 'restore', sceneId, frame: 17, castId: 'day' };
  props.project.palettePoints = [original, next];
  const { rerender } = render(<StudioScore {...props} />);
  const mark = screen.getByRole('button', {
    name: 'Palette Night at frame 14, between frames, 0.75 s',
  });
  fireEvent.click(mark);
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  const save = () => screen.getByRole('button', { name: 'Save palette point' });
  change('Fade through', 'black');
  change('Palette effect', 'fade');
  expect(screen.queryByLabelText('Duration (seconds)')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Fade through')).toHaveValue('black');
  expect(screen.getByLabelText('Fade duration (frames)')).toHaveAttribute('min', '2');
  expect(save()).toBeDisabled();
  expect(screen.getByText('Use at least two frames to fade through black.')).toBeVisible();
  change('Fade duration (frames)', '4');
  expect(save()).toBeDisabled();
  change('Fade duration (frames)', '3');
  fireEvent.click(save());
  await waitFor(() => expect(mark).toHaveFocus());
  const point = props.onEditScoreEntry.mock.calls[0][0].edit.point;
  expect(point).toStrictEqual({
    id: 'sky',
    sceneId,
    frame: 14,
    castId: 'night',
    fadeFrames: 3,
    fadeVia: 'black',
  });
  const project = { ...props.project, palettePoints: [point, next] };
  rerender(<StudioScore {...props} project={project} />);
  const fade = screen.getByRole('button', {
    name: 'Palette Night at frame 14, fade through black',
  });
  fireEvent.click(fade);
  expect(save()).toBeDisabled();
  change('Palette effect', 'switch');
  expect(screen.queryByLabelText('Fade through')).not.toBeInTheDocument();
  fireEvent.click(save());
  await waitFor(() => expect(fade).toHaveFocus());
  expect(props.onEditScoreEntry.mock.calls[1][0].edit.point).toStrictEqual({
    id: 'sky',
    sceneId,
    frame: 14,
    castId: 'night',
  });
  rerender(<StudioPlayerScoreReview project={project} />);
  fireEvent.click(screen.getByText('Included Score scenes and timing'));
  expect(await screen.findByRole('list', { name: 'Opening palettes' })).toHaveTextContent(
    'Frame 14 · Night · Fade through black over 3 frames',
  );
});

it('switches effect playback independently of collapsing lanes and previewing sprite channels', async () => {
  const props = {
    ...scoreProps(),
    onEditScoreEntry: vi.fn().mockResolvedValue(undefined),
    onSetEffectsLanesHidden: vi.fn(),
    onToggleChannelHidden: vi.fn(),
    onToggleChannelSolo: vi.fn(),
  };
  const { rerender } = render(<StudioScore {...props} />);
  const switches = () => screen.queryAllByRole('button', { name: / playback$/ });
  expect(switches().map((button) => button.getAttribute('aria-label'))).toEqual([
    'Cues playback',
    'Frame code playback',
    'Tempo playback',
    'Palette playback',
    'Transitions playback',
    'Audio playback',
  ]);
  for (const button of switches()) expect(button).toHaveAttribute('aria-pressed', 'true');
  const code = screen.getByRole('button', { name: 'Frame code playback' });
  await act(async () => {
    fireEvent.click(code);
  });
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'effects',
    expected: [],
    disabled: ['frameCode'],
  });
  const project = { ...props.project, disabledScoreEffects: ['frameCode' as const] };
  rerender(<StudioScore {...props} project={project} />);
  expect(code).toHaveAttribute('aria-pressed', 'false');
  const row = screen.getByRole('group', { name: 'Score frame code' });
  expect(row).toHaveAttribute('aria-description', expect.stringContaining('Off during playback'));
  expect(within(row).getByRole('button', { name: 'Open frame code on timeline' })).toBeEnabled();
  expect(screen.getByRole('group', { name: 'Score markers' })).not.toHaveAttribute(
    'aria-description',
  );
  expect(props.onToggleChannelSolo).not.toHaveBeenCalled();
  expect(props.onToggleChannelHidden).not.toHaveBeenCalled();
  expect(props.onSetEffectsLanesHidden).not.toHaveBeenCalled();
  expect(props.onPreviewFrame).not.toHaveBeenCalled();
  rerender(<StudioScore {...props} project={project} effectsLanesHidden />);
  expect(switches()).toHaveLength(0);
  expect(screen.getByRole('group', { name: 'Score markers' })).toBeVisible();
  rerender(<StudioScore {...props} project={project} onEditScoreEntry={undefined} />);
  expect(switches()).toHaveLength(0);
});

it('uses Alt-click and Alt+Enter to set only the other effects to the opposite of the target', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  const { rerender } = render(<StudioScore {...props} />);
  const cues = screen.getByRole('button', { name: 'Cues playback' });
  const tempo = screen.getByRole('button', { name: 'Tempo playback' });
  await act(async () => {
    fireEvent.click(cues, { altKey: true });
  });
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'effects',
    expected: [],
    disabled: ['frameCode', 'tempo', 'palette', 'transition', 'audio'],
  });
  const project = { ...props.project };
  project.disabledScoreEffects = ['frameCode', 'tempo', 'palette', 'transition', 'audio'];
  rerender(<StudioScore {...props} project={project} />);
  expect(cues).toHaveAttribute('aria-pressed', 'true');
  expect(tempo).toHaveAttribute('aria-pressed', 'false');
  expect(tempo).toHaveAttribute('aria-keyshortcuts', 'Alt+Enter');
  fireEvent.click(cues, { altKey: true });
  expect(props.onEditScoreEntry).toHaveBeenCalledTimes(1);
  tempo.focus();
  await act(async () => {
    fireEvent.keyDown(tempo, { key: 'Enter', altKey: true });
  });
  expect(props.onEditScoreEntry).toHaveBeenNthCalledWith(2, {
    kind: 'effects',
    expected: project.disabledScoreEffects,
    disabled: ['tempo'],
  });
  expect(tempo).toHaveFocus();
});

it('offers one switch for all Score audio clips and leaves muted clips editable', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  props.project.audioClips = ['Theme', 'Ending'].map((name, i) => ({
    id: name,
    sceneId,
    castId: 'tone',
    name,
    firstFrame: i * 10,
    endFrame: i * 10 + 10,
    volume: 1,
  }));
  props.project.disabledScoreEffects = ['audio'];
  render(<StudioScore {...props} />);
  const audio = screen.getByRole('button', { name: 'Audio playback' });
  expect(audio).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('group', { name: 'Score audio placement' })).toBeNull();
  const clips = screen.getAllByRole('button', { name: /^Audio clip / });
  expect(clips).toHaveLength(2);
  for (const clip of clips) {
    expect(clip).toHaveAttribute(
      'aria-description',
      expect.stringContaining('Off during playback'),
    );
    expect(clip).toHaveAttribute('aria-haspopup', 'dialog');
    expect(clip).toBeEnabled();
  }
  await act(async () => {
    fireEvent.click(audio);
  });
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'effects',
    expected: ['audio'],
    disabled: [],
  });
});

it('keeps saved effect switches and focus after a failed change and blocks concurrent writes', async () => {
  const props = {
    ...scoreProps(),
    onEditScoreEntry: vi
      .fn()
      .mockRejectedValueOnce(new Error('The saved Score effects changed.'))
      .mockResolvedValue(undefined),
  };
  render(<StudioScore {...props} />);
  const toggle = screen.getByRole('button', { name: 'Tempo playback' });
  const other = screen.getByRole('button', { name: 'Transitions playback' });
  toggle.focus();
  fireEvent.click(toggle);
  expect(other).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(other);
  expect(await screen.findByRole('alert')).toHaveTextContent('The saved Score effects changed.');
  expect(props.onEditScoreEntry).toHaveBeenCalledTimes(1);
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await act(async () => {
    fireEvent.click(toggle);
  });
  expect(props.onEditScoreEntry).toHaveBeenNthCalledWith(2, {
    kind: 'effects',
    expected: [],
    disabled: ['tempo'],
  });
  expect(screen.queryByRole('alert')).toBeNull();
});

it('seeks to a saved tempo marker and keeps its ID when it moves, changes rate or is removed', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  props.project.tempoPoints = [
    { id: 'later', sceneId: 'other', frame: 5, rate: 0.25 },
    { id: 'faster', sceneId, frame: 6, rate: 2 },
  ];
  render(<StudioScore {...props} />);
  const lane = within(screen.getByRole('group', { name: 'Score tempo' }));
  const mark = lane.getByRole('button', { name: 'Tempo 2× at frame 6' });
  expect(mark).toHaveStyle({ left: '108px' });
  expect(lane.getAllByRole('button')).toEqual([
    lane.getByRole('button', { name: 'Tempo playback' }),
    lane.getByRole('button', { name: 'Add tempo point at playhead' }),
    lane.getByRole('button', { name: 'Add tempo point on timeline' }),
    mark,
  ]);
  fireEvent.click(mark);
  expect(props.onPreviewFrame).toHaveBeenCalledExactlyOnceWith(6);
  expect(mark).toHaveAttribute('aria-pressed', 'true');
  const dialog = screen.getByRole('dialog', { name: 'Edit tempo point' });
  const form = within(dialog);
  const frame = form.getByRole('spinbutton', { name: 'Tempo frame' });
  const rate = form.getByRole('combobox', { name: 'Tempo rate' });
  expect(frame).toHaveValue(6);
  expect(rate).toHaveValue('2');
  fireEvent.change(frame, { target: { value: '8' } });
  fireEvent.change(rate, { target: { value: '0.5' } });
  fireEvent.click(form.getByRole('button', { name: 'Save tempo point' }));
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'tempo',
    edit: {
      point: { id: 'faster', sceneId, frame: 8, rate: 0.5 },
      original: props.project.tempoPoints[1],
    },
  });
  await waitFor(() => expect(dialog).not.toBeInTheDocument());

  fireEvent.click(mark);
  fireEvent.click(screen.getByRole('button', { name: 'Remove tempo point' }));
  expect(props.onEditScoreEntry).toHaveBeenNthCalledWith(2, {
    kind: 'tempo',
    edit: { original: props.project.tempoPoints[1] },
  });
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Edit tempo point' })).not.toBeInTheDocument(),
  );
});

it('opens a transition dialog at the bounded playhead and validates the end frame', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  const { rerender } = render(<StudioScore {...props} playheadFrame={3} previewFrame={59} />);
  const lane = within(screen.getByRole('group', { name: 'Score transitions' }));
  const add = lane.getByRole('button', { name: 'Add transition on timeline' });
  expect(screen.queryByRole('button', { name: 'Add transition point' })).toBeNull();
  add.focus();
  fireEvent.click(add);
  const dialog = screen.getByRole('dialog', { name: 'Add transition' });
  const form = within(within(dialog).getByRole('form', { name: 'Transition point' }));
  const frame = form.getByRole('spinbutton', { name: 'Transition frame' });
  const duration = form.getByRole('spinbutton', { name: 'Transition duration (frames)' });
  const kind = form.getByRole('combobox', { name: 'Transition kind' });
  const save = form.getByRole('button', { name: 'Save transition point' });
  expect(frame).toHaveFocus();
  expect(frame).toHaveValue(58);
  expect(frame).toHaveAttribute('max', '58');
  expect(duration).toHaveValue(1);
  expect(
    within(kind)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Fade in', 'Fade out', 'Dissolve', 'Wipe', 'Push']);
  expect(save).toBeEnabled();
  rerender(<StudioScore {...props} playheadFrame={10} previewFrame={11} />);
  expect(frame).toHaveValue(58);
  fireEvent.change(frame, { target: { value: '57' } });
  expect(duration).toHaveAttribute('max', '2');
  fireEvent.change(duration, { target: { value: '3' } });
  expect(save).toBeDisabled();
  fireEvent.change(duration, { target: { value: '2' } });
  fireEvent.change(kind, { target: { value: 'fadeOut' } });
  fireEvent.click(save);
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'transition',
    edit: {
      point: { id: expect.any(String), sceneId, frame: 57, durationFrames: 2, kind: 'fadeOut' },
    },
  });
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(add).toHaveFocus();

  const project = {
    ...props.project,
    scenes: [{ id: sceneId, name: 'Single frame', frameCount: 1 }],
    spans: [],
  };
  rerender(<StudioScore {...props} project={project} />);
  expect(add).toBeDisabled();
});

it('chooses a source scene and a partial wipe directly in the Score dialog', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  props.project.scenes.push({ id: 'outro', name: 'Outro', frameCount: 12 });
  render(<StudioScore {...props} previewFrame={0} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add transition on timeline' }));
  const dialog = screen.getByRole('dialog', { name: 'Add transition' });
  const form = within(dialog);
  const change = (name: string, value: string) => {
    fireEvent.change(form.getByLabelText(name), { target: { value } });
  };
  const save = form.getByRole('button', { name: 'Save transition point' });
  expect(form.queryByLabelText('Source scene')).toBeNull();
  change('Transition kind', 'wipe');
  expect(form.getByLabelText('Transition direction')).toHaveValue('left');
  change('Transition direction', 'down');
  expect(form.getByLabelText('Source scene')).toHaveDisplayValue('Empty Stage');
  expect(form.queryByLabelText('Source frame')).toBeNull();
  change('Transition frame', '9');
  expect(form.getByLabelText('Source scene')).toHaveDisplayValue('Previous frame');
  change('Source scene', 'outro');
  expect(form.getByText(/entire source scene in Player/)).toBeInTheDocument();
  expect(form.getByLabelText('Source frame')).toHaveValue(11);
  change('Source frame', '12');
  expect(save).toBeDisabled();
  change('Source frame', '6');
  expect(save).toBeEnabled();
  change('Transition area', 'custom');
  change('Top (%)', '50');
  change('Height (%)', '51');
  expect(save).toBeDisabled();
  change('Height (%)', '50');
  change('Left (%)', '');
  expect(save).toBeDisabled();
  change('Left (%)', '1.5');
  change('Width (%)', '0');
  expect(save).toBeDisabled();
  change('Width (%)', '98.5');
  expect(save).toBeEnabled();
  fireEvent.click(save);
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'transition',
    edit: {
      point: {
        id: expect.any(String),
        sceneId,
        frame: 9,
        durationFrames: 1,
        kind: 'wipe',
        direction: 'down',
        from: { sceneId: 'outro', frame: 6 },
        area: { x: 1.5, y: 50, width: 98.5, height: 50 },
      },
    },
  });
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
});

it('loads a saved push and strips hidden fields when switching to dissolve or fade', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  const point = {
    id: 'push',
    sceneId,
    frame: 3,
    durationFrames: 4,
    kind: 'push',
    from: { sceneId, frame: 1 },
    area: { x: 0, y: 0, width: 40, height: 60 },
  } as const;
  props.project.transitionPoints = [point];
  render(<StudioScore {...props} />);
  const mark = screen.getByRole('button', { name: 'Push at frame 3, 4 frames' });
  for (const kind of ['dissolve', 'fadeIn']) {
    fireEvent.click(mark);
    const dialog = screen.getByRole('dialog', { name: 'Edit transition' });
    const form = within(dialog);
    const save = form.getByRole('button', { name: 'Save transition point' });
    expect(save).toBeDisabled();
    expect(form.getByLabelText('Transition direction')).toHaveValue('left');
    expect(form.getByLabelText('Source frame')).toHaveValue(1);
    expect(form.getByLabelText('Height (%)')).toHaveValue(60);
    fireEvent.change(form.getByLabelText('Transition direction'), { target: { value: 'right' } });
    expect(save).toBeEnabled();
    fireEvent.change(form.getByLabelText('Transition kind'), { target: { value: kind } });
    expect(form.queryByLabelText('Transition direction')).toBeNull();
    if (kind === 'fadeIn') {
      expect(form.queryByLabelText('Transition area')).toBeNull();
      expect(form.queryByLabelText('Source scene')).toBeNull();
    }
    fireEvent.click(save);
    expect(props.onEditScoreEntry).toHaveBeenLastCalledWith({
      kind: 'transition',
      edit: {
        original: point,
        point:
          kind === 'dissolve'
            ? { ...point, kind }
            : { id: point.id, sceneId, frame: 3, durationFrames: 4, kind },
      },
    });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  }
});

it('uses the clicked position to draft a transition in an empty timeline lane', () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  render(<StudioScore {...props} playheadFrame={3} previewFrame={21} />);
  const add = screen.getByRole('button', { name: 'Add transition on timeline' });
  vi.spyOn(add, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 0, width: 1080, height: 24 }),
  );
  const selection = { button: 0, pointerId: 1, isPrimary: true, clientX: 100 + 7.5 * 18 };
  fireEvent.pointerDown(add, selection);
  expect(screen.queryByRole('dialog', { name: 'Add transition' })).toBeNull();
  fireEvent.pointerUp(add, selection);
  const dialog = within(screen.getByRole('dialog', { name: 'Add transition' }));
  expect(dialog.getByRole('spinbutton', { name: 'Transition frame' })).toHaveValue(7);
  expect(dialog.getByRole('spinbutton', { name: 'Transition duration (frames)' })).toHaveValue(1);
  expect(props.onEditScoreEntry).not.toHaveBeenCalled();
});

it('aligns a transition to its start and edits or removes it without changing its identity', async () => {
  const props = { ...scoreProps(), onEditScoreEntry: vi.fn().mockResolvedValue(undefined) };
  props.project.tempoPoints = [{ id: 'fast', sceneId, frame: 5, rate: 2 }];
  props.project.transitionPoints = [
    { id: 'other', sceneId: 'other', frame: 6, durationFrames: 12, kind: 'fadeOut' },
    { id: 'entrance', sceneId, frame: 6, durationFrames: 3, kind: 'fadeIn' },
  ];
  render(<StudioScore {...props} />);
  const lane = within(screen.getByRole('group', { name: 'Score transitions' }));
  const mark = lane.getByRole('button', { name: 'Fade in at frame 6, 3 frames' });
  const add = lane.getByRole('button', { name: 'Add transition on timeline' });
  const buttons = lane.getAllByRole('button');
  expect(buttons).toEqual([lane.getByRole('button', { name: 'Transitions playback' }), add, mark]);
  expect(mark).toHaveStyle({ left: '108px' });
  const tempo = screen.getByRole('button', { name: 'Tempo 2× at frame 5' });
  fireEvent.click(tempo);
  const tempoDialog = within(screen.getByRole('dialog', { name: 'Edit tempo point' }));
  fireEvent.keyDown(tempoDialog.getByRole('spinbutton', { name: 'Tempo frame' }), {
    key: 'Escape',
  });
  expect(screen.queryByRole('dialog', { name: 'Edit tempo point' })).not.toBeInTheDocument();
  expect(tempo).toHaveFocus();
  mark.focus();
  fireEvent.click(mark);
  expect(mark).toHaveAttribute('aria-pressed', 'true');
  expect(props.onPreviewFrame).toHaveBeenLastCalledWith(6);
  const dialog = screen.getByRole('dialog', { name: 'Edit transition' });
  const form = within(within(dialog).getByRole('form', { name: 'Transition point' }));
  const frame = form.getByRole('spinbutton', { name: 'Transition frame' });
  const duration = form.getByRole('spinbutton', { name: 'Transition duration (frames)' });
  const kind = form.getByRole('combobox', { name: 'Transition kind' });
  expect(frame).toHaveValue(6);
  expect(duration).toHaveValue(3);
  expect(kind).toHaveValue('fadeIn');
  fireEvent.change(frame, { target: { value: '8' } });
  fireEvent.change(kind, { target: { value: 'fadeOut' } });
  fireEvent.click(form.getByRole('button', { name: 'Save transition point' }));
  expect(props.onEditScoreEntry).toHaveBeenCalledExactlyOnceWith({
    kind: 'transition',
    edit: {
      point: { id: 'entrance', sceneId, frame: 8, durationFrames: 3, kind: 'fadeOut' },
      original: props.project.transitionPoints[1],
    },
  });
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(mark).toHaveFocus();
  fireEvent.click(mark);
  fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Transition frame' }), {
    key: 'Escape',
  });
  expect(screen.queryByRole('dialog', { name: 'Edit transition' })).not.toBeInTheDocument();
  expect(mark).toHaveFocus();
  fireEvent.click(mark);
  fireEvent.click(screen.getByRole('button', { name: 'Remove transition point' }));
  expect(props.onEditScoreEntry).toHaveBeenNthCalledWith(2, {
    kind: 'transition',
    edit: { original: props.project.transitionPoints[1] },
  });
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Edit transition' })).not.toBeInTheDocument(),
  );
});
