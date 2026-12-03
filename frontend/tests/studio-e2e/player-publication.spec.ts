import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { expect, test, type BrowserContext } from '@playwright/test';
import { unzipSync } from 'fflate';
import { getStudioProject } from '../../src/studio/document';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import { projectStudioPlayer } from '../../src/studio/player/document';
import { buildStudioPlayerPackage } from '../../src/studio/player/package';

const publicationPath = '/workshops/queue/';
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

test('manually replaces and removes a hosted revision while an earlier copy remains playable', async ({
  baseURL,
  browser,
}, testInfo) => {
  const graph = createStudioExploreExample('queue');
  const [control] = getStudioProject(graph)!.exploreControls!;
  const runtime = new URL('/player-runtime/', baseURL);
  const packageRevision = async () => {
    const { content } = projectStudioPlayer(
      graph,
      { sceneIds: [], explainStepIds: [], controlIds: [control.id] },
      { seed: 42, durationSeconds: 30 },
    );
    const { archive, manifest } = await buildStudioPlayerPackage(content, runtime);
    return { bytes: Buffer.from(await archive.arrayBuffer()), manifest };
  };
  const host = await openPublicationHost();
  const viewers: BrowserContext[] = [];
  const freshViewer = async () => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    viewers.push(context);
    const page = await context.newPage();
    return { context, page };
  };
  const manifestUrl = new URL('manifest.json', host.url).href;
  const initialVersion = graph.diagram.version;
  testInfo.annotations.push({ type: 'Publication test URL', description: host.url.href });
  expect(host.url.origin).not.toBe(runtime.origin);
  try {
    graph.diagram.name = 'Queue workshop, first edition';
    const firstArchive = await packageRevision();
    expect((await fetch(host.url)).status).toBe(404);
    await host.publish(firstArchive.bytes);

    const first = await freshViewer();
    expect((await first.page.goto(host.url.href))?.status()).toBe(200);
    const firstHeading = first.page.getByRole('heading', { name: graph.diagram.name, exact: true });
    await expect(firstHeading).toBeVisible();
    const originalManifest = await (await first.page.request.get(manifestUrl)).json();
    expect(originalManifest).toEqual(firstArchive.manifest);
    expect(originalManifest.revision).toMatchObject({
      diagramId: graph.diagram.id,
      version: initialVersion,
    });

    graph.diagram.name = 'Queue workshop, second edition';
    graph.diagram.version++;
    const replacement = await packageRevision();
    expect(await (await fetch(manifestUrl)).json()).toEqual(originalManifest);
    await host.publish(replacement.bytes);

    const updated = await freshViewer();
    expect((await updated.page.goto(host.url.href))?.status()).toBe(200);
    await expect(updated.page.getByRole('heading', { name: graph.diagram.name })).toBeVisible();
    const newManifest = await (await updated.page.request.get(manifestUrl)).json();
    expect(newManifest).toEqual(replacement.manifest);
    expect(newManifest.revision.version).toBe(initialVersion + 1);
    expect(newManifest.content.sha256).not.toBe(originalManifest.content.sha256);
    await expect(firstHeading).toBeVisible();

    await host.remove();
    const removed = await freshViewer();
    expect((await removed.page.goto(host.url.href))?.status()).toBe(404);
    await expect(removed.page.getByText('Publication not found')).toBeVisible();
    for (const path of ['manifest.json', 'content.json', originalManifest.runtime.files[0].path])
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
    await expect(firstHeading).toBeVisible();
    await first.page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(first.page.getByLabel('Playback status')).toHaveText('Playing');
    expect(offlineRequests).toEqual([]);
  } finally {
    await Promise.allSettled(viewers.map((viewer) => viewer.close()));
    await host.close();
  }
});
