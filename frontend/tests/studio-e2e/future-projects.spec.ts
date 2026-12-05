import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { blankAnalytics } from '../../src/analytics/validation';
import { blankGraph, newNode, type Graph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { openWorkspace } from './fixtures';

const upgrade = 'Update Visual Nerve to edit this Studio project version.';

async function importProject(page: Page, graph: Graph) {
  const file: Graph | StudioEnvelope = graph.diagram.settings.studio
    ? { format: 'visual-nerve-studio', formatVersion: 1, graph }
    : graph;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
}

test('diagnoses opaque Studio projects in 3D and Analytics and preserves their saved JSON', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const ordinary = blankGraph('Older Chart without Studio data');
  await importProject(page, ordinary);
  const notice = page.getByRole('status').filter({ hasText: upgrade });
  await expect(notice).toHaveCount(0);

  const spatial = blankGraph('Chart with a newer Studio field');
  const node = newNode(spatial.diagram.id, { title: 'Referenced Chart node' });
  spatial.nodes.push(node);
  spatial.diagram.settings.spatialView = { version: 1, mode: '3d' };
  spatial.diagram.settings.studio = {
    ...emptyStudioProject(),
    futureReference: { nodeId: node.id, values: ['preserve', null, 8] },
  };
  const analytics = blankGraph('Analytics with a future Studio version');
  analytics.diagram.analytics = blankAnalytics();
  analytics.diagram.settings.studio = {
    schemaVersion: 2,
    future: { label: 'Preserve exactly', animation: { speed: 2, keyframes: [0, 4, 8] } },
  };

  for (const graph of [spatial, analytics]) {
    await importProject(page, graph);
    await expect(notice).toHaveCount(1);
    await expect(notice).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(notice).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
    ).toBeVisible();
    await expect(notice).toHaveCount(1);
    await expect(notice).toBeVisible();

    await page
      .getByRole('button', {
        name: graph.diagram.analytics ? 'Export analysis document' : 'Export',
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Export diagram', exact: true });
    await dialog.getByRole('combobox', { name: 'Export format', exact: true }).selectOption('json');
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    const download = await downloading;
    const saved = JSON.parse(await readFile((await download.path())!, 'utf8')) as StudioEnvelope;
    expect(saved.format).toBe('visual-nerve-studio');
    expect(saved.graph.diagram.id).toBe(graph.diagram.id);
    expect(JSON.stringify(saved.graph.diagram.settings.studio)).toBe(
      JSON.stringify(graph.diagram.settings.studio),
    );
    await expect(dialog).toBeHidden();
  }
});
