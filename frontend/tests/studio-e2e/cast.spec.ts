import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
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
  await cast.getByRole('button', { name: 'Place untimed on Stage' }).click();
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

type StudioWriteFault = 'abort' | 'quota';
type StudioWriteProbe = {
  queuedRecords: number;
  recordSucceeded: boolean;
  aborted: boolean;
  committed: boolean;
};
type StudioWriteTestWindow = Window & { studioWriteProbe?: StudioWriteProbe };

async function injectStudioWriteFault(page: Page, fault: StudioWriteFault) {
  await page.evaluate(
    ({ database, fault }) => {
      const prototype = IDBObjectStore.prototype;
      const put = prototype.put;
      const writes = new WeakMap<IDBTransaction, number>();
      let injected = false;

      function recordFailure(transaction: IDBTransaction, recordSucceeded: boolean) {
        injected = true;
        prototype.put = put;
        const probe: StudioWriteProbe = {
          queuedRecords: writes.get(transaction)!,
          recordSucceeded,
          aborted: false,
          committed: false,
        };
        (window as StudioWriteTestWindow).studioWriteProbe = probe;
        transaction.addEventListener('abort', () => (probe.aborted = true), { once: true });
        transaction.addEventListener('complete', () => (probe.committed = true), { once: true });
      }

      prototype.put = function (...args) {
        const transaction = this.transaction;
        if (injected || transaction.mode !== 'readwrite' || transaction.db.name !== database)
          return put.apply(this, args);

        if (fault === 'quota' && this.name === 'metadata' && writes.has(transaction)) {
          recordFailure(transaction, false);
          throw new DOMException('Injected Studio write quota failure.', 'QuotaExceededError');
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
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await test.step(`native ${fault} during colliding import`, async () => {
      await injectStudioWriteFault(page, fault);
      await file.setInputFiles(duplicate);
      await expect(page.getByText(`Import failed: ${diagnostic}`, { exact: true })).toBeVisible();
      const probe = await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe);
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

test('keeps the encrypted shared Cast original after a replacement write aborts or runs out of storage', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const path = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(path, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  const original = await whiteboard(page, 'Shared original.png', '#214c6d');
  const replacement = await whiteboard(page, 'Shared revision.png', '#95671c');
  const asset = {
    id: randomUUID(),
    formatVersion: 1 as const,
    mime: 'image/png' as const,
    encoding: 'base64' as const,
    data: original.buffer.toString('base64'),
    byteLength: original.buffer.length,
    sha256: createHash('sha256').update(original.buffer).digest('hex'),
    widthPx: 520,
    heightPx: 320,
  };
  project.assets = [asset];
  const member = project.cast[0];
  member.content = { kind: 'asset', assetId: asset.id };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'shared-cast-fault-fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', {
    name: envelope.graph.diagram.name,
    exact: true,
    level: 1,
  });
  await expect(heading).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const chooseOriginal = cast.getByRole('button', { name: member.name, exact: true });
  const replace = cast.getByRole('button', { name: 'Replace', exact: true });
  const picker = page.getByLabel('Replacement Cast image', { exact: true });
  const preview = cast.locator('.studio-cast-image');
  const originalSrc = `data:image/png;base64,${asset.data}`;
  await chooseOriginal.click();
  await expect(preview).toHaveAttribute('src', originalSrc);
  const before = authored(await exportStudio(page));
  expect(before.sprites.map(({ castId }) => castId)).toEqual([member.id, member.id]);

  const ciphertext = () =>
    page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('visual-nerve-studio-dev-vault');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        return await new Promise<unknown[]>((resolve, reject) => {
          const records = database
            .transaction('records', 'readonly')
            .objectStore('records')
            .getAll();
          records.onsuccess = () => resolve(records.result);
          records.onerror = () => reject(records.error);
        });
      } finally {
        database.close();
      }
    });

  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await test.step(`native ${fault} during Cast replacement`, async () => {
      await chooseOriginal.click();
      await replace.click();
      const savedRecords = await ciphertext();
      await injectStudioWriteFault(page, fault);
      await picker.setInputFiles(replacement);
      await expect(cast.getByRole('alert')).toHaveText(diagnostic);
      const probe = await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe);
      expect(probe).toMatchObject({
        aborted: true,
        committed: false,
        recordSucceeded: fault === 'abort',
      });
      expect(probe?.queuedRecords).toBeGreaterThan(0);
      expect(await ciphertext()).toEqual(savedRecords);

      await page.reload();
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).click();
      await expect(heading).toBeVisible();
      await expect(preview).toHaveAttribute('src', originalSrc);
      expect(authored(await exportStudio(page))).toEqual(before);
    });
  }

  await chooseOriginal.click();
  await replace.click();
  await picker.setInputFiles(replacement);
  const replacementData = replacement.buffer.toString('base64');
  await expect(preview).toHaveAttribute('src', `data:image/png;base64,${replacementData}`);
  const retried = authored(await exportStudio(page));
  expect(retried.assets).toHaveLength(1);
  expect(retried.assets[0]).toMatchObject({ data: replacementData });
  expect(retried.assets[0].id).not.toBe(asset.id);
  expect(retried.cast).toEqual([
    { ...member, content: { kind: 'asset', assetId: retried.assets[0].id } },
  ]);
  expect(retried.sprites).toEqual(before.sprites);
  expect(retried.spans).toEqual(before.spans);
  expect(retried.behaviorInstances).toEqual(before.behaviorInstances);
});
