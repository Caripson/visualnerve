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
  const bytes = Buffer.from(encodeBitmapPng({ width: 1, height: 2, data }));
  const assetId = randomUUID();
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    widthPx: 1,
    heightPx: 2,
    data: bytes.toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  const castId = randomUUID();
  studio.cast.push({ name: 'Orange', content: { kind: 'asset', assetId }, id: castId });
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
