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
  await page.getByRole('button', { name: '3D view', exact: true }).click();
  await expect(control).toBeHidden();
  await page.getByRole('button', { name: '2D view', exact: true }).click();
  await expect(control.getByText('Paused', { exact: true })).toBeVisible();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(control.getByText(/^Simulation /)).toHaveText(tick!);
  const animate = page.getByLabel('Animate keyframes', { exact: true });
  await animate.uncheck();
  await expect(stage.getByText('Rush', { exact: true })).not.toHaveCSS(
    'background-color',
    'rgb(239, 144, 103)',
  );
  await expect(queue).toHaveText(pausedQueue);
  await expect(control.getByText(/^Simulation /)).toHaveText(tick!);

  await control.getByLabel('Preview frame', { exact: true }).fill('5');
  await control.getByRole('button', { name: 'Preview', exact: true }).click();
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
