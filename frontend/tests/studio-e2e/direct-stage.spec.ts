import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { encodeBitmapPng } from '../../src/studio/bitmap';
import { interactiveExample } from '../../src/studio/interactive-example';
import { getStudioProject } from '../../src/studio/document';
import { button } from './player-preview-fixtures';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { mediaAsset, mediaTransport } from './media-transport-fixtures';
import { stageMouse } from './stage-mouse';
import { checkImportedMovie } from './movie-example';
import { vectorLayerMovie } from './vector-layer-movie';
import { directStageMovie } from './direct-stage-movie';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });
async function sample(
  page: Page,
  bytes: Buffer,
  points: number[][],
  width: number,
  height: number,
  mime = 'png',
) {
  return page.evaluate(
    async ({ data, points, width, height }) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return points.map(([x, y]) =>
        Array.from(
          ctx.getImageData(
            Math.floor((x * canvas.width) / width),
            Math.floor((y * canvas.height) / height),
            1,
            1,
          ).data,
        ).slice(0, 3),
      );
    },
    { data: 'data:image/' + mime + ';base64,' + bytes.toString('base64'), points, width, height },
  );
}

const band = [245, 233, 205],
  orangeWing = [255, 151, 85];
const wingPoints = [
  [212, 185],
  [412, 185],
];

test('switches Direct to Stage on a shared wing and a scripted vector in Studio and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  const movie = vectorLayerMovie();
  await checkImportedMovie(page, browser, movie, async (stage, controls) => {
    const running = stage.page();
    const frame = stage.locator('[data-stage-frame]');
    const probes = [...wingPoints, [573, 33]];
    const pixels = async () =>
      sample(running, await frame.screenshot({ scale: 'css' }), probes, 624, 414);
    await button(controls, 'Play').click();
    await expect(stage.locator('[data-drawing="Flyglinje"]')).toHaveCount(1);
    const move = await stageMouse(running, stage, 624, 414);
    const press = async (x: number) => {
      await move(x, 358);
      await running.mouse.down();
      await running.mouse.up();
      await running.mouse.move(1, 1);
    };
    const front = stage.locator('[data-direct-to-stage=true]');
    await expect(front).toHaveCount(2);
    await expect.poll(pixels).toEqual([band, orangeWing, orangeWing]);
    await press(295);
    await expect(front).toHaveCount(0);
    await expect.poll(pixels).toEqual([band, band, band]);
    await press(100);
    await expect(front).toHaveCount(1);
    await expect.poll(pixels).toEqual([orangeWing, band, band]);
    await button(controls, 'Pause').click();
    if (running === page) {
      for (const format of ['svg', 'png'] as const) {
        expect(
          await sample(
            page,
            await exportFrame(page, format),
            probes,
            624,
            414,
            format === 'svg' ? 'svg+xml' : 'png',
          ),
        ).toEqual([orangeWing, band, band]);
      }
    }
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    await button(controls, 'Play').click();
    await press(513);
    await expect.poll(pixels).toEqual([band, orangeWing, orangeWing]);
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  });
});

