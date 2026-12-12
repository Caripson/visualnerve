import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

const queueProject = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const whiteboard = fileURLToPath(
  new URL('../../src/studio/template-fixtures/checkout-whiteboard.png', import.meta.url),
);

test('builds Checkout and Receipt from the whiteboard and runs the queue while Score is held', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queueProject);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  const original = await exportStudio(page);
  const originalNodes = original.graph.simulation!.nodes;
  const initialIds = new Set(originalNodes.map(({ id }) => id));
  const starter = originalNodes.find((node) => node.type === 'work')!;
  const arrivals = originalNodes.find((node) => node.type === 'source')!;
  const outcome = originalNodes.find((node) => node.type === 'outcome')!;
  const stage = page.locator('.studio-stage');
  const charts = page.locator('.studio-charts');

  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  if (!(await cast.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
  }
  await page.getByLabel('Import image to Cast', { exact: true }).setInputFiles(whiteboard);
  await expect(
    cast.getByRole('button', { name: 'checkout-whiteboard.png', exact: true }),
  ).toBeVisible();
  await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();
  await expect(
    stage.getByRole('img', { name: 'checkout-whiteboard.png', exact: true }),
  ).toBeVisible();
  await expect(cast.getByText('image/png · 1 use')).toBeVisible();
  const lock = page.getByRole('checkbox', { name: 'Lock geometry', exact: true });
  await lock.click();
  await expect(lock).toBeChecked();

  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await charts.locator(`.react-flow__node[data-id="${starter.id}"]`).click();
  const addNext = page.getByRole('button', { name: 'Add next', exact: true });
  const insertWork = page.getByRole('button', { name: 'Insert work step', exact: true });
  await addNext.click();
  await insertWork.click();
  const chosenNode = charts.locator('.react-flow__node.selected');
  await expect(chosenNode).not.toHaveAttribute('data-id', starter.id);
  const checkoutId = (await chosenNode.getAttribute('data-id'))!;
  await addNext.click();
  await insertWork.click();
  await expect(chosenNode).not.toHaveAttribute('data-id', checkoutId);
  const receiptId = (await chosenNode.getAttribute('data-id'))!;
  expect(initialIds.has(checkoutId)).toBe(false);
  expect(initialIds.has(receiptId)).toBe(false);

  await page
    .getByRole('button', { name: 'Assumptions: configure simulation', exact: true })
    .click();
  const settings = page.getByRole('dialog', { name: 'Process Simulator settings', exact: true });
  const nodeChoice = settings.getByRole('combobox', { name: 'Simulation node', exact: true });
  const name = settings.getByLabel('Simulation node name', { exact: true });
  const processing = settings.getByLabel('Processing time (minutes)', { exact: true });
  await nodeChoice.selectOption(checkoutId);
  await name.fill('Checkout');
  await processing.fill('0.003');
  await nodeChoice.selectOption(receiptId);
  await name.fill('Receipt');
  await processing.fill('0.002');
  await nodeChoice.selectOption(arrivals.id);
  await settings.getByLabel('Source start (minutes)', { exact: true }).fill('0.05');
  await nodeChoice.selectOption(outcome.id);
  await name.fill('Exit');
  await nodeChoice.selectOption(starter.id);
  await settings.getByRole('button', { name: 'Delete process node', exact: true }).click();
  await settings.getByRole('button', { name: 'connections', exact: true }).click();
  for (const leg of ['Checkout → Receipt', 'Receipt → Exit']) {
    await settings
      .getByRole('group', { name: leg, exact: true })
      .getByLabel(/^Travel time .+ \(seconds\)$/)
      .fill('0');
  }
  await settings.getByLabel('Connection from', { exact: true }).selectOption(arrivals.id);
  await settings.getByLabel('Connection to', { exact: true }).selectOption(checkoutId);
  await settings.getByRole('button', { name: 'Connect process nodes', exact: true }).click();
  await settings.getByRole('button', { name: 'Apply assumptions', exact: true }).click();
  await expect(settings).toBeHidden();

  const built = await exportStudio(page);
  const model = built.graph.simulation!;
  const arrangement = authored(built);
  expect(arrangement.assets).toHaveLength(1);
  const sketch = arrangement.cast.find(({ name }) => name === 'checkout-whiteboard.png');
  expect(arrangement.sprites.find(({ castId }) => castId === sketch?.id)).toMatchObject({
    locked: true,
  });
  expect(model.nodes.map(({ name }) => name).sort()).toEqual([
    'Arrivals',
    'Checkout',
    'Exit',
    'Receipt',
  ]);
  expect(model.nodes.find(({ id }) => id === checkoutId)).toMatchObject({
    type: 'work',
    work: { processingSeconds: 0.18 },
  });
  expect(model.nodes.find(({ id }) => id === receiptId)).toMatchObject({
    type: 'work',
    work: { processingSeconds: 0.12 },
  });
  expect(model.nodes.find(({ id }) => id === arrivals.id)).toMatchObject({
    type: 'source',
    source: { startSeconds: 3 },
  });
  expect(model.edges.map(({ travelSeconds }) => travelSeconds)).toEqual([0, 0, 0]);
  expect(
    new Set(model.edges.map(({ sourceNodeId, targetNodeId }) => `${sourceNodeId}/${targetNodeId}`)),
  ).toEqual(
    new Set([
      `${arrivals.id}/${checkoutId}`,
      `${checkoutId}/${receiptId}`,
      `${receiptId}/${outcome.id}`,
    ]),
  );
  await page.getByRole('button', { name: 'Collapse simulation panel', exact: true }).click();
  await charts.getByRole('button', { name: /^fit view$/i }).click();

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const queue = page.getByLabel('Studio queue length', { exact: true });
  const queueLength = async () => Number(await queue.textContent());
  const frame = controls.getByText(/^Live frame /);
  const simulationClock = controls.getByText(/^Simulation /);
  const activeStageLabel = (label: string, span: number) =>
    stage
      .locator(`[data-span-id="${arrangement.spans[span].id}"]`)
      .getByText(label, { exact: true });
  const normal = activeStageLabel('Normalday', 0);
  const rush = activeStageLabel('Rush', 1);
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(normal).toBeVisible();
  await expect(queue).toHaveText('0');
  await controls.getByRole('button', { name: 'Hold Score', exact: true }).click();
  await expect(controls.getByText('Playing · Score held', { exact: true })).toBeVisible();
  await expect(frame).toHaveText('Live frame 0');

  await expect(rush).toBeVisible();
  await expect(frame).toHaveText('Live frame 30');
  expect(await queueLength()).toBeGreaterThan(20);
  const clockAtRush = (await simulationClock.textContent())!;
  await expect.poll(queueLength).toBeLessThan(18);
  await expect(frame).toHaveText('Live frame 30');
  await expect(simulationClock).not.toHaveText(clockAtRush);
  await expect(controls.getByText('Playing · Score held', { exact: true })).toBeVisible();
  await expect(normal).toBeVisible();
  await expect(frame).toHaveText('Live frame 0');
  expect(await queueLength()).toBeLessThan(10);

  await expect(controls.getByText(/^Completed(?: · Score held)?$/)).toBeVisible();
  await expect(simulationClock).toHaveText('Simulation 8.000 s');
  await expect(queue).toHaveText('0');
  for (const id of [checkoutId, receiptId]) {
    await charts.locator(`.react-flow__node[data-id="${id}"]`).press('Space');
    const work = charts.locator(`[data-simulation-logical-node="${id}"]`).first();
    await expect(work.locator('.simulation-node-queue')).toHaveText('Queue 0 · done 24');
  }
  await charts.locator(`.react-flow__node[data-id="${outcome.id}"]`).press('Space');
  await expect(
    charts.getByRole('region', { name: 'Simulation details for Exit', exact: true }),
  ).toContainText('2400.00 SEK revenue');
});
