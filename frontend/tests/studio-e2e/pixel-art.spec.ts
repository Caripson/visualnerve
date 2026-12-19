import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportFrame } from './fixtures';
import { button } from './player-preview-fixtures';
import { openMovieExample } from './movie-example';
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
  const { envelope, playOffline } = await openMovieExample(
    page,
    'Pixel arcade',
    'Night shift',
    'Pulse twins',
  );
  expect(authored(envelope).sprites).toHaveLength(0);
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await playArcade(page, stage, controls, true);
  await button(controls, 'Stop run').click();

  await playOffline(browser, async (player, view) => playArcade(player.page(), view, player));
});
