import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';

const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const countdown = fileURLToPath(
  new URL('../../src/studio/template-fixtures/countdown.json', import.meta.url),
);
const panelName = 'Explain';

type Step = {
  title: string;
  instruction: string;
  marker: string;
  node?: string;
  scenario?: string;
};

async function addStep(panel: Locator, step: Step) {
  await panel.getByRole('button', { name: 'Add step', exact: true }).click();
  const form = panel.getByRole('form', { name: 'Explain step settings', exact: true });
  await form.getByLabel('Step title').fill(step.title);
  await form.getByLabel('Instructions').fill(step.instruction);
  await form
    .getByRole('combobox', { name: 'Score marker', exact: true })
    .selectOption({ label: step.marker });
  if (step.scenario) {
    await form
      .getByRole('combobox', { name: 'Score transition', exact: true })
      .selectOption('reset');
    await form
      .getByRole('combobox', { name: 'Simulation scenario', exact: true })
      .selectOption({ label: step.scenario });
  }
  await form.getByRole('checkbox', { name: 'Pause for experiment', exact: true }).check();
  if (step.node) {
    const node = form.getByRole('checkbox', { name: step.node, exact: true });
    if (!(await node.isVisible())) await form.getByText(/^Chart objects ·/).click();
    await node.check();
  }
  await form.getByRole('button', { name: 'Save step', exact: true }).click();
  await expect(
    panel.getByRole('button', { name: 'Preview saved step', exact: true }),
  ).toBeVisible();
}

async function openExplain(page: Page) {
  await page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name: 'Explain', exact: true })
    .click();
  const panel = page
    .getByRole('region', { name: 'Inspector panel', exact: true })
    .getByRole('region', { name: panelName, exact: true });
  await expect(panel.getByRole('button', { name: 'Add step', exact: true })).toBeVisible();
  return panel;
}

async function scoreSeconds(score: Locator) {
  const tick = await score.getByText(/^Simulation [\d.]+ s$/).textContent();
  return Number(tick?.match(/[\d.]+/)?.[0]);
}

