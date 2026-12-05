import { createHash, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import {
  emptyStudioProject,
  type StudioEnvelope,
  type StudioProjectV1,
} from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';

test('rejects an invalid archived Studio original and preserves the encrypted current diagram', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const image = await whiteboard(page, 'Current artwork.png', '#0b6b57');
  const graph = blankGraph('Archive original verification', 'flowchart');
  const project = emptyStudioProject();
  const assetId = randomUUID();
  project.assets = [
    {
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      data: image.buffer.toString('base64'),
      byteLength: image.buffer.length,
      widthPx: 520,
      heightPx: 320,
      sha256: createHash('sha256').update(image.buffer).digest('hex'),
    },
  ];
  project.cast = [{ id: randomUUID(), name: image.name, content: { kind: 'asset', assetId } }];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'archive-original-verification.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const before = await exportStudio(page);
  const archived = await page.evaluate(
    async ({ path, diagramId }) => {
      const loaded = performance.getEntriesByType('resource').map(({ name }) => new URL(name));
      const moduleUrl = loaded.filter(({ pathname }) => pathname === path).at(-1)?.href ?? path;
      const { repository } = (await import(
        moduleUrl
      )) as typeof import('../../src/storage/repository');
      const current = await repository.getGraph(diagramId);
      const earlier = structuredClone(current);
      // Reproduce an archive written by an older editor that checked metadata shape only.
      (earlier.diagram.settings.studio as StudioProjectV1).assets[0].sha256 = '0'.repeat(64);
      const saved = await repository.saveGraph(earlier, current.diagram.version);
      const snapshot = await repository.history.create(diagramId, {
        name: 'Previously accepted Cast original',
        baseVersion: saved.diagram.version,
      });
      await repository.saveGraph(current, saved.diagram.version);
      return snapshot.id;
    },
    { path: '/src/storage/repository.ts', diagramId: before.graph.diagram.id },
  );

  const reopen = async () => {
    await page.reload();
    await page.getByLabel('Workspace password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(heading).toBeVisible();
  };
  const openHistory = async () => {
    await page.getByRole('button', { name: 'Understand', exact: true }).click();
    await page.getByRole('button', { name: 'Version history', exact: true }).click();
    return page.getByRole('dialog', { name: 'Diagram history', exact: true });
  };
  await reopen();
  const history = await openHistory();
  const snapshots = history.getByRole('combobox', { name: 'Snapshot', exact: true });
  await snapshots.selectOption(archived);
  await history.getByRole('button', { name: 'Review changes', exact: true }).click();
  await history
    .getByLabel('I reviewed the changes and want to restore this snapshot.', { exact: true })
    .check();
  await history.getByRole('button', { name: 'Restore reviewed snapshot', exact: true }).click();
  await expect(history.getByRole('status')).toHaveText(
    'A Studio image does not match its saved original.',
  );
  await expect(snapshots.getByRole('option')).toHaveCount(2);
  await history.getByRole('button', { name: 'Close dialog', exact: true }).click();

  await reopen();
  expect(authored(await exportStudio(page))).toEqual(authored(before));
  await openHistory();
  await expect(snapshots.getByRole('option')).toHaveCount(2);
});
