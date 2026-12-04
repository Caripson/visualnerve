import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import type { ReviewedStudioPlayerPackage } from '../../src/studio/player/review';
import {
  auditAudienceTraffic,
  button,
  openExport,
  openStudio,
  preview,
  review,
  reviewedDigest,
} from './player-preview-fixtures';

const publicationPath = '/workshops/queue/';
const title = 'Studio · Normalday and Rush';
type Manifest = ReviewedStudioPlayerPackage['manifest'];
const contentTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};

async function openPublicationHost() {
  const root = await mkdtemp(join(tmpdir(), 'visual-nerve-player-publication-'));
  let release: { directory: string; files: Record<string, Uint8Array> } | undefined;
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const current = release;
    const path = pathname.slice(publicationPath.length) || 'index.html';
    if (!pathname.startsWith(publicationPath) || !current || !Object.hasOwn(current.files, path)) {
      response
        .writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
        .end('Publication not found');
      return;
    }
    try {
      const bytes = await readFile(join(current.directory, path));
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(bytes);
    } catch (error) {
      response.writeHead((error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: new URL(publicationPath, `http://127.0.0.1:${port}`),
    async publish(archive: Buffer) {
      const files = unzipSync(archive);
      const directory = await mkdtemp(join(root, 'edition-'));
      for (const [path, bytes] of Object.entries(files)) {
        const target = join(directory, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, bytes);
      }
      release = { directory, files };
    },
    async remove() {
      if (release) await rm(release.directory, { recursive: true });
      release = undefined;
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function reviewAndDownload(page: Page, scene: string) {
  const dialog = await openExport(page);
  const included = await review(dialog);
  await expect(included.getByText(`Scenes included · ${scene}`, { exact: true })).toBeVisible();
  await included.getByText('Inspect package data and manifest', { exact: true }).click();
  const inspection: { manifest: Manifest; archiveBytes: number } = JSON.parse(
    (await included.locator('details[open] > pre').textContent())!,
  );
  await expect(
    included.getByText(`Saved revision ${inspection.manifest.revision.version}`, { exact: true }),
  ).toBeVisible();

  const { tab, player } = await preview(page.context(), dialog, title);
  await expect(player.getByLabel('Live scene', { exact: true })).toHaveText(scene);
  const transferred = await reviewedDigest(page);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const download = await downloading;
  const bytes = await readFile((await download.path())!);
  const manifest: Manifest = JSON.parse(
    new TextDecoder().decode(unzipSync(bytes)['manifest.json']),
  );
  expect(manifest).toEqual(inspection.manifest);
  expect(bytes.byteLength).toBe(inspection.archiveBytes);
  expect({
    bytes: bytes.byteLength,
    hash: createHash('sha256').update(bytes).digest('hex'),
  }).toEqual(transferred);
  await expect(dialog).toBeHidden();
  return { bytes, manifest };
}

async function expectHostedRevision(page: Page, url: URL, manifest: Manifest, scene: string) {
  expect((await page.goto(url.href))?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page.getByLabel('Live scene', { exact: true })).toHaveText(scene);
  expect(await (await page.request.get(new URL('manifest.json', url).href)).json()).toEqual(
    manifest,
  );
  for (const { path, sha256 } of [manifest.content, ...manifest.runtime.files]) {
    const file = await page.request.get(new URL(path, url).href);
    expect(file.ok(), path).toBe(true);
    expect(
      createHash('sha256')
        .update(await file.body())
        .digest('hex'),
      path,
    ).toBe(sha256);
  }
}

test('manually publishes, replaces, and removes reviewed Player downloads while the first stays playable', async ({
  browser,
  context,
  page,
}, testInfo) => {
  const { writes } = await auditAudienceTraffic(context, page);
  await openStudio(page);
  const host = await openPublicationHost();
  const viewers: BrowserContext[] = [];
  const freshViewer = async () => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    viewers.push(context);
    const page = await context.newPage();
    return { context, page };
  };
  const manifestUrl = new URL('manifest.json', host.url).href;
  const initialScene = 'Checkout';
  const replacementScene = 'Checkout workshop, revised';
  testInfo.annotations.push({ type: 'Publication test URL', description: host.url.href });
  try {
    expect(host.url.origin).not.toBe(new URL(page.url()).origin);
    const firstArchive = await reviewAndDownload(page, initialScene);
    expect((await fetch(host.url)).status).toBe(404);
    await host.publish(firstArchive.bytes);

    const first = await freshViewer();
    await expectHostedRevision(first.page, host.url, firstArchive.manifest, initialScene);
    const firstScene = first.page.getByLabel('Live scene', { exact: true });

    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    await score.getByText('Scene settings', { exact: true }).click();
    await score.getByLabel('Scene name', { exact: true }).fill(replacementScene);
    await button(score, 'Save scene').click();
    await expect(
      score.getByRole('region', { name: 'Score', exact: true }).getByText(replacementScene, {
        exact: true,
      }),
    ).toBeVisible();
    const replacement = await reviewAndDownload(page, replacementScene);
    expect(replacement.manifest.revision.diagramId).toBe(firstArchive.manifest.revision.diagramId);
    expect(replacement.manifest.revision.version).toBeGreaterThan(
      firstArchive.manifest.revision.version,
    );
    expect(replacement.manifest.content.sha256).not.toBe(firstArchive.manifest.content.sha256);
    expect(await (await fetch(manifestUrl)).json()).toEqual(firstArchive.manifest);
    await host.publish(replacement.bytes);

    const updated = await freshViewer();
    await expectHostedRevision(updated.page, host.url, replacement.manifest, replacementScene);
    await expect(firstScene).toHaveText(initialScene);

    await host.remove();
    const removed = await freshViewer();
    expect((await removed.page.goto(host.url.href))?.status()).toBe(404);
    await expect(removed.page.getByText('Publication not found')).toBeVisible();
    for (const path of [
      'manifest.json',
      'content.json',
      ...firstArchive.manifest.runtime.files.map(({ path }) => path),
    ])
      expect((await removed.page.request.get(new URL(path, host.url).href)).status()).toBe(404);

    const offlineRequests: string[] = [];
    first.context.on('request', (request) => {
      if (/^https?:/i.test(request.url())) offlineRequests.push(request.url());
    });
    await first.context.setOffline(true);
    await first.page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(first.page.getByLabel('Playback status')).toHaveText('Playing');
    await first.page.getByLabel('Open Player package', { exact: true }).setInputFiles({
      name: 'queue-first-edition-player.zip',
      mimeType: 'application/zip',
      buffer: firstArchive.bytes,
    });
    await expect(firstScene).toHaveText(initialScene);
    await first.page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(first.page.getByLabel('Playback status')).toHaveText('Playing');
    expect(offlineRequests).toEqual([]);
    expect(writes).toEqual([]);
  } finally {
    await Promise.allSettled(viewers.map((viewer) => viewer.close()));
    await host.close();
  }
});
