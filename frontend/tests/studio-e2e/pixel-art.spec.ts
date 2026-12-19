import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportFrame, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';

test.use({ actionTimeout: 12000 });

async function eyePixels(twins: Locator) {
  return twins.evaluateAll(async (images: HTMLImageElement[]) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const context = canvas.getContext('2d')!;
    const eyes = [];
    for (const image of images) {
      await image.decode();
      context.clearRect(0, 0, 24, 24);
      context.drawImage(image, 0, 0);
      eyes.push([...context.getImageData(8, 10, 1, 1).data]);
    }
    return eyes;
  });
}

async function verifyFrame(page: Page) {
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('Click to wake up');
  // The city and Scout are embedded once each. Both robot placements reference Scout.
  expect(svg.match(/data:image\/png;base64,/g)).toHaveLength(2);
  expect(svg.match(/image-rendering="pixelated"/g)).toHaveLength(2);
  const png = await exportFrame(page, 'png');
  const eyelids = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    // Centers of the same eyelid pixel at (8, 13) rendered at 8x and 6x.
    return [
      [154, 174],
      [427, 191],
    ].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
  }, png.toString('base64'));
  for (const color of eyelids) expect(color).toEqual([213, 181, 251, 255]);
}

async function playArcade(page: Page, stage: Locator, controls: Locator, exportFrames = false) {
  const sprite = (channel: number) => stage.locator(`[data-runtime-channel="${channel}"]`);
  const twins = stage.locator('[data-runtime-channel] img[alt="Scout"]');
  const awake = [80, 255, 224, 255],
    asleep = [17, 22, 48, 255];
  await button(controls, 'Play').click();
  await expect(twins).toHaveCount(2);
  await expect(sprite(2)).toHaveCSS('width', '192px');
  await expect(sprite(3)).toHaveCSS('width', '144px');
  await expect(twins.first()).toHaveCSS('image-rendering', 'pixelated');
  await expect.poll(() => eyePixels(twins)).toEqual([awake, awake]);
  const tilt = await sprite(3).evaluate((el) => getComputedStyle(el).transform);
  await sprite(2).click();
  await expect(sprite(4)).toHaveText('Click to wake up');
  await expect.poll(() => eyePixels(twins)).toEqual([asleep, asleep]);
  await expect(sprite(3)).not.toHaveCSS('transform', tilt);
  await sprite(3).click();
  await expect(sprite(4)).toHaveText('Click to sleep');
  await expect.poll(() => eyePixels(twins)).toEqual([awake, awake]);
  await expect(sprite(3)).toHaveCSS('transform', tilt);
  await sprite(4).click();
  await expect(sprite(4)).toHaveText('Click to wake up');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect.poll(() => eyePixels(twins)).toEqual([asleep, asleep]);
  if (exportFrames) await verifyFrame(page);
  await button(controls, 'Reset').click();
  await expect(twins).toHaveCount(0);
  await button(controls, 'Play').click();
  await expect.poll(() => eyePixels(twins)).toEqual([awake, awake]);
  await button(controls, 'Pause').click();
}

test('updates shared runtime pixels in Studio, frame exports, replay and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Pixel arcade\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Night shift');
  await button(dialog, 'Create diagram').click();
  await expect(
    page.getByRole('heading', { name: 'Night shift', level: 1, exact: true }),
  ).toBeVisible();
  const envelope = await exportStudio(page);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  expect(authored(envelope).sprites).toHaveLength(0);
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByText('Layout sets', { exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Layout', exact: true })
    .selectOption({ label: 'Movie scripting' });
  await page.getByRole('button', { name: 'Apply layout', exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const movie = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
  await expect(code.getByRole('combobox', { name: 'Code scope', exact: true })).toHaveValue(
    'movie',
  );
  await expect(
    movie.getByRole('combobox', { name: 'Saved Behavior', exact: true }).locator('option:checked'),
  ).toHaveText('Pulse twins');
  await button(movie, 'Review saved source').click();
  await button(
    movie.getByRole('group', { name: 'Review Pulse twins', exact: true }),
    'Allow saved source',
  ).click();
  await expect(code).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await playArcade(page, stage, controls, true);
  await button(controls, 'Stop run').click();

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
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version, source } of definitions) {
      await expect(button(player, 'Play')).toBeDisabled();
      await sources.getByText(`${name} · v${version}`, { exact: true }).click();
      await expect(sources.getByLabel(`Source for ${name}`, { exact: true })).toHaveJSProperty(
        'textContent',
        source,
      );
      await button(sources, `Allow ${name}`).click();
    }
    await playArcade(offline, player.getByRole('region', { name: 'Stage', exact: true }), player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
