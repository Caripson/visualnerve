import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { studioScoreTicksPerSecond } from '../../src/studio/score-runtime';
import { authored, exportStudio, openWorkspace } from './fixtures';

const sourceProject = fileURLToPath(
  new URL('../fixtures/studio/queue-score.json', import.meta.url),
);

function studioMode(page: Page) {
  return page.getByRole('group', { name: 'Studio mode', exact: true });
}

function inspector(page: Page) {
  return page.getByRole('region', { name: 'Inspector panel', exact: true });
}

function exploreControls(page: Page) {
  return inspector(page).getByRole('region', { name: 'Explore controls', exact: true });
}

function readout(page: Page, surface: 'Charts' | 'Stage' = 'Charts') {
  return page.getByRole('region', { name: `${surface} Explore readout`, exact: true });
}

async function openExample(page: Page, example: 'Redundancy' | 'Queue', touch = false) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(sourceProject);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  await studioMode(page).getByRole('button', { name: 'Explore', exact: true }).press('Enter');
  const open = inspector(page).getByRole('button', {
    name: `Open ${example.toLowerCase()} example`,
    exact: true,
  });
  if (touch) await open.tap();
  else await open.click();
  await expect(page.getByRole('heading', { name: `${example} example`, level: 1 })).toBeVisible();
  await expect(exploreControls(page)).toBeVisible();
}

function runAction(page: Page, action: 'Play' | 'Pause' | 'Reset') {
  return inspector(page).getByRole('button', { name: `${action} Explore`, exact: true });
}

async function expectBothReadouts(page: Page, text: string | RegExp) {
  for (const surface of ['Charts', 'Stage'] as const) {
    await expect(readout(page, surface).getByText(text, { exact: true })).toBeVisible();
  }
}

async function metric(surface: Locator, label: string) {
  const text = await surface
    .getByText(new RegExp(`^${label}: [\\d,]+$`))
    .textContent({ timeout: 2000 });
  return Number(
    text
      ?.slice(label.length + 1)
      .replaceAll(',', '')
      .trim(),
  );
}

