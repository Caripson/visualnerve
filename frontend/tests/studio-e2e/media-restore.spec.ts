import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { VaultCrypto } from '../../src/security/vault-crypto';
import { parseEncryptedVaultBackup } from '../../src/security/vault-schema';
import type { WorkspaceBackup } from '../../src/storage/database';
import type { StudioProjectV1 } from '../../src/studio/document';
import { authored, exportStudio } from './fixtures';
import { authorScoreMedia, mediaScoreFixture } from './media-clip-fixtures';

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
}

async function replaceFromBackup(page: Page, backup: Buffer, password: string) {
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
  await restore.getByRole('button', { name: 'Restore backup', exact: true }).click();
  return restore;
}

test('restores encrypted Studio media and rejects undecodable originals before replacing saved work', async ({
  page,
}) => {
  const fixture = await mediaScoreFixture();
  const { password, wav, video, saved } = await authorScoreMedia(page, fixture);

  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data', exact: true }).click();
  const bytes = await readFile((await (await download).path())!);
  await expect(page.getByText(/^Encrypted backup downloaded\./)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();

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

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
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
