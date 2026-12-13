import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';
import type { StudioPlayerContent } from '../../src/studio/player/document';
import type { ReviewedStudioPlayerPackage } from '../../src/studio/player/review';
import type { StudioMarker } from '../../src/studio/score-runtime';
import {
  downloadEncryptedWorkspaceBackup,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import {
  auditAudienceTraffic,
  button,
  openExport,
  preview,
  review,
  reviewedDigest,
} from './player-preview-fixtures';

const publicationPath = '/workshops/queue/';
const title = 'Studio · Normalday and Rush';
const assumptions = 'This example models checkout items and omits travel time between queues.';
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

async function expectAudienceStart(player: Locator, scene: string, frame: number) {
  await expect(player.getByLabel('Live scene', { exact: true })).toHaveText(scene);
  await expect(player.getByText(`Live frame ${frame}`, { exact: true })).toBeVisible();
  await expect(player.getByRole('region', { name: 'Explore controls', exact: true })).toHaveCount(
    0,
  );
  await player.getByText('Model assumptions', { exact: true }).click();
  await expect(player.getByText(assumptions, { exact: true })).toBeVisible();
}

async function expectLoadedIdentity(player: Locator, manifest: Manifest) {
  await expect(
    player.getByText(`Saved revision ${manifest.revision.version}`, { exact: true }),
  ).toBeVisible();
  const details = player.getByText('Package details', { exact: true });
  await details.press('Enter');
  await expect(
    details.locator('..').getByText(manifest.content.sha256, { exact: true }),
  ).toBeVisible();
  expect(
    await player.evaluate(({ ownerDocument }) => {
      const { documentElement, defaultView } = ownerDocument;
      return documentElement.scrollWidth <= defaultView!.innerWidth;
    }),
  ).toBe(true);
  await details.press('Enter');
}

async function reviewAndDownload(page: Page, scene: string, marker?: StudioMarker) {
  const dialog = await openExport(page);
  if (marker) {
    await dialog
      .getByRole('combobox', { name: 'Score start', exact: true })
      .selectOption(`marker:${marker.id}`);
  }
  const included = await review(dialog);
  const frame = marker?.frame ?? 0;
  const start = `Score start · ${scene} · Frame ${frame}${marker ? ` · Marker ${marker.name}` : ''}`;
  await expect(included.getByText(`Scenes included · ${scene}`, { exact: true })).toBeVisible();
  await expect(included.getByText(start, { exact: true })).toBeVisible();
  await included.getByText('Model assumptions', { exact: true }).click();
  await expect(included.getByText(assumptions, { exact: true })).toBeVisible();
  await included.getByText('Inspect package data and manifest', { exact: true }).click();
  const inspection: { manifest: Manifest; archiveBytes: number } = JSON.parse(
    (await included.locator('details[open] > pre').textContent())!,
  );
  await expect(
    included.getByText(`Saved revision ${inspection.manifest.revision.version}`, { exact: true }),
  ).toBeVisible();

  const { tab, player } = await preview(page.context(), dialog, title);
  await expectAudienceStart(player, scene, frame);
  await expectLoadedIdentity(player, inspection.manifest);
  const transferred = await reviewedDigest(page);
  await tab.close();

  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const download = await downloading;
  const bytes = await readFile((await download.path())!);
  const files = unzipSync(bytes);
  const manifest: Manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
  const content: StudioPlayerContent = JSON.parse(new TextDecoder().decode(files['content.json']));
  expect(content.graph.simulation?.description).toBe(assumptions);
  expect(content.options.start).toEqual(
    marker
      ? { markerId: marker.id }
      : { sceneId: getStudioProject(content.graph)?.scenes[0].id, frame },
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

async function expectHostedRevision(
  page: Page,
  url: URL,
  manifest: Manifest,
  scene: string,
  frame: number,
) {
  expect((await page.goto(url.href))?.status()).toBe(200);
  expect(await page.evaluate(() => [location.origin, isSecureContext])).toEqual([url.origin, true]);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const player = page.getByRole('region', { name: 'Studio Player', exact: true });
  await expectAudienceStart(player, scene, frame);
  await expectLoadedIdentity(player, manifest);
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

function holdNextPreviewVerification(page: Page) {
  return page.evaluateHandle(() => {
    const NativeChannel = window.BroadcastChannel;
    let armed = true;
    let deliver: (() => void) | undefined;
    let installs = 0;
    window.BroadcastChannel = class extends NativeChannel {
      constructor(name: string) {
        super(name);
        if (!name.startsWith('visual-nerve-player-preview:')) return;
        this.addEventListener('message', (message) => {
          if (!armed || message.data !== 'verified-reviewed-player-package') return;
          armed = false;
          message.stopImmediatePropagation();
          deliver = () => this.onmessage?.call(this, message);
        });
      }

      postMessage(message: unknown) {
        if (
          this.name.startsWith('visual-nerve-player-preview:') &&
          message === 'install-reviewed-player-package'
        )
          installs++;
        super.postMessage(message);
      }
    };
    return {
      waiting: () => !!deliver,
      installs: () => installs,
      release: () => {
        const held = deliver;
        deliver = undefined;
        held?.();
      },
    };
  });
}

test('requires a new Player review after another tab replaces the same project from backup', async ({
  page,
  context,
  baseURL,
}) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const blocked: string[] = [];
  await restrictTraffic(context, new URL(baseURL!).origin, blocked, true);
  const envelope: StudioEnvelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  );
  envelope.graph.simulation!.description = assumptions;
  const [backupScene] = getStudioProject(envelope.graph)!.scenes;
  const oldName = 'Scene reviewed before backup replacement';
  const password = await openWorkspace(page);
  const workspaceUrl = page.url();
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-review-replacement.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const renameScene = async (tab: Page, name: string) => {
    const score = tab.getByRole('region', { name: 'Score panel', exact: true });
    await score.getByLabel('Scene settings', { exact: true }).click();
    await score.getByLabel('Scene name', { exact: true }).fill(name);
    await button(score, 'Save scene').click();
  };
  await renameScene(page, oldName);
  const sceneName = (tab: Page) =>
    tab.locator(`.studio-scene-picker option[value="${backupScene.id}"]`);
  await expect(sceneName(page)).toHaveText(oldName);
  const dialog = await openExport(page);
  const included = await review(dialog);
  await expect(included.getByText(`Scenes included · ${oldName}`, { exact: true })).toBeVisible();

  const sibling = await context.newPage();
  await sibling.goto(workspaceUrl);
  await unlockStudioWorkspace(sibling, password);
  await expect(sceneName(sibling)).toHaveText(oldName);
  const editedName = 'Later edit in the same workspace';
  await renameScene(sibling, editedName);
  await expect(sceneName(page)).toHaveText(editedName);
  const authorized = await preview(context, dialog, title);
  await expectAudienceStart(authorized.player, oldName, 0);

  const gate = await holdNextPreviewVerification(page);
  const opening = context.waitForEvent('page');
  await button(dialog, 'Open audience preview').click();
  const pending = await opening;
  try {
    await expect.poll(() => gate.evaluate((hold) => hold.waiting())).toBe(true);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(sceneName(sibling)).toHaveText(backupScene.name);
    await expect(sceneName(page)).toHaveText(backupScene.name);
    await expect(included.getByText(`Scenes included · ${oldName}`, { exact: true })).toBeVisible();

    await gate.evaluate((hold) => hold.release());
    const downloadButton = button(dialog, 'Download Player package');
    await expect(downloadButton).toBeEnabled();
    expect(await gate.evaluate((hold) => hold.installs())).toBe(0);
    await expect(pending.getByRole('alert')).toHaveText('Studio canceled this audience preview.');
    await expect(pending.getByRole('region', { name: 'Studio Player', exact: true })).toHaveCount(
      0,
    );
    const rejection = 'The workspace changed. Reopen Player export to review the current project.';
    await expect(dialog.getByRole('alert')).toHaveText(rejection);

    const downloads: string[] = [];
    page.on('download', (file) => downloads.push(file.suggestedFilename()));
    await downloadButton.click();
    await expect(downloadButton).toBeEnabled();
    await expect(dialog.getByRole('alert')).toHaveText(rejection);
    expect(downloads).toEqual([]);
    await button(dialog, 'Cancel').click();
    await expect(dialog).toBeHidden();

    const fresh = await reviewAndDownload(page, backupScene.name);
    expect(fresh.manifest.revision.diagramId).toBe(envelope.graph.diagram.id);
    expect(downloads).toHaveLength(1);
    await expect(authorized.player.getByLabel('Live scene', { exact: true })).toHaveText(oldName);
    await authorized.player.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(authorized.player.getByLabel('Playback status')).toHaveText('Playing');
    expect(writes).toEqual([]);
    expect(blocked).toEqual([]);
  } finally {
    await pending.close();
    await sibling.close();
    await authorized.tab.close();
  }
});

test('manually publishes, replaces, and removes reviewed Player downloads on a separate HTTPS host', async ({
  baseURL,
  browser,
  context,
  page,
}, testInfo) => {
  const { writes } = await auditAudienceTraffic(context, page);
  const blocked: string[] = [];
  await restrictTraffic(context, new URL(baseURL!).origin, blocked, true);
  const envelope: StudioEnvelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/queue-score.json', import.meta.url), 'utf8'),
  );
  envelope.graph.simulation!.description = assumptions;
  const marker = getStudioProject(envelope.graph)!.markers!.find(({ name }) => name === 'Rush')!;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-publication.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const root = await mkdtemp(join(tmpdir(), 'visual-nerve-player-publication-'));
  let host: Awaited<ReturnType<typeof openPublicationHost>> | undefined;
  const viewers: BrowserContext[] = [];
  const freshViewer = async (origin: string) => {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: 'block',
      viewport: { width: 360, height: 800 },
    });
    viewers.push(context);
    await restrictTraffic(context, origin, blocked);
    const page = await context.newPage();
    return { context, page };
  };
  const initialScene = 'Checkout';
  const firstFrameCount = getStudioProject(envelope.graph)!.scenes[0].frameCount;
  const replacementFrameCount = firstFrameCount + 5;
  try {
    host = await openPublicationHost(root);
    const manifestUrl = new URL('manifest.json', host.url).href;
    testInfo.annotations.push({ type: 'Publication test URL', description: host.url.href });
    expect(host.url.origin).not.toBe(new URL(page.url()).origin);
    const firstArchive = await reviewAndDownload(page, initialScene, marker);
    const sameRevisionVariant = await reviewAndDownload(page, initialScene);
    expect(sameRevisionVariant.manifest.revision).toEqual(firstArchive.manifest.revision);
    expect(sameRevisionVariant.manifest.content.sha256).not.toBe(
      firstArchive.manifest.content.sha256,
    );
    const first = await freshViewer(host.url.origin);
    expect((await first.page.request.get(host.url.href)).status()).toBe(404);
    await host.publish(firstArchive.bytes);

    await expectHostedRevision(
      first.page,
      host.url,
      firstArchive.manifest,
      initialScene,
      marker.frame,
    );
    const firstPlayer = first.page.getByRole('region', { name: 'Studio Player', exact: true });

    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    await score.getByLabel('Scene settings', { exact: true }).click();
    await score
      .getByLabel('Scene length in frames', { exact: true })
      .fill(String(replacementFrameCount));
    await button(score, 'Save scene').click();
    const replacement = await reviewAndDownload(page, initialScene, marker);
    expect(replacement.manifest.revision.diagramId).toBe(firstArchive.manifest.revision.diagramId);
    expect(replacement.manifest.revision.version).toBeGreaterThan(
      firstArchive.manifest.revision.version,
    );
    expect(replacement.manifest.content.sha256).not.toBe(firstArchive.manifest.content.sha256);
    const replacementFiles = unzipSync(replacement.bytes);
    const replacementContent = JSON.parse(
      new TextDecoder().decode(replacementFiles['content.json']),
    ) as StudioPlayerContent;
    expect(getStudioProject(replacementContent.graph)?.scenes[0].frameCount).toBe(
      replacementFrameCount,
    );
    expect(await (await first.page.request.get(manifestUrl)).json()).toEqual(firstArchive.manifest);
    await host.publish(replacement.bytes);

    const updated = await freshViewer(host.url.origin);
    await expectHostedRevision(
      updated.page,
      host.url,
      replacement.manifest,
      initialScene,
      marker.frame,
    );
    expect(await (await first.page.request.get(manifestUrl)).json()).toEqual(replacement.manifest);
    await expectLoadedIdentity(firstPlayer, firstArchive.manifest);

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
    await expect(firstPlayer.getByLabel('Playback status')).toHaveText('Ready');
    await expect(
      firstPlayer.getByText(`Live frame ${marker.frame}`, { exact: true }),
    ).toBeVisible();
    await expectLoadedIdentity(firstPlayer, firstArchive.manifest);
    await first.page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(first.page.getByLabel('Playback status')).toHaveText('Playing');
    await first.page.getByLabel('Open Player package', { exact: true }).setInputFiles({
      name: 'queue-alternate-start-player.zip',
      mimeType: 'application/zip',
      buffer: sameRevisionVariant.bytes,
    });
    await expect(firstPlayer.getByLabel('Playback status')).toHaveText('Ready');
    await expect(firstPlayer.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expectLoadedIdentity(firstPlayer, sameRevisionVariant.manifest);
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
