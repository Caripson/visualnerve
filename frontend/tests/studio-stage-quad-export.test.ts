import { afterEach, expect, it, vi } from 'vitest';
import { emptyStudioProject, type SpriteQuad, type StudioFilmLoop } from '../src/studio/document';
import { projectQuad, spriteCorners, unitQuad } from '../src/studio/sprite-quad';
import {
  renderStudioStageFrame,
  studioStageFrameSVG,
  type StudioStageFrameExportSource,
} from '../src/studio/stage-frame-export';
import { captureStudioStageTheme } from '../src/studio/stage-projection';
import { filmQuadPlacement } from '../src/studio/stage-quad-export';

const quad: SpriteQuad = [{ x: 0.25, y: 0.25 }, ...unitQuad.slice(1)] as SpriteQuad;

async function svgDownload(input: StudioStageFrameExportSource) {
  const blob = await renderStudioStageFrame('svg', input);
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function source(): StudioStageFrameExportSource {
  const project = emptyStudioProject();
  project.cast = [
    {
      id: 'card',
      name: 'Card',
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#ad450e' } },
    },
  ];
  project.sprites = [
    {
      id: 's',
      castId: 'card',
      name: 'Orange',
      opacity: 0.72,
      transform: { xPx: 10, yPx: 15, widthPx: 40, heightPx: 28, rotationRad: 0, quad },
    },
  ];
  return {
    project,
    frame: { widthPx: 80, heightPx: 64, background: 'transparent' },
    chart: { diagramName: 'Stage', nodeTitles: new Map() },
    theme: captureStudioStageTheme(),
  };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('preserves an affine quad as exact vector artwork with no raster dependency', async () => {
  const input = source();
  const pose = input.project.sprites[0].transform;
  pose.quad = [
    { x: 0.2, y: 0.1 },
    { x: 1.2, y: 0.1 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  pose.rotationRad = 0.7;
  pose.flipH = true;
  pose.skewDeg = 12;
  const svg = studioStageFrameSVG(input);
  expect(svg).not.toMatch(/image\/png|matrix3d|#quad-/);
  const element = new DOMParser()
    .parseFromString(svg, 'image/svg+xml')
    .querySelector('g[transform]')!;
  const [a, b, c, d, e, f] = element.getAttribute('transform')!.slice(7, -1).split(' ').map(Number);
  const expected = spriteCorners(pose);
  unitQuad.forEach(({ x, y }, i) => {
    expect(a * x * pose.widthPx + c * y * pose.heightPx + e).toBeCloseTo(expected[i].x, 8);
    expect(b * x * pose.widthPx + d * y * pose.heightPx + f).toBeCloseTo(expected[i].y, 8);
  });
  expect(await svgDownload(input)).toEqual(svg);
});

it('maps native snapshot tiles at pixel boundaries and preserves one selectable outline per placement', () => {
  const input = source();
  input.spriteHighlights = [
    { spriteId: 's', spanId: '', instanceId: 'demo', untilTick: 50, color: '#f00' },
  ];
  const svg = studioStageFrameSVG(input);
  const dom = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(dom.querySelector('parsererror')).toBeNull();
  expect(dom.querySelector('[data-highlight-sprite]')?.getAttribute('points')).toBe(
    '20,22 50,15 50,43 10,43',
  );
  expect(dom.querySelectorAll('rect[fill="#ad450e"]')).toHaveLength(1);
  const tiles = dom.querySelectorAll('svg[x]');
  expect(tiles.length).toBeGreaterThan(1);
  for (const tile of tiles) {
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((key) => Number(tile.getAttribute(key)));
    expect([x, y, w, h].every(Number.isInteger)).toBe(true);
    const [a, b, c, d, e, f] = tile
      .firstElementChild!.getAttribute('transform')!
      .slice(7, -1)
      .split(' ')
      .map(Number);
    const p = { x: w / 2 - e, y: h / 2 - f },
      det = a * d - b * c;
    const projected = projectQuad(spriteCorners(input.project.sprites[0].transform), {
      x: (p.x * d - c * p.y) / det / 40,
      y: (p.y * a - b * p.x) / det / 28,
    });
    expect(projected.x).toBeCloseTo(x + w / 2, 7);
    expect(projected.y).toBeCloseTo(y + h / 2, 7);
  }
});

it('composes child and parent distortion once, clipping to the centered Film Loop and grouping opacity', () => {
  const input = source();
  const film: StudioFilmLoop = {
    kind: 'filmLoop',
    framing: 'center',
    loop: true,
    audio: false,
    bounds: { xPx: 0, yPx: 0, widthPx: 24, heightPx: 20 },
    source: {
      stageLayerOrder: 'score',
      scene: { id: 'scene', name: 'Loop', frameCount: 3 },
      channels: [{ id: 'channel', name: 'Card', sceneId: 'scene' }],
      sprites: [
        {
          id: 'inner',
          name: 'Local',
          castId: 'card',
          opacity: 0.5,
          transform: { xPx: 0, yPx: 0, widthPx: 24, heightPx: 20, rotationRad: 0.22, quad },
        },
      ],
      spans: [{ id: 'span', spriteId: 'inner', channelId: 'channel', firstFrame: 0, endFrame: 3 }],
      tracks: [],
      audioClips: [],
    },
  };
  input.project.cast.push({ id: 'loop', name: 'Loop', content: film });
  input.project.sprites[0].castId = 'loop';
  const dom = new DOMParser().parseFromString(studioStageFrameSVG(input), 'image/svg+xml');
  const clip = dom.querySelector('clipPath polygon')!;
  const host = spriteCorners(input.project.sprites[0].transform);
  const clipPoints = clip
    .getAttribute('points')!
    .split(' ')
    .map((pair) => pair.split(',').map(Number));
  unitQuad.forEach(({ x, y }, i) => {
    const p = projectQuad(host, { x: (8 + 24 * x) / 40, y: (4 + 20 * y) / 28 });
    expect(clipPoints[i][0]).toBeCloseTo(p.x);
    expect(clipPoints[i][1]).toBeCloseTo(p.y);
  });
  expect(dom.querySelector('g[opacity="0.72"] g[opacity="0.5"]')).not.toBeNull();
  expect(dom.querySelectorAll('g[id^="quad-"]')).toHaveLength(1);
});

it('keeps partially clipped layers finite past a perspective horizon', () => {
  const frame: SpriteQuad = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const film = filmQuadPlacement(
    frame,
    100,
    100,
    { x: 0, y: 0, scaleX: 1, scaleY: 1, layers: [] },
    { widthPx: 100, heightPx: 100 },
  );
  const child = unitQuad.map(({ x, y }) => ({ x: x * 100, y: y * 125 })) as SpriteQuad;
  const { corners, matrix: m } = film.place(child);
  expect(corners).toEqual(film.clip);
  const point = { x: 0.4, y: 0.75 };
  const p = projectQuad(frame, { x: point.x, y: point.y * 1.25 });
  const w = m.g * point.x + m.h * point.y + m.z;
  expect((m.a * point.x + m.c * point.y + m.e) / w).toBeCloseTo(p.x);
  expect((m.b * point.x + m.d * point.y + m.f) / w).toBeCloseTo(p.y);
});

function canvasStub(decode: () => Promise<void>) {
  let projected: ImageData | undefined;
  const pixels = (width: number, height: number) =>
    ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData;
  const context = {
    drawImage: vi.fn(),
    createImageData: pixels,
    getImageData: () => {
      const input = pixels(8, 8);
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const i = 4 * (y * 8 + x);
          input.data[i] = 250;
          input.data[i + 3] = x >= 2 && x < 6 && y >= 2 && y < 6 ? 0 : 255;
        }
      return input;
    },
    putImageData: (image: ImageData) => {
      projected = image;
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QUJD');
  vi.stubGlobal(
    'Image',
    class {
      decode = decode;
    },
  );
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:project');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return () => projected!;
}

it('inverse samples a hole and antialiases the outer edge without darkening its color', async () => {
  const result = canvasStub(async () => undefined);
  const input = source();
  const svg = await svgDownload(input);
  expect(svg).toContain('href="data:image/png;base64,QUJD"');
  expect(svg).not.toContain('matrix3d');
  const { width, height, data } = result();
  expect([width, height]).toEqual([40, 28]);
  const pixel = (x: number, y: number) => [
    ...data.slice(4 * (width * y + x), 4 * (width * y + x + 1)),
  ];
  expect(pixel(1, 1)[3]).toBe(0);
  expect(pixel(13, 8)).toEqual([250, 0, 0, 255]);
  expect(pixel(26, 18)[3]).toBe(0);
  const edge = data.findIndex((value, i) => i % 4 === 3 && value > 0 && value < 255);
  expect(edge).toBeGreaterThan(0);
  expect(data[edge - 3]).toBe(250);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:project');
});

it('revokes an in-flight surface and never publishes it on session cancellation', async () => {
  const controller = new AbortController();
  const result = canvasStub(async () => {
    controller.abort();
  });
  await expect(
    renderStudioStageFrame('svg', source(), {
      signal: controller.signal,
      check: async () => undefined,
      assertCurrent: () => undefined,
    }),
  ).rejects.toHaveProperty('name', 'AbortError');
  expect(result()).toBeUndefined();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:project');
});
