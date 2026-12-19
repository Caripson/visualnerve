import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { decodeBitmapPng, getPixel } from '../../src/studio/bitmap';
import { studioMatte } from '../../src/studio/sprite-matte';
import type { StudioProjectV1 } from '../../src/studio/document';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';

async function offlinePlayback(
  page: Page,
  browser: Browser,
  check: (view: Locator) => Promise<void>,
) {
  const publish = await openExport(page);
  await expect(button(publish, 'Review package')).toBeVisible();
  await review(publish);
  const download = page.waitForEvent('download');
  await button(publish, 'Download Player package').click();
  const archive = await download;
  const buffer = await readFile(await archive.path());
  const hosting = await servePackage(unzipSync(buffer), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const offline = await viewer.newPage();
    await offline.goto(hosting.url);
    const open = offline.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests: string[] = [];
    await viewer.route(/^https?:/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await open.setInputFiles({
      name: archive.suggestedFilename(),
      mimeType: 'application/zip',
      buffer,
    });
    const player = offline.getByRole('region', { name: 'Studio Player', exact: true });
    await button(player, 'Play').click();
    await check(player.getByRole('region', { name: 'Stage', exact: true }));
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
}

async function yard(page: Page) {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Signal yard\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Paint lab');
  await button(dialog, 'Create diagram').click();
  const title = page.getByRole('heading', { name: 'Paint lab', level: 1, exact: true });
  await expect(title).toBeVisible();
  const paint = page.getByRole('region', { name: 'Paint panel', exact: true });
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const canvas = paint.getByLabel('Paint bitmap', { exact: true });
  return { password, title, cast, paint, canvas };
}

async function pixel(canvas: Locator, x: number, y: number) {
  return canvas.evaluate(
    (el, [x, y]) => [...(el as HTMLCanvasElement).getContext('2d')!.getImageData(x, y, 1, 1).data],
    [x, y],
  );
}

async function point(canvas: Locator, x: number, y: number) {
  const box = (await canvas.boundingBox())!;
  const width = Number(await canvas.getAttribute('width'));
  const height = Number(await canvas.getAttribute('height'));
  return { x: ((x + 0.5) * box.width) / width, y: ((y + 0.5) * box.height) / height };
}

async function dab(canvas: Locator, x: number, y: number) {
  await canvas.click({ position: await point(canvas, x, y) });
}

function image(project: StudioProjectV1, name: string) {
  const member = project.cast.find((member) => member.name === name)!;
  const { content } = member;
  if (content.kind !== 'asset') throw Error('Missing Cast image');
  const asset = project.assets.find((a) => a.id === content.assetId)!;
  return { member, asset, bitmap: decodeBitmapPng(asset), pin: content.regPoint };
}

test('Paint updates a shared signal bitmap, both Matte sprites, frame exports, project history and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { password, title, cast, paint, canvas } = await yard(page);
  const before = authored(await exportStudio(page));
  const arm = image(before, 'Signal arm');
  const signals = before.sprites.filter((s) => s.castId === arm.member.id);
  expect(signals).toHaveLength(2);
  const stage = page.locator('.studio-dock-stage');
  const verifyImages = async (view: Locator, data: 'red' | 'teal') => {
    for (const { id } of signals) {
      const sprite = view.locator('[data-sprite-id="' + id + '"]');
      await expect
        .poll(() =>
          sprite.locator('img').evaluate(async (el) => {
            const img = el as HTMLImageElement;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(img, 0, 0);
            const pixel = (x: number) => [...ctx.getImageData(x, 20, 1, 1).data];
            return [pixel(60), pixel(92)];
          }),
        )
        .toEqual(
          data === 'red'
            ? [
                [238, 86, 52, 255],
                [238, 86, 52, 255],
              ]
            : [
                [22, 139, 145, 255],
                [0, 0, 0, 0],
              ],
        );
    }
  };
  await button(cast, 'Signal arm').dblclick();
  await expect(canvas).toBeVisible();
  await canvas.press('i');
  await dab(canvas, 60, 20);
  const color = paint.getByLabel('Foreground color');
  await expect(color).toHaveValue('#ee5634');
  await color.fill('#168b91');
  await page.keyboard.press('g');
  await expect(button(paint, 'Paint bucket')).toHaveAttribute('aria-pressed', 'true');
  await dab(canvas, 60, 20);
  await expect.poll(() => pixel(canvas, 60, 20)).toEqual([22, 139, 145, 255]);
  await paint.getByLabel('Brush size (px)').fill('14');
  await canvas.press('e');
  await dab(canvas, 92, 20);
  await expect.poll(() => pixel(canvas, 92, 20)).toEqual([0, 0, 0, 0]);
  await button(paint, 'Close Paint panel').click();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Paint', exact: true }).click();
  await expect(button(paint, 'Undo paint')).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(() => pixel(canvas, 92, 20)).toEqual([22, 139, 145, 255]);
  await canvas.press('Control+Shift+z');
  await expect.poll(() => pixel(canvas, 92, 20)).toEqual([0, 0, 0, 0]);
  await verifyImages(stage, 'red');
  await button(paint, 'Update Cast image').click();
  await verifyImages(stage, 'teal');
  await button(paint, 'Close Paint panel').click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await verifyImages(stage, 'red');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await verifyImages(stage, 'teal');
  const saved = authored(await exportStudio(page));
  const result = image(saved, 'Signal arm');
  expect(result.member.id).toBe(arm.member.id);
  expect(result.asset.id).not.toBe(arm.asset.id);
  expect(result.pin).toEqual({ x: 0.1, y: 0.5 });
  expect(saved.sprites).toEqual(before.sprites);
  expect(saved.assets).toHaveLength(before.assets.length);
  const matte = studioMatte(result.asset);
  const hit = (x: number) =>
    matte.ink.some(
      (rect) => rect.left <= x && rect.right > x && rect.top <= 20 && rect.bottom > 20,
    );
  expect([hit(60), hit(92)]).toEqual([true, false]);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await verifyImages(stage, 'teal');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByLabel('Preview frame', { exact: true }).fill('114');
  await button(controls, 'Preview').click();
  await expect(
    controls.getByText('Previewing Mountain pass, frame 114', { exact: true }),
  ).toBeVisible();
  const png = await exportFrame(page, 'png');
  const samples = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 450;
    const c = canvas.getContext('2d')!;
    c.drawImage(img, 0, 0);
    return [
      [157, 139, 1],
      [434, 191, 0.78],
    ].flatMap(([x, y, scale]) =>
      [60, 92].map((u) => {
        const dx = (u - 20) * scale;
        return [
          ...c.getImageData(x + Math.cos(Math.PI / 5) * dx, y - Math.sin(Math.PI / 5) * dx, 1, 1)
            .data,
        ];
      }),
    );
  }, png.toString('base64'));
  for (const [i, sample] of samples.entries()) {
    if (i % 2 === 0) expect(sample).toEqual([22, 139, 145, 255]);
    else expect(sample).not.toEqual([22, 139, 145, 255]);
  }
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  const definition = svg
    .match(/<image id="([^"]+)"[^>]*href="data:image\/png;base64,([^"]+)"/g)
    ?.find((def) => def.includes(result.asset.data));
  expect(!!definition).toBe(true);
  const assetId = definition!.split('"')[1];
  expect(svg.split('href="#' + assetId + '"').length - 1).toBe(2);
  expect(svg.includes(arm.asset.data)).toBe(false);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await verifyImages(stage, 'teal');
  await button(controls, 'Stop run').click();

  await offlinePlayback(page, browser, (view) => verifyImages(view, 'teal'));
});

