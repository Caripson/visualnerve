import { expect, test, type Page } from '@playwright/test';
import { acknowledge } from './fixtures';

test.skip(
  process.env.VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW !== '1',
  'Requires the Behavior preview build',
);

async function openDemo(page: Page, demo: string) {
  await page.goto(`/app/?behaviors=1&demo=${demo}`);
  await acknowledge(page);
  await expect(page.getByRole('region', { name: 'Process Simulator', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Behavior library' })).toBeVisible();
}

async function reviewCheckoutSources(page: Page) {
  await page.getByRole('button', { name: 'Behavior library' }).click();
  for (const name of ['Kötröskel', 'Öppna reservkassa']) {
    await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
    await page.getByText('Saved source', { exact: true }).click();
    await page.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  }
  await page.keyboard.press('Escape');
}

async function run(page: Page, speed: '100' | 'max', runs: number) {
  await page.getByLabel('Simulation speed').selectOption(speed);
  await page.getByRole('button', { name: 'Play simulation', exact: true }).click();
  await expect(page.locator('.simulation-run-status')).toHaveText('completed');
  await expect(page.getByLabel('Replay run').locator('option')).toHaveCount(runs + 1);
}

async function outcome(page: Page, completed: number) {
  // Completed is the third metric column in the selected saved run table.
  const runId = await page.getByLabel('Replay run').inputValue();
  const row = page.locator('.simulation-results tbody tr').filter({
    has: page.getByRole('checkbox', { name: `Compare run ${runId}`, exact: true }),
  });
  await expect(row.locator('td').nth(2)).toHaveText(String(completed));
}

test('checkout crosses the threshold with a single reserve allocation across Play, MAX, and deterministic replay', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await expect(page.getByLabel('Simulation random seed')).toHaveValue('42');
  await expect(page.getByLabel('Finish all generated work')).not.toBeChecked();
  await page.getByText(/Replay and compare runs/).click();

  const reviewNotice = page.getByText(/Simulation skips saved Behavior sources/);
  await expect(reviewNotice).toBeVisible();
  await run(page, 'max', 1);
  await outcome(page, 1);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(trace).toHaveCount(0);

  await reviewCheckoutSources(page);
  await expect(reviewNotice).toBeHidden();
  await run(page, '100', 2);
  await outcome(page, 2);
  await expect(trace).toContainText('queueChanged 14 → 15');
  await expect(trace).toContainText('queueChanged 15 → 16');
  await expect(trace.getByText(/Send “öppna” to Kassor/)).toHaveCount(1);
  await expect(trace.getByText(/Reserve slot opened and staff allocated/)).toHaveCount(1);
  const timed = await trace.getByRole('listitem').allTextContents();
  const previousRun = await page.getByLabel('Replay run').inputValue();

  await run(page, 'max', 3);
  await outcome(page, 2);
  await expect(trace.getByRole('listitem').first()).toBeVisible();
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(timed);

  await page.getByRole('button', { name: 'Behavior library' }).click();
  await page.getByRole('button', { name: 'Edit Kötröskel' }).click();
  const source = page.getByRole('textbox', { name: 'Behavior source', exact: true });
  const original = await source.inputValue();
  await source.fill(original.replace('= 15', '= 25'));
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  await page.keyboard.press('Escape');

  await page.getByLabel('Replay run').selectOption(previousRun);
  const replay = page.getByRole('slider', { name: 'Replay simulated time' });
  await replay.focus();
  await replay.press('End');
  await page.getByRole('button', { name: 'Inspect this moment' }).click();
  await expect(trace.getByRole('listitem')).toHaveCount(timed.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(timed);
  await page.getByText('Captured Behavior source', { exact: true }).click();
  await expect(page.getByRole('region', { name: 'Kötröskel' })).toContainText('= 15');

  await page.reload();
  await page.getByText(/Replay and compare runs/).click();
  await page.getByLabel('Replay run').selectOption(previousRun);
  await expect(page.getByLabel('Replay run')).toHaveValue(previousRun);
  const inspect = page.getByRole('button', { name: 'Inspect this moment' });
  const denial = page
    .getByRole('alert')
    .filter({ hasText: /Review and allow the saved Behavior source/ });
  await inspect.click();
  await expect(denial).toBeVisible();
  await page.getByText('Captured Behavior source', { exact: true }).click();
  await expect(page.getByRole('region', { name: 'Kötröskel' })).toContainText('= 15');
  await page.getByRole('button', { name: 'Allow replay of captured source' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: /Replay approved for this saved run/ }),
  ).toBeVisible();
  const atStart = timed.filter((row) => row.startsWith('0 s'));
  expect(atStart.length).toBeLessThan(timed.length);
  await inspect.click();
  await expect(trace.getByRole('listitem')).toHaveCount(atStart.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(atStart);
  await replay.focus();
  await replay.press('End');
  await inspect.click();
  await expect(trace.getByRole('listitem')).toHaveCount(timed.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(timed);
  await page.getByRole('button', { name: 'Revoke captured replay approval' }).click();
  await inspect.click();
  await expect(denial).toBeVisible();
});

test('checkout with one busy staff member keeps one capacity and explains denied reserve', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier-busy');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await run(page, 'max', 1);
  await outcome(page, 1);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(trace).toContainText('queueChanged 15 → 16');
  await expect(trace).toContainText('Staff busy');
  await expect(trace).not.toContainText('Reserve slot opened');
});

test('checkout with threshold Behavior disabled has no directed signal or extra completed customer', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier-off');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await run(page, 'max', 1);
  await outcome(page, 1);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(page.getByText('No Behavior events at this time.')).toBeVisible();
  await expect(trace.getByRole('listitem')).toHaveCount(0);
});

test('a saved scenario can disable a reviewed Behavior while Baseline keeps its seeded effect', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await expect(page.getByLabel('Simulation random seed')).toHaveValue('42');
  await run(page, 'max', 1);
  await outcome(page, 2);
  const baselineId = await page.getByLabel('Replay run').inputValue();

  const name = 'Single checkout scenario';
  page.once('dialog', (dialog) => dialog.accept(name));
  await page.getByRole('button', { name: 'New scenario', exact: true }).click();
  await page.getByText(`Scenario assumptions: ${name}`, { exact: true }).click();
  const execution = page
    .getByRole('group', { name: 'Kötröskel · Kassor', exact: true })
    .getByRole('combobox', { name: 'Execution', exact: true });
  await execution.selectOption('false');
  await expect(page.getByLabel('Simulation random seed')).toHaveValue('42');
  await run(page, 'max', 2);
  await outcome(page, 1);
  await expect(
    page.getByRole('list', { name: 'Simulated Behavior events' }).getByRole('listitem'),
  ).toHaveCount(0);
  const scenarioRunId = await page.getByLabel('Replay run').inputValue();
  expect(scenarioRunId).not.toBe(baselineId);

  await page.reload();
  await page.getByLabel('Simulation scenario').selectOption({ label: name });
  await page.getByText(`Scenario assumptions: ${name}`, { exact: true }).click();
  await expect(execution).toHaveValue('false');
  await page.getByText(/Replay and compare runs/).click();
  await expect(page.getByLabel('Replay run').locator('option')).toHaveCount(3);
  await page.getByLabel('Replay run').selectOption(baselineId);
  await expect(page.getByLabel('Replay run')).toHaveValue(baselineId);
  await outcome(page, 2);
  await page.getByLabel('Replay run').selectOption(scenarioRunId);
  await expect(page.getByLabel('Replay run')).toHaveValue(scenarioRunId);
  await outcome(page, 1);
});
