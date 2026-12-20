import { expect, test, type Locator } from '@playwright/test';
import { exportFrame } from './fixtures';
import { button } from './player-preview-fixtures';
import { openMovieExample } from './movie-example';

test.use({ viewport: { width: 1650, height: 1090 }, actionTimeout: 12000 });

async function tryLaunch(stage: Locator, controls: Locator) {
  const sprite = (channel: number) => stage.locator(`[data-runtime-channel="${channel}"]`);
  const clock = sprite(21);
  const control = sprite(22);
  await button(controls, 'Play').click();
  await expect(control).toHaveText('Launch now');
  const first = await clock.textContent();
  await expect(clock).toHaveText(/^T − 0[1-8]$/);
  await expect(clock).not.toHaveText(first!);
  await control.click();
  await expect(clock).toHaveText('Lift-off');
  await expect(sprite(10)).toHaveCount(1);
  await expect(clock).toHaveText('In orbit', { timeout: 10000 });
  await expect(sprite(10)).toHaveCount(0);
  await expect(control).toHaveText('Restart');
  await control.click();
  await expect(clock).toHaveText(/^T − 0[1-8]$/);
  await button(controls, 'Pause').click();
  const frozen = await clock.textContent();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(clock).toHaveText(frozen!);
  await expect(control).toHaveText('Launch now');
}

test('Launch clock redirects a live timer in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { playOffline } = await openMovieExample(page, 'Launch clock', 'Aurora', 'Flight control');
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await tryLaunch(stage, controls);
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('Launch now');
  expect(svg).toContain('#73e6d3');
  await button(controls, 'Stop run').click();
  await playOffline(browser, (player, view) => tryLaunch(view, player));
});
