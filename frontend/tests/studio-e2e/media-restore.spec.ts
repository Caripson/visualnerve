import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Graph } from '../../src/model/types';
import { VaultCrypto } from '../../src/security/vault-crypto';
import { parseEncryptedVaultBackup } from '../../src/security/vault-schema';
import type { WorkspaceBackup } from '../../src/storage/database';
import type { StudioProjectV1 } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { authorScoreMedia, mediaScoreFixture, toneWav } from './media-clip-fixtures';

type RestoreFault = 'abort' | 'quota';
type RestoreProbe = {
  queuedDeletes: number;
  queuedPuts: number;
  deleteSucceeded: boolean;
  aborted: boolean;
};
type RestoreTestWindow = Window & { restoreProbe?: RestoreProbe };

async function injectRestoreFault(page: Page, fault: RestoreFault) {
  await page.evaluate(
    ({ database, fault }) => {
      const prototype = IDBObjectStore.prototype;
      const originalPut = prototype.put;
      const originalDelete = prototype.delete;
      const writes = new WeakMap<IDBTransaction, { deletes: number; puts: number }>();
      let injected = false;

      function recordWrites(store: IDBObjectStore) {
        const transaction = store.transaction;
        if (
          store.name !== 'records' ||
          transaction.mode !== 'readwrite' ||
          transaction.db.name !== database
        )
          return;
        const counts = writes.get(transaction) ?? { deletes: 0, puts: 0 };
        writes.set(transaction, counts);
        return counts;
      }

      function recordFailure(transaction: IDBTransaction, deleteSucceeded: boolean) {
        const counts = writes.get(transaction)!;
        injected = true;
        prototype.put = originalPut;
        prototype.delete = originalDelete;
        const probe = {
          queuedDeletes: counts.deletes,
          queuedPuts: counts.puts,
          deleteSucceeded,
          aborted: false,
        };
        (window as RestoreTestWindow).restoreProbe = probe;
        transaction.addEventListener('abort', () => (probe.aborted = true), { once: true });
      }

      prototype.delete = function (...args) {
        const request = originalDelete.apply(this, args);
        const counts = recordWrites(this);
        if (counts) {
          counts.deletes++;
          if (fault === 'abort')
            request.addEventListener(
              'success',
              () => {
                if (injected) return;
                recordFailure(this.transaction, true);
                this.transaction.abort();
              },
              { once: true },
            );
        }
        return request;
      };
      prototype.put = function (...args) {
        const counts = writes.get(this.transaction);
        if (fault === 'quota' && this.name === 'metadata' && counts?.deletes && counts.puts) {
          recordFailure(this.transaction, false);
          throw new DOMException('Injected restore quota failure.', 'QuotaExceededError');
        }
        const request = originalPut.apply(this, args);
        const record = recordWrites(this);
        if (record) record.puts++;
        return request;
      };
    },
    { database: 'visual-nerve-studio-dev-vault', fault },
  );
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
}

