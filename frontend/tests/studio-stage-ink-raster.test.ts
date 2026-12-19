import { afterEach, expect, it, vi } from 'vitest';
import { encodeBitmapPng } from '../src/studio/bitmap';
import { emptyStudioProject, type StudioAssetV1 } from '../src/studio/document';
import {
  renderStudioInkLayers,
  renderStudioStageFrame,
  studioStageFrameSVG,
  type StudioStageFrameExportSource,
} from '../src/studio/stage-frame-export';
import { captureStudioStageTheme } from '../src/studio/stage-projection';

function png(red = 1): StudioAssetV1 {
  const data = new Uint8ClampedArray([red, 128, 255, 255, 241, 0, 8, 128]);
  const bytes = encodeBitmapPng({ width: 2, height: 1, data });
  return {
    id: 'image',
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 2,
    heightPx: 1,
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.length,
    sha256: '0'.repeat(64),
  };
}
function fixture(): StudioStageFrameExportSource {
  const project = emptyStudioProject();
  project.assets = [png()];
  project.cast = [
    { id: 'src', name: 'Image', content: { kind: 'asset', assetId: 'image' } },
    {
      id: 'shape',
      name: 'Paper',
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#214365' } },
    },
  ];
  project.sprites = [
    {
      id: 'ink',
      name: 'Ink',
      castId: 'src',
      opacity: 1,
      transform: { xPx: 32, yPx: 24, widthPx: 4, heightPx: 2, rotationRad: 0 },
      ink: { kind: 'add' },
    },
  ];
  return {
    project,
    frame: { widthPx: 160, heightPx: 90, background: '#f08101' },
    chart: { diagramName: 'Stage', nodeTitles: new Map() },
    theme: captureStudioStageTheme(),
  };
}