test('Paint creates a transparent original and copies one selection with and without a Cast alpha mask', async ({
  page,
  browser,
}) => {
  test.setTimeout(80000);
  const { cast, paint, canvas } = await yard(page);
  await button(cast, 'New bitmap in Paint').click();
  await paint.getByLabel('Bitmap name').fill('Window mask');
  await paint.getByLabel('Bitmap width (px)').fill('200');
  await paint.getByLabel('Bitmap height (px)').fill('40');
  await button(paint, 'Create bitmap').click();
  await canvas.press('b');
  await paint.getByLabel('Brush size (px)').fill('26');
  await paint.getByLabel('Paint opacity (%)').fill('50');
  await dab(canvas, 60, 20);
  await button(paint, 'Save to Cast').click();
  await expect(button(paint, 'Update Cast image')).toBeDisabled();
  await paint.getByLabel('Open Cast image').selectOption({ label: 'Signal arm' });
  await expect.poll(() => pixel(canvas, 60, 20)).toEqual([238, 86, 52, 255]);
  await paint.getByLabel('Onion skin', { exact: true }).selectOption({ label: 'Window mask' });
  await expect(paint.getByLabel('Onion opacity (%)')).toBeVisible();
  await canvas.press('m');
  const box = (await canvas.boundingBox())!;
  const from = await point(canvas, 0, 0);
  const to = await point(canvas, 99, 39);
  await page.mouse.move(box.x + from.x, box.y + from.y);
  await page.mouse.down();
  await page.mouse.move(box.x + to.x, box.y + to.y, { steps: 5 });
  await page.mouse.up();
  await expect(paint.getByText('100 × 40', { exact: true })).toBeVisible();
  for (const name of ['Solid', 'Masked']) {
    await button(paint, 'Copy selection to Cast').click();
    const modal = page.getByRole('dialog', { name: 'Copy selection to Cast' });
    await modal.getByLabel('Copy name').fill(name);
    await expect(modal.getByLabel('Keep original registration point')).toBeChecked();
    if (name === 'Masked')
      await modal.getByLabel('Alpha mask').selectOption({ label: 'Window mask' });
    const preview = modal.getByLabel('Selection preview');
    await expect
      .poll(() => pixel(preview, 75, 20))
      .toEqual(name === 'Solid' ? [238, 86, 52, 255] : [0, 0, 0, 0]);
    await button(modal, 'Create Cast copy').click();
    await expect(modal).toBeHidden();
  }
  await button(paint, 'Crop selection').click();
  await expect(canvas).toHaveAttribute('width', '100');
  await button(paint, 'Undo paint').click();
  await expect(canvas).toHaveAttribute('width', '200');
  await expect(button(paint, 'Update Cast image')).toBeDisabled();
  await button(paint, 'Close Paint panel').click();
  const saved = authored(await exportStudio(page));
  const source = image(saved, 'Signal arm');
  const solid = image(saved, 'Solid');
  const masked = image(saved, 'Masked');
  expect(source.asset.widthPx).toBe(200);
  expect(source.pin).toEqual({ x: 0.1, y: 0.5 });
  expect(solid.pin).toEqual({ x: 0.2, y: 0.5 });
  expect(masked.pin).toEqual(solid.pin);
  expect(solid.asset.widthPx).toBe(100);
  expect(masked.asset.widthPx).toBe(100);
  expect(getPixel(source.bitmap, { x: 75, y: 20 })).toBe('#ee5634ff');
  expect(getPixel(solid.bitmap, { x: 75, y: 20 })).toBe('#ee5634ff');
  expect(getPixel(masked.bitmap, { x: 75, y: 20 })).toBe('#00000000');
  expect(getPixel(masked.bitmap, { x: 60, y: 20 })).toBe('#ee563480');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(button(cast, 'Masked')).toHaveCount(0);
  await expect(button(cast, 'Solid')).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(button(cast, 'Masked')).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  await button(cast, 'Masked').click();
  await button(cast, 'Place untimed on Stage').click();
  const checkCopy = async (view: Locator) => {
    // The preserved point is 20 px into a 100 px copy. It pins x=20 to Stage x=400.
    const sprite = view
      .locator('[data-sprite-id]')
      .filter({ has: view.page().locator('img[alt="Masked"]') });
    await expect(sprite).toHaveCSS('left', '380px');
    await expect(sprite).toHaveCSS('top', '205px');
    expect(
      await sprite.locator('img').evaluate(async (el) => {
        const img = el as HTMLImageElement;
        await img.decode();
        const c = document.createElement('canvas');
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return [60, 75].map((x) => ctx.getImageData(x, 20, 1, 1).data[3]);
      }),
    ).toEqual([128, 0]);
  };
  await checkCopy(stage);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await checkCopy(stage);
  const svg = (await exportFrame(page, 'svg', true)).toString('utf8');
  expect(svg.includes(masked.asset.data)).toBe(true);
  expect(svg.includes('translate(430 225) rotate(0) scale(1) translate(-50 -20)')).toBe(true);
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, checkCopy);
});

