import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioStageFramePanel } from '../src/studio/StudioStageFramePanel';
import type { StudioStageFrame } from '../src/studio/document';

const button = (name: string) => screen.getByRole('button', { name });
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

function panel(frame?: StudioStageFrame) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const view = (current?: StudioStageFrame, disabled = false) => (
    <StudioStageFramePanel frame={current} disabled={disabled} onSave={onSave} />
  );
  const { rerender } = render(view(frame));
  return {
    onSave,
    show: (current?: StudioStageFrame, disabled?: boolean) => rerender(view(current, disabled)),
    width: screen.getByLabelText('Frame width (px)'),
    height: screen.getByLabelText('Frame height (px)'),
    lock: button('Lock frame aspect ratio'),
  };
}

it('keeps dimensions independent by default and links the current draft on request', async () => {
  const { width, height, lock, onSave } = panel();
  expect(screen.getByText(/Sprites stay in place/)).toHaveTextContent('Preview Stage');
  expect(lock).toHaveAttribute('aria-pressed', 'false');
  expect(lock.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  change(width, '960');
  expect(height).toHaveValue(720);
  fireEvent.click(lock);
  expect(lock).toHaveAttribute('aria-pressed', 'true');
  expect(lock).toHaveAccessibleDescription(/4:3/);
  change(height, '480');
  expect(width).toHaveValue(640);
  fireEvent.click(lock);
  change(width, '800');
  expect(height).toHaveValue(480);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(button('Create frame'));
  await waitFor(() => expect(button('Create frame')).toBeEnabled());
  expect(onSave).toHaveBeenCalledWith(undefined, {
    widthPx: 800,
    heightPx: 480,
    background: 'transparent',
  });
});

it('shows rounded pixels and keeps the original ratio when switching axes or retrying', async () => {
  const saved = { widthPx: 1280, heightPx: 720, background: '#123456' };
  const { width, height, lock, onSave } = panel(saved);
  fireEvent.click(lock);
  expect(screen.queryByRole('button', { name: 'Discard Stage frame draft' })).toBeNull();
  change(width, '1000');
  expect(height).toHaveValue(563);
  expect(width).toHaveAccessibleDescription('Linked 16:9 · Rounded to 1000 × 563 px');
  change(screen.getByLabelText('Background'), 'transparent');
  onSave.mockRejectedValueOnce(new Error('Save failed.'));
  fireEvent.click(button('Save frame'));
  expect(lock).toBeDisabled();
  expect(await screen.findByRole('alert')).toHaveFocus();
  expect(onSave).toHaveBeenCalledWith(saved, {
    widthPx: 1000,
    heightPx: 563,
    background: 'transparent',
  });
  expect(lock).toHaveAttribute('aria-pressed', 'true');
  expect(height).toHaveValue(563);
  change(height, '1080');
  expect(width).toHaveValue(1920);
  expect(height).toHaveAccessibleDescription('Linked 16:9 · 1920 × 1080 px');
  fireEvent.click(button('Save frame'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(onSave).toHaveBeenLastCalledWith(saved, {
    widthPx: 1920,
    heightPx: 1080,
    background: 'transparent',
  });
});

it('preserves the locked ratio across rounded saves and releases it on frame removal', async () => {
  const { width, height, lock, onSave, show } = panel();
  fireEvent.click(lock);
  change(width, '1000');
  fireEvent.click(button('Create frame'));
  await waitFor(() => expect(lock).toBeEnabled());
  const rounded = { widthPx: 1000, heightPx: 563, background: 'transparent' };
  expect(onSave).toHaveBeenCalledWith(undefined, rounded);
  show(rounded);
  expect(lock).toHaveAccessibleDescription(/Linked 16:9/);
  change(height, '1080');
  expect(width).toHaveValue(1920);
  fireEvent.click(button('Remove frame'));
  await waitFor(() => expect(lock).toHaveAttribute('aria-pressed', 'false'));
  expect(onSave).toHaveBeenLastCalledWith(rounded, undefined);
});

it('rejects invalid input and out-of-range paired pixels without clamping the other axis', () => {
  const { width, height, lock, onSave } = panel({
    widthPx: 1,
    heightPx: 8192,
    background: 'transparent',
  });
  const save = button('Save frame');
  for (const invalid of ['', '0', '1.5', '8193']) {
    change(width, invalid);
    expect(width).toBeInvalid();
    expect(lock).toBeDisabled();
    fireEvent.click(save);
  }
  change(width, '1');
  fireEvent.click(lock);
  change(height, '1');
  expect(width).toHaveValue(0);
  expect(width).toBeInvalid();
  expect(lock).toBeEnabled();
  fireEvent.click(save);
  change(width, '2');
  expect(height).toHaveValue(16384);
  expect(height).toBeInvalid();
  expect(height).toHaveAccessibleDescription(/1 to 8192/);
  fireEvent.click(save);
  expect(onSave).not.toHaveBeenCalled();
  change(width, '1');
  expect(height).toHaveValue(8192);
  expect(height).toBeValid();
});

it('follows saved changes until editing and discards a stale linked draft with its ratio', async () => {
  const original = { widthPx: 480, heightPx: 320, background: '#112233' };
  const incoming = { ...original, widthPx: 640 };
  const { width, height, lock, onSave, show } = panel(original);
  fireEvent.click(lock);
  show(incoming);
  expect(lock).toHaveAccessibleDescription(/2:1/);
  change(height, '400');
  expect(width).toHaveValue(800);
  show(original);
  onSave.mockRejectedValueOnce(new Error('The saved Stage frame changed.'));
  fireEvent.click(button('Save frame'));
  expect(await screen.findByRole('alert')).toHaveTextContent('The saved Stage frame changed.');
  expect(onSave).toHaveBeenCalledWith(incoming, { ...incoming, widthPx: 800, heightPx: 400 });
  fireEvent.click(button('Discard Stage frame draft'));
  expect(width).toHaveFocus();
  expect(width).toHaveValue(480);
  expect(height).toHaveValue(320);
  expect(lock).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('alert')).toBeNull();
  show(original, true);
  expect(lock).toBeDisabled();
});
