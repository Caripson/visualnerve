import { createHash, randomUUID } from 'node:crypto';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { encodeBitmapPng } from '../../src/studio/bitmap';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioEnvelope } from '../../src/studio/document';
import {
  openWorkspace,
  unlockStudioWorkspace,
  exportFrame,
  exportStudio,
  authored,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';
import { stageMouse } from './stage-mouse';

// Reference pixels are independent of the production lookup tables.
// S = cc6633, D = b555f0. Red underflows for subtract; red and blue overflow for add.
const swatches = [
  ['transparent', [132, 68, 48]],
  ['reverse', [134, 204, 60]],
  ['ghost', [183, 221, 252]],
  ['notTransparent', [49, 17, 192]],
  ['notReverse', [121, 51, 195]],
  ['notGhost', [253, 119, 243]],
  ['addPin', [255, 187, 255]],
  ['add', [129, 187, 35]],
  ['subtractPin', [0, 0, 189]],
  ['subtract', [233, 239, 189]],
  ['lightest', [204, 102, 240]],
  ['darkest', [181, 85, 51]],
] as const;
const frame = { widthPx: 480, heightPx: 300, background: '#174361' };

function addPng(
  studio: ReturnType<typeof interactiveExample>['studio'],
  name: string,
  data: Uint8ClampedArray<ArrayBuffer>,
) {
  const height = data.length / 4;
  const bytes = Buffer.from(encodeBitmapPng({ width: 1, height, data }));
  const assetId = randomUUID();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 1,
    heightPx: height,
    data: bytes.toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  const castId = randomUUID();
  studio.cast.push({ name, content: { kind: 'asset', assetId }, id: castId });
  return castId;
}

function sheet() {
  const { graph, studio, add, place } = interactiveExample('Ink chart', 'Overlaps', frame);
  const behind = add(
    'Paper',
    {
      kind: 'shape',
      shape: 'rectangle',
      style: { fill: '#b555f0', stroke: '#b555f0', strokeWidthPx: 0 },
    },
    0,
    0,
    480,
    300,
  );
  const data = new Uint8ClampedArray([204, 102, 51, 255, 204, 102, 51, 128]);
  const castId = addPng(studio, 'Orange', data);
  const ids = swatches.map(([kind], i) => {
    const spriteId = place(kind, castId, 10 + 120 * (i % 4), 10 + 100 * Math.floor(i / 4), 100, 80);
    studio.sprites.at(-1)!.ink = { kind };
    return spriteId;
  });
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, ids, behind };
}

const points = swatches.flatMap(([, rgb], i) => {
  const x = 60 + 120 * (i % 4),
    y = 30 + 100 * Math.floor(i / 4);
  const half = rgb.map((v, j) => Math.round((v * 128 + [181, 85, 240][j] * 127) / 255));
  return [
    { x, y, expected: rgb },
    { x, y: y + 40, expected: half },
  ];
});
async function samples(
  page: Page,
  bytes: Buffer,
  mime: string,
  probes: { x: number; y: number }[] = points,
) {
  return page.evaluate(
    async ({ data, points }) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return points.map(({ x, y }) => [
        ...ctx.getImageData(
          Math.floor((x * canvas.width) / 480),
          Math.floor((y * canvas.height) / 300),
          1,
          1,
        ).data,
      ]);
    },
    { data: 'data:image/' + mime + ';base64,' + bytes.toString('base64'), points: probes },
  );
}
function check(values: number[][]) {
  points.forEach(({ expected }, i) => {
    const [kind] = swatches[Math.floor(i / 2)];
    const pixel = values[i];
    for (let n = 0; n < 3; n++)
      expect(
        Math.abs(pixel[n] - expected[n]),
        kind +
          ' applied to ' +
          (i % 2 ? 'half' : 'fully') +
          ' opaque pixel, got ' +
          pixel +
          ', expected ' +
          expected,
      ).toBeLessThanOrEqual(i % 2 ? 2 : 1);
    expect(pixel[3]).toBe(255);
  });
}

async function verifyScreen(root: Locator) {
  await expect(root.locator('[data-stage-ink-layer] canvas')).toHaveCount(swatches.length);
  const view = root.locator('[data-stage-frame]');
  // Sample the painted screen including the background, not the source bitmap.
  const box = (await view.boundingBox())!;
  const screenshot = await view.page().screenshot({ clip: box, scale: 'css' });
  check(await samples(root.page(), screenshot, 'png'));
}

