import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createBitmap, encodeBitmapPng, getPixel, type StudioBitmap } from '../src/studio/bitmap';
import { emptyStudioProject } from '../src/studio/document';
import { StudioDockPanelVisibility } from '../src/studio/StudioDock';
import { StudioPaintPanel } from '../src/studio/StudioPaintPanel';

let displayed: StudioBitmap;
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray<ArrayBuffer>,
        public width: number,
        public height: number,
      ) {}
    },
  );
  const ctx = {
    clearRect: vi.fn(),
    putImageData(image: StudioBitmap) {
      displayed = image;
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function project(color = '#228877', id = 'tile') {
  const studio = emptyStudioProject();
  for (const [name, assetId, fill] of [
    ['Tile', id, color],
    ['Guide', 'other', '#246baf'],
  ]) {
    const bytes = encodeBitmapPng(createBitmap(5, 4, fill));
    studio.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      widthPx: 5,
      heightPx: 4,
      sha256: '0'.repeat(64),
      byteLength: bytes.length,
      data: btoa(String.fromCharCode(...bytes)),
    });
    studio.cast.push({ id: name, name, content: { kind: 'asset', assetId } });
  }
  return studio;
}

function setup(castId?: string) {
  const onDirty = vi.fn();
  const onSave = vi.fn(
    async (
      _image: StudioBitmap,
      _name: string,
      _replacement?: { castId: string; originalKey: string },
    ) => ({ castId: 'Tile', originalKey: 'asset:tile' }),
  );
  const props = { project: project(), disabled: false, onSave, onDirty, request: { castId } };
  const panel = (visible = true) => (
    <StudioDockPanelVisibility value={visible}>
      <StudioPaintPanel {...props} />
    </StudioDockPanelVisibility>
  );
  const result = render(panel());
  return { props, onDirty, onSave, update: (visible = true) => result.rerender(panel(visible)) };
}
const button = (name: string) => screen.getByRole('button', { name });
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });
const pixel = (x: number, y: number) => getPixel(displayed, { x, y });
const input = (x: number, y: number) => ({
  pointerId: 8,
  button: 0,
  isPrimary: true,
  clientX: 10 + x * 10 + 4,
  clientY: 20 + y * 10 + 5,
});
async function surface() {
  const canvas = await screen.findByRole<HTMLCanvasElement>('application', {
    name: 'Paint bitmap',
  });
  canvas.setPointerCapture = vi.fn();
  canvas.getBoundingClientRect = () => new DOMRect(10, 20, canvas.width * 10, canvas.height * 10);
  return canvas;
}
function stroke(canvas: HTMLCanvasElement, fromX: number, fromY: number, x = fromX, y = fromY) {
  fireEvent.pointerDown(canvas, input(fromX, fromY));
  fireEvent.pointerMove(canvas, input(x, y));
  fireEvent.pointerUp(canvas, input(x, y));
}
async function blank() {
  const state = setup();
  change('Bitmap name', 'Stamp');
  change('Bitmap width (px)', '5');
  change('Bitmap height (px)', '4');
  fireEvent.click(button('Create bitmap'));
  change('Brush size (px)', '1');
  return { ...state, canvas: await surface() };
}

it('draws one translucent stroke per undo and samples straight RGBA without painting the onion skin', async () => {
  const { canvas, onSave, onDirty } = await blank();
  expect(pixel(0, 0)).toBe('#00000000');
  change('Foreground color', '#b93c1e');
  change('Paint opacity (%)', '50');
  stroke(canvas, 0, 1, 4, 1);
  expect(pixel(2, 1)).toBe('#b93c1e80');
  expect(pixel(2, 0)).toBe('#00000000');
  fireEvent.keyDown(canvas, { key: 'z', metaKey: true });
  expect(pixel(2, 1)).toBe('#00000000');
  expect(button('Undo paint')).toBeDisabled();
  fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true, shiftKey: true });
  change('Foreground color', '#abcdef');
  change('Onion skin', 'Guide');
  fireEvent.keyDown(canvas, { key: 'i' });
  stroke(canvas, 2, 1);
  expect(screen.getByLabelText('Foreground color')).toHaveValue('#b93c1e');
  fireEvent.keyDown(canvas, { key: 'g' });
  stroke(canvas, 4, 3);
  expect(pixel(0, 3)).toBe('#b93c1e80');
  expect(pixel(0, 0)).toBe('#00000000');
  fireEvent.keyDown(canvas, { key: 'e' });
  stroke(canvas, 3, 1);
  expect(pixel(3, 1)).toBe('#00000000');
  fireEvent.keyDown(canvas, { key: 's', metaKey: true });
  await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(false));
  expect(onSave).toHaveBeenCalledExactlyOnceWith(displayed, 'Stamp', undefined);
  expect(button('Update Cast image')).toBeDisabled();
});

