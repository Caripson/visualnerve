import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeAll, expect, it, vi } from 'vitest';
import StudioBitmapConversion from '../src/studio/StudioBitmapConversion';
import { prepareStudioImage } from '../src/studio/images';

type Props = ComponentProps<typeof StudioBitmapConversion>;
type Result = Awaited<ReturnType<Props['prepare']>>;

const source: Props['source'] = {
  id: crypto.randomUUID(),
  formatVersion: 1,
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABAQMAAADO7O3JAAAABlBMVEX/AAAA/wDSh+9xAAAACklEQVR4nGNwAAAAQgBBKTf07wAAAABJRU5ErkJggg==',
  byteLength: 85,
  encoding: 'base64',
  mime: 'image/png',
  sha256: 'a'.repeat(64),
  widthPx: 2,
  heightPx: 1,
};
const movie = {
  name: 'Daylight',
  colors: ['#ff0000', '#00ff00', '#0000ff', '#ffffff', '#ffff00'],
};
let image: Result;

beforeAll(async () => {
  const bytes = Uint8Array.from(atob(source.data), (char) => char.charCodeAt(0));
  const file = new File([bytes], 'Bay.png');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 1, close() {} }));
  try {
    image = await prepareStudioImage(file);
  } finally {
    vi.unstubAllGlobals();
  }
});

const control = (name: string) => screen.getByLabelText(name, { exact: true });
const button = (name: string) => screen.getByRole('button', { name });
const choose = (value: string) => fireEvent.change(control('Color depth'), { target: { value } });

function dialog(overrides: Partial<Props> = {}) {
  const close = vi.fn();
  const onApply = vi.fn<Props['onApply']>(async () => {});
  const prepare = vi.fn<Props['prepare']>(async () => image);
  const props = {
    source,
    name: 'Bay.png',
    movie,
    existing: true,
    prepare,
    onApply,
    close,
    ...overrides,
  };
  const rendered = render(<StudioBitmapConversion {...props} />);
  return { ...rendered, props, close, onApply, prepare };
}

