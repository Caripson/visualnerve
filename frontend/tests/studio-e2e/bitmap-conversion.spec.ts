import { expect, test, type Page } from '@playwright/test';
import { orbitPrintMovie } from './bitmap-conversion-movie';
import {
  openWorkspace,
  unlockStudioWorkspace,
  authored,
  exportFrame,
  exportStudio,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { sample } from './frame-pixels';
import { offlinePackage } from './offline-playback';

test.use({ viewport: { width: 1680, height: 1200 }, actionTimeout: 12000 });
async function openMovie(page: Page) {
  const movie = await orbitPrintMovie();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'fargrymd.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(
    page.getByRole('heading', { name: 'Färgrymd', exact: true, level: 1 }),
  ).toBeVisible();
  return { password, movie };
}

test('bitmap conversion saves the preview as a separate Cast member and Shift-drop creates a Score sprite', async ({
  page,
}) => {
  test.setTimeout(120000);
  const { password } = await openMovie(page);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const stage = page.locator('.studio-stage');
  const read = async () => authored(await exportStudio(page));
  const original = await read();
  const image = original.assets[0];
  const raster = original.assets[2];
  expect(raster).toMatchObject({ widthPx: 640, heightPx: 352 });
  expect(image).toMatchObject({ widthPx: 664, heightPx: 376 });
  const dialog = page.getByRole('dialog', { name: 'Convert bitmap', exact: true });
  const depth = dialog.getByLabel('Color depth');
  const trim = dialog.getByLabel('Trim white space', { exact: true });
  const dither = dialog.getByLabel('Dither', { exact: true });
  const preview = dialog.getByAltText('Converted bitmap');
  const open = async () => {
    await button(cast, 'Saturnus.png').click();
    await button(cast, 'Image options').click();
    await button(page, 'Convert selected image').click();
  };
  await open();
  await expect(depth).toHaveValue('8');
  await depth.selectOption('4');
  await trim.check();
  await dither.check();
  await depth.selectOption('1');
  await expect(preview).toHaveAttribute('src', 'data:image/png;base64,' + raster.data);
  await button(dialog, 'Cancel').click();
  expect(await read()).toEqual(original);
  await open();
  await depth.selectOption('1');
  await dither.check();
  await trim.check();
  await dialog.getByLabel('Cast name').fill('Nytt raster');
  await button(dialog, 'Create copy').click();
  await expect(button(cast, 'Nytt raster')).toBeVisible();
  const copied = await read();
  expect(copied.cast).toHaveLength(original.cast.length + 1);
  expect(copied.cast.at(-1)).toMatchObject({
    name: 'Nytt raster',
    content: { assetId: raster.id, paletteIndices: [0, 1] },
  });
  expect(copied.assets).toEqual(original.assets);
  expect(copied.sprites).toEqual(original.sprites);
  expect(copied.cast.slice(0, -1)).toEqual(original.cast);
  await button(page, 'Undo').click();
  await expect(button(cast, 'Nytt raster')).toHaveCount(0);
  await button(page, 'Redo').click();
  await expect(button(cast, 'Nytt raster')).toBeVisible();
  const transfer = await page.evaluateHandle((data) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'Skift.png', {
        type: 'image/png',
      }),
    );
    return dt;
  }, image.data);
  const box = (await stage.boundingBox())!;
  await stage.dispatchEvent('drop', {
    dataTransfer: transfer,
    shiftKey: true,
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height / 2,
  });
  await transfer.dispose();
  await depth.selectOption('4');
  await dither.check();
  await trim.check();
  await button(dialog, 'Import image').click();
  await expect(button(cast, 'Skift.png')).toBeVisible();
  const saved = await read();
  expect(saved.cast.at(-1)).toMatchObject({
    name: 'Skift.png',
    content: { assetId: original.assets[3].id },
  });
  expect(saved.assets).toEqual(original.assets);
  const placed = saved.sprites.find((sprite) => sprite.castId === saved.cast.at(-1)!.id);
  expect(placed).toMatchObject({
    castId: saved.cast.at(-1)!.id,
    transform: { widthPx: 640, heightPx: 352 },
  });
  expect(saved.spans.filter((span) => span.spriteId === placed!.id)).toHaveLength(1);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(button(cast, 'Skift.png')).toBeVisible();
  expect(await read()).toEqual(saved);
});