test('Paint preserves a JPEG draft when the Cast original changes to WebP', async ({ page }) => {
  const { cast, paint, canvas } = await yard(page);
  const jpeg = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 16;
    const g = c.getContext('2d')!;
    g.fillStyle = '#135577';
    g.fillRect(0, 0, 32, 16);
    return c.toDataURL('image/jpeg').split(',')[1];
  });
  const name = 'Original.jpg';
  await cast
    .getByLabel('Import image to Cast')
    .setInputFiles({ name, mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await button(cast, name).click();
  await button(cast, 'Edit image in Paint').click();
  await expect(canvas).toHaveAttribute('width', '32');
  await canvas.press('e');
  await dab(canvas, 16, 8);
  await expect.poll(() => pixel(canvas, 16, 8)).toEqual([0, 0, 0, 0]);
  await button(paint, 'Close Paint panel').click();
  // 32×16 WebP with an opaque orange fill.
  const webp =
    'UklGRkYAAABXRUJQVlA4IDoAAAAQAwCdASogABAAPm0skUWkIqGYBABABsSgB2APwAAQigAA/u7p3//6nH5OPycf19v//npmvMH+FgAA';
  await button(cast, 'Replace').click();
  await cast.getByLabel('Replacement Cast image').setInputFiles({
    name: 'Other.webp',
    mimeType: 'image/webp',
    buffer: Buffer.from(webp, 'base64'),
  });
  await expect(cast.getByText('image/webp · 0 uses')).toBeVisible();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Paint', exact: true }).click();
  await expect(button(paint, 'Update Cast image')).toHaveCount(0);
  await button(paint, 'Save a copy').click();
  await expect(button(paint, 'Update Cast image')).toBeDisabled();
  await paint.getByLabel('Open Cast image').selectOption({ label: name });
  await expect.poll(async () => (await pixel(canvas, 16, 8))[0]).toBeGreaterThan(240);
  await canvas.press('e');
  await dab(canvas, 8, 8);
  await canvas.press('Control+s');
  await expect(button(paint, 'Update Cast image')).toBeDisabled();
  await expect(paint.getByText('Saved to Cast', { exact: true })).toBeVisible();
  await button(paint, 'Close Paint panel').click();
  const project = authored(await exportStudio(page));
  const original = image(project, name),
    copy = image(project, name + ' copy');
  expect(getPixel(original.bitmap, { x: 8, y: 8 })).toBe('#00000000');
  expect(getPixel(copy.bitmap, { x: 16, y: 8 })).toBe('#00000000');
  expect(getPixel(original.bitmap, { x: 16, y: 8 })).toMatch(/^#f.{5}ff$/);
  expect(getPixel(copy.bitmap, { x: 8, y: 8 })).toMatch(/^#1.{5}ff$/);
});

test('Cast still opens Paint above the sidebar footer on a short laptop screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { cast, paint, canvas } = await yard(page);
  await expect(
    page.locator('.sidebar-footer').getByRole('button', { name: 'Settings', exact: true }),
  ).toBeInViewport();
  await button(cast, 'Signal arm').dblclick({ timeout: 10000 });
  await expect(paint).toBeInViewport();
  await expect(canvas).toBeInViewport();
  await expect.poll(() => pixel(canvas, 60, 20)).toEqual([238, 86, 52, 255]);
  await expect(button(paint, 'Close Paint panel')).toBeInViewport();
});

test('Paint retains unsaved pixels when reopening the same diagram and switching diagrams', async ({
  page,
}) => {
  const { cast, paint, canvas } = await yard(page);
  await button(cast, 'Signal arm').dblclick();
  await canvas.press('e');
  await dab(canvas, 60, 20);
  await expect.poll(() => pixel(canvas, 60, 20)).toEqual([0, 0, 0, 0]);
  await button(paint, 'Close Paint panel').click();

  const first = page.locator('.diagram-item').filter({ hasText: 'Paint lab' });
  await first.click();
  const draft = page.getByRole('button', { name: 'Unsaved Paint draft', exact: true });
  await expect(draft).toBeVisible();
  await page
    .getByRole('button', { name: /^New diagram\b/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Signal yard\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Other yard');
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: 'Other yard', level: 1 })).toBeVisible();
  await expect(draft).toHaveCount(0);
  await button(cast, 'Signal arm').dblclick();
  await expect.poll(() => pixel(canvas, 60, 20)).toEqual([238, 86, 52, 255]);
  await button(paint, 'Close Paint panel').click();
  await first.click();
  await expect(page.getByRole('heading', { name: 'Paint lab', level: 1 })).toBeVisible();
  await draft.click();
  await expect.poll(() => pixel(canvas, 60, 20)).toEqual([0, 0, 0, 0]);
  await button(paint, 'Update Cast image').click();
  await expect(paint.getByText('Saved to Cast', { exact: true })).toBeVisible();
  await button(paint, 'Close Paint panel').click();
  await expect(draft).toHaveCount(0);
  expect(
    getPixel(image(authored(await exportStudio(page)), 'Signal arm').bitmap, { x: 60, y: 20 }),
  ).toBe('#00000000');
});
