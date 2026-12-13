import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { Graph } from '../../src/model/types';
import type { StudioRunState } from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';

const bridgeOrigin = process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL;
const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const title = 'Whiteboard rendering parity';
const whiteboardName = 'Rendering parity whiteboard.png';

test.skip(
  !bridgeOrigin,
  'Set VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL to a disposable Go loopback bridge.',
);

type StudioRun = {
  id: string;
  baseVersion: number;
  seed: number;
  snapshotId: number;
  resetRevision: number;
  status: StudioRunState['status'];
  state?: StudioRunState;
};

async function read<T>(request: APIRequestContext, path: string): Promise<T> {
  const response = await request.get(`/api/v1${path}`);
  expect(response.ok(), `GET ${path}`).toBe(true);
  return response.json();
}

async function connectBridge(page: Page, request: APIRequestContext, origin: URL) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByText('Local connection details', { exact: true }).click();
  await page.getByLabel('Local bridge address', { exact: true }).fill(`ws://${origin.host}/bridge`);
  await page.getByRole('button', { name: 'Save connection', exact: true }).click();
  await expect(
    page.getByText(/Connection saved with MCP Off|Local connection updated/),
  ).toBeVisible();
  await page.getByLabel('MCP access', { exact: true }).selectOption('write');
  await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const response = await request.get('/api/v1/settings/mcp-access');
      return response.ok() ? response.json() : response.status();
    })
    .toBe('write');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

async function stageSvg(page: Page) {
  await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
  await dialog.getByRole('combobox', { name: 'Stage export format' }).selectOption('svg');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const result = await readFile((await (await download).path())!, 'utf8');
  await expect(dialog).toBeHidden();
  return result;
}

async function movieMetadata(page: Page, contents: Buffer, mime: string) {
  return page.evaluate(
    async ({ base64, mime }) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      const video = document.createElement('video');
      try {
        await new Promise<void>((resolve, reject) => {
          video.onloadedmetadata = () => resolve();
          video.onerror = () => reject(new Error('Could not decode the downloaded movie.'));
          video.src = url;
        });
        return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
      } finally {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
      }
    },
    { base64: contents.toString('base64'), mime },
  );
}

async function slowRenderCallbacks(page: Page) {
  return page.evaluate(async () => {
    const nativeCancel = window.cancelAnimationFrame.bind(window);
    const delayed = new Set<number>();
    window.requestAnimationFrame = (callback) => {
      const timer = window.setTimeout(() => {
        delayed.delete(timer);
        callback(performance.now());
      }, 125);
      delayed.add(timer);
      return timer;
    };
    window.cancelAnimationFrame = (handle) => {
      if (delayed.delete(handle)) window.clearTimeout(handle);
      else nativeCancel(handle);
    };
    const before = performance.now();
    await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    return performance.now() - before;
  });
}