it('limits patterns, filters and gradient endpoints to a selection and restores pre-crop pixels', async () => {
  const { canvas } = await blank();
  fireEvent.keyDown(canvas, { key: 'm' });
  stroke(canvas, 3, 2, 1, 1);
  change('Foreground color', '#000000');
  change('Background color', '#ffffff');
  fireEvent.click(button('Gradient'));
  stroke(canvas, 1, 1, 3, 1);
  expect(pixel(0, 1)).toBe('#00000000');
  expect(pixel(1, 1)).toBe('#000000ff');
  expect(pixel(3, 2)).toBe('#ffffffff');
  fireEvent.click(button('Pattern'));
  fireEvent.click(button('Apply pattern'));
  expect(pixel(2, 1)).toBe('#ffffffff');
  expect(pixel(2, 3)).toBe('#00000000');
  change('Bitmap filter', 'invert');
  fireEvent.click(button('Apply filter'));
  expect(pixel(2, 1)).toBe('#000000ff');
  fireEvent.click(button('Crop selection'));
  expect(canvas).toHaveAttribute('width', '3');
  expect(canvas).toHaveAttribute('height', '2');
  expect(pixel(1, 0)).toBe('#000000ff');
  fireEvent.click(button('Undo paint'));
  expect(canvas).toHaveAttribute('width', '5');
  expect(button('Crop selection')).toBeEnabled();
  fireEvent.keyDown(canvas, { key: 'Escape' });
  expect(screen.queryByRole('button', { name: 'Crop selection' })).not.toBeInTheDocument();
});

it('rolls back interrupted strokes and requires confirmation before discarding a dirty replacement', async () => {
  const { props, onDirty, update } = setup('Tile');
  const canvas = await surface();
  fireEvent.pointerDown(canvas, input(0, 0));
  fireEvent.pointerCancel(canvas, input(1, 1));
  expect(pixel(0, 0)).toBe('#228877ff');
  expect(button('Undo paint')).toBeDisabled();
  stroke(canvas, 0, 0);
  expect(onDirty).toHaveBeenLastCalledWith(true);
  update(false);
  props.request = { castId: 'Guide' };
  update();
  fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
  expect(button('Undo paint')).toBeEnabled();
  change('Open Cast image', 'Guide');
  fireEvent.click(button('Discard changes'));
  await surface();
  expect(pixel(0, 0)).toBe('#246bafff');
  expect(onDirty).toHaveBeenLastCalledWith(false);
});

