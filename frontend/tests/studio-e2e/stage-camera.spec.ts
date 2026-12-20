import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace, panStage, stageCamera } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

async function openStage(page: Page) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const stage = page.locator('.studio-stage-viewport');
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  return stage;
}

async function windowAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

test('fits a growing Stage, preserves a manual framing, and restores it after Stage fullscreen', async ({
  page,
}) => {
  const stage = await openStage(page);
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual([310, 160]);
  const preview = await stageCamera(stage);
  await windowAction(page, 'Close Charts');
  await expect.poll(async () => (await stageCamera(stage)).zoom).toBeGreaterThan(preview.zoom);
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual([310, 160]);

  const fitted = await stageCamera(stage);
  await stage.getByRole('button', { name: /^zoom in$/i }).click();
  await expect.poll(async () => (await stageCamera(stage)).zoom).toBeGreaterThan(fitted.zoom);
  await panStage(stage);
  const manual = await stageCamera(stage);
  expect(manual.center).not.toEqual([310, 160]);

  await windowAction(page, 'Open Charts');
  await expect.poll(async () => (await stageCamera(stage)).width).toBeLessThan(manual.width);
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual(manual.center);
  expect((await stageCamera(stage)).zoom).toBeCloseTo(manual.zoom, 4);

  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual([310, 160]);
  expect((await stageCamera(stage)).zoom).toBeLessThan(manual.zoom);
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual(manual.center);
  expect((await stageCamera(stage)).zoom).toBeCloseTo(manual.zoom, 4);

  await stage.getByRole('button', { name: 'Fit Stage', exact: true }).click();
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual([310, 160]);
  await windowAction(page, 'Close Charts');
  await expect.poll(async () => (await stageCamera(stage)).zoom).toBeCloseTo(fitted.zoom, 4);
});

test('preserves screen-to-world coordinates during a resize with a shape drag active', async ({
  page,
}) => {
  const stage = await openStage(page);
  await expect.poll(async () => (await stageCamera(stage)).center).toEqual([310, 160]);
  await page.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = page.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  const area = (await drawing.boundingBox())!;
  const viewport = (await stage.boundingBox())!;
  const frozen = await stageCamera(stage);

  await page.mouse.move(area.x + 30, area.y + 30);
  await page.mouse.down();
  await page.mouse.move(area.x + 90, area.y + 70, { steps: 4 });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await expect.poll(async () => (await stageCamera(stage)).height).toBeGreaterThan(frozen.height);
  expect(await stageCamera(stage)).toMatchObject({ x: frozen.x, y: frozen.y, zoom: frozen.zoom });
  await page.mouse.up();
  await drawing.press('Escape');

  const expected = {
    xPx: Math.round((area.x + 30 - viewport.x - frozen.x) / frozen.zoom),
    yPx: Math.round((area.y + 30 - viewport.y - frozen.y) / frozen.zoom),
    widthPx: Math.round(60 / frozen.zoom),
    heightPx: Math.round(40 / frozen.zoom),
  };
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(3);
  const project = authored(await exportStudio(page));
  expect(project.sprites.find(({ name }) => name === 'Rectangle')?.transform).toMatchObject(
    expected,
  );
  expect((await stageCamera(stage)).y).not.toBe(frozen.y);
});