test('switches real deliveries to reserve, measures an outage, then recovers, verifies replay and resets', async ({
  page,
}) => {
  await openExample(page, 'Redundancy');
  const saved = await exportStudio(page);
  expect(authored(saved).scenes).toEqual([]);
  const readLive = () =>
    page.evaluate(async (diagramId) => {
      const path = '/src/simulation/service.ts';
      const loaded = performance
        .getEntriesByType('resource')
        .map(({ name }) => new URL(name))
        .filter(({ pathname }) => pathname === path)
        .at(-1)?.href;
      const { simulationService } = (await import(
        loaded ?? path
      )) as typeof import('../../src/simulation/service');
      const run = simulationService.studioView(diagramId);
      return run && { id: run.id, state: run.state };
    }, saved.graph.diagram.id);
  const controls = exploreControls(page);
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
  const primaryEdge = saved.graph.edges.find(({ externalId }) => externalId === 'primary-route')!;
  const primaryChartLink = page.getByTestId(`rf__edge-${primaryEdge.id}`);
  const offeredLoad = controls.getByRole('article', { name: 'Offered load', exact: true });
  const slider = offeredLoad.getByRole('slider', { name: 'Offered load slider', exact: true });
  const proposal = offeredLoad.getByRole('spinbutton', { name: 'Offered load value', exact: true });
  const apply = offeredLoad.getByRole('button', { name: 'Apply Offered load', exact: true });
  const playback = inspector(page).getByRole('group', { name: 'Explore playback', exact: true });
  const verify = playback.getByRole('button', { name: 'Verify replay', exact: true });
  const replayResult = inspector(page).getByText(/^Replay verified at /);
  const assumptions = page.getByText('Model assumptions', { exact: true });
  await assumptions.press('Enter');
  await expect(page.getByText(/abstract items arriving at a regular rate/)).toBeVisible();
  await assumptions.press('Enter');
  await expect(primary).toBeChecked();
  await expect(reserve).toBeChecked();
  await expect(verify).toBeDisabled();
  await runAction(page, 'Play').press('Enter');
  await expectBothReadouts(page, 'Last route: Primary route');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  await expect(verify).toBeDisabled();

  await slider.press('End');
  await expect(proposal).toHaveValue('7200');
  await expect(offeredLoad.getByText('3600 items/hour', { exact: true })).toBeVisible();
  await apply.press('Enter');
  await expect(offeredLoad.getByText('7200 items/hour', { exact: true })).toBeVisible();
  await expectBothReadouts(page, /^Offered load: 7[,]?200 items\/hour$/);

  await primary.press('Space');
  await expect(primary).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: Reserve route');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  await reserve.click();
  await expect(reserve).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: No open route');
  await expect.poll(() => metric(readout(page), 'Failed deliveries')).toBeGreaterThan(0);
  await expect.poll(() => metric(readout(page, 'Stage'), 'Failed deliveries')).toBeGreaterThan(0);

  await reserve.press('Space');
  await expect(reserve).toBeChecked();
  await expect(primary).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: Reserve route');
  const failures = await metric(readout(page), 'Failed deliveries');
  const delivered = await metric(readout(page), 'Delivered');
  await expect.poll(() => metric(readout(page), 'Delivered')).toBeGreaterThan(delivered);
  await runAction(page, 'Pause').click();
  await expect(runAction(page, 'Play')).toBeEnabled();
  await expectBothReadouts(page, `Failed deliveries: ${failures}`);
  await expect(primaryChartLink.getByText('Closed', { exact: true })).toBeVisible();

  const paused = await readLive();
  if (!paused?.state) throw new Error('The Redundancy run did not publish its paused state.');
  expect(paused.state.status).toBe('paused');
  expect(paused.state.tick).toBeGreaterThan(0);
  const frozenDeliveries = paused.state.model.metrics.completed;
  await expect(verify).toBeEnabled();
  await verify.click();
  const time = (paused.state.tick / studioScoreTicksPerSecond).toFixed(3);
  await expect(replayResult).toHaveText(`Replay verified at ${time} s`);
  expect(await readLive()).toEqual(paused);
  await expect(primary).not.toBeChecked();
  await expect(reserve).toBeChecked();
  await expect(offeredLoad.getByText('7200 items/hour', { exact: true })).toBeVisible();
  await expect(primaryChartLink.getByText('Closed', { exact: true })).toBeVisible();
  await expectBothReadouts(page, 'Last route: Reserve route');
  await expectBothReadouts(page, `Delivered: ${frozenDeliveries}`);
  await expectBothReadouts(page, `Failed deliveries: ${failures}`);

  await runAction(page, 'Play').click();
  await expect.poll(() => metric(readout(page), 'Delivered')).toBeGreaterThan(frozenDeliveries);
  expect(await readLive()).toMatchObject({ id: paused.id, state: { status: 'running' } });

  await runAction(page, 'Reset').click();
  await expect(primary).toBeChecked();
  await expect(reserve).toBeChecked();
  await expect(offeredLoad.getByText('3600 items/hour', { exact: true })).toBeVisible();
  await expectBothReadouts(page, 'Last route: Waiting for traffic');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  await expect(replayResult).toHaveCount(0);
  await expect(verify).toBeDisabled();
  expect(await readLive()).toMatchObject({
    id: paused.id,
    state: { status: 'paused', tick: 0, pendingInputs: 0, inputs: [], explore: { changes: [] } },
  });
  await runAction(page, 'Play').click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  expect((await exportStudio(page)).graph).toEqual(saved.graph);
});