test('authors three steps for the same queue and distinguishes continue, reset and restart', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const fixture = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const model = fixture.graph.simulation!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const source = model.nodes.find((node) => node.type === 'source');
  if (!source) throw new Error('Queue fixture needs an arrivals source.');
  source.source.startSeconds = 1;
  model.scenarios.push({
    id: 'slower-checkout',
    name: 'Slower checkout',
    overrides: { nodes: { [work.id]: { work: { processingSeconds: 0.6 } } } },
  });
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'queue-with-scenario.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const title = page.getByRole('heading', { name: fixture.graph.diagram.name, level: 1 });
  await expect(title).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const sketch = await whiteboard(page, 'Checkout sketch.png', '#214c6d');
  await cast.getByLabel('Import image to Cast').setInputFiles(sketch);
  await expect(
    cast.getByRole('button', { name: 'Checkout sketch.png', exact: true }),
  ).toBeVisible();
  await cast.getByRole('button', { name: 'Place on Stage', exact: true }).click();

  const explain = await openExplain(page);
  await addStep(explain, {
    title: 'Follow arrivals',
    instruction: 'Start at the left of the sketch.',
    marker: 'Normalday',
    node: 'Arrivals',
  });
  await addStep(explain, {
    title: 'Inspect the queue',
    instruction: 'Observe the same work station.',
    marker: 'Rush',
    node: 'Work',
  });
  await addStep(explain, {
    title: 'Compare slower checkout',
    instruction: 'Restart with a slower station.',
    marker: 'Normalday',
    node: 'Work',
    scenario: 'Slower checkout',
  });
  const choose = explain.getByRole('combobox', { name: 'Explain step', exact: true });
  await explain.getByRole('button', { name: 'Move step earlier', exact: true }).click();
  await expect(choose.getByRole('option').nth(1)).toHaveText('Compare slower checkout');
  await explain.getByRole('button', { name: 'Move step later', exact: true }).click();
  await expect(choose.getByRole('option').nth(2)).toHaveText('Compare slower checkout');
  await addStep(explain, {
    title: 'Temporary draft',
    instruction: 'Remove this step.',
    marker: 'Normalday',
  });
  await explain.getByRole('button', { name: 'Remove step', exact: true }).click();
  await explain.getByRole('button', { name: 'Confirm step removal', exact: true }).click();
  await expect(choose.getByRole('option')).toHaveCount(3);

  const charts = page.locator('.studio-dock-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await charts.locator(`.react-flow__node[data-id="${work.id}"]`).click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await inspector.getByRole('button', { name: 'Diagram', exact: true }).click();
  await inspector.getByRole('textbox', { name: 'Node title', exact: true }).fill('Cashier station');
  const saved = authored(await exportStudio(page));
  expect(saved.explainSteps?.map(({ title: name }) => name)).toEqual([
    'Follow arrivals',
    'Inspect the queue',
    'Compare slower checkout',
  ]);
  expect(saved.explainSteps?.[1].nodeIds).toEqual([work.id]);
  expect(saved.explainSteps?.[2].score).toMatchObject({
    mode: 'reset',
    scenarioId: 'slower-checkout',
  });

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(title).toBeVisible();
  await openExplain(page);
  await choose.selectOption({ label: 'Follow arrivals' });
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const current = player.locator('.presentation-current');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await expect(current).toHaveText('Follow arrivals');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBe(0);

  await player.getByRole('button', { name: /Play/ }).first().click();
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThan(0.1);
  await player.getByRole('button', { name: /Pause/ }).first().click();
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  const elapsed = await scoreSeconds(score);
  await player.getByRole('button', { name: /Next/ }).press('Enter');
  await expect(current).toHaveText('Inspect the queue');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(player.getByText('Cashier station', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThanOrEqual(elapsed);
  await player.getByRole('button', { name: /Previous/ }).click();
  await expect(current).toHaveText('Follow arrivals');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThanOrEqual(elapsed);

  await player
    .getByRole('combobox', { name: 'Jump to Explain step', exact: true })
    .selectOption({ label: 'Compare slower checkout' });
  await expect(current).toHaveText('Compare slower checkout');
  const liveValues = player.locator('[aria-label="Live Studio values"]');
  await expect(liveValues.getByText('Slower checkout', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBe(0);
  await player.getByRole('button', { name: /Begin again|Restart/ }).click();
  await expect(current).toHaveText('Follow arrivals');
  await expect(liveValues.getByText('Base scenario', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBe(0);
});

test('opening Explain clears preview modes and restores the workspace from Stage fullscreen', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const explain = await openExplain(page);
  await addStep(explain, {
    title: 'Follow arrivals',
    instruction: 'Watch the selected Chart node.',
    marker: 'Normalday',
    node: 'Arrivals',
  });

  const chartPreview = page.getByRole('button', { name: 'Preview interactions', exact: true });
  const stagePreview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await chartPreview.click();
  await stagePreview.click();
  await expect(chartPreview).toHaveAttribute('aria-pressed', 'true');
  await expect(stagePreview).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Diagram player', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const explainSource = player.getByRole('button', { name: 'Explain', exact: true });
  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await expect(studio).toHaveAttribute('data-studio-fullscreen', 'stage');
  // The bridge can open Explain while Stage fullscreen covers the player controls.
  await explainSource.evaluate((button: HTMLButtonElement) => button.click());

  await expect(studio).not.toHaveAttribute('data-studio-fullscreen');
  await expect(player).toBeVisible();
  await expect(player.locator('.presentation-current')).toHaveText('Follow arrivals');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(chartPreview).toHaveAttribute('aria-pressed', 'false');
  await expect(stagePreview).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.studio-dock-charts')).toBeVisible();
});

test.describe('Explain on touch', () => {
  test.use({ hasTouch: true });

  test('presents a Stage-only countdown in a compact workspace without Chart objects', async ({
    page,
  }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(countdown);
    await expect(page.getByRole('heading', { name: 'Studio · Countdown', level: 1 })).toBeVisible();
    const explain = await openExplain(page);
    await addStep(explain, {
      title: 'The countdown begins',
      instruction: 'Watch the card on Stage.',
      marker: 'Start',
    });
    await page.setViewportSize({ width: 414, height: 900 });
    await openExplain(page);
    await explain.getByRole('button', { name: 'Preview saved step', exact: true }).tap();
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    await expect(player.locator('.presentation-current')).toHaveText('The countdown begins');
    await expect(page.locator('.studio-stage [data-sprite-id]').first()).toBeVisible();
    await expect(player.getByText('Watch the card on Stage.', { exact: true })).toBeVisible();
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
    await player.getByRole('button', { name: /Play/ }).first().tap();
    await expect(player).toHaveAttribute('data-status', 'playing');
    await player.getByRole('button', { name: /Pause/ }).first().tap();
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
    await player.getByRole('button', { name: 'Restart Explain', exact: true }).tap();
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  });
});
