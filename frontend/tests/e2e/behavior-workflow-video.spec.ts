import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { browserLaunchOptions } from '../../playwright.config';
import { blankGraph, newNode } from '../../src/model/types';
import { acknowledge } from './fixtures';
import { decodedMovieColors, installVideoColorProbe } from './video-colors';

test.skip(
  process.env.VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW !== '1',
  'Requires the Behavior preview build',
);
test.use({
  launchOptions: {
    ...browserLaunchOptions,
    args: [
      ...browserLaunchOptions.args,
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  },
});

const checkpoint = 'Saved workflow checkpoint';
const workflowName = 'Export the walkthrough';
const source = `on run
  set diagram "grid" to false
  create node "generic" named "${checkpoint}" at 110 190 as checkpoint
  draw line from -90 210 to 205 210 color "#225599" width 4
  export video from "nodes"
end`;

async function openSavedWalkthrough(page: Page, name: string, secondsPerNode: number) {
  const graph = blankGraph(name);
  const intro = newNode(graph.diagram.id, { title: 'Start here', x: -180, y: 30 });
  const outro = newNode(graph.diagram.id, { title: 'Hand off', x: 360, y: 40 });
  graph.nodes = [intro, outro];
  graph.diagram.settings.presentation = {
    version: 1,
    nodeIds: [intro.id, outro.id],
    secondsPerNode,
    transitionMs: 200,
  };
  await page.goto('?behaviors=1');
  await acknowledge(page);
  await page.getByLabel('Import file').setInputFiles({
    name: 'workflow-walkthrough.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(graph)),
  });
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

async function approveWorkflow(page: Page) {
  await page.getByRole('button', { name: 'Behavior library', exact: true }).click();
  await page.getByRole('button', { name: 'New behavior', exact: true }).click();
  await page.getByRole('combobox', { name: 'Language version', exact: true }).selectOption('3');
  await page.getByRole('textbox', { name: 'Behavior name', exact: true }).fill(workflowName);
  await page.getByRole('textbox', { name: 'Behavior source', exact: true }).fill(source);
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  const behavior = page.getByRole('article', { name: workflowName, exact: true });
  await expect(behavior).toContainText('Language version 3');
  await behavior.getByText('Manual workflow', { exact: true }).click();
  return behavior;
}

const checkpointCard = (page: Page) =>
  page.locator('.react-flow__node').filter({ hasText: checkpoint });

test('a reviewed workflow saves its edit before writing a playable video', async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  const name = 'Workflow sample movie';
  await openSavedWalkthrough(page, name, 2);
  const behavior = await approveWorkflow(page);
  await installVideoColorProbe(page);
  const downloaded = page.waitForEvent('download', { timeout: 120000 });
  await behavior.getByRole('button', { name: 'Run workflow', exact: true }).click();
  await expect(behavior).toContainText('Numbered nodes · 2 steps');
  await expect(behavior).toContainText('Browser download');
  await expect(checkpointCard(page)).toHaveCount(0);
  await behavior.getByRole('button', { name: 'Apply and export video' }).click();
  const movie = await downloaded;
  expect(movie.suggestedFilename()).toMatch(/walkthrough\.(mp4|webm)$/);
  await movie.saveAs(testInfo.outputPath(movie.suggestedFilename()));
  const decoded = await decodedMovieColors(page, Array.from(await readFile(await movie.path())));
  expect(decoded).toMatchObject({ width: 1280, height: 720 });
  expect(decoded.duration).toBeGreaterThanOrEqual(4);
  expect(decoded.samples.length).toBeGreaterThan(1);
  expect(decoded.samples.every(({ colors }) => colors > 2)).toBe(true);

  const result = behavior.getByRole('region', { name: 'Workflow result', exact: true });
  await expect(result.getByRole('status')).toHaveText('Workflow complete');
  await expect(result).toContainText(/Saved diagram revision \d+/);
  await expect(result).toContainText('setDiagram · applied · grid: on → off');
  await expect(result).toContainText(`createNode · applied · Created ${checkpoint}`);
  await expect(result).toContainText('drawLine · applied');
  await expect(result).toContainText('exportVideo · ready · Video source: nodes');
  await expect(result).toContainText(`Video nodes · complete · ${movie.suggestedFilename()}`);
  await expect(checkpointCard(page)).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
  await expect(checkpointCard(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Toggle grid', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('drawing-layer').locator('[data-drawing-stroke-id]')).toHaveCount(
    1,
  );
});

test('cancelling an active workflow export keeps its saved edit and publishes no file', async ({
  page,
}) => {
  const name = 'Cancelled workflow movie';
  await openSavedWalkthrough(page, name, 120);
  const behavior = await approveWorkflow(page);
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  const run = behavior.getByRole('button', { name: 'Run workflow', exact: true });
  await run.click();
  await behavior.getByRole('button', { name: 'Cancel workflow' }).click();
  await expect(behavior).toContainText('Workflow cancelled.');
  await expect(checkpointCard(page)).toHaveCount(0);
  expect(downloads).toEqual([]);
  await run.click();
  await behavior.getByRole('button', { name: 'Apply and export video' }).click();
  const result = behavior.getByRole('region', { name: 'Workflow result', exact: true });
  await expect(result).toContainText('Video nodes · exporting');
  await expect(result).toContainText(/Saved diagram revision \d+/);
  await expect(run).toBeDisabled();
  await behavior.getByRole('button', { name: 'Cancel workflow', exact: true }).click();
  await expect(result.getByRole('status')).toContainText(/cancelled/i);
  await expect(result).toContainText('Video nodes · cancelled');
  await expect(run).toBeEnabled();
  expect(downloads).toEqual([]);
  await page.reload();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
  await expect(checkpointCard(page)).toHaveCount(1);
  expect(downloads).toEqual([]);
});