it('follows changes to a clean Cast original, retains a failed save and protects a stale draft', async () => {
  const { props, onSave, update } = setup('Tile');
  await surface();
  props.project = project('#d23917', 'second');
  update();
  const canvas = await surface();
  expect(pixel(1, 1)).toBe('#d23917ff');
  fireEvent.keyDown(canvas, { key: 'g' });
  stroke(canvas, 1, 1);
  onSave.mockRejectedValueOnce(new Error('Workspace busy.'));
  fireEvent.click(button('Update Cast image'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Workspace busy.');
  expect(onSave).toHaveBeenLastCalledWith(displayed, 'Tile', {
    castId: 'Tile',
    originalKey: 'asset:second',
  });
  props.project = project();
  update();
  expect(screen.queryByRole('button', { name: 'Update Cast image' })).not.toBeInTheDocument();
  expect(pixel(1, 1)).toBe('#186649ff');
  fireEvent.click(button('Save a copy'));
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(displayed, 'Tile copy', undefined));
});

it('opens the requested Cast image if an old clean image changed while Paint was closed', async () => {
  const { props, update } = setup('Tile');
  await surface();
  update(false);
  props.project = project('#d23917', 'second');
  props.request = { castId: 'Guide' };
  update();
  await surface();
  expect(pixel(1, 1)).toBe('#246bafff');
  expect(screen.getByLabelText('Open Cast image')).toHaveValue('Guide');
});

it('uses the keyboard for a filled rectangle and rolls back an unfinished ellipse on focus loss', async () => {
  const { canvas } = await blank();
  expect(canvas).toHaveFocus();
  fireEvent.keyDown(canvas, { key: 'u' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Filled' }));
  fireEvent.keyDown(canvas, { key: 'Enter' });
  fireEvent.keyDown(canvas, { key: 'ArrowRight' });
  fireEvent.keyDown(canvas, { key: 'ArrowDown' });
  fireEvent.keyDown(canvas, { key: 'Enter' });
  expect(pixel(3, 3)).toBe('#186649ff');
  fireEvent.keyDown(canvas, { key: 'U', shiftKey: true });
  expect(button('Ellipse')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(canvas, { key: 'Enter' });
  fireEvent.keyDown(canvas, { key: 'ArrowLeft' });
  fireEvent.blur(canvas);
  fireEvent.click(button('Undo paint'));
  expect(pixel(3, 3)).toBe('#00000000');
  fireEvent.keyDown(canvas, { key: 'y', ctrlKey: true });
  expect(pixel(3, 3)).toBe('#186649ff');
});

it('uses tool shortcuts after picking a color or toggling shape fill without intercepting text edits', async () => {
  const { canvas } = await blank();
  const swatch = screen.getByLabelText('Foreground color');
  swatch.focus();
  change('Foreground color', '#2188cd');
  fireEvent.keyDown(swatch, { key: 'g' });
  expect(canvas).toHaveFocus();
  expect(button('Paint bucket')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(canvas, { key: 'Enter' });
  expect(pixel(0, 0)).toBe('#2188cdff');
  fireEvent.keyDown(canvas, { key: 'u' });
  const fill = screen.getByRole('checkbox', { name: 'Filled' });
  fill.focus();
  fireEvent.click(fill);
  fireEvent.keyDown(fill, { key: 'U', shiftKey: true });
  expect(button('Ellipse')).toHaveAttribute('aria-pressed', 'true');
  expect(canvas).toHaveFocus();
  const size = screen.getByLabelText('Brush size (px)');
  size.focus();
  expect(fireEvent.keyDown(size, { key: 'z', ctrlKey: true })).toBe(true);
  expect(pixel(0, 0)).toBe('#2188cdff');
});

it('keeps painting keyboard-accessible and caps the history at 32 undo steps', async () => {
  const { canvas } = await blank();
  fireEvent.keyDown(canvas, { key: 'b' });
  fireEvent.keyDown(canvas, { key: 'Enter' });
  fireEvent.keyDown(canvas, { key: 'ArrowRight' });
  fireEvent.keyDown(canvas, { key: 'Enter' });
  expect(pixel(2, 2)).toBe('#186649ff');
  expect(pixel(3, 2)).toBe('#186649ff');
  for (let i = 0; i < 34; i++) {
    fireEvent.keyDown(canvas, { key: i % 2 ? 'b' : 'e' });
    stroke(canvas, 2, 2);
  }
  for (let i = 0; i < 32; i++) fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true });
  expect(button('Undo paint')).toBeDisabled();
  expect(button('Redo paint')).toBeEnabled();
  fireEvent.keyDown(screen.getByLabelText('Brush size (px)'), { key: 'g' });
  expect(button('Brush')).toHaveAttribute('aria-pressed', 'true');
});

it('disables a broken alpha mask and permits a retry without the mask', async () => {
  const { props, onSave } = setup('Tile');
  const canvas = await surface();
  props.project.assets[1].data = 'invalid';
  fireEvent.keyDown(canvas, { key: 'a', ctrlKey: true });
  fireEvent.click(button('Copy selection to Cast'));
  change('Alpha mask', 'Guide');
  expect(screen.getByRole('alert')).toHaveTextContent(/PNG|base64/);
  expect(button('Create Cast copy')).toBeDisabled();
  change('Alpha mask', '');
  expect(button('Create Cast copy')).toBeEnabled();
  onSave.mockRejectedValueOnce(new Error('Retry the write.'));
  fireEvent.click(button('Create Cast copy'));
  await screen.findByText('Retry the write.');
  expect(button('Create Cast copy')).toBeEnabled();
  fireEvent.click(button('Create Cast copy'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(onSave).toHaveBeenCalledTimes(2);
});