async function open(page: Page, envelope: StudioEnvelope) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'swatches.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1, exact: true }),
  ).toBeVisible();
  return password;
}
test('12 backdrop Inks combine the same Cast picture with a lower sprite in Stage, PNG, SVG and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  const { envelope, ids } = sheet();
  const password = await open(page, envelope);
  const stage = page.locator('.studio-dock-stage');
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const picker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  await picker.selectOption(ids[7]);
  const ink = inspector.getByRole('combobox', { name: 'Ink', exact: true });
  await expect(ink).toHaveValue('add');
  for (const [mode] of swatches)
    await expect(ink.locator('option[value="' + mode + '"]')).toHaveCount(1);
  const layer = stage.locator('[data-stage-ink-layer="' + ids[7] + '"] canvas');
  const color = () =>
    layer.evaluate((c) => [
      ...(c as HTMLCanvasElement).getContext('2d')!.getImageData(40, 20, 1, 1).data,
    ]);
  await expect.poll(color).toEqual([129, 187, 35, 255]);
  await ink.selectOption('addPin');
  await expect.poll(color).toEqual([255, 187, 255, 255]);
  await ink.selectOption('copy');
  await expect(layer).toHaveCount(0);
  await ink.selectOption('add');
  await expect.poll(color).toEqual([129, 187, 35, 255]);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(stage.locator('[data-stage-ink-layer] canvas')).toHaveCount(12);
  const saved = authored(await exportStudio(page));
  expect(saved.sprites.map((s) => s.ink)).toEqual(authored(envelope).sprites.map((s) => s.ink));
  expect(saved.assets).toEqual(authored(envelope).assets);
  await button(stage, 'Preview Stage').click();
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(controls, 'Play').click();
  await button(stage, 'Maximize Stage panel').click();
  await verifyScreen(stage);
  await button(stage, 'Restore Stage panel').click();
  await button(controls, 'Pause').click();
  for (const format of ['png', 'svg'] as const) {
    const bytes = await exportFrame(page, format);
    check(await samples(page, bytes, format === 'svg' ? 'svg+xml' : format));
  }
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    await button(player, 'Play').click();
    await verifyScreen(player.getByRole('region', { name: 'Stage', exact: true }));
    await button(player, 'Pause').click();
    await button(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
  });
});

test('Orbit lights recomputes overlapping lenses while scrubbing, playing and replaying', async ({
  page,
}) => {
  test.setTimeout(95000);
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Orbit lights\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Orbit lights');
  await button(dialog, 'Create diagram').click();
  await expect(
    page.getByRole('heading', { name: 'Orbit lights', level: 1, exact: true }),
  ).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const project = authored(await exportStudio(page));
  const lights = project.sprites.filter((s) => s.ink?.kind === 'addPin');
  expect(lights).toHaveLength(3);
  expect(new Set(lights.map((s) => s.castId)).size).toBe(1);
  const lens = lights.find((s) => s.name === 'Coral')!;
  const painted = stage.locator('[data-stage-ink-layer="' + lens.id + '"]');
  const at = () =>
    painted.evaluate((el) => [
      parseFloat((el as HTMLElement).style.left),
      parseFloat((el as HTMLElement).style.top),
    ]);
  const center = async (bytes: Buffer) =>
    (await samples(page, bytes, 'png', [{ x: 240, y: 150 }]))[0];
  const bright = (pixel: number[]) => expect(Math.min(...pixel)).toBeGreaterThan(236);
  const dark = [7, 14, 36, 255];
  for (const [frame, x, y] of [
    [0, 320, 36],
    [60, 480, 110],
    [120, 320, 184],
    [240, 320, 36],
  ]) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Color orbits, frame ' + frame, { exact: true }),
    ).toBeVisible();
    await expect.poll(at).toEqual([x, y]);
    const pixel = await center(await exportFrame(page, 'png'));
    if (frame === 60) expect(pixel).toEqual(dark);
    else bright(pixel);
  }
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect.poll(async () => (await at())[0]).toBeGreaterThan(365);
  await button(controls, 'Pause').click();
  // The final Score tick may still be pending when the click resolves.
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  const sprite = stage.locator('[data-sprite-id="' + lens.id + '"]');
  const settled = await sprite.evaluate((el) =>
    [parseFloat((el as HTMLElement).style.left), parseFloat((el as HTMLElement).style.top)].map(
      Math.floor,
    ),
  );
  await expect.poll(at).toEqual(settled);
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect.poll(at).toEqual(settled);
  await button(controls, 'Stop run').click();
});