test('shows actual reserve deliveries when only the primary route has an Explore control', async ({
  page,
}) => {
  await openExample(page, 'Redundancy');
  const editing = inspector(page).getByText('Edit Explore controls', { exact: true });
  await editing.click();
  const editor = inspector(page).getByRole('region', { name: 'Explore authoring', exact: true });
  await editor.getByRole('combobox', { name: 'Explore control', exact: true }).selectOption({
    label: 'Reserve route',
  });
  await editor.getByRole('button', { name: 'Remove control', exact: true }).click();
  await editor.getByRole('button', { name: 'Confirm control removal', exact: true }).click();

  const controls = exploreControls(page);
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  await expect(controls.getByRole('checkbox', { name: 'Reserve route', exact: true })).toHaveCount(
    0,
  );
  await editing.click();
  await runAction(page, 'Play').click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await primary.click();
  await expect(primary).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: Route arrivals → Reserve path');
  const delivered = await metric(readout(page), 'Delivered');
  await expect.poll(() => metric(readout(page), 'Delivered')).toBeGreaterThan(delivered);
  await expectBothReadouts(page, 'Failed deliveries: 0');
});

test.describe('Explore on a touch device', () => {
  test.use({ hasTouch: true });

  test('authors a queue connection and changes staffing during the same run', async ({ page }) => {
    await openExample(page, 'Queue', true);
    const controls = exploreControls(page);
    const editing = inspector(page).getByText('Edit Explore controls', { exact: true });
    await editing.tap();
    const editor = inspector(page).getByRole('region', { name: 'Explore authoring', exact: true });
    await editor.getByRole('button', { name: 'Add control', exact: true }).tap();
    const form = editor.getByRole('form', { name: 'Explore control settings', exact: true });
    await form.getByLabel('Control label', { exact: true }).fill('Desk connection');
    await form
      .getByLabel('Help', { exact: true })
      .fill('Admit arriving items to the service desk.');
    await form
      .getByRole('combobox', { name: 'Model target', exact: true })
      .selectOption({ label: 'Arrivals → Service desk' });
    await form.getByRole('button', { name: 'Save control', exact: true }).tap();
    await expect(
      editor
        .getByRole('combobox', { name: 'Explore control', exact: true })
        .locator('option:checked'),
    ).toHaveText('Desk connection');
    await editing.tap();
    await expect(
      controls.getByRole('checkbox', { name: 'Desk connection', exact: true }),
    ).toBeChecked();

    const staffing = controls.getByRole('combobox', { name: 'Staffing', exact: true });
    await expect(staffing.locator('option:checked')).toHaveText('1 worker');
    await runAction(page, 'Play').tap();
    await expect.poll(() => metric(readout(page), 'Waiting')).toBeGreaterThan(0);
    await expectBothReadouts(page, 'In service: 1');

    await staffing.selectOption({ label: '3 workers' });
    await expect(staffing.locator('option:checked')).toHaveText('3 workers');
    await expect.poll(() => metric(readout(page), 'In service')).toBeGreaterThan(1);
    await expect.poll(() => metric(readout(page, 'Stage'), 'In service')).toBeGreaterThan(1);
    await runAction(page, 'Pause').tap();
    await expect(runAction(page, 'Play')).toBeEnabled();
    const saved = await exportStudio(page);
    const project = authored(saved);
    const model = saved.graph.simulation!;
    const arrivals = model.nodes.find(({ type }) => type === 'source')!;
    const desk = model.nodes.find(({ type }) => type === 'work')!;
    const connection = model.edges.find(
      ({ sourceNodeId, targetNodeId }) => sourceNodeId === arrivals.id && targetNodeId === desk.id,
    )!;
    expect(project.exploreControls?.find(({ label }) => label === 'Desk connection')).toMatchObject(
      {
        target: { kind: 'edge-enabled', edgeId: connection.id },
        input: { kind: 'boolean', initial: true },
      },
    );
    expect(project.exploreControls?.find(({ label }) => label === 'Staffing')?.input).toMatchObject(
      {
        kind: 'choice',
        initial: 1,
      },
    );

    await runAction(page, 'Reset').tap();
    await expect(staffing.locator('option:checked')).toHaveText('1 worker');
  });
});
