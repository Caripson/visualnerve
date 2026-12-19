import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { blankGraph, newEdge, newNode } from '../../src/model/types';
import {
  emptyStudioProject,
  type StudioEnvelope,
  type StudioExplainStep,
} from '../../src/studio/document';
import { openWorkspace } from './fixtures';

const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const packageMimeTypes = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
};

export function selectedChartPackageFixture() {
  const graph = blankGraph('Publish the review diagram');
  const intake = newNode(graph.diagram.id, { title: 'Intake', x: 45, y: 80 });
  const review = newNode(graph.diagram.id, { title: 'Review', x: 270, y: 85 });
  const caption = newNode(graph.diagram.id, { title: 'Public context', x: 140, y: 200 });
  const privateNode = newNode(graph.diagram.id, { title: 'Private draft', x: 25, y: 20 });
  const handoff = newEdge(graph.diagram.id, intake.id, review.id, { label: 'Handoff' });
  const privateLink = newEdge(graph.diagram.id, intake.id, privateNode.id, {
    label: 'Internal routing',
  });
  graph.nodes.push(intake, review, caption, privateNode);
  graph.edges.push(handoff, privateLink);
  const step = {
    id: crypto.randomUUID(),
    title: 'Review the handoff',
    instruction: 'Follow the published path.',
    nodeIds: [],
    edgeIds: [],
    view: { mode: '2d', viewport: { x: -30, y: -15, zoom: 1.25 } },
    pauseForExperiment: true,
  } satisfies StudioExplainStep;
  graph.diagram.settings.studio = { ...emptyStudioProject(), explainSteps: [step] };
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, step, intake, review, caption, handoff, privateNode, privateLink };
}

export async function servePackage(files: Record<string, Uint8Array>, includeContent: boolean) {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const path = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (
      !Object.hasOwn(files, path) ||
      (!includeContent && ['manifest.json', 'content.json'].includes(path))
    ) {
      response.writeHead(404).end();
      return;
    }
    const extension = path.split('.').at(-1) as keyof typeof packageMimeTypes;
    response.writeHead(200, {
      'Content-Type': packageMimeTypes[extension] ?? 'application/octet-stream',
    });
    response.end(files[path]);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

export type AuditedWindow = Window & { previewArchives: Blob[]; previewDatabaseOpens: number };

export async function auditAudienceTraffic(context: BrowserContext, creator: Page) {
  const writes: string[] = [];
  const runtimeRequests: string[] = [];
  context.on('request', (request) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      writes.push(`${request.method()} ${request.url()}`);
    }
  });
  creator.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/player-runtime/'))
      runtimeRequests.push(request.url());
  });
  await context.addInitScript(() => {
    const audit = window as unknown as AuditedWindow;
    audit.previewArchives = [];
    audit.previewDatabaseOpens = 0;
    const send = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (message: unknown) {
      if (
        this.name.startsWith('visual-nerve-player-preview:') &&
        message instanceof Blob &&
        message.type === 'application/zip'
      ) {
        audit.previewArchives.push(message);
      }
      return send.call(this, message);
    };
    if (location.pathname.startsWith('/player-runtime/')) {
      const open = indexedDB.open;
      indexedDB.open = function (this: IDBFactory, ...args: Parameters<IDBFactory['open']>) {
        audit.previewDatabaseOpens += 1;
        return open.apply(this, args);
      };
    }
  });
  return { writes, runtimeRequests };
}

export async function openStudio(page: Page) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
}

export function windowMenu(page: Page) {
  return page.getByRole('button', { name: 'Window', exact: true });
}

export function button(parent: Locator | Page, name: string) {
  return parent.getByRole('button', { name, exact: true });
}

export async function reviewedMediaDigest(media: Locator) {
  return media.evaluate(async (element: HTMLMediaElement) => {
    const response = await fetch(element.currentSrc);
    const bytes = new Uint8Array(
      await crypto.subtle.digest('SHA-256', await response.arrayBuffer()),
    );
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  });
}

export async function openExport(page: Page) {
  await windowMenu(page).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  return page.getByRole('dialog', { name: 'Export Player package', exact: true });
}

export async function review(dialog: Locator) {
  await button(dialog, 'Review package').click();
  const review = dialog.getByRole('region', { name: 'Package content', exact: true });
  // The dev server compiles the production Player on the first package request.
  await expect(review).toBeVisible({ timeout: 45_000 });
  return review;
}

export async function preview(context: BrowserContext, dialog: Locator, title: string) {
  const opened = context.waitForEvent('page');
  await button(dialog, 'Open audience preview').click();
  const tab = await opened;
  const player = tab.getByRole('region', { name: 'Studio Player', exact: true });
  await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  expect(new URL(tab.url()).pathname).toBe('/player-runtime/index.html');
  expect(
    await tab.evaluate(() => ({
      opener: window.opener,
      hash: location.hash,
      referrer: document.referrer,
    })),
  ).toEqual({ opener: null, hash: '', referrer: '' });
  return { tab, player };
}

export async function reviewedDigest(page: Page) {
  return page.evaluate(async () => {
    const archive = (window as unknown as AuditedWindow).previewArchives.at(-1);
    if (!archive) throw new Error('No Player preview ZIP was transferred.');
    const bytes = await archive.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return {
      bytes: archive.size,
      hash: Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(''),
    };
  });
}