// Observe the unpremultiplied samples passed to the renderer. Browser tests
// separately check actual decoding, source-over and the final displayed RGB.
function surfaces() {
  const image = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const writes = vi.fn((_data: ReturnType<typeof image>) => {});
  const read = vi.fn((_x: number, _y: number, w: number, h: number) => image(w, h));
  const draw = vi.fn();
  const fill = vi.fn();
  const rect = vi.fn();
  const ctx = {
    createImageData: image,
    putImageData: writes,
    getImageData: read,
    drawImage: draw,
    setTransform: vi.fn(),
    fillRect: rect,
    fill,
    beginPath: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
  const create = vi.fn((_blob: Blob) => 'blob:test');
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
  const decode = vi.fn(async () => {});
  vi.stubGlobal(
    'Image',
    class {
      decode = decode;
      naturalWidth = 2;
      naturalHeight = 1;
    },
  );
  return { writes, read, draw, fill, rect, ctx, create, revoke, decode };
}
async function text(blob: Blob) {
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('samples original bytes at pixel centers, retains source alpha, and does not apply the transition twice', async () => {
  const source = fixture();
  const { writes, read } = surfaces();
  source.transitionOpacity = 0.25;
  source.project.sprites[0].opacity = 0.5;
  const [layer] = (await renderStudioInkLayers(source)).values();
  expect([layer.x, layer.y, layer.canvas.width, layer.canvas.height]).toEqual([32, 24, 4, 2]);
  expect(read).not.toHaveBeenCalled();
  const row = [241, 1, 0, 128, 241, 1, 0, 128, 225, 129, 9, 64, 225, 129, 9, 64];
  expect(Array.from(writes.mock.calls[0][0].data)).toEqual([...row, ...row]);
  Object.assign(source.project.assets[0], png(30));
  await renderStudioInkLayers(source);
  expect(writes.mock.calls[1][0].data[0]).toBe(14);
});

it('samples the reflected perspective from the original, clipped to visible Stage pixels', async () => {
  const source = fixture();
  const { writes } = surfaces();
  source.frame.background = 'transparent';
  const sprite = source.project.sprites[0];
  sprite.ink = { kind: 'reverse' };
  sprite.transform.flipH = true;
  sprite.transform.quad = [
    { x: 0.5, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  source.positionOverrides = [{ spriteId: 'ink', spanId: '', instanceId: 'move', xPx: -1, yPx: 3 }];
  const [layer] = (await renderStudioInkLayers(source)).values();
  expect([layer.x, layer.y, layer.canvas.width, layer.canvas.height]).toEqual([0, 3, 3, 2]);
  const rgba = writes.mock.calls[0][0].data;
  expect(Array.from(rgba.slice(0, 4))).toEqual([1, 128, 255, 255]);
  expect(Array.from(rgba.slice(12, 16))).toEqual([241, 0, 8, 128]);
  expect(Array.from(rgba.slice(8, 12))).toEqual([0, 0, 0, 0]);
  expect(Array.from(rgba.slice(16, 20))).toEqual([1, 128, 255, 255]);
});

it('clips a solid Stage background in an extended Build viewport and keeps world coordinates', async () => {
  const source = fixture();
  const { rect, read, writes } = surfaces();
  source.origin = { x: -20, y: 12 };
  source.project.stageFrame = { ...source.frame, widthPx: 34 };
  source.project.sprites[0].transform.xPx = -2;
  const row = [0, 0, 0, 0, 0, 0, 0, 0, 240, 129, 1, 255, 240, 129, 1, 255];
  read.mockImplementationOnce(() => ({
    width: 4,
    height: 2,
    data: new Uint8ClampedArray([...row, ...row]),
  }));
  const [layer] = (await renderStudioInkLayers(source)).values();
  expect([layer.x, layer.y]).toEqual([-2, 24]);
  expect(rect).toHaveBeenCalledWith(2, -24, 34, 90);
  expect(Array.from(writes.mock.calls[0][0].data.slice(0, 16))).toEqual([
    1, 128, 255, 255, 1, 128, 255, 255, 225, 129, 9, 128, 225, 129, 9, 128,
  ]);
  expect(source.project.sprites[0].transform).toMatchObject({ xPx: -2, yPx: 24 });
});

it('reads the cropped backdrop once and leaves ordinary layers and highlights in the outer SVG', async () => {
  const input = fixture();
  const { create, revoke, read, writes } = surfaces();
  const sprite = input.project.sprites[0];
  const paper = {
    ...sprite,
    id: 'sheet',
    castId: 'shape',
    ink: undefined,
    opacity: 0.5,
    transform: { ...sprite.transform, widthPx: 30, heightPx: 22 },
  };
  input.project.sprites = [paper, sprite, { ...paper, id: 'above', color: '#abcdef' }];
  input.spriteHighlights = [
    { spriteId: 'ink', spanId: '', instanceId: 'demo', untilTick: 50, color: '#f00' },
  ];
  input.transitionOpacity = 0.8;
  read.mockImplementationOnce((_x, _y, width, height) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  }));
  expect(() => studioStageFrameSVG(input)).toThrow(/asynchronous/);
  const svg = await text(await renderStudioStageFrame('svg', input));
  expect(read).toHaveBeenCalledWith(0, 0, 4, 2);
  expect(Array.from(writes.mock.calls[0][0].data.slice(0, 4))).toEqual([0, 127, 254, 255]);
  expect(create).toHaveBeenCalledTimes(1);
  const below = await text(create.mock.calls[0][0]);
  expect(below).toContain('viewBox="32 24 4 2"');
  expect(below).toContain('#214365');
  expect(below).not.toMatch(/#abcdef|highlight|opacity="0.8"/);
  expect(revoke).toHaveBeenCalledWith('blob:test');
  expect(svg.indexOf('#214365')).toBeLessThan(svg.indexOf('data:image/png;base64,AAAA'));
  expect(svg.indexOf('#abcdef')).toBeGreaterThan(svg.indexOf('data:image/png;base64,AAAA'));
  expect(svg).toContain('data-highlight-sprite="ink"');
  expect(svg).toContain('opacity="0.8"');
});

it('isolates a centered Film Loop and applies the outer opacity and clip once', async () => {
  const source = fixture();
  const { writes, draw, fill, ctx } = surfaces();
  const [sprite] = source.project.sprites;
  source.project.cast.push({
    id: 'loop',
    name: 'Loop',
    content: {
      kind: 'filmLoop',
      framing: 'center',
      loop: true,
      audio: false,
      bounds: { xPx: 32, yPx: 24, widthPx: 4, heightPx: 2 },
      source: {
        stageLayerOrder: 'score',
        scene: { id: 'scene', name: 'Loop', frameCount: 3 },
        channels: [{ id: 'channel', name: 'Image', sceneId: 'scene' }],
        sprites: [sprite],
        spans: [{ id: 'span', spriteId: 'ink', channelId: 'channel', firstFrame: 0, endFrame: 3 }],
        tracks: [],
        audioClips: [],
      },
    },
  });
  source.project.sprites = [
    {
      ...sprite,
      id: 'host',
      castId: 'loop',
      opacity: 0.7,
      ink: undefined,
      transform: { ...sprite.transform, widthPx: 14, heightPx: 10 },
    },
  ];
  const layers = await renderStudioInkLayers(source);
  expect([...layers.keys()]).toEqual(['host']);
  expect(layers.get('host')).toMatchObject({ x: 37, y: 28 });
  expect(Array.from(writes.mock.calls[0][0].data.slice(0, 4))).toEqual([1, 128, 255, 255]);
  expect(draw).toHaveBeenCalledOnce();
  expect(fill).toHaveBeenCalledOnce();
  expect(ctx).toMatchObject({ globalAlpha: 0.7, globalCompositeOperation: 'destination-in' });
});

it('reuses the decoded PNG across placements and never samples video above Ink in a live frame', async () => {
  const source = fixture();
  const { draw, ctx, create, decode } = surfaces();
  const sprite = source.project.sprites[0];
  source.project.sprites.unshift({
    ...sprite,
    id: 'back',
    ink: undefined,
    opacity: 0.6,
    transform: { ...sprite.transform, xPx: 30, widthPx: 10, flipH: true },
  });
  source.project.mediaAssets = [
    {
      id: 'v',
      formatVersion: 1,
      mime: 'video/webm',
      kind: 'video',
      encoding: 'base64',
      data: 'AA==',
      byteLength: 1,
      widthPx: 40,
      heightPx: 30,
      durationMs: 2000,
      sha256: '1'.repeat(64),
    },
  ];
  source.project.cast.push({
    id: 'movie',
    name: 'Video',
    content: { kind: 'media', assetId: 'v' },
  });
  source.project.sprites.push({ ...sprite, id: 'front', castId: 'movie', ink: undefined });
  await renderStudioInkLayers(source);
  expect(ctx.setTransform).toHaveBeenCalledWith(-5, 0, 0, 2, 8, 0);
  sprite.transform.xPx = 33;
  await renderStudioInkLayers(source);
  expect(ctx.setTransform).toHaveBeenLastCalledWith(-5, 0, 0, 2, 7, 0);
  expect(draw).toHaveBeenCalledTimes(2);
  expect(create).not.toHaveBeenCalled();
  expect(decode).toHaveBeenCalledOnce();
  Object.assign(source.project.assets[0], png(72));
  await renderStudioInkLayers(source);
  expect(decode).toHaveBeenCalledTimes(2);
});

it('cancels a pending backdrop decode and releases its URL', async () => {
  const input = fixture();
  const { decode, revoke, draw } = surfaces();
  const sprite = input.project.sprites[0];
  input.project.sprites.unshift({ ...sprite, id: 'cover', castId: 'shape', ink: undefined });
  const cancel = new AbortController();
  decode.mockImplementationOnce(() => {
    cancel.abort();
    return new Promise<void>(() => {});
  });
  await expect(
    renderStudioInkLayers(input, { signal: cancel.signal, assertCurrent() {}, async check() {} }),
  ).rejects.toHaveProperty('name', 'AbortError');
  expect(revoke).toHaveBeenCalledWith('blob:test');
  expect(draw).not.toHaveBeenCalled();
});
