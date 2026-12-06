import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Graph } from '../../src/model/types';
import { VaultCrypto } from '../../src/security/vault-crypto';
import { parseEncryptedVaultBackup } from '../../src/security/vault-schema';
import type { WorkspaceBackup } from '../../src/storage/database';
import type { StudioProjectV1 } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';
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

async function dropFile(
  target: Locator,
  { name, mimeType, buffer }: { name: string; mimeType: string; buffer: Buffer },
) {
  const transfer = await target.page().evaluateHandle(
    ({ name, mimeType, bytes }) => {
      const data = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([data], name, { type: mimeType }));
      return transfer;
    },
    { name, mimeType, bytes: buffer.toString('base64') },
  );
  try {
    const { x, y, width, height } = (await target.boundingBox())!;
    const event = { dataTransfer: transfer, clientX: x + width / 2, clientY: y + height / 2 };
    await target.dispatchEvent('dragenter', event);
    await target.dispatchEvent('dragover', event);
    await target.dispatchEvent('drop', event);
  } finally {
    await transfer.dispose();
  }
}

test('imports widescreen MP4 Cast originals across browser dimension rounding', async ({
  page,
}) => {
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  // Synthetic 720×480 H.264 with 40:33 pixel aspect ratio, generated from FFmpeg's color source.
  const videoFile = fileURLToPath(
    new URL('../fixtures/studio/widescreen-original.mp4', import.meta.url),
  );
  const name = 'widescreen-original.mp4';
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(videoFile);
  await cast.getByRole('button', { name, exact: true }).click();
  await cast.getByRole('button', { name: 'Place at Score frame', exact: true }).click();

  const transfer = await exportStudio(page);
  const source = authored(transfer);
  const asset = source.mediaAssets?.[0];
  if (asset?.kind !== 'video') throw new Error('Expected the saved MP4 original.');
  expect([872, 873]).toContain(asset.widthPx);
  expect(asset.heightPx).toBe(480);
  const sprite = source.sprites.find((sprite) => sprite.name === name)!;
  const span = source.spans.find(({ spriteId }) => spriteId === sprite.id)!;
  expect(span.endFrame - span.firstFrame).toBe(30);

  // Chromium records 873 display pixels while WebKit and Firefox record 872.
  asset.widthPx = asset.widthPx === 872 ? 873 : 872;
  const title = 'Portable widescreen Cast';
  transfer.graph.diagram.name = title;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'portable-widescreen.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(transfer)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();

  const copied = authored(await exportStudio(page));
  const copiedAsset = copied.mediaAssets![0];
  expect(copied.mediaAssets).toEqual([{ ...asset, id: copiedAsset.id }]);
  expect(copiedAsset.id).not.toBe(asset.id);
  const copiedMember = copied.cast.find((member) => member.name === name)!;
  expect(copiedMember.content).toEqual({ kind: 'media', assetId: copiedAsset.id });
  const copiedSprite = copied.sprites.find((sprite) => sprite.name === name)!;
  expect(copiedSprite).toEqual({ ...sprite, id: copiedSprite.id, castId: copiedMember.id });
  const copiedSpan = copied.spans.find(({ spriteId }) => spriteId === copiedSprite.id)!;
  const channelIndex = source.channels.findIndex(({ id }) => id === span.channelId);
  expect(copiedSpan).toEqual({
    ...span,
    id: copiedSpan.id,
    channelId: copied.channels[channelIndex].id,
    spriteId: copiedSprite.id,
  });

  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(videoFile);
  await expect(cast.getByRole('button', { name, exact: true })).toHaveCount(2);
  const reused = authored(await exportStudio(page));
  expect(reused.mediaAssets).toEqual([copiedAsset]);
  expect(
    reused.cast.filter((member) => member.name === name).map(({ content }) => content),
  ).toEqual([copiedMember.content, copiedMember.content]);
  expect(reused.sprites).toEqual(copied.sprites);
  expect(reused.spans).toEqual(copied.spans);
});

test('routes project and encrypted backup drops through the workspace on Stage and Cast', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page
    .getByLabel('Import file', { exact: true })
    .setInputFiles(fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url)));
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const before = await exportStudio(page);
  const original = authored(before);
  const stage = page.locator('.studio-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });

  for (const [target, title, mimeType] of [
    [stage, 'Stage project copy', ''],
    [cast, 'Cast project copy', 'application/json'],
  ] as const) {
    const envelope = structuredClone(before);
    envelope.graph.diagram.name = title;
    await expect(target).toBeVisible();
    await dropFile(target, {
      name: `${title}.json`,
      mimeType,
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    const copied = await exportStudio(page);
    const project = authored(copied);
    expect(copied.graph.diagram.id).not.toBe(before.graph.diagram.id);
    expect(project.sprites.map(({ id }) => id)).not.toEqual(original.sprites.map(({ id }) => id));
    expect(project.sprites).toMatchObject(
      original.sprites.map(({ name, opacity, transform }) => ({
        name,
        opacity,
        transform,
        castId: project.cast[0].id,
        nodeId: copied.graph.nodes[0].id,
      })),
    );
    expect(project.channels).toMatchObject([{ sceneId: project.scenes[0].id }]);
    expect(project.spans).toMatchObject(
      original.spans.map(({ firstFrame, endFrame }, index) => ({
        firstFrame,
        endFrame,
        channelId: project.channels[0].id,
        spriteId: project.sprites[index].id,
      })),
    );
  }

  const artwork = await whiteboard(page, 'Dropped sketch.png', '#214c6d');
  await dropFile(stage, artwork);
  await expect(cast.getByRole('button', { name: artwork.name, exact: true })).toBeVisible();
  await expect(cast.getByRole('button', { name: 'Add media', exact: true })).toBeEnabled();
  const audio = toneWav();
  await dropFile(cast, { ...audio, mimeType: '' });
  await expect(cast.getByRole('button', { name: audio.name, exact: true })).toBeVisible();
  const changed = await exportStudio(page);
  const project = authored(changed);
  const image = project.cast.find(({ name }) => name === artwork.name)!;
  expect(
    project.spans.some(({ spriteId }) =>
      project.sprites.some((sprite) => sprite.id === spriteId && sprite.castId === image.id),
    ),
  ).toBe(true);
  expect(project.mediaAssets).toMatchObject([{ data: audio.buffer.toString('base64') }]);

  const backup = await downloadBackup(page);
  await page.getByRole('button', { name: 'Add node', exact: true }).click();
  const current = await exportStudio(page);
  await dropFile(cast, { name: 'Studio backup.json', mimeType: '', buffer: backup });
  const unlock = page.getByRole('dialog', { name: 'Unlock encrypted backup', exact: true });
  await unlock.getByLabel('Backup password', { exact: true }).fill(password);
  await unlock.getByRole('button', { name: 'Read backup', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Import Visual Nerve backup', exact: true });
  await expect(review).toBeVisible();
  await review.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(review).toBeHidden();
  expect(savedContent((await exportStudio(page)).graph)).toEqual(savedContent(current.graph));
});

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