test('whiteboard rendering choices and a walkthrough movie preserve the exact Studio model run', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await connectBridge(page, request, bridge);
    const envelope = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
    const { graph } = envelope;
    graph.diagram.name = title;
    graph.diagram.settings.presentation = {
      version: 1,
      nodeIds: [graph.nodes[1].id],
      secondsPerNode: 2,
      transitionMs: 0,
    };
    authored(envelope).stageFrame = { widthPx: 960, heightPx: 640, background: '#ffffff' };
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'whiteboard-visibility-queue.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
    await page
      .getByLabel('Import image to Cast', { exact: true })
      .setInputFiles(await whiteboard(page, whiteboardName, '#23548a'));
    await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();
    const stage = page.locator('.studio-stage');
    const sketch = stage.getByRole('img', { name: whiteboardName, exact: true });
    await expect(sketch).toBeVisible();

    const file = await exportStudio(page);
    const diagramPath = `/diagrams/${file.graph.diagram.id}`;
    const readGraph = () => read<Graph>(request, diagramPath);
    const original = await readGraph();
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const play = score.getByRole('button', { name: 'Play', exact: true });
    const animate = page.getByRole('checkbox', { name: 'Animate keyframes', exact: true });
    const hide = page.getByRole('button', { name: 'Hide channel Queue status', exact: true });
    const solo = page.getByRole('button', { name: 'Solo channel Queue status', exact: true });
    const rush = stage.getByText('Rush', { exact: true });
    await play.click();
    await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
    await score.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
    const { activeRunId } = await read<{ activeRunId?: string }>(request, `${diagramPath}/studio`);
    expect(activeRunId).toBeTruthy();
    const readRun = () => read<StudioRun>(request, `${diagramPath}/studio/runs/${activeRunId}`);
    const paused = await readRun();
    expect(paused).toMatchObject({
      status: 'paused',
      baseVersion: original.diagram.version,
      seed: 42,
      state: { score: { position: { frame: 30 } } },
    });

    await test.step('authoring view toggles and still exports preserve the paused capture', async () => {
      await expect(rush).toHaveCSS('background-color', 'rgb(239, 144, 103)');
      await animate.uncheck();
      await expect(rush).not.toHaveCSS('background-color', 'rgb(239, 144, 103)');
      await hide.press('Enter');
      await expect(rush).toBeHidden();
      await expect(sketch).toBeVisible();
      await solo.press('Enter');
      await expect(rush).toBeVisible();
      await expect(sketch).toBeHidden();
      const withoutAnimation = await stageSvg(page);
      expect(withoutAnimation).toContain('data:image/png;base64,');
      expect(withoutAnimation).not.toContain('fill="#ef9067"');
      await animate.check();
      const withAnimation = await stageSvg(page);
      expect(withAnimation).toContain('data:image/png;base64,');
      expect(withAnimation).toContain('fill="#ef9067"');
      expect(await readRun()).toEqual(paused);
      expect(await readGraph()).toEqual(original);
    });

    await test.step('a decoded legacy walkthrough leaves the authored graph and run untouched', async () => {
      const download = page.waitForEvent('download', { timeout: 30_000 });
      const started = await request.post('/api/v1/presentation/video', {
        data: { source: 'nodes', audio: false, subtitles: false },
      });
      expect(started.ok(), await started.text()).toBe(true);
      const movie = await download;
      const name = movie.suggestedFilename();
      expect(name).toMatch(/-walkthrough\.(mp4|webm)$/);
      const bytes = await readFile((await movie.path())!);
      const metadata = await movieMetadata(
        page,
        bytes,
        name.endsWith('.mp4') ? 'video/mp4' : 'video/webm',
      );
      expect(metadata).toMatchObject({ width: 1280, height: 720 });
      expect(metadata.duration).toBeGreaterThanOrEqual(2);
      await expect
        .poll(async () => (await read<{ status: string }>(request, '/presentation/video')).status)
        .toBe('complete');
      expect(await readRun()).toEqual(paused);
      expect(await readGraph()).toEqual(original);
    });

    await test.step('same capture gives the same final model, Score trace and inputs with slower rendering', async () => {
      await play.click();
      await expect(score.getByText('Completed', { exact: true })).toBeVisible({ timeout: 15_000 });
      const {
        snapshotId: animatedSnapshotId,
        resetRevision: firstRevision,
        ...animated
      } = await readRun();
      expect(animated.state?.model.metrics.completed).toBe(24);
      expect(animated.state?.model.events.length).toBeGreaterThan(24);
      expect(animated.state?.trace.map(({ kind }) => kind)).toContain('arrival');
      await score.getByRole('button', { name: 'Reset', exact: true }).click();
      await expect(score.getByText('Ready', { exact: true })).toBeVisible();
      await animate.uncheck();
      expect(await slowRenderCallbacks(page)).toBeGreaterThanOrEqual(110);
      await play.click();
      await expect(score.getByText('Completed', { exact: true })).toBeVisible({ timeout: 15_000 });
      const {
        snapshotId: slowedSnapshotId,
        resetRevision: nextRevision,
        ...slowed
      } = await readRun();
      expect(slowedSnapshotId).toBeGreaterThan(animatedSnapshotId);
      expect(nextRevision).toBe(firstRevision + 1);
      expect(slowed).toEqual(animated);
      expect(await readGraph()).toEqual(original);
    });
  } finally {
    await request.dispose();
  }
});
