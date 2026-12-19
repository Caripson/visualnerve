import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  emptyStudioProject,
  type StudioFilmLoop,
  type StudioStageFrame,
} from '../src/studio/document';
import { StudioFilmLoopPreview } from '../src/studio/StudioFilmLoopPreview';
import type { InkEntry, StageInkLayer } from '../src/studio/stage-ink-raster';

// Keep the live hook, layer projection and mounted canvas. Replace rasterization, which
// needs the browser's image decoder and 2D context.
const paint = vi.hoisted(() =>
  vi.fn<
    (frame: StudioStageFrame, entries: InkEntry<unknown>[]) => Promise<Map<string, StageInkLayer>>
  >(),
);
vi.mock('../src/studio/stage-ink-raster', () => ({ renderInkStack: paint }));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  paint.mockImplementation(async (_frame, [host]) => {
    if (host?.type !== 'film') throw new Error('Expected the preview Film Loop');
    const canvas = document.createElement('canvas');
    return new Map([[host.id, { x: 7, y: 3, canvas }]]);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  paint.mockReset();
});

function fixture() {
  const project = emptyStudioProject();
  project.stageFrame = { widthPx: 500, heightPx: 300, background: '#bb2233' };
  const bytes = encodeBitmapPng(createBitmap(1, 1, '#dd3300'));
  project.assets.push({
    id: 'pixels',
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    widthPx: 1,
    heightPx: 1,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  project.cast.push(
    { id: 'disc', name: 'Disc', content: { kind: 'shape', shape: 'ellipse' } },
    { id: 'image', name: 'Orange', content: { kind: 'asset', assetId: 'pixels' } },
  );
  const bounds = { xPx: -10, yPx: 10, widthPx: 28.5, heightPx: 15 };
  const sprite = {
    id: 'base',
    name: 'Background',
    castId: 'disc',
    opacity: 1,
    transform: { ...bounds, rotationRad: 0 },
  };
  project.sprites.push({ ...sprite, id: 'parent' });
  const content: StudioFilmLoop = {
    kind: 'filmLoop',
    framing: 'center',
    audio: false,
    loop: true,
    bounds,
    source: {
      scene: { id: 'local', name: 'Local', frameCount: 2 },
      stageLayerOrder: 'score',
      channels: [
        { id: 'bottom', name: 'Bottom', sceneId: 'local' },
        { id: 'top', name: 'Top', sceneId: 'local' },
      ],
      sprites: [
        sprite,
        { ...sprite, id: 'ink', name: 'Overlay', castId: 'image', ink: { kind: 'addPin' } },
      ],
      spans: [
        { id: 'base-span', channelId: 'bottom', spriteId: 'base', firstFrame: 0, endFrame: 2 },
        { id: 'ink-span', channelId: 'top', spriteId: 'ink', firstFrame: 0, endFrame: 1 },
      ],
      audioClips: [],
      tracks: [],
    },
  };
  return { project, content, frame: 0, start: 0, playing: false, play: vi.fn(), onFrame: vi.fn() };
}

it('composes the draft in isolation and falls back to native artwork if no layer is returned', async () => {
  const props = fixture();
  const view = render(<StudioFilmLoopPreview {...props} />);
  await waitFor(() =>
    expect(view.container.querySelector('[data-stage-ink-layer] canvas')).toBeInTheDocument(),
  );
  const [frame, layers] = paint.mock.calls[0];
  expect(frame).toEqual({ widthPx: 29, heightPx: 15, background: 'transparent' });
  expect(layers).toMatchObject([
    {
      type: 'film',
      clip: [
        { x: 0, y: 0 },
        { x: 28.5, y: 0 },
        { x: 28.5, y: 15 },
        { x: 0, y: 15 },
      ],
      layers: [
        { type: 'ordinary', artwork: { sprite: { id: 'base' } } },
        { type: 'bitmap', id: 'ink', ink: 'addPin', asset: props.project.assets[0] },
      ],
    },
  ]);
  expect(view.container.querySelector('[data-stage-ink-layer]')).toHaveStyle({
    left: '7px',
    top: '3px',
  });
  expect(view.container.querySelector('[data-film-layer]')).toBeNull();
  view.rerender(<StudioFilmLoopPreview {...props} onFrame={vi.fn()} />);
  expect(paint).toHaveBeenCalledTimes(1);
  paint.mockResolvedValueOnce(new Map());
  view.rerender(<StudioFilmLoopPreview {...props} frame={1} />);
  await waitFor(() =>
    expect(view.container.querySelector('[data-film-layer="base"]')).toBeInTheDocument(),
  );
  expect(
    view.container.querySelector('[data-stage-ink-layer], [data-film-layer="ink"]'),
  ).toBeNull();
  expect(paint.mock.calls[1][1]).toMatchObject([
    { type: 'film', layers: [{ type: 'ordinary', artwork: { sprite: { id: 'base' } } }] },
  ]);
  expect(props.project.sprites[0].id).toBe('parent');
  expect(props.project.cast).toHaveLength(2);
});

it('keeps the original framing and scales a large placement to fit the raster limit', async () => {
  const props = fixture();
  const view = render(<StudioFilmLoopPreview {...props} widthPx={16384} heightPx={801} />);
  await waitFor(() =>
    expect(view.container.querySelector('[data-stage-ink-layer]')).toBeInTheDocument(),
  );
  const [frame, layers] = paint.mock.calls[0];
  expect(frame).toEqual({ widthPx: 8192, heightPx: 401, background: 'transparent' });
  expect(layers).toMatchObject([
    {
      type: 'film',
      clip: [
        { x: 4088.875, y: 196.5 },
        { x: 4103.125, y: 196.5 },
        { x: 4103.125, y: 204 },
        { x: 4088.875, y: 204 },
      ],
    },
  ]);
  expect(view.container.querySelector('.film-viewport')).toHaveStyle({
    width: '8192px',
    height: '400.5px',
  });
});

it('reports composition errors and bypasses rasterization after the Ink is removed', async () => {
  const props = fixture();
  paint.mockRejectedValueOnce(new Error('Cannot combine layers'));
  const view = render(<StudioFilmLoopPreview {...props} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot combine layers');
  const source = props.content.source;
  const content = {
    ...props.content,
    source: { ...source, sprites: source.sprites.map((s) => ({ ...s, ink: undefined })) },
  };
  view.rerender(<StudioFilmLoopPreview {...props} content={content} />);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByAltText('Orange')).toBeInTheDocument();
  expect(paint).toHaveBeenCalledTimes(1);
});
