import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioPointEditor } from '../src/studio/StudioPointEditor';
import type { StudioAssetV1 } from '../src/studio/document';

const asset: StudioAssetV1 = {
  id: 'bitmap',
  mime: 'image/png',
  widthPx: 80,
  heightPx: 35,
  formatVersion: 1,
  data: '',
  byteLength: 0,
  encoding: 'base64',
  sha256: '0'.repeat(64),
};
const input = (name: string) => screen.getByRole('spinbutton', { name });
const button = (name: string) => screen.getByRole('button', { name });

it('nudges registration in original pixels and accepts positions beyond the image', async () => {
  const onSave = vi.fn();
  render(<StudioPointEditor asset={asset} value={{ x: 0.25, y: 0.5 }} onSave={onSave} />);
  const preview = button('Set registration point on image');
  const save = button('Save registration point');
  const x = input('Registration X (px)');
  const y = input('Registration Y (px)');
  expect(x).toHaveValue(20);
  expect(y).toHaveValue(17.5);
  fireEvent.keyDown(preview, { key: 'ArrowRight', shiftKey: true });
  fireEvent.keyDown(preview, { key: 'ArrowUp' });
  expect(x).toHaveValue(30);
  expect(y).toHaveValue(16.5);
  fireEvent.change(y, { target: { value: '316' } });
  expect(save).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('315 px');
  fireEvent.change(y, { target: { value: '-280' } });
  expect(screen.getByText(/Point outside image/)).toBeVisible();
  fireEvent.click(save);
  expect(onSave).toHaveBeenCalledExactlyOnceWith({ x: 0.375, y: -8 });
  await waitFor(() => expect(x).toBeEnabled());
});

it('keeps unsaved native coordinates after an error and guards against editing replaced artwork', async () => {
  const onSave = vi.fn().mockRejectedValueOnce(new Error('Workspace busy.'));
  const { rerender } = render(<StudioPointEditor asset={asset} onSave={onSave} />);
  const x = input('Registration X (px)');
  fireEvent.change(x, { target: { value: '6.5' } });
  fireEvent.click(button('Save registration point'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Workspace busy.');
  expect(x).toHaveValue(6.5);
  rerender(<StudioPointEditor asset={{ ...asset, id: 'replacement' }} onSave={onSave} />);
  expect(screen.getByRole('alert')).toHaveTextContent('The saved point changed');
  expect(button('Save registration point')).toBeDisabled();
  fireEvent.click(button('Discard point draft'));
  expect(x).toHaveValue(40);
  expect(onSave).toHaveBeenCalledTimes(1);
});

it('keeps the original vertical precision when overriding a single percentage', async () => {
  const onSave = vi.fn();
  render(
    <StudioPointEditor bitmapId={asset.id} inherited={{ x: 0.5, y: 1 / 3 }} onSave={onSave} />,
  );
  const x = input('Pivot X (%)');
  fireEvent.change(x, { target: { value: '900' } });
  fireEvent.click(button('Save pivot'));
  expect(onSave).toHaveBeenCalledExactlyOnceWith({ x: 9, y: 1 / 3 });
  await waitFor(() => expect(x).toBeEnabled());
});