async function downloadBackup(page: Page) {
  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data', exact: true }).click();
  const bytes = await readFile((await (await download).path())!);
  await expect(page.getByText(/^Encrypted backup downloaded\./)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  return bytes;
}

async function replaceFromBackup(
  page: Page,
  backup: Buffer,
  password: string,
  fault?: RestoreFault,
) {
  await openSettings(page);
  await page.getByLabel('Restore backup file').setInputFiles({
    name: 'studio-media-backup.json',
    mimeType: 'application/json',
    buffer: backup,
  });
  const unlock = page.getByRole('dialog', { name: 'Unlock encrypted backup', exact: true });
  await unlock.getByLabel('Backup password', { exact: true }).fill(password);
  await unlock.getByRole('button', { name: 'Read backup', exact: true }).click();
  const restore = page.getByRole('dialog', { name: 'Import Visual Nerve backup', exact: true });
  await restore.getByLabel('Replace all local data', { exact: true }).check();
  await restore.getByLabel('Confirm replacement of all local data', { exact: true }).check();
  if (fault) await injectRestoreFault(page, fault);
  await restore.getByRole('button', { name: 'Restore backup', exact: true }).click();
  return restore;
}

async function unlockAgain(page: Page, password: string) {
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
}

function savedContent({ diagram, ...content }: Graph) {
  // Opening the canvas can save a fitted viewport and advance its diagram revision.
  const { version: _version, updatedAt: _updated, settings, ...definition } = diagram;
  const { viewport: _viewport, viewportDevice: _device, ...authoredSettings } = settings;
  return { ...content, diagram: { ...definition, settings: authoredSettings } };
}

test('restores encrypted Studio media and rejects undecodable originals before replacing saved work', async ({
  page,
}) => {
  const fixture = await mediaScoreFixture();
  const { password, wav, video, saved } = await authorScoreMedia(page, fixture);

  const bytes = await downloadBackup(page);

  await page.getByRole('button', { name: 'Add node', exact: true }).click();
  const current = await exportStudio(page);
  expect(current.graph.nodes).toHaveLength(saved.graph.nodes.length + 1);

  const cipher = new VaultCrypto();
  const encrypted = parseEncryptedVaultBackup(JSON.parse(bytes.toString('utf8')));
  const keys = await cipher.unlockWithPassword(encrypted.header, password);
  try {
    const plaintext = await cipher.decryptBackup(keys, encrypted);
    const original = JSON.parse(new TextDecoder().decode(plaintext)) as {
      format: string;
      backup: WorkspaceBackup;
    };
    plaintext.fill(0);
    expect(original.format).toBe('visual-nerve-studio-workspace');

    // Keep WAV framing and sizes while declaring an unsupported audio encoding.
    const badWav = Buffer.from(wav.buffer);
    badWav.writeUInt16LE(0xffff, 20);
    // A WebM EBML header declares the correct DocType with no playable Segment.
    const badWebM = Buffer.from('1a45dfa3874282847765626d', 'hex');
    for (const [mime, badBytes] of [
      [wav.mimeType, badWav],
      [video.mimeType, badWebM],
    ] as const) {
      await test.step(`reject an undecodable ${mime} asset in a valid encrypted backup`, async () => {
        const forged = structuredClone(original);
        const diagram = forged.backup.diagrams.find(({ id }) => id === saved.graph.diagram.id)!;
        const project = diagram.settings.studio as StudioProjectV1;
        const asset = project.mediaAssets!.find((candidate) => candidate.mime === mime)!;
        asset.data = badBytes.toString('base64');
        asset.byteLength = badBytes.byteLength;
        asset.sha256 = createHash('sha256').update(badBytes).digest('hex');
        const payload = new TextEncoder().encode(JSON.stringify(forged));
        let invalid: Buffer;
        try {
          const container = await cipher.encryptBackup(encrypted.header, keys, payload);
          invalid = Buffer.from(JSON.stringify(container));
        } finally {
          payload.fill(0);
        }

        const restore = await replaceFromBackup(page, invalid, password);
        await expect(
          restore.getByText('The browser could not decode the selected media.', { exact: true }),
        ).toBeVisible();
        await restore.getByRole('button', { name: 'Cancel', exact: true }).click();
        const preserved = await exportStudio(page);
        expect(preserved.graph.nodes).toEqual(current.graph.nodes);
        expect(authored(preserved)).toEqual(authored(current));
      });
    }
  } finally {
    cipher.destroyKeys(keys);
  }

  await unlockAgain(page, password);
  const reopened = await exportStudio(page);
  expect(reopened.graph.nodes).toEqual(current.graph.nodes);
  expect(authored(reopened)).toEqual(authored(current));

  const restore = await replaceFromBackup(page, bytes, password);
  await expect(restore).toBeHidden();
  const restored = await exportStudio(page);
  expect(restored.graph.nodes.map(({ id }) => id)).toEqual(saved.graph.nodes.map(({ id }) => id));
  expect(authored(restored)).toEqual(authored(saved));
  expect(authored(restored).mediaAssets).toMatchObject([
    { mime: wav.mimeType, data: wav.buffer.toString('base64') },
    { mime: video.mimeType, data: video.buffer.toString('base64') },
  ]);
});

test('preserves both saved diagrams after native IndexedDB abort and quota failures during restore', async ({
  page,
}) => {
  const fixture = await mediaScoreFixture(true);
  const password = await openWorkspace(page);
  const original = toneWav();
  const replacement = toneWav(220);
  const heading = (name: string) => page.getByRole('heading', { name, level: 1, exact: true });
  const diagramButton = (name: string) => page.getByRole('button', { name, exact: true });
  const otherTitle = 'Studio · Created after the backup';

  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-restore-faults.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(heading(fixture.title)).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(original);
  await cast.getByRole('button', { name: original.name, exact: true }).click();
  await cast.getByRole('button', { name: 'Place audio at Score frame', exact: true }).click();
  const saved = await exportStudio(page);
  expect(authored(saved).mediaAssets?.[0].data).toBe(original.buffer.toString('base64'));
  const bytes = await downloadBackup(page);

  await cast.getByRole('button', { name: 'Replace', exact: true }).click();
  await cast.getByLabel('Replacement Cast media', { exact: true }).setInputFiles(replacement);
  await expect
    .poll(async () => authored(await exportStudio(page)).mediaAssets?.[0].data)
    .toBe(replacement.buffer.toString('base64'));
  await page.getByRole('button', { name: 'Add node', exact: true }).click();
  const current = await exportStudio(page);
  expect(current.graph.nodes).toHaveLength(saved.graph.nodes.length + 1);
  expect(authored(current).audioClips).toEqual(authored(saved).audioClips);

  await page
    .getByRole('button', { name: /^New diagram\b/ })
    .first()
    .click();
  const newDiagram = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await newDiagram.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await newDiagram.getByRole('button', { name: /^Countdown\b/ }).click();
  await newDiagram.getByLabel('New diagram name', { exact: true }).fill(otherTitle);
  await newDiagram.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await expect(heading(otherTitle)).toBeVisible();
  const other = await exportStudio(page);

  for (const [fault, description] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected restore quota failure.'],
  ] as const) {
    await test.step(`rollback after ${fault}`, async () => {
      const restore = await replaceFromBackup(page, bytes, password, fault);
      await expect(restore.getByText(description, { exact: true })).toBeVisible();
      const probe = (await page.evaluate(() => (window as RestoreTestWindow).restoreProbe))!;
      expect(probe).toMatchObject({ aborted: true, deleteSucceeded: fault === 'abort' });
      expect(probe.queuedDeletes).toBeGreaterThan(0);
      expect(probe.queuedPuts).toBeGreaterThan(0);
      await restore.getByRole('button', { name: 'Cancel', exact: true }).click();
      await unlockAgain(page, password);

      await diagramButton(fixture.title).click();
      await expect(heading(fixture.title)).toBeVisible();
      const preserved = await exportStudio(page);
      expect(savedContent(preserved.graph)).toEqual(savedContent(current.graph));
      expect(authored(preserved).mediaAssets?.[0].data).toBe(replacement.buffer.toString('base64'));

      await diagramButton(otherTitle).click();
      await expect(heading(otherTitle)).toBeVisible();
      const preservedOther = await exportStudio(page);
      expect(savedContent(preservedOther.graph)).toEqual(savedContent(other.graph));
    });
  }

  const restore = await replaceFromBackup(page, bytes, password);
  await expect(restore).toBeHidden();
  await expect(diagramButton(otherTitle)).toHaveCount(0);
  const restored = await exportStudio(page);
  expect(restored.graph.diagram.id).toBe(saved.graph.diagram.id);
  expect(restored.graph.nodes.map(({ id }) => id)).toEqual(saved.graph.nodes.map(({ id }) => id));
  expect(authored(restored)).toEqual(authored(saved));
  expect(authored(restored).mediaAssets?.[0].data).toBe(original.buffer.toString('base64'));
});