test('saves Direct to Stage on just one vector sprite and restores its layer in frame exports', async ({
  page,
}) => {
  test.setTimeout(100000);
  const password = await openWorkspace(page);
  const movie = vectorLayerMovie();
  const studio = getStudioProject(movie.graph)!;
  const [left, right] = studio.sprites;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'wings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(page.getByRole('heading', { name: 'Vingparet', exact: true })).toBeVisible();
  const select = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const layer = page
    .getByRole('region', { name: 'Inspector panel', exact: true })
    .getByRole('checkbox', { name: 'Direct to Stage', exact: true });
  const front = page.locator('.studio-dock-stage [data-direct-to-stage=true]');
  const output = async (format: 'png' | 'svg') =>
    sample(
      page,
      await exportFrame(page, format),
      wingPoints,
      624,
      414,
      format === 'svg' ? 'svg+xml' : 'png',
    );
  await select.selectOption(right.id);
  await expect(layer).not.toBeChecked();
  expect(await output('png')).toEqual([band, band]);
  await layer.click();
  await expect(front).toHaveCount(1);
  await expect(front).toHaveAttribute('data-sprite-id', right.id);
  await expect(front).toHaveCSS('opacity', '1');
  await button(page, 'Undo').click();
  await expect(front).toHaveCount(0);
  await button(page, 'Redo').click();
  await expect(front).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(front).toHaveCount(1);
  await select.selectOption(left.id);
  await expect(layer).not.toBeChecked();
  for (const format of ['svg', 'png'] as const)
    expect(await output(format)).toEqual([band, orangeWing]);
  const reopened = authored(await exportStudio(page));
  expect(reopened.sprites[0]).toEqual(left);
  expect(reopened.sprites[1]).toEqual({ ...right, directToStage: true });
  expect(reopened.cast).toEqual(studio.cast);
  await select.selectOption(right.id);
  await expect(layer).toBeChecked();
  await layer.click();
  await expect(front).toHaveCount(0);
  await expect(page.locator('.studio-dock-stage [data-sprite-id="' + right.id + '"]')).toHaveCSS(
    'opacity',
    '0.55',
  );
  expect(await output('svg')).toEqual([band, band]);
  await select.selectOption(studio.sprites[2].id);
  await expect(layer).toHaveCount(0);
});

test('keeps live Direct to Stage video over drawings and other sprites in Studio and Player', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(110000);
  const source = await browser.newPage({ baseURL });
  await openWorkspace(source);
  const { envelope } = await mediaTransport(source);
  await source.close();
  const movie = directStageMovie(
    getStudioProject(envelope.graph)!.mediaAssets!.find((a) => a.kind === 'video')!,
  );
  async function exercise(stage: Locator, controls: Locator) {
    const page = stage.page();
    const film = stage.locator('video[data-audio-track]');
    const frame = stage.locator('[data-stage-frame]');
    const probes = [
      [50, 260],
      [48, 90],
      [57, 99],
    ];
    const onTop = [
      [25, 53, 77],
      [25, 53, 77],
      [255, 116, 84],
    ];
    async function pixels() {
      return sample(page, await frame.screenshot({ scale: 'css' }), probes, 624, 414);
    }
    await button(controls, 'Play').click();
    await expect(stage.locator('[data-drawing="Lampa"]')).toHaveCount(1);
    await expect
      .poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.35);
    await expect.poll(pixels).toEqual(onTop);
    const live = await film.elementHandle();
    const move = await stageMouse(page, stage, 624, 414);
    async function press(x: number) {
      await move(x, 356);
      await page.mouse.down();
      await page.mouse.up();
      await page.mouse.move(1, 1);
    }
    const time = await film.evaluate((v: HTMLVideoElement) => v.currentTime);
    await press(295);
    const front = stage.locator('[data-direct-to-stage=true] video');
    await expect(front).toHaveCount(1);
    expect(await live!.evaluate((v) => v.isConnected)).toBe(true);
    await expect
      .poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(time);
    const direct = await pixels();
    for (const [i, pixel] of direct.entries()) expect(pixel).not.toEqual(onTop[i]);
    await button(controls, 'Pause').click();
    if (page === sourcePage) {
      const result = await sample(page, await exportFrame(page, 'png'), probes, 624, 414);
      for (const [i, pixel] of result.entries()) expect(pixel).not.toEqual(onTop[i]);
    }
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    await button(controls, 'Play').click();
    await press(118);
    await expect(front).toHaveCount(0);
    await expect.poll(pixels).toEqual(onTop);
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  const sourcePage = page;
  await checkImportedMovie(page, browser, movie, exercise);
});

