import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

async function loadProject(page: Page, file: string, name: string) {
  await openWorkspace(page);
  const project = fileURLToPath(new URL(`../fixtures/studio/${file}.json`, import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

test('scrubs while Studio plays and preserves the paused model clock and queue', async ({
  page,
}) => {
  await loadProject(page, 'queue-score', 'Studio · Normalday and Rush');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead' });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await ruler.press('Home');
  await expect(controls.getByText('Previewing Checkout, frame 0')).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled();
  const liveFrame = controls.getByText(/^Live frame /);
  const clock = controls.getByText(/^Simulation /);
  const queue = page.getByLabel('Studio queue length');
  const before = await Promise.all([liveFrame, clock, queue].map((item) => item.textContent()));

  await score.getByRole('combobox', { name: 'Score zoom' }).selectOption('200');
  await ruler.scrollIntoViewIfNeeded();
  await score.getByRole('region', { name: 'Score channels and frames' }).evaluate((element) => {
    element.scrollLeft = 0;
  });
  const rect = (await ruler.boundingBox())!;
  const pixelsPerFrame = rect.width / 120;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(rect.x + 2.5 * pixelsPerFrame, y);
  await page.mouse.down();
  await page.mouse.move(rect.x + 7.5 * pixelsPerFrame, y, { steps: 6 });
  await page.mouse.up();
  await expect(controls.getByText('Previewing Checkout, frame 7')).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '7');
  await expect(controls.getByLabel('Preview frame', { exact: true })).toHaveValue('7');
  await expect(liveFrame).toHaveText(before[0]!);
  await expect(clock).toHaveText(before[1]!);
  await expect(queue).toHaveText(before[2]!);

  await controls.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  await expect(liveFrame).toHaveText(before[0]!);
  await expect(clock).toHaveText(before[1]!);
  await expect(queue).toHaveText(before[2]!);
});

test('opens the saved frame code from its timeline position with the keyboard', async ({
  page,
}) => {
  await loadProject(page, 'queue-behaviors', 'Studio · Checkout Behaviors');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const point = score.getByRole('button', { name: 'Frame code at frame 60', exact: true });
  await point.focus();
  await page.keyboard.press('Enter');
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await expect(code).toBeVisible();
  await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue('60');
  await expect(point).toHaveAttribute('aria-pressed', 'true');
});
