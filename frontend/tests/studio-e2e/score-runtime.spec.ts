import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));

test('a live queue moves Score between markers while pause, preview and reset retain their own semantics', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  const original = await exportStudio(page);
  const project = authored(original);
  const control = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-stage');
  const play = control.getByRole('button', { name: 'Play', exact: true });
  const pause = control.getByRole('button', { name: 'Pause', exact: true });
  await play.click();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await expect(stage.getByText('Rush', { exact: true })).toHaveCSS(
    'background-color',
    'rgb(239, 144, 103)',
  );
  await expect(stage.getByText('Normalday', { exact: true })).toBeHidden();
  await pause.click();
  await expect(control.getByText('Paused', { exact: true })).toBeVisible();
  const queue = page.getByLabel('Studio queue length');
  const pausedQueue = (await queue.textContent())!;
  expect(Number(pausedQueue)).toBeGreaterThan(10);
  const tick = await control.getByText(/^Simulation /).textContent();
  const rushSpan = project.spans.find(({ firstFrame }) => firstFrame === 30)!;
  const selectedSpan = page.locator(`[data-span-id="${rushSpan.id}"] > button`).first();
  await selectedSpan.press('Enter');
  await expect(selectedSpan).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '3D view', exact: true }).click();
  await expect(control).toBeHidden();
  await page.getByRole('button', { name: '2D view', exact: true }).click();
  await expect(control.getByText('Paused', { exact: true })).toBeVisible();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(control.getByText(/^Simulation /)).toHaveText(tick!);
  await expect(selectedSpan).toHaveAttribute('aria-pressed', 'true');
  const animate = page.getByLabel('Animate keyframes', { exact: true });
  await animate.uncheck();
  await expect(stage.getByText('Rush', { exact: true })).not.toHaveCSS(
    'background-color',
    'rgb(239, 144, 103)',
  );
  await expect(queue).toHaveText(pausedQueue);
  await expect(control.getByText(/^Simulation /)).toHaveText(tick!);

  await control.getByLabel('Preview frame', { exact: true }).fill('5');
  const preview = control.getByRole('button', { name: 'Preview', exact: true });
  await expect(preview).toHaveAttribute('title', 'Preview');
  await expect(preview.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(preview).toHaveText('');
  await preview.press('Enter');
  await expect(control.getByText('Previewing Checkout, frame 5')).toBeVisible();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
  await expect(queue).toHaveText(pausedQueue);
  await animate.check();
  await expect(stage.getByText('Normalday', { exact: true })).toHaveCSS(
    'background-color',
    'rgb(187, 218, 203)',
  );
  await control.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await expect(control.getByText('Paused', { exact: true })).toBeVisible();
  await animate.uncheck();
  await play.click();
  await expect(control.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
  await expect(stage.getByText('Normalday', { exact: true })).not.toHaveCSS(
    'background-color',
    'rgb(187, 218, 203)',
  );
  expect(Number(await queue.textContent())).toBeLessThan(10);

  await control.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(control.getByText('Ready', { exact: true })).toBeVisible();
  await expect(queue).toHaveText('0');
  const current = await exportStudio(page);
  expect(authored(current)).toEqual(project);
  expect(current.graph.simulation).toEqual(original.graph.simulation);
  await play.click();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
});

test('plays, pauses and resets an unframed Score from native Stage fullscreen', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-stage');
  const fullscreen = page.getByRole('button', { name: 'Stage fullscreen', exact: true });
  await fullscreen.click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(controls).toBeHidden();
  const player = page.getByRole('group', { name: 'Stage playback', exact: true });
  const play = player.getByRole('button', { name: 'Play Stage', exact: true });
  const pause = player.getByRole('button', { name: 'Pause Stage', exact: true });
  const reset = player.getByRole('button', { name: 'Reset Stage', exact: true });
  for (const action of ['Play', 'Pause', 'Reset']) {
    const name = `${action} Stage`;
    const button = player.getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('title', name);
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(button).toHaveText('');
  }
  await expect(play).toBeEnabled();
  await expect(pause).toBeDisabled();
  await expect(reset).toBeDisabled();
  await play.press('Enter');
  await expect(pause).toBeEnabled();
  await expect(stage.getByText('Normalday', { exact: true })).toBeHidden();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await pause.click();
  await expect(pause).toBeDisabled();
  await play.press('Enter');
  await expect(pause).toBeEnabled();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await reset.click();
  await expect(pause).toBeDisabled();
  await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
  await expect(stage.getByText('Rush', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect(fullscreen).toBeFocused();
  await expect(controls.getByText('Ready', { exact: true })).toBeVisible();
});