test('Lighten, Darken and a color mask share one original through undo, reload, export and offline playback', async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  const { graph, studio, place } = interactiveExample('Color inks', 'Swatches', frame);
  const orange = addPng(studio, 'Orange', new Uint8ClampedArray([204, 102, 51, 255]));
  const red = addPng(studio, 'Red mask', new Uint8ClampedArray([255, 0, 0, 255]));
  const colors = { foreground: '#331122', background: '#99cc66' };
  const first = place('Shadows', orange, 10, 90, 100, 120);
  place('Highlights', orange, 130, 90, 100, 120);
  studio.sprites.at(-1)!.ink = { kind: 'lighten', ...colors };
  const masked = place('Tinted', orange, 250, 90, 100, 120);
  place('Untinted', orange, 370, 90, 100, 120);
  studio.sprites.at(-1)!.ink = { kind: 'mask', castId: red };
  graph.diagram.settings.studio = studio;
  const password = await open(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const picker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const ink = inspector.getByRole('combobox', { name: 'Ink', exact: true });
  const fg = inspector.getByRole('textbox', { name: 'Foreground', exact: true });
  const bg = inspector.getByRole('textbox', { name: 'Background', exact: true });
  await picker.selectOption(first);
  await ink.selectOption('lighten');
  await expect(fg).toHaveValue('#000000');
  await expect(bg).toHaveValue('#ffffff');
  await fg.fill(colors.foreground);
  await fg.press('Enter');
  await expect(inspector.getByLabel('Choose foreground')).toHaveValue(colors.foreground);
  await bg.fill(colors.background);
  await bg.press('Enter');
  await expect(inspector.getByLabel('Choose background')).toHaveValue(colors.background);
  await ink.selectOption('darken');
  await expect(ink).toHaveValue('darken');
  await expect(fg).toHaveValue(colors.foreground);
  await expect(bg).toHaveValue(colors.background);
  await button(inspector, 'Reset ink colors').click();
  await expect(fg).toHaveValue('#000000');
  await expect(bg).toHaveValue('#ffffff');
  await button(page, 'Undo').click();
  await expect(fg).toHaveValue(colors.foreground);
  await expect(bg).toHaveValue(colors.background);
  await picker.selectOption(masked);
  await ink.selectOption('mask');
  const tint = inspector.getByRole('checkbox', { name: 'Tint with mask colors' });
  await expect(tint).not.toBeChecked();
  await tint.click();
  await expect(tint).toBeChecked();
  await button(page, 'Undo').click();
  await expect(tint).not.toBeChecked();
  await button(page, 'Redo').click();
  await expect(tint).toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  const saved = authored(await exportStudio(page));
  expect(saved.assets).toEqual(studio.assets);
  expect(saved.sprites.map((s) => s.ink)).toEqual([
    { kind: 'darken', ...colors },
    { kind: 'lighten', ...colors },
    { kind: 'mask', castId: red, colorMode: 'rgb' },
    { kind: 'mask', castId: red },
  ]);
  const probes = [60, 180, 300, 420].map((x) => ({ x, y: 150 }));
  // Both masks retain identical opacity over the navy Stage. Only one filters orange to red.
  async function checkColors(page: Page, bytes: Buffer, mime: string) {
    const rgba = await samples(page, bytes, mime, probes);
    const expected = [
      [133, 92, 48],
      [255, 150, 207],
      [166, 14, 21],
      [166, 95, 61],
    ];
    for (const [index, rgb] of expected.entries())
      for (const [channel, amount] of [...rgb, 255].entries())
        expect(
          Math.abs(rgba[index][channel] - amount),
          'Pixel ' + index + ' was ' + rgba[index],
        ).toBeLessThanOrEqual(2);
  }
  async function checkScreen(root: Locator) {
    const surface = root.locator('[data-stage-frame]');
    await expect(root.locator('[data-stage-ink] img')).toHaveCount(4);
    await checkColors(root.page(), await surface.screenshot({ scale: 'css' }), 'png');
  }
  const stage = page.locator('.studio-dock-stage');
  await button(stage, 'Preview Stage').click();
  await checkScreen(stage);
  for (const format of ['png', 'svg'] as const)
    await checkColors(page, await exportFrame(page, format), format === 'svg' ? 'svg+xml' : format);
  await offlinePackage(page, browser, async (player) => {
    await button(player, 'Play').click();
    await checkScreen(player.getByRole('region', { name: 'Stage', exact: true }));
    await button(player, 'Pause').click();
    await button(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
  });
});

test('Trails draw on a held Score, erase only crossed pixels and survive pause, export and offline replay', async ({
  page,
  browser,
}) => {
  test.setTimeout(135000);
  const { graph, studio, block } = interactiveExample('Draw with Trails', 'On hold', frame);
  const pen = block('Pen', '#ff8844', 40, 120, 40, 40);
  const eraser = block('Eraser', '#66ffaa', 36, 16, 48, 48);
  for (const span of studio.spans) span.moveable = true;
  graph.diagram.settings.studio = studio;
  const password = await open(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await page.getByRole('combobox', { name: 'Stage sprite', exact: true }).selectOption(pen);
  const checkbox = inspector.getByRole('checkbox', { name: 'Trails', exact: true });
  await expect(checkbox).not.toBeChecked();
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  await button(page, 'Undo').click();
  await expect(checkbox).not.toBeChecked();
  await button(page, 'Redo').click();
  await expect(checkbox).toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  const saved = authored(await exportStudio(page));
  expect(saved.sprites[0].trails).toBe(true);
  expect(saved.sprites[1]).not.toHaveProperty('trails');
  const probes = [60, 180, 300].map((x) => ({ x, y: 140 }));
  const orange = [255, 136, 68, 255],
    navy = [23, 67, 97, 255];
  const expected = [navy, orange, orange];
  async function draw(stage: Locator, controls: Locator) {
    const view = stage.page();
    const sprite = (id: string) => stage.locator('[data-sprite-id="' + id + '"]');
    const history = stage.locator('[data-stage-trail-layer="' + pen + '"]');
    await expect(history).toHaveCount(0);
    await button(controls, 'Play').click();
    await expect(sprite(pen)).toHaveAttribute('data-stage-moveable', 'true');
    await sprite(pen).scrollIntoViewIfNeeded();
    const move = await stageMouse(view, stage, 480, 300);
    async function drag(id: string, x: number, y: number, points: number[][]) {
      const start = await move(x, y);
      const left = await sprite(id).evaluate((el) => parseFloat((el as HTMLElement).style.left));
      const top = await sprite(id).evaluate((el) => parseFloat((el as HTMLElement).style.top));
      await view.mouse.down();
      for (const [x, y] of points) {
        const at = await move(x, y);
        await expect(sprite(id)).toHaveCSS('left', left + at.x - start.x + 'px');
        await expect(sprite(id)).toHaveCSS('top', top + at.y - start.y + 'px');
      }
      await view.mouse.up();
    }
    const screen = async () =>
      samples(
        view,
        await stage.locator('[data-stage-frame]').screenshot({ scale: 'css' }),
        'png',
        probes,
      );
    await drag(pen, 60, 140, [
      [180, 140],
      [300, 140],
    ]);
    await expect(history.locator('canvas')).toBeVisible();
    await expect(history).toHaveCSS('pointer-events', 'none');
    await expect(sprite(pen)).toHaveCount(1);
    await expect.poll(screen).toEqual([orange, orange, orange]);
    await drag(eraser, 60, 40, [
      [60, 140],
      [60, 250],
    ]);
    await expect.poll(screen).toEqual(expected);
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    await expect.poll(screen).toEqual(expected);
    if (view === page) {
      for (const format of ['png', 'svg'] as const) {
        const bytes = await exportFrame(page, format);
        expect(await samples(page, bytes, format === 'svg' ? 'svg+xml' : format, probes)).toEqual(
          expected,
        );
      }
      await controls.getByLabel('Preview frame', { exact: true }).fill('30');
      await button(controls, 'Preview').click();
      await expect(history).toHaveCount(0);
      await button(controls, 'Return to live Score').click();
      await expect.poll(screen).toEqual(expected);
    }
    await button(controls, 'Stop run').click();
    await expect(history).toHaveCount(0);
  }
  const stage = page.locator('.studio-dock-stage');
  await button(stage, 'Preview Stage').click();
  await draw(stage, page.getByRole('region', { name: 'Score controls', exact: true }));
  expect(authored(await exportStudio(page))).toEqual(saved);
  await offlinePackage(page, browser, (player) =>
    draw(player.getByRole('region', { name: 'Stage', exact: true }), player),
  );
});
