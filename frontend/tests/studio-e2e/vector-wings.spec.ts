import { expect, test, type Locator } from '@playwright/test';
import { authored, exportFrame } from './fixtures';
import { button } from './player-preview-fixtures';
import { openMovieExample } from './movie-example';
test.use({ viewport: { width: 1650, height: 1090 }, actionTimeout: 12000 });
async function checkWings(stage: Locator, controls: Locator, frames = false) {
  const sprite = (channel: number) => stage.locator('[data-runtime-channel="' + channel + '"]');
  const left = sprite(1),
    right = sprite(2),
    hint = sprite(5),
    toggle = sprite(6);
  const outline = (el: Locator) => el.locator('[data-studio-vector] path').first();
  await button(controls, 'Play').click();
  await expect(right.locator('linearGradient')).toHaveCount(1);
  await expect(left.locator('linearGradient')).toHaveCount(1);
  const first = await outline(left).getAttribute('d');
  await expect.poll(() => outline(left).getAttribute('d')).not.toBe(first);
  await left.click();
  await expect(right.locator('linearGradient')).toHaveCount(1);
  await right.click();
  await expect(right.locator('radialGradient')).toHaveCount(1);
  await expect(hint).toHaveText('Click the blue wing to rejoin');
  const frozen = await outline(right).getAttribute('d'),
    previousLeft = await outline(left).getAttribute('d');
  await expect.poll(() => outline(left).getAttribute('d')).not.toBe(previousLeft);
  await expect(outline(right)).toHaveAttribute('d', frozen!);
  await right.click();
  await expect(right.locator('linearGradient')).toHaveCount(1);
  const previousId = await right.getAttribute('data-sprite-id');
  const target = (await right.boundingBox())!;
  await toggle.click();
  await expect(right).toHaveCount(0);
  await stage.page().mouse.click(target.x + target.width / 2, target.y + target.height / 2);
  await expect(hint).toHaveText('The left wing is still moving');
  await toggle.click();
  await expect(right.locator('linearGradient')).toHaveCount(1);
  await expect(right).not.toHaveAttribute('data-sprite-id', previousId!);
  await right.click();
  await expect(right.locator('radialGradient')).toHaveCount(1);
  await button(controls, 'Pause').click();
  const tip = await outline(right).getAttribute('d');
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(outline(right)).toHaveAttribute('d', tip!);
  if (frames) {
    const page = stage.page();
    const svg = (await exportFrame(page, 'svg')).toString('utf8');
    expect(svg).toContain('Click the blue wing to rejoin');
    expect(svg.toLowerCase()).toContain('#13b9d1');
    const png = await exportFrame(page, 'png');
    const [orange, blue] = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 432;
      const c = canvas.getContext('2d')!;
      c.drawImage(image, 0, 0);
      return [
        [217, 215],
        [503, 165],
      ].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data]);
    }, png.toString('base64'));
    expect(orange[0]).toBeGreaterThan(orange[2] + 65);
    expect(blue[2]).toBeGreaterThan(blue[0] + 30);
  }
  await button(controls, 'Reset').click();
  await expect(right).toHaveCount(0);
  await button(controls, 'Play').click();
  await expect(right.locator('linearGradient')).toHaveCount(1);
  await button(controls, 'Pause').click();
}
test('a movie draws two wings, edits one copy and removes it across Studio, exports, replay and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, playOffline } = await openMovieExample(
    page,
    'Vector wings',
    'Night garden',
    'Butterfly wings',
  );
  expect(authored(envelope).cast.map((m) => m.name)).not.toContain('Wing');
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await checkWings(stage, controls, true);
  await button(controls, 'Stop run').click();
  await playOffline(browser, async (player, view) => checkWings(view, player));
});
