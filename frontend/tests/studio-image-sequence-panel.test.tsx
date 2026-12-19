import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { emptyStudioProject } from '../src/studio/document';
import StudioImageSequence, {
  type SequenceItem,
  type SequenceSelection,
} from '../src/studio/StudioImageSequence';

function images(count: number, delays?: number[]): SequenceItem[] {
  return Array.from({ length: count }, (_, i) => ({
    name: `Wave ${i + 1}.png`,
    src: `data:image/png;base64,${btoa('frame' + i)}`,
    width: 40,
    height: 32,
    delayMs: delays?.[i],
  }));
}

function setup(overrides: Partial<ComponentProps<typeof StudioImageSequence>> = {}) {
  const project = emptyStudioProject();
  project.scenes.push(
    { id: 'intro', name: 'Intro', frameCount: 6 },
    { id: 'outro', name: 'Outro', frameCount: 60 },
  );
  const props = {
    project,
    items: images(4),
    fromCast: false,
    initialIndex: 0,
    initialSceneId: 'intro',
    initialFrame: 3,
    onSave: vi.fn<(selection: SequenceSelection) => Promise<void>>().mockResolvedValue(undefined),
    onCancel: vi.fn(),
    ...overrides,
  };
  const rendered = render(<StudioImageSequence {...props} />);
  return {
    ...props,
    ...rendered,
    update: (next: Partial<typeof props>) =>
      rendered.rerender(<StudioImageSequence {...props} {...next} />),
  };
}
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const set = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const preview = () => screen.getByRole('img', { name: 'Sequence preview' });
afterEach(() => vi.useRealTimers());

it('opens incoming frames at the playhead with one frame per picture and a named channel', () => {
  const { onSave } = setup();
  expect(screen.getByRole('dialog', { name: 'Import image sequence' })).toBeVisible();
  expect(screen.getByLabelText('Sequence name')).toHaveFocus();
  expect(screen.getByLabelText('First Score frame')).toHaveValue(3);
  expect(screen.getByLabelText('Scene')).toHaveValue('intro');
  expect(screen.getByLabelText('Frames per image')).toHaveValue(1);
  set('Sequence name', '  Wave  ');
  set('Frames per image', '4');
  expect(screen.getByText('16 Score frames · 0.53 s')).toBeVisible();
  expect(screen.getByText(/extends the scene to 19 frames/)).toBeVisible();
  click('Cast to Time');
  expect(onSave).toHaveBeenCalledWith({
    indices: [0, 1, 2, 3],
    placement: { name: 'Wave', sceneId: 'intro', firstFrame: 3, durations: [4, 4, 4, 4] },
  });
});

it('keeps masked GIF previews and their cumulative delays paired after skipping and reordering', () => {
  const { onSave, items } = setup({ items: images(6, [0, 20, 50, 100, 50, 50]) });
  expect(screen.getByLabelText('Timing')).toHaveValue('file');
  click('Select range');
  set('From frame', '2');
  set('Through frame', '1');
  expect(button('Apply range')).toBeDisabled();
  expect(button('Cast to Time')).toBeDisabled();
  set('Through frame', '6');
  click('Apply range');
  fireEvent.click(screen.getByLabelText('Include frame 4'));
  click('Preview frame 2');
  expect(preview()).toHaveAttribute('src', items[1].src);
  click('Move later');
  click('Reverse order');
  expect(button('Preview frame 2')).toHaveAttribute('aria-current', 'true');
  click('Next frame');
  expect(preview()).toHaveAttribute('src', items[2].src);
  click('Cast to Time');
  expect(onSave).toHaveBeenCalledWith({
    indices: [5, 4, 1, 2],
    placement: expect.objectContaining({ durations: [2, 1, 1, 2] }),
  });
});

