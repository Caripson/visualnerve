import { afterEach, expect, it, vi } from 'vitest';
import { encodeBitmapPng } from '../src/studio/bitmap';
import { emptyStudioProject, type StudioAssetV1 } from '../src/studio/document';
import * as filmProjection from '../src/studio/film-loop-projection';
import {
  renderStudioInkLayers,
  renderStudioStageFrame,
  studioStageFrameSVG,
  type StudioStageFrameExportSource,
} from '../src/studio/stage-frame-export';
import { captureStudioStageTheme } from '../src/studio/stage-projection';
import { trailLayerId, type StudioTrailMark } from '../src/studio/sprite-trails';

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
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }),
  );
  const decode = vi.fn(async () => {});
  vi.stubGlobal(
    'Image',
    class {
      decode = decode;
      naturalWidth = 2;
      naturalHeight = 1;
      onload?: () => void;
      set src(_url: string) {
        queueMicrotask(() => this.onload?.());
      }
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

function filmLoopFixture() {
  const source = fixture();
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
  return source;
}

it('isolates a centered Film Loop and applies the outer opacity and clip once', async () => {
  const source = filmLoopFixture();
  const { writes, draw, fill, ctx } = surfaces();
  const layers = await renderStudioInkLayers(source);
  expect([...layers.keys()]).toEqual(['host']);
  expect(layers.get('host')).toMatchObject({ x: 37, y: 28 });
  expect(Array.from(writes.mock.calls[0][0].data.slice(0, 4))).toEqual([1, 128, 255, 255]);
  expect(draw).toHaveBeenCalledOnce();
  expect(fill).toHaveBeenCalledOnce();
  expect(ctx).toMatchObject({ globalAlpha: 0.7, globalCompositeOperation: 'destination-in' });
});

it('projects recorded Film Loop phases and isolates their local Ink when the host is gone', async () => {
  const source = filmLoopFixture();
  const { writes, read, fill } = surfaces();
  const loop = source.project.cast.at(-1)!.content;
  if (loop.kind !== 'filmLoop') throw new Error('Missing Film Loop');
  loop.source.spans[0].firstFrame = 1;
  const [sprite] = source.project.sprites;
  source.project.sprites = [];
  source.trails = [
    { spriteId: sprite.id, marks: [0, 1].map((filmFrame) => ({ sprite, scale: 1, filmFrame })) },
  ];
  const layers = await renderStudioInkLayers(source);
  expect([...layers.keys()]).toEqual([trailLayerId(sprite.id)]);
  expect(fill).toHaveBeenCalledTimes(2);
  expect(writes).toHaveBeenCalledOnce();
  expect(read).not.toHaveBeenCalled();
});

it('projects only the current Film Loop stamp before a trail replay is cancelled', async () => {
  const source = filmLoopFixture();
  const [sprite] = source.project.sprites;
  source.project.sprites = [];
  source.trails = [
    {
      spriteId: sprite.id,
      marks: Array.from({ length: 64 }, (_, i) => ({ sprite, scale: 1, filmFrame: i % 3 })),
    },
  ];
  const project = vi.spyOn(filmProjection, 'projectStudioFilmLoop');
  const { writes } = surfaces();
  const controller = new AbortController();
  writes.mockImplementationOnce(() => controller.abort());
  await expect(
    renderStudioInkLayers(source, {
      signal: controller.signal,
      assertCurrent() {},
      async check() {},
    }),
  ).rejects.toHaveProperty('name', 'AbortError');
  expect(writes).toHaveBeenCalledOnce();
  expect(project).toHaveBeenCalledOnce();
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

it('keeps a departed sprite’s trails in the same slot in live, SVG and PNG even when its anchor is culled', async () => {
  const source = fixture();
  const { create } = surfaces();
  const paper = { ...source.project.sprites[0], castId: 'shape', ink: undefined };
  source.project.sprites = [
    { ...paper, id: 'back' },
    { ...paper, id: 'hidden', opacity: 0 },
    { ...paper, id: 'front', color: '#abcdef' },
  ];
  const mark = { sprite: { ...paper, id: 'gone', opacity: 0.6, color: '#221133' }, scale: 2 };
  source.trails = [{ spriteId: 'gone', beforeId: 'hidden', marks: [mark] }];
  source.transitionOpacity = 0.3;
  expect(() => studioStageFrameSVG(source)).toThrow(/asynchronous/);
  const live = await renderStudioInkLayers(source);
  expect([...live.keys()]).toEqual([trailLayerId('gone')]);
  expect(live.get(trailLayerId('gone'))).toMatchObject({
    x: 30,
    y: 23,
    canvas: { width: 8, height: 4 },
  });
  const batch = await text(create.mock.calls[0][0]);
  expect(batch).toContain('#221133');
  expect(batch).toContain('opacity="0.6"');
  expect(batch).not.toContain('opacity="0.3"');
  const svg = await text(await renderStudioStageFrame('svg', source));
  const stampAt = svg.indexOf('data:image/png;base64,AAAA');
  expect(svg.indexOf('#214365')).toBeGreaterThan(-1);
  expect(stampAt).toBeGreaterThan(svg.indexOf('#214365'));
  expect(stampAt).toBeLessThan(svg.indexOf('#abcdef'));
  expect(svg).toContain('opacity="0.3"');
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['PNG'], { type: 'image/png' })),
  );
  expect((await renderStudioStageFrame('png', source)).type).toBe('image/png');
  expect(await text(create.mock.calls.at(-1)![0])).toBe(svg);
});

it('erases only earlier stamps in the clipped world polygon and preserves the recorded transforms', async () => {
  const source = fixture();
  const { draw, ctx, fill } = surfaces();
  const sprite = { ...source.project.sprites[0], ink: undefined };
  const mark = { sprite, scale: 1 };
  const erase: StudioTrailMark = {
    erase: [
      { x: 29, y: 22 },
      { x: 35, y: 24 },
      { x: 34, y: 25 },
      { x: 30, y: 26 },
    ],
  };
  source.origin = { x: 33, y: 19 };
  source.project.sprites = [];
  source.trails = [{ spriteId: sprite.id, marks: [mark, erase, mark] }];
  const [layer] = (await renderStudioInkLayers(source)).values();
  expect(layer).toMatchObject({ x: 33, y: 24, canvas: { width: 3, height: 2 } });
  expect(ctx.lineTo.mock.calls).toEqual([
    [-4, -2],
    [2, 0],
    [1, 1],
    [-3, 2],
  ]);
  expect(ctx).toMatchObject({ globalCompositeOperation: 'destination-out' });
  expect(draw).toHaveBeenCalledTimes(2);
  expect(fill.mock.invocationCallOrder[0]).toBeGreaterThan(draw.mock.invocationCallOrder[0]);
  expect(fill.mock.invocationCallOrder[0]).toBeLessThan(draw.mock.invocationCallOrder[1]);
  expect(sprite.transform.xPx).toBe(32);
  source.trails = [{ spriteId: sprite.id, marks: [erase] }];
  expect((await renderStudioInkLayers(source)).size).toBe(0);
});

it('batches repeated tinted mask quads with a single shared PNG and unique SVG IDs', async () => {
  const source = fixture();
  const { create, decode } = surfaces();
  const sprite = {
    ...source.project.sprites[0],
    color: '#882200',
    ink: { kind: 'mask' as const, castId: 'src' },
  };
  source.project.sprites = [];
  source.trails = [
    {
      spriteId: sprite.id,
      marks: Array.from({ length: 200 }, (_, i) => ({
        sprite: {
          ...sprite,
          transform: {
            ...sprite.transform,
            xPx: i / 2,
            quad: [
              { x: 0.1, y: 0 },
              { x: 1.1, y: 0 },
              { x: 1, y: 1 },
              { x: 0, y: 1 },
            ],
          },
        },
        scale: 1,
      })),
    },
  ];
  await renderStudioInkLayers(source);
  expect(decode).toHaveBeenCalledOnce();
  const batch = await text(create.mock.calls[0][0]);
  expect(batch.match(/data:image\/png;base64,/g)).toHaveLength(1);
  expect(batch.match(/<use /g)).toHaveLength(200);
  expect(batch.match(/<filter /g)).toHaveLength(1);
  const ids = [...batch.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
});

it('keeps projected mask and tint definitions local to each perspective stamp', async () => {
  const source = fixture();
  const { create } = surfaces();
  const [sprite] = source.project.sprites;
  sprite.ink = { kind: 'mask', castId: 'src' };
  sprite.transform.quad = [
    { x: 0.1, y: 0 },
    { x: 0.9, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  source.project.sprites = [];
  source.trails = [
    {
      spriteId: sprite.id,
      marks: ['#ff0000', '#00ff00'].map((color) => ({
        sprite: { ...sprite, color },
        scale: 1,
      })),
    },
  ];
  await renderStudioInkLayers(source);
  const inputs = await Promise.all(create.mock.calls.map(([blob]) => text(blob)));
  expect(inputs).toHaveLength(3);
  expect(inputs[0]).toContain('values="1 0 0');
  expect(inputs[1]).toContain('values="0 0 0');
  expect(inputs[2]).not.toMatch(/ id="|<use |<filter /);
  expect(inputs[2].match(/data:image\/png;base64,AAAA/g)).toHaveLength(2);
});

it('appends only new PNG stamps to a cloned live history, and replays after FIFO, paint and viewport changes', async () => {
  const source = fixture();
  const { create, decode, ctx, draw } = surfaces();
  const sprite = { ...source.project.sprites[0], ink: undefined };
  const mark = (i: number) => ({
    sprite: { ...sprite, transform: { ...sprite.transform, xPx: i / 2 } },
    scale: 1,
  });
  source.project.sprites = [];
  const guard = { signal: new AbortController().signal, assertCurrent() {}, async check() {} };
  let marks = Array.from({ length: 200 }, (_, i) => mark(i));
  const render = async () => {
    source.trails = [{ spriteId: sprite.id, marks: structuredClone(marks) }];
    return (await renderStudioInkLayers(source, guard)).get(trailLayerId(sprite.id))!;
  };
  const first = await render();
  marks.push(mark(200));
  const second = await render();
  expect(first.canvas).not.toBe(second.canvas);
  expect(draw).toHaveBeenCalledWith(first.canvas, 0, 0);
  expect(ctx.setTransform).toHaveBeenCalledTimes(201);
  expect(create).not.toHaveBeenCalled();
  expect(decode).toHaveBeenCalledOnce();
  marks = marks.slice(195);
  ctx.setTransform.mockClear();
  await render();
  expect(ctx.setTransform).toHaveBeenCalledTimes(6);
  Object.assign(source.project.assets[0], png(119));
  await render();
  expect(decode).toHaveBeenCalledTimes(2);
  source.origin = { x: 20, y: -3 };
  const shifted = await render();
  expect(shifted.x).toBe(97);
  expect(ctx.setTransform).toHaveBeenCalledTimes(18);
  marks.push(mark(201));
  await render();
  expect(draw).toHaveBeenCalledWith(shifted.canvas, 0, 0);
  expect(ctx.setTransform).toHaveBeenCalledTimes(19);
  marks[0].sprite.opacity = 0.4;
  await render();
  expect(ctx.setTransform).toHaveBeenCalledTimes(26);
});

it('stops during a warm PNG replay without publishing the cancelled canvas', async () => {
  const source = fixture();
  const { draw } = surfaces();
  const sprite = { ...source.project.sprites[0], ink: undefined };
  source.project.sprites = [];
  source.trails = [
    { spriteId: sprite.id, marks: Array.from({ length: 400 }, () => ({ sprite, scale: 1 })) },
  ];
  const controller = new AbortController();
  draw.mockImplementation(() => {
    if (draw.mock.calls.length === 5) controller.abort();
  });
  await expect(
    renderStudioInkLayers(source, {
      signal: controller.signal,
      assertCurrent() {},
      async check() {},
    }),
  ).rejects.toHaveProperty('name', 'AbortError');
  expect(draw).toHaveBeenCalledTimes(5);
});

it('samples the underlying Stage and surviving stamps for Ink, then composites the trail below the live sprite', async () => {
  const source = fixture();
  const { draw, writes, read, create } = surfaces();
  const sprite = source.project.sprites[0];
  source.project.sprites.unshift({ ...sprite, id: 'paper', castId: 'shape', ink: undefined });
  source.trails = [
    {
      spriteId: sprite.id,
      beforeId: sprite.id,
      marks: [
        { sprite: { ...sprite, ink: undefined }, scale: 1 },
        { sprite, scale: 1 },
      ],
    },
  ];
  const layers = await renderStudioInkLayers(source);
  expect([...layers.keys()]).toEqual([trailLayerId(sprite.id), sprite.id]);
  expect(await text(create.mock.calls[0][0])).toContain('#214365');
  const trail = layers.get(trailLayerId(sprite.id))!.canvas;
  const trailDraws = draw.mock.calls.flatMap(([value], i) =>
    value === trail ? [draw.mock.invocationCallOrder[i]] : [],
  );
  expect(trailDraws).toHaveLength(2);
  expect(trailDraws[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
  expect(trailDraws[1]).toBeGreaterThan(writes.mock.invocationCallOrder[0]);
  expect(trailDraws[1]).toBeLessThan(read.mock.invocationCallOrder[1]);
});