it('previews the original and new PNG and saves the reviewed image with an independent Cast name', async () => {
  const { close, prepare, onApply } = dialog();
  expect(screen.getByRole('dialog', { name: 'Convert bitmap' })).toBeVisible();
  expect(control('Color depth')).toHaveFocus();
  expect(control('Color depth')).toHaveValue('8');
  expect(control('Cast name')).toHaveValue('Bay.png copy');
  expect(control('Dither')).not.toBeChecked();
  expect(control('Trim white space')).not.toBeChecked();
  expect(screen.getByRole('img', { name: 'Original bitmap' })).toHaveAttribute(
    'src',
    'data:image/png;base64,' + source.data,
  );
  expect(await screen.findByRole('img', { name: 'Converted bitmap' })).toBeVisible();
  expect(screen.getAllByText('2 × 1 px · 85 B')).toHaveLength(2);
  expect(prepare).toHaveBeenCalledWith(
    { depth: 8, dither: false, trimWhite: false },
    expect.any(AbortSignal),
  );
  fireEvent.change(control('Cast name'), { target: { value: '  ' } });
  expect(button('Create copy')).toBeDisabled();
  fireEvent.change(control('Cast name'), { target: { value: '  Lighthouse  ' } });
  expect(prepare).toHaveBeenCalledOnce();
  fireEvent.click(button('Create copy'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(onApply).toHaveBeenCalledOnce();
  expect(onApply.mock.calls[0][0]).toBe(image);
  expect(onApply.mock.calls[0][1]).toBe('Lighthouse');
});

it('limits movie colors by depth, passes trim and dither to the converter and turns dither off for RGBA', async () => {
  const { prepare } = dialog();
  const swatches = () => screen.getByRole('img', { name: 'Movie palette colors' }).children;
  expect(swatches()).toHaveLength(5);
  choose('2');
  expect(swatches()).toHaveLength(4);
  choose('1');
  expect(swatches()).toHaveLength(2);
  expect(swatches()[1]).toHaveAttribute('title', '1 · #00ff00');
  fireEvent.click(control('Dither'));
  fireEvent.click(control('Trim white space'));
  expect(prepare).toHaveBeenLastCalledWith(
    { depth: 1, dither: true, trimWhite: true },
    expect.any(AbortSignal),
  );
  choose('rgba');
  expect(control('Dither')).toBeDisabled();
  expect(control('Dither')).not.toBeChecked();
  expect(prepare).toHaveBeenLastCalledWith(
    { depth: 'rgba', dither: false, trimWhite: true },
    expect.any(AbortSignal),
  );
  expect(screen.queryByRole('img', { name: 'Movie palette colors' })).not.toBeInTheDocument();
  expect(await screen.findByRole('img', { name: 'Converted bitmap' })).toBeVisible();
});

it('allows a new RGBA import and trim without a movie palette', async () => {
  const { prepare, close, onApply } = dialog({ movie: undefined, existing: false });
  expect(control('Color depth')).toHaveValue('rgba');
  expect(control('Dither')).toBeDisabled();
  for (const option of screen.getAllByRole('option', { name: /-bit/ }))
    expect(option).toBeDisabled();
  expect(screen.getByText(/Set a movie palette/)).toBeVisible();
  fireEvent.click(control('Trim white space'));
  expect(prepare).toHaveBeenLastCalledWith(
    { depth: 'rgba', dither: false, trimWhite: true },
    expect.any(AbortSignal),
  );
  await waitFor(() => expect(button('Import image')).toBeEnabled());
  fireEvent.click(button('Import image'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(onApply).toHaveBeenCalledWith(image, 'Bay.png');
});

it('ignores late conversions, including revisiting the same depth, and never saves a stale result', async () => {
  const jobs: { signal: AbortSignal; resolve: (value: Result) => void }[] = [];
  const { onApply } = dialog({
    prepare: (_, signal) => new Promise((resolve) => jobs.push({ signal, resolve })),
  });
  expect(button('Create copy')).toBeDisabled();
  choose('2');
  choose('8');
  expect(jobs[0].signal.aborted).toBe(true);
  expect(jobs[1].signal.aborted).toBe(true);
  await act(async () => jobs[0].resolve(image));
  expect(button('Create copy')).toBeDisabled();
  const result = { ...image, widthPx: 1, byteLength: 1024 };
  await act(async () => jobs[2].resolve(result));
  await act(async () => jobs[1].resolve(image));
  expect(screen.getByText('1 × 1 px · 1.0 KiB')).toBeVisible();
  fireEvent.click(control('Trim white space'));
  expect(button('Create copy')).toBeDisabled();
  expect(screen.queryByRole('img', { name: 'Converted bitmap' })).not.toBeInTheDocument();
  fireEvent.submit(button('Create copy').closest('form')!);
  expect(onApply).not.toHaveBeenCalled();
  await act(async () => jobs[3].resolve(result));
  await act(async () => fireEvent.click(button('Create copy')));
  expect(onApply.mock.calls[0][0]).toBe(result);
});

it('aborts pending work when the source changes or the dialog closes', () => {
  const signals: AbortSignal[] = [];
  const { props, rerender, close, unmount } = dialog({
    prepare: (_, signal) => {
      signals.push(signal);
      return new Promise(() => {});
    },
  });
  rerender(<StudioBitmapConversion {...props} source={{ ...source, sha256: 'b'.repeat(64) }} />);
  expect(signals[0].aborted).toBe(true);
  expect(signals[1].aborted).toBe(false);
  expect(button('Cancel')).toBeEnabled();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
  unmount();
  expect(signals[1].aborted).toBe(true);
});

it('recovers from preview and save errors and prevents a second save during commit', async () => {
  const { close, onApply } = dialog({
    prepare: async (options) => {
      if (options.depth === 8) throw new Error('Try RGBA to keep transparency.');
      return image;
    },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Try RGBA');
  expect(button('Create copy')).toBeDisabled();
  choose('rgba');
  await waitFor(() => expect(button('Create copy')).toBeEnabled());
  onApply.mockRejectedValueOnce(new Error('The Cast changed.'));
  fireEvent.click(button('Create copy'));
  expect(await screen.findByRole('alert')).toHaveFocus();
  expect(screen.getByRole('alert')).toHaveTextContent('The Cast changed.');
  expect(close).not.toHaveBeenCalled();
  let resolve!: () => void;
  onApply.mockImplementationOnce(() => new Promise<void>((done) => (resolve = done)));
  fireEvent.click(button('Create copy'));
  expect(button('Cancel')).toBeDisabled();
  expect(control('Color depth')).toBeDisabled();
  fireEvent.submit(button('Create copy').closest('form')!);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(close).not.toHaveBeenCalled();
  expect(onApply).toHaveBeenCalledTimes(2);
  await act(async () => resolve());
  expect(close).toHaveBeenCalledOnce();
});
