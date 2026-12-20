import { expect, test, type Locator } from '@playwright/test';
import {
  openWorkspace,
  unlockStudioWorkspace,
  authored,
  exportFrame,
  exportStudio,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';
import { sample } from './frame-pixels';
import { day, embedded, islandMovie, islandPng } from './indexed-png-fixture';

test.use({ viewport: { width: 1680, height: 1200 }, actionTimeout: 10000 });
test('indexed PNG import, restore and remap survive Stage drop, undo and reload', async ({
  page,
}) => {
  test.setTimeout(110000);
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Studio bitmap');
  await page
    .getByRole('region', { name: 'General diagrams', exact: true })
    .getByRole('button', { name: /^Blank\b/ })
    .click();
  await button(page, 'Create diagram').click();
  await button(page, 'Window').click();
  await button(page, 'Open Cast').click();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const bitmap = button(cast, 'Bitmap palette');
  const dialog = page.getByRole('dialog', { name: 'Bitmap palette', exact: true });
  const select = dialog.getByLabel('Bitmap colors');
  const original = Buffer.from(islandPng());
  const source = { name: 'Ljus.png', mimeType: 'image/png', buffer: original };
  const add = () => page.getByLabel('Import image to Cast', { exact: true }).setInputFiles(source);
  const read = async () => authored(await exportStudio(page));
  await add();
  await expect(select).toHaveValue('original');
  await expect(select.locator('option[value="index"]')).toHaveJSProperty('disabled', true);
  await button(dialog, 'Cancel').click();
  await expect(button(cast, source.name)).toHaveCount(0);
  await add();
  await select.selectOption('import');
  await expect(dialog.getByLabel('Use as movie palette')).toBeChecked();
  await dialog.getByLabel('Palette name').fill('Hamnen');
  await button(dialog, 'Import image').click();
  await expect(bitmap).toBeVisible();
  const saved = await read();
  const map = embedded.map((rgb) => day.indexOf(rgb));
  const indices = embedded.map((_, i) => i);
  expect(saved.cast.find((m) => m.id === saved.paletteCastId)).toMatchObject({
    name: 'Hamnen',
    content: { kind: 'palette', colors: [...new Set(embedded)] },
  });
  expect(saved.cast[0].content).toMatchObject({ paletteIndices: map });
  expect(saved.assets.map((a) => a.data)).toEqual([original.toString('base64')]);
  await button(page, 'Undo').click();
  await expect(button(cast, source.name)).toHaveCount(0);
  await button(page, 'Redo').click();
  const member = button(cast, source.name);
  await member.click();
  const apply = async (mode: string) => {
    await bitmap.click();
    await select.selectOption(mode);
    await button(dialog, 'Apply').click();
    await expect(dialog).toBeHidden();
  };
  await apply('index');
  expect((await read()).cast[0].content).toMatchObject({ paletteIndices: indices });
  await apply('original');
  expect((await read()).cast[0].content).not.toHaveProperty('paletteIndices');
  await apply('nearest');
  expect(await read()).toEqual(saved);
  await button(page, 'Window').click();
  await button(page, 'Open Stage').click();
  const stage = page.locator('.studio-stage');
  await expect(stage).toBeVisible();
  const box = (await stage.boundingBox())!;
  const transfer = await page.evaluateHandle((data) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'Skär.png', {
        type: 'image/png',
      }),
    );
    return dt;
  }, source.buffer.toString('base64'));
  await stage.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height / 2,
  });
  await transfer.dispose();
  await select.selectOption('import');
  await expect(dialog.getByLabel('Use as movie palette')).not.toBeChecked();
  await select.selectOption('index');
  await button(dialog, 'Import image').click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(1);
  const dropped = await read();
  expect(dropped.cast.at(-1)).toMatchObject({
    name: 'Skär.png',
    content: { paletteIndices: indices },
  });
  expect(dropped.cast[0]).toEqual(saved.cast[0]);
  expect(dropped.assets).toEqual(saved.assets);
  expect(dropped.sprites[0].castId).toBe(dropped.cast.at(-1)!.id);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(button(cast, 'Skär.png')).toBeVisible();
  expect(await read()).toEqual(dropped);
});

test('indexed PNG slots keep independent colors on Stage, in PNG and SVG and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  const movie = await islandMovie();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'lotsudden.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(
    page.getByRole('heading', { name: 'Lotsudden', level: 1, exact: true }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-dock-stage');
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(stage, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(stage, 'Preview Stage').click();
  // Slots 0 and 17 (sky and star) and 10 and 18 (wall and lamp) have identical RGB in the file.
  const points = [
    [40, 42],
    [66, 34],
    [397, 120],
    [410, 76],
  ];
  const sky = [82, 195, 235],
    wall = [247, 244, 223];
  const raw = [sky, sky, wall, wall];
  const morning = [sky, [171, 226, 237], wall, [255, 180, 61]];
  const evening = [
    [118, 89, 163],
    [255, 224, 197],
    [255, 219, 176],
    [255, 255, 154],
  ];
  const night = [
    [9, 30, 67],
    [253, 247, 212],
    [131, 178, 204],
    [255, 220, 95],
  ];
  const check = async (view: Locator, target: number[][], bytes?: Buffer, mime = 'png') => {
    const current = async () => {
      const pixels = await sample(
        view.page(),
        bytes ?? (await view.locator('[data-stage-frame]').screenshot({ scale: 'css' })),
        points,
        640,
        448,
        mime,
      );
      return pixels.every((pixel, i) => pixel.every((v, c) => Math.abs(v - target[i][c]) <= 2))
        ? 'match'
        : { pixels, target, mime };
    };
    if (bytes) expect(await current()).toBe('match');
    else await expect.poll(current, { timeout: 8500 }).toBe('match');
  };
  const seek = async (frame: number) => {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Skärgården, frame ' + frame, { exact: true }),
    ).toBeVisible();
  };
  for (const [frame, expected] of [
    [0, morning],
    [84, evening],
    [156, night],
  ] as const) {
    await seek(frame);
    await check(stage, expected);
    for (const format of ['svg', 'png'] as const)
      await check(
        stage,
        expected,
        await exportFrame(page, format),
        format === 'svg' ? 'svg+xml' : 'png',
      );
  }
  await button(score, 'Palette playback').click();
  await seek(156);
  await check(stage, raw);
  await button(page, 'Undo').click();
  await seek(156);
  await check(stage, night);
  await button(controls, 'Return to live Score').click();
  async function run(view: Locator, transport: Locator) {
    await button(transport, 'Play').click();
    await check(view, morning);
    await button(view, 'Natt').click();
    await check(view, night);
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  }
  await run(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, (player) =>
    run(player.getByRole('region', { name: 'Stage', exact: true }), player),
  );
});