it('loops the selected originals with a 100 ms fallback for zero delays, then pauses', () => {
  vi.useFakeTimers();
  const { items, unmount } = setup({ items: images(3, [0, 100, 200]) });
  fireEvent.click(screen.getByLabelText('Include frame 2'));
  click('Preview frame 1');
  click('Play preview');
  act(() => vi.advanceTimersByTime(99));
  expect(preview()).toHaveAttribute('src', items[0].src);
  act(() => vi.advanceTimersByTime(1));
  expect(preview()).toHaveAttribute('src', items[2].src);
  act(() => vi.advanceTimersByTime(200));
  expect(preview()).toHaveAttribute('src', items[0].src);
  click('Pause preview');
  act(() => vi.advanceTimersByTime(100));
  expect(preview()).toHaveAttribute('src', items[0].src);
  click('Play preview');
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('starts at the selected Cast member and places fractional timing into a new scene', () => {
  const { onSave } = setup({ fromCast: true, items: images(6), initialIndex: 2 });
  expect(screen.getByRole('dialog', { name: 'Cast to Time' })).toBeVisible();
  expect(screen.queryByLabelText('Place on Score')).toBeNull();
  expect(screen.getByText('4 of 6 selected')).toBeVisible();
  set('Timing', 'fps');
  set('Frames per second', '31');
  expect(button('Cast to Time')).toBeDisabled();
  set('Frames per second', '12');
  set('Scene', '');
  expect(screen.getByLabelText('First Score frame')).toBeDisabled();
  expect(screen.getByLabelText('First Score frame')).toHaveValue(0);
  click('Cast to Time');
  expect(onSave).toHaveBeenCalledWith({
    indices: [2, 3, 4, 5],
    placement: { name: 'Wave 3', firstFrame: 0, durations: [3, 2, 3, 2] },
  });
});

it('navigates the filmstrip by keyboard, selects one original and can import to Cast only', () => {
  const { onSave, items } = setup();
  fireEvent.keyDown(button('Preview frame 1'), { key: 'ArrowRight' });
  expect(button('Preview frame 2')).toHaveFocus();
  expect(preview()).toHaveAttribute('src', items[1].src);
  click('Only this frame');
  expect(button('Play preview')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Include frame 2'));
  expect(button('Cast to Time')).toBeDisabled();
  click('Select all frames');
  click('Preview frame 3');
  click('Only this frame');
  fireEvent.click(screen.getByLabelText('Place on Score'));
  expect(screen.queryByLabelText('Scene')).toBeNull();
  click('Import to Cast');
  expect(onSave).toHaveBeenCalledWith({ indices: [2] });
});

it('blocks invalid offsets, a removed target and stale originals without losing local order', () => {
  const { update, items, onSave } = setup();
  set('First Score frame', '-1');
  expect(button('Cast to Time')).toBeDisabled();
  set('First Score frame', '0');
  click('Reverse order');
  const project = emptyStudioProject();
  update({ project });
  expect(screen.getByRole('alert')).toHaveTextContent('scene is no longer available');
  set('Scene', '');
  expect(button('Cast to Time')).toBeEnabled();
  update({ items: [...items].reverse() });
  expect(screen.getByRole('alert')).toHaveTextContent('source images changed');
  expect(button('Cast to Time')).toBeDisabled();
  expect(onSave).not.toHaveBeenCalled();
});

it('keeps range selection available beyond the first 256 Cast images', () => {
  const { onSave } = setup({ fromCast: true, items: images(260), initialIndex: 1 });
  expect(screen.getByText('256 of 260 selected')).toBeVisible();
  fireEvent.click(screen.getByText('Select range'));
  set('From frame', '259');
  set('Through frame', '260');
  fireEvent.click(screen.getByText('Apply range'));
  fireEvent.click(screen.getByText('Cast to Time', { selector: 'button' }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ indices: [258, 259] }));
});

it('blocks duplicate saves and dismissal until storage settles, then allows retry', async () => {
  let reject!: (error: Error) => void;
  const onSave = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>((_, fail) => {
          reject = fail;
        }),
    )
    .mockResolvedValue(undefined);
  const { onCancel } = setup({ onSave });
  const form = button('Cast to Time').closest('form')!;
  click('Cast to Time');
  fireEvent.submit(form);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onSave).toHaveBeenCalledOnce();
  expect(onCancel).not.toHaveBeenCalled();
  expect(button('Cancel')).toBeDisabled();
  await act(async () => reject(new Error('Storage unavailable')));
  expect(screen.getByRole('alert')).toHaveTextContent('Storage unavailable');
  click('Cast to Time');
  expect(onSave).toHaveBeenCalledTimes(2);
});