test('bitmap conversion reads JPEG and transparent PNG from files and recovers after an alpha limit', async ({
  page,
}) => {
  test.setTimeout(90000);
  await openMovie(page);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Convert bitmap', exact: true });
  const depth = dialog.getByLabel('Color depth');
  const preview = dialog.getByAltText('Converted bitmap');
  const picker = cast.getByLabel('Import and convert bitmap', { exact: true });
  const file = async (mimeType: string, name: string) => {
    const data = await page.evaluate((mime) => {
      const canvas = document.createElement('canvas');
      canvas.width = 36;
      canvas.height = 14;
      const c = canvas.getContext('2d')!;
      c.fillStyle = '#ff0000';
      c.fillRect(0, 0, 9, 14);
      c.fillStyle = 'rgba(0,0,255,0.5)';
      c.fillRect(9, 0, 9, 14);
      c.fillStyle = '#ffffff';
      c.fillRect(18, 0, 9, 14);
      return canvas.toDataURL(mime).split(',')[1];
    }, mimeType);
    return { name, mimeType, buffer: Buffer.from(data, 'base64') };
  };
  const chooser = page.waitForEvent('filechooser');
  await button(cast, 'Image options').click();
  await button(page, 'Import and convert').click();
  await (await chooser).setFiles(await file('image/jpeg', 'Nytt.jpg'));
  await depth.selectOption('rgba');
  await expect(dialog.getByLabel('Dither', { exact: true })).toBeDisabled();
  await expect(preview).toBeVisible();
  await button(dialog, 'Import image').click();
  await expect(button(cast, 'Nytt.jpg')).toBeVisible();
  const jpg = authored(await exportStudio(page));
  expect(jpg.cast.at(-1)?.content).not.toHaveProperty('paletteIndices');
  expect(jpg.assets.at(-1)).toMatchObject({ mime: 'image/png', widthPx: 36, heightPx: 14 });
  await picker.setInputFiles(await file('image/png', 'Alfa.png'));
  await depth.selectOption('1');
  await expect(dialog.getByRole('alert')).toContainText('higher bit depth');
  await expect(button(dialog, 'Import image')).toBeDisabled();
  await depth.selectOption('2');
  await expect(preview).toBeVisible();
  await button(dialog, 'Import image').click();
  await expect(button(cast, 'Alfa.png')).toBeVisible();
  const saved = authored(await exportStudio(page));
  const png = saved.assets.at(-1)!;
  expect(Buffer.from(png.data, 'base64').subarray(24, 26)).toEqual(Buffer.from([2, 3]));
  const alpha = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 36;
    canvas.height = 14;
    const c = canvas.getContext('2d')!;
    c.drawImage(img, 0, 0);
    return [4, 13, 22, 32].map((x) => c.getImageData(x, 7, 1, 1).data[3]);
  }, png.data);
  expect(alpha[0]).toBe(255);
  expect([127, 128]).toContain(alpha[1]);
  expect(alpha.slice(2)).toEqual([255, 0]);
});

test('bitmap conversion accepts a WebP Shift-drop on Cast before a movie palette exists', async ({
  page,
}) => {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Full color');
  await page
    .getByRole('region', { name: 'General diagrams', exact: true })
    .getByRole('button', { name: /^Blank\b/ })
    .click();
  await button(page, 'Create diagram').click();
  await button(page, 'Window').click();
  await button(page, 'Open Cast').click();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const transfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    const bytes = Uint8Array.from(
      atob(
        'UklGRkYAAABXRUJQVlA4IDoAAAAQAwCdASogABAAPm0skUWkIqGYBABABsSgB2APwAAQigAA/u7p3//6nH5OPycf19v//npmvMH+FgAA',
      ),
      (ch) => ch.charCodeAt(0),
    );
    dt.items.add(new File([bytes], 'Tile.webp', { type: 'image/webp' }));
    return dt;
  });
  await cast.dispatchEvent('drop', { dataTransfer: transfer, shiftKey: true });
  await transfer.dispose();
  const dialog = page.getByRole('dialog', { name: 'Convert bitmap', exact: true });
  const depth = dialog.getByLabel('Color depth');
  await expect(depth).toHaveValue('rgba');
  await expect(depth.locator('option[value="8"]')).toHaveJSProperty('disabled', true);
  await expect(dialog.getByLabel('Dither', { exact: true })).toBeDisabled();
  await button(dialog, 'Import image').click();
  await expect(button(cast, 'Tile.webp')).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved.assets).toHaveLength(1);
  expect(saved.assets[0]).toMatchObject({ mime: 'image/png', widthPx: 32, heightPx: 16 });
  expect(saved.sprites).toHaveLength(0);
  expect(saved.cast[0].content).not.toHaveProperty('paletteIndices');
});

test('bitmap conversion compares packed color depths in Score, PNG, SVG and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  const { movie } = await openMovie(page);
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(stage, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(stage, 'Preview Stage').click();
  const files = authored(movie).assets;
  const points = Array.from({ length: 64 }, (_, i) => [
    19 + (i % 8) * 77,
    23 + Math.floor(i / 8) * 42,
  ]);
  for (const [i, frame] of [0, 60, 120, 180].entries()) {
    const file = files[i];
    const offset = i === 0 ? 12 : 0;
    const source = await sample(
      page,
      Buffer.from(file.data, 'base64'),
      points.map(([x, y]) => [x + offset, y + offset]),
      file.widthPx,
      file.heightPx,
    );
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Omloppsbana, frame ' + frame, { exact: true }),
    ).toBeVisible();
    for (const format of ['png', 'svg'] as const) {
      const result = await sample(
        page,
        await exportFrame(page, format),
        points,
        640,
        448,
        format === 'svg' ? 'svg+xml' : 'png',
      );
      expect(result).toEqual(source);
    }
  }
  await button(controls, 'Return to live Score').click();
  await offlinePackage(page, browser, async (player) => {
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    await button(player, 'Play').click();
    await button(stage, 'Dither').click();
    await button(player, 'Pause').click();
    await expect(player.getByText(/^Live frame 1[2-7][0-9]$/)).toBeVisible();
    await button(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await button(player, 'Play').click();
    await button(stage, '16 färger').click();
    await expect(player.getByText('Live frame 360', { exact: true })).toBeVisible({
      timeout: 18000,
    });
    await stage.press('Enter');
    await expect(player.getByText('Live frame 360', { exact: true })).toBeHidden();
  });
});
