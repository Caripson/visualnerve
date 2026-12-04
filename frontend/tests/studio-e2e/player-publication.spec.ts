import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';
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
const runCommand = promisify(execFile);
type Manifest = ReviewedStudioPlayerPackage['manifest'];
const contentTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};

async function openPublicationHost(root: string) {
  const keyPath = join(root, 'key.pem');
  const certPath = join(root, 'cert.pem');
  await runCommand('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
  ]);
  const [key, cert] = await Promise.all([readFile(keyPath), readFile(certPath)]);
  let release: { directory: string; files: Record<string, Uint8Array> } | undefined;
  const server = createServer({ key, cert }, async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const pathname = new URL(request.url ?? '/', 'https://127.0.0.1').pathname;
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
    url: new URL(publicationPath, `https://127.0.0.1:${port}`),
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
    },
  };
}

async function restrictTraffic(
  context: BrowserContext,
  origin: string,
  blocked: string[],
  allowEditorSocket = false,
) {
  await context.route(/^https?:\/\//i, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && ['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      await route.continue();
      return;
    }
    blocked.push(`${request.method()} ${url.href}`);
    await route.abort();
  });
  await context.routeWebSocket(/^wss?:\/\//i, async (socket) => {
    if (allowEditorSocket && new URL(socket.url().replace(/^ws/i, 'http')).origin === origin) {
      socket.connectToServer();
      return;
    }
    blocked.push(`WebSocket ${socket.url()}`);
    await socket.close();
  });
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
  expect(await page.evaluate(() => [location.origin, isSecureContext])).toEqual([url.origin, true]);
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

test.use({ serviceWorkers: 'block' });

test('manually publishes, replaces, and removes reviewed Player downloads on a separate HTTPS host', async ({
  baseURL,
  browser,
  context,
  page,
}, testInfo) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const blocked: string[] = [];
  await restrictTraffic(context, new URL(baseURL!).origin, blocked, true);
  await openStudio(page);
  const root = await mkdtemp(join(tmpdir(), 'visual-nerve-player-publication-'));
  let host: Awaited<ReturnType<typeof openPublicationHost>> | undefined;
  const viewers: BrowserContext[] = [];
  const freshViewer = async (origin: string) => {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: 'block',
    });
    viewers.push(context);
    await restrictTraffic(context, origin, blocked);
    const page = await context.newPage();
    return { context, page };
  };
  const initialScene = 'Checkout';
  const replacementScene = 'Checkout workshop, revised';
  try {
    host = await openPublicationHost(root);
    const manifestUrl = new URL('manifest.json', host.url).href;
    testInfo.annotations.push({ type: 'Publication test URL', description: host.url.href });
    expect(host.url.origin).not.toBe(new URL(page.url()).origin);
    const firstArchive = await reviewAndDownload(page, initialScene);
    const first = await freshViewer(host.url.origin);
    expect((await first.page.request.get(host.url.href)).status()).toBe(404);
    await host.publish(firstArchive.bytes);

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
    expect(await (await first.page.request.get(manifestUrl)).json()).toEqual(firstArchive.manifest);
    await host.publish(replacement.bytes);

    const updated = await freshViewer(host.url.origin);
    await expectHostedRevision(updated.page, host.url, replacement.manifest, replacementScene);
    await expect(firstScene).toHaveText(initialScene);

    await host.remove();
    const removed = await freshViewer(host.url.origin);
    expect((await removed.page.goto(host.url.href))?.status()).toBe(404);
    await expect(removed.page.getByText('Publication not found')).toBeVisible();
    for (const path of [
      'manifest.json',
      'content.json',
      ...firstArchive.manifest.runtime.files.map(({ path }) => path),
    ])
      expect((await removed.page.request.get(new URL(path, host.url).href)).status()).toBe(404);
    await host.close();
    host = undefined;

    const offlineRequests: string[] = [];
    first.context.on('request', (request) => {
      if (/^https?:/i.test(request.url())) offlineRequests.push(request.url());
    });
    // Block network access without disabling local Blob workers in WebKit.
    await first.context.route(/^https?:\/\//i, (route) => route.abort());
    await first.page.bringToFront();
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
    expect(blocked).toEqual([]);
  } finally {
    await Promise.allSettled(viewers.map((viewer) => viewer.close()));
    try {
      await host?.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});
