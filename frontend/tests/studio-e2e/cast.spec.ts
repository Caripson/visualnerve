import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';

test('imports, places, replaces, locks and reopens a shared Cast original', async ({ page }) => {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Studio whiteboard');
  await page.getByRole('button', { name: 'Blank', exact: false }).click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
  const first = await whiteboard(page, 'Queue sketch.png', '#214c6d');
  await page.getByLabel('Import image to Cast').setInputFiles(first);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'Queue sketch.png', exact: true });
  await expect(member).toBeVisible();
  await expect(cast.getByText('image/png · 0 uses')).toBeVisible();

  const stage = page.locator('.studio-stage');
  await cast.getByRole('button', { name: 'Place on Stage' }).click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(1);
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await member.dispatchEvent('dragstart', { dataTransfer: transfer });
  const stageBounds = (await stage.boundingBox())!;
  await stage.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: stageBounds.x + 65,
    clientY: stageBounds.y + 48,
  });
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Lock geometry', exact: true }).check();
  await expect(stage.locator('[data-locked="true"]')).toHaveCount(1);
  const original = authored(await exportStudio(page));
  expect(original.assets).toHaveLength(1);
  expect(original.sprites.map(({ castId }) => castId)).toEqual([
    original.cast[0].id,
    original.cast[0].id,
  ]);
  expect(original.sprites[0].transform).not.toEqual(original.sprites[1].transform);
  expect(original.spans).toMatchObject([{ spriteId: original.sprites[1].id, firstFrame: 0 }]);

  const replacement = await whiteboard(page, 'Revision.png', '#95671c');
  await cast.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByLabel('Replacement Cast image').setInputFiles(replacement);
  await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
    'src',
    `data:image/png;base64,${replacement.buffer.toString('base64')}`,
  );
  const replaced = authored(await exportStudio(page));
  expect(replaced.sprites).toEqual(original.sprites);
  expect(replaced.cast[0].id).toBe(original.cast[0].id);
  expect(replaced.assets).toHaveLength(1);
  expect(replaced.assets[0].id).not.toBe(original.assets[0].id);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
    'src',
    `data:image/png;base64,${first.buffer.toString('base64')}`,
  );

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Score', exact: true }).click();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');

  const fileDrop = await page.evaluateHandle((bytes) => {
    const data = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([data], 'Stage sketch.png', { type: 'image/png' }));
    return transfer;
  }, first.buffer.toString('base64'));
  await stage.dispatchEvent('drop', {
    dataTransfer: fileDrop,
    clientX: stageBounds.x + 120,
    clientY: stageBounds.y + 95,
  });
  await expect(cast.getByRole('button', { name: 'Stage sketch.png', exact: true })).toBeVisible();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(3);
  const direct = authored(await exportStudio(page));
  expect(direct.assets).toEqual(original.assets);
  expect(direct.cast).toHaveLength(2);
  expect(direct.cast.map(({ content }) => content)).toEqual([
    original.cast[0].content,
    original.cast[0].content,
  ]);
  const dropped = direct.sprites.find(({ castId }) => castId === direct.cast[1].id)!;
  expect(direct.spans).toMatchObject([
    ...original.spans,
    { spriteId: dropped.id, channelId: direct.channels[1].id, firstFrame: 10, endFrame: 120 },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);

  await page.getByLabel('Import image to Cast').setInputFiles({
    name: 'Invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expect(cast.getByRole('alert')).toContainText(/image|PNG/);
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);

  const addNode = page.getByRole('button', { name: 'Add node', exact: true });
  await addNode.click();
  await addNode.click();
  await expect(page.locator('.studio-charts .react-flow__node')).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();
  const final = await exportStudio(page);
  expect(authored(final)).toEqual(original);
  expect(final.graph.nodes).toHaveLength(2);

  const invalid = structuredClone(final);
  invalid.graph.diagram.name = 'Corrupt Studio transfer';
  authored(invalid).assets[0].widthPx = 1;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'corrupt-studio.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(invalid)),
  });
  await expect(
    page.getByText('Import failed: A Studio image does not match its saved original.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Studio whiteboard', level: 1 })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(original);
});

type ImportFault = 'abort' | 'quota';
type ImportProbe = {
  queuedRecords: number;
  recordSucceeded: boolean;
  aborted: boolean;
  committed: boolean;
};
type ImportTestWindow = Window & { castImportProbe?: ImportProbe };