test('changes the shared Direct to Stage setting for video and GIF and exports both planes', async ({
  page,
}) => {
  test.setTimeout(100000);
  const password = await openWorkspace(page);
  const { graph, studio, add, place, block } = interactiveExample('Two planes', 'Harbour', {
    widthPx: 480,
    heightPx: 240,
    background: '#FEFDF0',
  });
  const film = mediaAsset(
    await readFile(new URL('../fixtures/studio/tracks.mp4', import.meta.url)),
    {
      kind: 'video',
      mime: 'video/mp4',
      widthPx: 96,
      heightPx: 54,
      durationMs: 1600,
    },
  );
  studio.mediaAssets = [film];
  add('Harbour', { kind: 'media', assetId: film.id }, 20, 20, 192, 108);
  place('Harbour copy', studio.cast[0].id, 268, 20, 192, 108);
  studio.sprites[0].opacity = 0.25;
  studio.sprites[0].ink = { kind: 'blend' };
  const png = Buffer.from(
    encodeBitmapPng({ width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255]) }),
  );
  const assetId = randomUUID();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 1,
    heightPx: 1,
    data: png.toString('base64'),
    byteLength: png.length,
    sha256: createHash('sha256').update(png).digest('hex'),
  });
  add('Flag', { kind: 'animatedGif', frames: [{ assetId, delayMs: 100 }] }, 160, 68, 160, 148);
  block('Banner', '#FF9900', 40, 42, 400, 150);
  graph.diagram.settings.studio = studio;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'planes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  await expect(page.getByRole('heading', { name: 'Two planes', exact: true })).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const layer = cast.getByRole('checkbox', { name: 'Direct to Stage', exact: true });
  const front = page.locator('.studio-dock-stage [data-direct-to-stage=true]');
  const probes = [
    [100, 80],
    [390, 80],
    [190, 94],
    [240, 170],
  ];
  const orange = [255, 153, 0],
    red = [255, 0, 0];
  async function output(format: 'png' | 'svg') {
    return sample(
      page,
      await exportFrame(page, format),
      probes,
      480,
      240,
      format === 'svg' ? 'svg+xml' : 'png',
    );
  }
  await button(cast, 'Harbour').click();
  await expect(layer).not.toBeChecked();
  expect(await output('png')).toEqual([orange, orange, orange, orange]);
  await layer.click();
  await expect(front).toHaveCount(2);
  await expect(front.first()).toHaveCSS('opacity', '1');
  // Compare to the decoded frame. H.264 YUV→RGB conversion varies by browser.
  const source = front.first().locator('video');
  await expect
    .poll(() => source.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(2);
  const original = await source.evaluate((v: HTMLVideoElement) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(v, 0, 0);
    return Array.from(ctx.getImageData(32, 22, 1, 1).data).slice(0, 3);
  });
  expect(original[1]).toBeGreaterThan(original[0] + 40);
  const direct = await output('svg');
  for (const pixel of direct.slice(0, 3)) {
    pixel.forEach((value, i) => expect(Math.abs(value - original[i])).toBeLessThanOrEqual(2));
  }
  expect(direct[3]).toEqual(orange);
  await button(cast, 'Flag').click();
  await layer.click();
  await expect(front).toHaveCount(3);
  const both = await output('png');
  expect(both.slice(2)).toEqual([red, red]);
  await button(page, 'Undo').click();
  await expect(front).toHaveCount(2);
  await button(page, 'Redo').click();
  await expect(front).toHaveCount(3);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(front).toHaveCount(3);
  await button(cast, 'Harbour').click();
  await layer.click();
  await expect(front).toHaveCount(1);
  expect(await output('svg')).toEqual([orange, orange, red, red]);
  const reopened = authored(await exportStudio(page));
  expect(reopened.sprites).toEqual(studio.sprites);
  expect(reopened.cast[0].content).not.toHaveProperty('directToStage');
  expect(reopened.cast[1].content).toMatchObject({ directToStage: true });
});
