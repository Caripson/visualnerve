import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph, newNode, type Graph } from '../../src/model/types';
import { openWorkspace } from './fixtures';

async function importChart(page: Page, graph: Graph) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'connection-defaults.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(graph)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
}

async function savedConnections(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export diagram', exact: true });
  await dialog.getByRole('combobox', { name: 'Export format' }).selectOption('json');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const exported = JSON.parse(await readFile((await (await download).path())!, 'utf8')) as Graph;
  return exported.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId]);
}

test('connects vertically arranged chart nodes with keyboard defaults', async ({ page }) => {
  const graph = blankGraph('Vertical flowchart', 'flowchart');
  const intake = newNode(graph.diagram.id, { title: 'Intake', x: 60, y: 40 });
  const review = newNode(graph.diagram.id, { title: 'Review', x: 60, y: 260 });
  const approval = newNode(graph.diagram.id, { title: 'Approval', x: 360, y: 260 });
  graph.nodes = [intake, review, approval];
  await importChart(page, graph);

  const reviewCard = page.locator(`.react-flow__node[data-id="${review.id}"]`);
  const approvalCard = page.locator(`.react-flow__node[data-id="${approval.id}"]`);
  const openConnect = page.getByRole('button', { name: 'Connect nodes', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Connect nodes', exact: true });
  const source = dialog.getByRole('combobox', { name: 'Connection from', exact: true });
  const target = dialog.getByRole('combobox', { name: 'Connection to', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Connect', exact: true });

  await reviewCard.press('Enter');
  await expect(reviewCard).toHaveClass(/selected/);
  await openConnect.press('Enter');
  await expect(source).toHaveValue(review.id);
  await expect(target).toHaveValue(intake.id);
  await expect(dialog.getByRole('button', { name: 'Close dialog', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(openConnect).toBeFocused();

  await approvalCard.click({ modifiers: ['Shift'] });
  await expect(reviewCard).toHaveClass(/selected/);
  await expect(approvalCard).toHaveClass(/selected/);
  await openConnect.click();
  await expect(source).toHaveValue(review.id);
  await expect(target).toHaveValue(approval.id);
  await confirm.click();

  expect(await savedConnections(page)).toEqual([
    [review.id, intake.id],
    [review.id, approval.id],
  ]);
});

test('requires an explicit target for a lone chart node and allows a self-loop', async ({
  page,
}) => {
  const graph = blankGraph('One step', 'flowchart');
  const step = newNode(graph.diagram.id, { title: 'Repeat step' });
  graph.nodes = [step];
  await importChart(page, graph);

  const openConnect = page.getByRole('button', { name: 'Connect nodes', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Connect nodes', exact: true });
  const source = dialog.getByRole('combobox', { name: 'Connection from', exact: true });
  const target = dialog.getByRole('combobox', { name: 'Connection to', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Connect', exact: true });

  await openConnect.press('Enter');
  await expect(source).toHaveValue(step.id);
  await expect(target).toHaveValue('');
  await expect(target.locator('option:checked')).toHaveText('Choose target');
  await expect(confirm).toBeDisabled();
  await target.selectOption(step.id);
  await confirm.press('Enter');
  await expect(dialog).toBeHidden();

  expect(await savedConnections(page)).toEqual([[step.id, step.id]]);
});