async function injectImportFault(page: Page, fault: ImportFault) {
  await page.evaluate(
    ({ database, fault }) => {
      const prototype = IDBObjectStore.prototype;
      const put = prototype.put;
      const writes = new WeakMap<IDBTransaction, number>();
      let injected = false;

      function recordFailure(transaction: IDBTransaction, recordSucceeded: boolean) {
        injected = true;
        prototype.put = put;
        const probe: ImportProbe = {
          queuedRecords: writes.get(transaction)!,
          recordSucceeded,
          aborted: false,
          committed: false,
        };
        (window as ImportTestWindow).castImportProbe = probe;
        transaction.addEventListener('abort', () => (probe.aborted = true), { once: true });
        transaction.addEventListener('complete', () => (probe.committed = true), { once: true });
      }

      prototype.put = function (...args) {
        const transaction = this.transaction;
        if (injected || transaction.mode !== 'readwrite' || transaction.db.name !== database)
          return put.apply(this, args);

        if (fault === 'quota' && this.name === 'metadata' && writes.has(transaction)) {
          recordFailure(transaction, false);
          throw new DOMException(
            'Injected Studio project import quota failure.',
            'QuotaExceededError',
          );
        }

        const request = put.apply(this, args);
        if (this.name === 'records') {
          writes.set(transaction, (writes.get(transaction) ?? 0) + 1);
          if (fault === 'abort')
            request.addEventListener(
              'success',
              () => {
                if (injected) return;
                recordFailure(transaction, true);
                transaction.abort();
              },
              { once: true },
            );
        }
        return request;
      };
    },
    { database: 'visual-nerve-studio-dev-vault', fault },
  );
}

test('preserves the saved project when a valid Studio file import aborts or runs out of storage', async ({
  page,
}) => {
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  const originalName = 'Studio · Shared Cast and two sprites';
  const copyName = 'Import Studio graph during transaction fault';
  const password = await openWorkspace(page);
  const file = page.getByLabel('Import file', { exact: true });
  const originalHeading = page.getByRole('heading', { name: originalName, exact: true, level: 1 });
  const copyInSidebar = page.getByRole('button', { name: copyName, exact: true });
  await file.setInputFiles(projectFile);
  await expect(originalHeading).toBeVisible();
  const artwork = await whiteboard(page, 'Quota retry artwork.png', '#99511a');
  await page.getByLabel('Import image to Cast', { exact: true }).setInputFiles(artwork);
  await expect(page.getByRole('button', { name: artwork.name, exact: true })).toBeVisible();
  const saved = await exportStudio(page);
  const original = authored(saved);
  const candidate = structuredClone(saved);
  candidate.graph.diagram.name = copyName;
  const duplicate = {
    name: 'faulted-studio-import.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(candidate)),
  };

  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio project import quota failure.'],
  ] as const) {
    await test.step(`native ${fault} during colliding import`, async () => {
      await injectImportFault(page, fault);
      await file.setInputFiles(duplicate);
      await expect(page.getByText(`Import failed: ${diagnostic}`, { exact: true })).toBeVisible();
      const probe = await page.evaluate(() => (window as ImportTestWindow).castImportProbe);
      expect(probe).toMatchObject({
        aborted: true,
        committed: false,
        recordSucceeded: fault === 'abort',
      });
      expect(probe?.queuedRecords).toBeGreaterThan(1);
      await expect(originalHeading).toBeVisible();
      await expect(copyInSidebar).toHaveCount(0);

      await page.reload();
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).click();
      await expect(originalHeading).toBeVisible();
      const reopened = await exportStudio(page);
      expect(authored(reopened)).toEqual(original);
      expect(reopened.graph.nodes).toEqual(saved.graph.nodes);
      expect(reopened.graph.edges).toEqual(saved.graph.edges);
      expect(reopened.graph.diagram.settings.behaviors).toEqual(
        saved.graph.diagram.settings.behaviors,
      );
      await expect(copyInSidebar).toHaveCount(0);
    });
  }

  await file.setInputFiles(duplicate);
  await expect(page.getByRole('heading', { name: copyName, exact: true, level: 1 })).toBeVisible();
  const imported = await exportStudio(page);
  const copied = authored(imported);
  expect(imported.graph.diagram.id).not.toBe(saved.graph.diagram.id);
  expect(imported.graph.nodes.map(({ id }) => id)).not.toEqual(
    saved.graph.nodes.map(({ id }) => id),
  );
  expect(copied.assets).toEqual([{ ...original.assets[0], id: copied.assets[0].id }]);
  expect(copied.assets[0].id).not.toBe(original.assets[0].id);
  expect(copied.cast).toMatchObject([
    { name: original.cast[0].name, content: { kind: 'chartNode' } },
    { name: artwork.name, content: { kind: 'asset', assetId: copied.assets[0].id } },
  ]);
  expect(copied.cast.map(({ id }) => id)).not.toEqual(original.cast.map(({ id }) => id));
  expect(copied.sprites).toMatchObject(
    original.sprites.map(({ name, transform, opacity }) => ({
      name,
      transform,
      opacity,
      castId: copied.cast[0].id,
      nodeId: imported.graph.nodes[0].id,
    })),
  );
  expect(copied.channels).toMatchObject([{ sceneId: copied.scenes[0].id }]);
  expect(copied.spans).toMatchObject(
    original.spans.map(({ firstFrame, endFrame }, index) => ({
      firstFrame,
      endFrame,
      channelId: copied.channels[0].id,
      spriteId: copied.sprites[index].id,
    })),
  );
  expect(copied.behaviorInstances).toMatchObject([
    { spriteId: copied.sprites[0].id, parameters: { recipient: imported.graph.nodes[1].id } },
    { spriteId: copied.sprites[1].id, parameters: { recipient: imported.graph.nodes[0].id } },
  ]);
});
