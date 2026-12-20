import { expect, test, type Locator } from '@playwright/test';
import { button } from './player-preview-fixtures';
import { openMovieExample } from './movie-example';
import { stageMouse } from './stage-mouse';

test.use({ viewport: { width: 1650, height: 1090 }, actionTimeout: 12000 });

async function draw(stage: Locator, controls: Locator) {
  const page = stage.page();
  const sprite = (channel: number) => stage.locator(`[data-runtime-channel="${channel}"]`);
  await button(controls, 'Play').click();
  await expect(sprite(1)).toHaveText('0 / 6');
  const move = await stageMouse(page, stage, 720, 432);
  async function mark(x: number, y: number) {
    await move(x, y);
    await page.mouse.down();
    await page.mouse.up();
  }
  let n = 0;
  for (const [x, y] of [
    [85, 249],
    [171, 171],
    [270, 285],
    [362, 207],
    [506, 264],
    [627, 125],
  ]) {
    await mark(x, y);
    await expect(sprite(1)).toHaveText(`${++n} / 6`);
  }
  await expect(sprite(2)).toHaveText('Your constellation is complete!');
  await mark(376, 156);
  await page.keyboard.press('r');
  await expect(sprite(1)).toHaveText('0 / 6');
  await mark(146, 204);
  await expect(sprite(1)).toHaveText('1 / 6');
  await sprite(3).click();
  await expect(sprite(1)).toHaveText('0 / 6');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(sprite(2)).toHaveText('Click the sky to start.');
}

test('Constellation draws and clears six stars in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { playOffline } = await openMovieExample(page, 'Constellation', 'My sky', 'Starlight');
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await draw(stage, controls);
  await button(controls, 'Stop run').click();
  await playOffline(browser, (player, view) => draw(view, player));
});
