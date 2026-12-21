import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import axe from 'axe-core';
import { unzipSync, zipSync } from 'fflate';
import { blankGraph, newEdge, newNode } from '../../src/model/types';
import type {
  StudioReplayVerification,
  StudioRunState,
  StudioWorkerCommand,
} from '../../src/simulation/protocol';
import {
  emptyStudioProject,
  getStudioProject,
  type CastContent,
  type StudioEnvelope,
  type StudioExplainStep,
} from '../../src/studio/document';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { projectStudioPlayer, type StudioPlayerContent } from '../../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  openStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../../src/studio/player/package';
import { authored, exportStudio, openWorkspace } from './fixtures';
import {
  authorScoreMedia,
  mediaScoreFixture,
  sampleSwatchVideo,
  toneWav,
} from './media-clip-fixtures';
import {
  auditAudienceTraffic,
  openExport,
  preview,
  review,
  reviewedDigest,
  selectedChartPackageFixture,
  servePackage,
} from './player-preview-fixtures';
import {
  openPresentationBindingFixture,
  presentationBindingFixture,
} from './presentation-binding-fixture';
import {
  actor,
  approveScriptedStageSource,
  decorative,
  futureActor,
  highlightedStageFixture,
  offstageActor,
  openScriptedStage,
  scriptedStageFixture,
  title as scriptedStageTitle,
} from './scripted-stage';
import { tempoScoreFixture } from './tempo-score-fixture';
import { transitionScoreFixture } from './transition-score-fixture';

const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const countdown = fileURLToPath(
  new URL('../../src/studio/template-fixtures/countdown.json', import.meta.url),
);
const framedStage = new URL('../fixtures/studio/project.json', import.meta.url);
const reviewedMatrixArchive = process.env.VN_PLAYER_MATRIX_ARCHIVE;

async function openStudio(page: Page, fixture = queue, title = 'Studio · Normalday and Rush') {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

async function openRedundancyExample(page: Page) {
  await openStudio(page);
  await page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name: 'Explore', exact: true })
    .click();
  await page.getByRole('button', { name: 'Open redundancy example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Redundancy example', level: 1 })).toBeVisible();
}

async function downloadPackage(
  page: Page,
  {
    controls = [],
    explainSteps = [],
    scenarioId,
    startMarkerId,
  }: {
    controls?: string[];
    explainSteps?: string[];
    scenarioId?: string;
    startMarkerId?: string;
  } = {},
) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  for (const name of controls) await dialog.getByRole('checkbox', { name, exact: true }).check();
  for (const title of explainSteps)
    await dialog
      .getByRole('group', { name: 'Explain steps', exact: true })
      .getByRole('checkbox', { name: title, exact: true })
      .check();
  if (scenarioId)
    await dialog
      .getByRole('combobox', { name: 'Start scenario', exact: true })
      .selectOption(scenarioId);
  if (startMarkerId)
    await dialog
      .getByRole('combobox', { name: 'Score start', exact: true })
      .selectOption(`marker:${startMarkerId}`);
  await dialog.getByRole('button', { name: 'Review package', exact: true }).click();
  const review = dialog.getByRole('region', { name: 'Package content', exact: true });
  await expect(review).toBeVisible();
  if (controls.length)
    await expect(
      review.getByText(`Viewer controls · ${controls.join(', ')}`, { exact: true }),
    ).toBeVisible();
  const saved = page.waitForEvent('download', { timeout: 25_000 });
  await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const zip = await saved;
  await expect(dialog).toBeHidden();
  const bytes = await readFile((await zip.path())!);
  return { bytes, name: zip.suggestedFilename(), files: unzipSync(bytes) };
}

async function buildFixturePackage(content: StudioPlayerContent, baseURL?: string) {
  const build = process.env.VN_STUDIO_ALPHA_BUILD;
  if (!build) return buildStudioPlayerPackage(content, new URL('/player-runtime/', baseURL));

  // Node's fetch cannot see the editor context's route for the compiled staging build.
  const directory = join(build, 'player-runtime');
  const descriptor = await readFile(join(directory, 'runtime.json'));
  const runtime = await validateStudioPlayerRuntime(JSON.parse(descriptor.toString('utf8')));
  const files = Object.fromEntries(
    await Promise.all(
      runtime.files.map(async ({ path }) => [path, await readFile(join(directory, path))] as const),
    ),
  );
  const hosting = await servePackage({ ...files, 'runtime.json': descriptor }, true);
  try {
    return await buildStudioPlayerPackage(content, new URL(hosting.url));
  } finally {
    await hosting.close();
  }
}

async function keepOffline(context: BrowserContext, allowLocalFileReads = false) {
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  // WebKit's offline emulation also blocks reading a local ZIP through the file picker.
  if (allowLocalFileReads) await context.route(/^https?:/, (route) => route.abort());
  else await context.setOffline(true);
  return requests;
}

function playerButton(player: Locator, name: string) {
  return player.getByRole('button', { name, exact: true });
}

function delayPlayerAcknowledgement(
  page: Page,
  resultKind:
    | 'studio-state'
    | 'studio-activation-result'
    | 'studio-explore-result' = 'studio-activation-result',
) {
  return page.evaluateHandle((kind) => {
    const NativeWorker = window.Worker;
    let delayNext = false;
    let deliver: (() => void) | undefined;
    let accepted = false;
    const sent: string[] = [];
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const post = this.postMessage.bind(this);
        this.postMessage = (
          message: { kind?: string },
          transfer?: Transferable[] | StructuredSerializeOptions,
        ) => {
          if (message?.kind) sent.push(message.kind);
          if (Array.isArray(transfer)) post(message, transfer);
          else post(message, transfer);
        };
        this.addEventListener('message', (message) => {
          if (!delayNext || message.data.kind !== kind) return;
          delayNext = false;
          accepted = Number.isSafeInteger(message.data.tick);
          message.stopImmediatePropagation();
          deliver = () => this.onmessage?.call(this, message);
        });
      }
    };
    return {
      arm: () => {
        delayNext = true;
        accepted = false;
      },
      waiting: () => deliver !== undefined,
      accepted: () => accepted,
      playCommands: () => sent.filter((command) => command === 'studio-play').length,
      commands: () => sent.slice(),
      release: async () => {
        const send = deliver;
        deliver = undefined;
        send?.();
        // Let Player promise continuations and their Worker updates run after the old reply.
        await new Promise<void>((ready) =>
          requestAnimationFrame(() => requestAnimationFrame(() => ready())),
        );
      },
    };
  }, resultKind);
}

async function expectOfflineAudience(page: Page, requests: string[]) {
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
}

async function expectNoAccessibilityViolations(page: Page) {
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => {
    const scanner = (window as typeof window & { axe: typeof axe }).axe;
    const result = await scanner.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return result.violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target }) => target),
    }));
  });
  expect(violations).toEqual([]);
}

async function matrixPackage(baseURL?: string) {
  if (reviewedMatrixArchive) {
    const build = process.env.VN_PLAYER_MATRIX_BUILD;
    if (!build) throw new Error('Set VN_PLAYER_MATRIX_BUILD to the compiled site directory.');
    const release = JSON.parse(
      await readFile(join(build, 'downloads/bridge-release.json'), 'utf8'),
    );
    expect(release.revision).toMatch(/^[a-f0-9]{40}$/);
    expect(release.sourceDirty).toBe(false);
    const runtimeDirectory = join(build, 'player-runtime');
    const runtimeFile = await readFile(join(runtimeDirectory, 'runtime.json'));
    const runtime = await validateStudioPlayerRuntime(JSON.parse(runtimeFile.toString('utf8')));
    const bytes = await readFile(reviewedMatrixArchive);
    const { content, identity } = await openStudioPlayerPackage(
      new Blob([Uint8Array.from(bytes)]),
      runtime,
    );
    const files = unzipSync(bytes);
    expect(Buffer.from(files['runtime.json'])).toEqual(runtimeFile);
    const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
    expect(identity.contentSha256).toBe(digest(files['content.json']));
    for (const { path, sha256 } of runtime.files)
      expect(digest(await readFile(join(runtimeDirectory, path))), path).toBe(sha256);
    test.info().annotations.push({
      type: 'verified Player artifact',
      description: JSON.stringify({
        revision: release.revision,
        sourceDirty: release.sourceDirty,
        archiveSHA256: digest(bytes),
        contentSHA256: digest(files['content.json']),
        runtime,
      }),
    });
    return { files, title: content.graph.diagram.name };
  }

  const { graph } = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: project.scenes.map(({ id }) => id),
      explainStepIds: [],
      controlIds: [],
    },
    {
      seed: 42,
      durationSeconds: 30,
      queueSignals: {
        upper: 20,
        lower: 10,
        upSignal: 'rush',
        downSignal: 'normal',
      },
    },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  return {
    files: unzipSync(new Uint8Array(await archive.arrayBuffer())),
    title: graph.diagram.name,
  };
}

test('keeps hosted Player playback and its text readouts accessible across viewport sizes', async ({
  browser,
  browserName,
  baseURL,
}) => {
  test.info().annotations.push({ type: 'browser version', description: browser.version() });
  const { files, title } = await matrixPackage(baseURL);
  const hosting = await servePackage(files, true);
  const viewports = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 844, height: 390 },
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
  ];
  try {
    for (const viewport of viewports) {
      await test.step(`${viewport.width} × ${viewport.height}`, async () => {
        const viewer = await browser.newContext({
          viewport,
          colorScheme: viewport.width < 900 ? 'dark' : 'light',
          hasTouch: viewport.width < 900,
          reducedMotion: 'reduce',
          serviceWorkers: 'block',
        });
        try {
          const page = await viewer.newPage();
          const offOrigin: string[] = [];
          await viewer.route(/^https?:/, (route) => {
            const url = route.request().url();
            if (new URL(url).origin === new URL(hosting.url).origin) return route.continue();
            offOrigin.push(url);
            return route.abort();
          });
          await page.goto(hosting.url);
          const player = page
            .getByRole('main')
            .getByRole('region', { name: 'Studio Player', exact: true });
          await expect(player.getByRole('heading', { name: title })).toBeVisible();
          if (viewport.width === 390 || viewport.width === 1280)
            await expectNoAccessibilityViolations(page);
          const stage = player.getByRole('region', { name: 'Stage', exact: true });
          const charts = player.getByRole('region', { name: 'Charts', exact: true });
          const status = player.getByLabel('Playback status', { exact: true });
          const pause = playerButton(player, 'Pause');
          const play = playerButton(player, 'Play');
          const reset = playerButton(player, 'Reset');
          const stop = playerButton(player, 'Stop run');
          const open = page.getByLabel('Open Player package', { exact: true });
          for (const [control, name] of [
            [play, 'Play'],
            [pause, 'Pause'],
            [reset, 'Reset'],
            [stop, 'Stop run'],
          ] as const) {
            await expect(control).toHaveAttribute('title', name);
            await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
            const { offsetWidth, offsetHeight } = await control.evaluate(
              (button: HTMLButtonElement) => ({
                offsetWidth: button.offsetWidth,
                offsetHeight: button.offsetHeight,
              }),
            );
            expect(offsetWidth).toBeGreaterThanOrEqual(44);
            expect(offsetHeight).toBeGreaterThanOrEqual(44);
          }
          await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
          await expect(charts.getByRole('img', { name: 'Chart diagram' })).toBeVisible();
          expect(
            await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
          ).toBe(true);
          await expect(status).toHaveText('Ready');
          await expect(player.getByRole('status', { name: 'Score status' })).toBeEmpty();
          await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
          expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

          // macOS WebKit can require Option+Tab to reach form controls.
          const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
          await page.keyboard.press(tab);
          await expect(open).toBeFocused();
          await page.keyboard.press(tab);
          await expect(play).toBeFocused();
          await expect(play).toHaveCSS('outline-style', 'solid');
          await expect(play).toHaveCSS('outline-width', '2px');
          await expect(play).toBeInViewport();
          await page.keyboard.press('Enter');
          await expect(status).toHaveText('Playing');
          await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
          const queueLength = charts.getByLabel('Queue length', { exact: true });
          await expect(queueLength).toHaveText(/^[1-9]\d*$/);
          await expect(queueLength).toHaveAttribute('aria-live', 'off');
          await page.keyboard.press(tab);
          await expect(pause).toBeFocused();
          await expect(pause).toHaveCSS('outline-style', 'solid');
          await page.keyboard.press('Enter');
          await expect(status).toHaveText('Paused');
          await page.keyboard.press(tab);
          await expect(reset).toBeFocused();
          await expect(reset).toHaveCSS('outline-style', 'solid');
          await page.keyboard.press('Space');
          await expect(status).toHaveText('Ready');
          await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
          if (viewport.width === 844) {
            await play.tap();
            await expect(status).toHaveText('Playing');
            await pause.tap();
            await expect(status).toHaveText('Paused');
            await reset.tap();
            await expect(status).toHaveText('Ready');
          }
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(viewport.width);
          expect(offOrigin).toEqual([]);
        } finally {
          await viewer.close();
        }
      });
    }
  } finally {
    await hosting.close();
  }
});

test('opens the reviewed queue ZIP from disk without HTTP', async ({ browser, browserName }) => {
  test.skip(!reviewedMatrixArchive, 'Supply a reviewed queue ZIP to test the compiled release.');
  const path = reviewedMatrixArchive!;
  const { files, title } = await matrixPackage();
  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    await viewer.route(/^https?:/, (route) =>
      new URL(route.request().url()).origin === new URL(hosting.url).origin
        ? route.continue()
        : route.abort(),
    );
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles(path);
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title })).toBeVisible();
    const status = player.getByLabel('Playback status', { exact: true });
    await expect(status).toHaveText('Ready');
    await playerButton(player, 'Play').press('Enter');
    await expect(status).toHaveText('Playing');
    await expect(player.getByLabel('Queue length', { exact: true })).toHaveText(/^[1-9]\d*$/);
    await playerButton(player, 'Pause').press('Enter');
    await expect(status).toHaveText('Paused');
    await playerButton(player, 'Reset').press('Space');
    await expect(status).toHaveText('Ready');
    await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('keeps transport focus through playback, reset and completion in a reviewed offline Player', async ({
  browser,
  browserName,
  page,
}) => {
  const { envelope, title } = await tempoScoreFixture();
  envelope.graph.simulation!.defaults.durationSeconds = 3;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'playback-focus.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const play = playerButton(player, 'Play');
    const pause = playerButton(player, 'Pause');
    const reset = playerButton(player, 'Reset');
    const status = player.getByLabel('Playback status', { exact: true });
    const clock = player.getByText(/^Simulation .+ s$/);
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    const keyboard = standalone.keyboard;
    await expect(status).toHaveText('Ready');
    await open.focus();
    await keyboard.press(tab);
    await expect(play).toBeFocused();
    await keyboard.press('Enter');
    await expect(status).toHaveText('Playing');
    await expect(play).toBeDisabled();
    await expect(play).toBeFocused();
    await expect(play).toHaveCSS('outline-width', '2px');
    await keyboard.press('Enter');
    await expect(status).toHaveText('Playing');

    await keyboard.press(tab);
    await expect(pause).toBeFocused();
    await keyboard.press('Space');
    await expect(status).toHaveText('Paused');
    await expect(pause).toBeDisabled();
    await expect(pause).toBeFocused();
    await expect(pause).toHaveCSS('outline-width', '2px');
    await keyboard.press('Space');
    await expect(status).toHaveText('Paused');

    await keyboard.press(tab);
    await expect(reset).toBeFocused();
    await keyboard.press('Space');
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(reset).toBeFocused();
    await keyboard.press(`Shift+${tab}`);
    await expect(play).toBeFocused();

    await keyboard.press('Enter');
    await expect(status).toHaveText('Playing');
    await keyboard.press(tab);
    await expect(pause).toBeFocused();
    await expect(status).toHaveText('Completed');
    await expect(pause).toBeDisabled();
    await expect(pause).toBeFocused();
    await expect(pause).toHaveCSS('outline-width', '2px');
    await keyboard.press('Enter');
    await expect(status).toHaveText('Completed');
    await keyboard.press(tab);
    await expect(reset).toBeFocused();
    await keyboard.press('Enter');
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(reset).toBeFocused();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('keeps keyboard focus through source approval and Player mode changes', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const { envelope, definition, binding, sceneId, markerId } = scriptedStageFixture();
  const project = authored(envelope);
  const second = {
    ...definition,
    id: crypto.randomUUID(),
    name: 'Set artwork opacity',
    source: 'on spriteActivated\n  set opacity of sprite to 50\nend',
  };
  envelope.graph.diagram.settings.behaviors!.definitions.push(second);
  project.behaviorInstances!.push({
    ...binding,
    id: crypto.randomUUID(),
    definitionId: second.id,
    parameters: {},
  });
  const step = {
    id: crypto.randomUUID(),
    title: 'Review the artwork',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId, mode: 'reset' as const },
    pauseForExperiment: true,
  };
  project.explainSteps = [step];
  const { content } = projectStudioPlayer(
    envelope.graph,
    { sceneIds: [sceneId], explainStepIds: [step.id], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({
    viewport: { width: 360, height: 800 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'keyboard-player.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    const sourceList = sources.getByText('Behavior sources', { exact: true });
    const free = playerButton(player, 'Free play');
    const explain = playerButton(player, 'Explain');
    const status = player.getByLabel('Playback status', { exact: true });
    const openSource = async (item: typeof definition) => {
      const source = sources.getByText(`${item.name} · v4`, { exact: true });
      await source.press('Enter');
      await expect(sources.getByLabel(`Source for ${item.name}`, { exact: true })).toHaveText(
        item.source,
      );
      await playerButton(sources, `Allow ${item.name}`).press('Enter');
      return source;
    };

    await expect(explain).toBeDisabled();
    const first = await openSource(definition);
    await expect(first).toBeFocused();
    await expect(explain).toBeDisabled();
    await openSource(second);
    await expect(sourceList).toBeFocused();
    await expect(sourceList).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(playerButton(player, 'Play')).toBeFocused();

    await explain.press('Enter');
    await expect(explain).toHaveAttribute('aria-pressed', 'true');
    await expect(explain).toBeFocused();
    await expect(explain).toHaveCSS('outline-style', 'solid');
    await expect(player.getByRole('heading', { name: step.title, exact: true })).toBeVisible();
    await expect(status).toHaveText('Paused');
    const worker = page.workers()[0];
    expect(worker).toBeDefined();
    await page.keyboard.press('Space');
    await expect(explain).toBeFocused();
    await expect(status).toHaveText('Paused');
    expect(page.workers()).toEqual([worker]);

    await free.press('Space');
    await expect(free).toHaveAttribute('aria-pressed', 'true');
    await expect(free).toBeFocused();
    await expect(status).toHaveText('Ready');
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('finds and activates a paged Chart action in a large offline Player', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const graph = blankGraph('Large published Chart');
  const diagramId = graph.diagram.id;
  graph.nodes = Array.from({ length: 500 }, (_, index) =>
    newNode(diagramId, {
      title: `Station ${index + 1}`,
      x: (index % 25) * 240,
      y: Math.floor(index / 25) * 120,
    }),
  );
  const actionNode = graph.nodes[420];
  const overview = graph.nodes[499];
  Object.assign(actionNode, {
    title: 'Inspect checkpoint',
    description: 'Read the recovery instructions.',
    x: 40,
    y: 80,
  });
  Object.assign(overview, { title: 'Remote overview', x: 20_000, y: 8_000 });
  graph.nodes[45].description = 'Ordinary service inventory.';
  graph.edges = Array.from({ length: 749 }, (_, index) =>
    newEdge(diagramId, graph.nodes[index % 500].id, graph.nodes[(index + 1) % 500].id, {
      label: `Route ${index + 1}`,
    }),
  );
  graph.edges.push(
    newEdge(diagramId, overview.id, actionNode.id, {
      direction: 'backward',
      label: 'Recovery handoff',
      description: 'Connects the two published areas.',
    }),
  );
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const scene = { id: crypto.randomUUID(), name: 'Walkthrough', frameCount: 60 };
  const marker = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Checkpoint', frame: 15 };
  const step = {
    id: crypto.randomUUID(),
    title: 'Inspect the remote area',
    instruction: '',
    nodeIds: [overview.id],
    edgeIds: [],
    view: { mode: '2d', viewport: { x: 0, y: 0, zoom: 1 } },
    pauseForExperiment: true,
  } satisfies StudioExplainStep;
  project.scenes = [scene];
  project.markers = [marker];
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId: scene.id,
      frame: marker.frame,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  project.chartBindings = [
    {
      id: crypto.randomUUID(),
      nodeId: actionNode.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId: marker.id },
    },
  ];
  project.explainSteps = [step];
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: [scene.id],
      explainStepIds: [step.id],
      edgeIds: graph.edges.map(({ id }) => id),
      controlIds: [],
    },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const wide = { width: 1280, height: 900 };
  const narrow = { width: 390, height: 844 };
  const viewer = await browser.newContext({
    viewport: wide,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'large-chart.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    await playerButton(player, 'Explain').press('Enter');
    await expect(player.getByRole('heading', { name: step.title, exact: true })).toBeVisible();
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    const summary = charts.getByText('Chart as text', { exact: true });
    await summary.press('Enter');
    const nodes = charts.getByRole('list', { name: 'Chart nodes', exact: true });
    const edges = charts.getByRole('list', { name: 'Chart connections', exact: true });
    await expect(nodes.getByRole('listitem')).toHaveCount(100);
    await expect(edges.getByRole('listitem')).toHaveCount(100);

    const edgePage = charts.getByRole('combobox', { name: 'Chart connection page', exact: true });
    await edgePage.selectOption({ label: '701–750 of 750' });
    await expect(edges.getByRole('listitem')).toHaveCount(50);
    const nodePage = charts.getByRole('combobox', { name: 'Chart node page', exact: true });
    const nodeSearch = charts.getByRole('searchbox', { name: 'Search Chart nodes', exact: true });
    const edgeSearch = charts.getByRole('searchbox', {
      name: 'Search Chart connections',
      exact: true,
    });
    const actionName = `Activate Chart node ${actionNode.title}`;
    const diagramAction = playerButton(charts.locator('.standalone-chart-frame'), actionName);
    const textAction = playerButton(nodes, actionName);
    await expect(textAction).toHaveCount(0);
    await diagramAction.focus();
    await page.setViewportSize(narrow);
    await expect(diagramAction).toHaveCount(0);
    await expect(nodePage).toHaveValue('4');
    await expect(edgePage).toHaveValue('7');
    await expect(textAction).toBeFocused();
    await expect(textAction).toBeInViewport();

    await page.setViewportSize(wide);
    await expect(diagramAction).toBeVisible();
    await nodeSearch.fill('ordinary service inventory');
    await expect(nodes.getByRole('listitem')).toHaveCount(1);
    await expect(nodes).toContainText('Station 46');
    await diagramAction.focus();
    await page.setViewportSize(narrow);
    await expect(nodeSearch).toHaveValue('');
    await expect(nodePage).toHaveValue('4');
    await expect(textAction).toBeFocused();
    await expect(textAction).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Enter');
    await expect(player.getByText('Live frame 15', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(textAction).toBeFocused();

    await nodeSearch.fill('RECOVERY INSTRUCTIONS');
    await expect(nodes.getByRole('listitem')).toHaveCount(1);
    await expect(textAction).toBeVisible();
    await expect(nodeSearch).toBeFocused();
    await edgeSearch.fill('the two published areas');
    await expect(edges.getByRole('listitem')).toHaveCount(1);
    await expect(edges).toContainText(
      'From Inspect checkpoint to Remote overview · Recovery handoff',
    );
    await expect(edgeSearch).toBeFocused();
    await expectNoAccessibilityViolations(page);
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('recovers Chart action focus when a narrow offline Player crops the diagram', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const graph = blankGraph('Responsive Chart action');
  const actionNode = newNode(graph.diagram.id, { title: 'Inspect the checkpoint', x: 40, y: 80 });
  const highlighted = newNode(graph.diagram.id, { title: 'Further along', x: 820, y: 80 });
  graph.nodes.push(actionNode, highlighted);
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const scene = { id: crypto.randomUUID(), name: 'Walkthrough', frameCount: 60 };
  const marker = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Checkpoint', frame: 15 };
  const step: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Follow the Chart',
    instruction: '',
    nodeIds: [highlighted.id],
    edgeIds: [],
    view: { mode: '2d', viewport: { x: 0, y: 0, zoom: 1 } },
    pauseForExperiment: true,
  };
  project.scenes = [scene];
  project.markers = [marker];
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId: scene.id,
      frame: marker.frame,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  project.chartBindings = [
    {
      id: crypto.randomUUID(),
      nodeId: actionNode.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId: marker.id },
    },
  ];
  project.explainSteps = [step];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [scene.id], explainStepIds: [step.id], nodeIds: [actionNode.id], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const wide = { width: 1280, height: 900 };
  const narrow = { width: 390, height: 844 };
  const viewer = await browser.newContext({
    viewport: wide,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'chart-focus.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    await playerButton(player, 'Explain').press('Enter');
    await expect(player.getByRole('heading', { name: step.title, exact: true })).toBeVisible();
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    const summary = charts.getByText('Chart as text', { exact: true });
    const actionName = `Activate Chart node ${actionNode.title}`;
    const chartAction = playerButton(charts.locator('.standalone-chart-frame'), actionName);
    const textAction = playerButton(charts.locator('.standalone-chart-text-content'), actionName);
    await chartAction.focus();
    await expect(chartAction).toBeFocused();
    await page.setViewportSize(narrow);
    await expect(chartAction).toHaveCount(0);
    await expect(summary).toBeFocused();
    await expect(summary).toHaveCSS('outline-style', 'solid');

    await page.keyboard.press('Enter');
    await expect(textAction).toBeVisible();
    await page.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(textAction).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(player.getByText('Live frame 15', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(textAction).toBeFocused();

    await page.setViewportSize(wide);
    await chartAction.focus();
    await page.setViewportSize(narrow);
    await expect(chartAction).toHaveCount(0);
    await expect(textAction).toBeFocused();
    await expect(textAction).toHaveCSS('outline-style', 'solid');

    await page.setViewportSize(wide);
    await expect(chartAction).toBeVisible();
    await open.focus();
    await page.setViewportSize(narrow);
    await expect(chartAction).toHaveCount(0);
    await expect(open).toBeFocused();
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('reads published Chart connections and live Work values as text on a narrow offline Player', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const { graph } = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const work = graph.nodes.find(({ title }) => title === 'Work')!;
  const [arrival, delivery] = graph.edges;
  graph.diagram.description = 'Queue stages from arrivals to revenue.';
  work.description = 'Work serves one request at a time.';
  arrival.label = 'Requests';
  arrival.description = 'New work enters here.';
  delivery.direction = 'backward';
  delivery.label = 'Reconcile delivery';
  const deliveryControl = {
    id: crypto.randomUUID(),
    label: 'Delivery route',
    help: '',
    unit: '',
    target: { kind: 'edge-enabled' as const, edgeId: delivery.id },
    input: { kind: 'boolean' as const, initial: true },
  };
  project.exploreControls = [deliveryControl];
  const step = {
    id: crypto.randomUUID(),
    title: 'Review the delivery connection',
    instruction: '',
    nodeIds: [],
    edgeIds: [delivery.id],
    pauseForExperiment: false,
  };
  project.explainSteps = [step];
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: project.scenes.map(({ id }) => id),
      explainStepIds: [step.id],
      controlIds: [deliveryControl.id],
    },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({
    viewport: { width: 360, height: 800 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'chart-text.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    const chart = charts.getByRole('img', { name: 'Chart diagram' });
    const summary = charts.getByText('Chart as text', { exact: true });
    const nodes = charts.getByRole('list', { name: 'Chart nodes', exact: true });
    const connections = charts.getByRole('list', { name: 'Chart connections', exact: true });
    const workText = nodes.getByRole('listitem').filter({ hasText: work.description });
    const route = connections.getByRole('listitem').filter({ hasText: 'Reconcile delivery' });

    await expect(chart).toBeVisible();
    await expect(charts.locator('details ul')).toHaveCount(0);
    await expect(summary).toBeVisible();
    await summary.press('Enter');
    await expect(summary).toBeFocused();
    await expect(summary).toHaveCSS('outline-style', 'solid');
    await expect(charts.getByText(graph.diagram.description, { exact: true })).toBeVisible();
    await expect(workText).toContainText('Work serves one request at a time.');
    await expect(connections.getByText('From Arrivals to Work · Requests')).toBeVisible();
    await expect(connections.getByText('New work enters here.')).toBeVisible();
    await expect(route).toContainText('From Revenue to Work · Reconcile delivery · Open');
    await expectNoAccessibilityViolations(page);

    await playerButton(player, 'Play').press('Enter');
    const queueLength = charts.getByLabel('Queue length', { exact: true });
    await expect(queueLength).toHaveText(/^[1-9]\d*$/);
    await expect(queueLength).toHaveAttribute('aria-live', 'off');
    await player.getByRole('checkbox', { name: 'Delivery route', exact: true }).press('Space');
    await expect(route).toContainText('Closed');
    await playerButton(player, 'Pause').press('Enter');
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Paused');
    const values = await chart
      .locator(`[data-node-id="${work.id}"] .standalone-chart-node-value`)
      .textContent();
    expect(values).toMatch(/^Queue \d+ · in service \d+$/);
    await expect(workText.getByText(values!, { exact: true })).toBeVisible();

    await playerButton(player, 'Explain').press('Enter');
    await expect(player.getByRole('heading', { name: step.title, exact: true })).toBeVisible();
    await expect(route).toContainText('Highlighted');
    await expect(workText).toContainText('Highlighted');
    await summary.press('Enter');
    await expect(charts.locator('details ul')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('announces Score waits and continuation without moving focus in an offline Player ZIP', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const primary = 'ready for the next part';
  const alternate = 'manual  continuation';
  const finish = 'operator-confirmation-after-validation-and-review-of-the-final-scene';
  const wait = (frame: number, signal: string) => ({
    id: crypto.randomUUID(),
    sceneId: fixture.sceneId,
    frame,
    action: { kind: 'wait' as const, signal },
  });
  project.cues = [wait(0, primary), wait(0, alternate), wait(0, alternate), wait(90, finish)];
  const definition = {
    ...fixture.definition,
    source: `on spriteActivated\n  signal score "${alternate}"\nend`,
  };
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [fixture.sceneId], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({
    viewport: { width: 360, height: 800 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'score-waits.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const score = player.getByRole('status', { name: 'Score status', exact: true });
    const status = player.getByLabel('Playback status', { exact: true });
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const play = playerButton(player, 'Play');
    const activate = playerButton(player, `Activate ${actor}`);
    await expect(status).toHaveText('Ready');
    await expect(score).toBeEmpty();
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
    await playerButton(sources, `Allow ${definition.name}`).press('Enter');

    await play.press('Enter');
    await expect(score).toHaveText(`Score waiting · ${primary} or ${alternate}`);
    expect(await score.locator('code').allTextContents()).toEqual([primary, alternate]);
    await expect(score).toHaveAttribute('aria-atomic', 'true');
    await expect(play).toBeFocused();
    await expectNoAccessibilityViolations(page);
    const changes = await score.evaluateHandle((target) => {
      const changes: MutationRecord[] = [];
      const observer = new MutationObserver((batch) => changes.push(...batch));
      observer.observe(target, { childList: true, subtree: true, characterData: true });
      return () => changes.length;
    });
    const before = await clock.textContent();
    await expect(clock).not.toHaveText(before!);
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    expect(await changes.evaluate((count) => count())).toBe(0);

    await activate.press('Enter');
    await expect(score).toHaveText('Score advancing');
    await expect(activate).toBeFocused();
    await expect(score).toHaveText(`Score waiting · ${finish}`);
    await expect(player.getByText('Live frame 90', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    const pause = playerButton(player, 'Pause');
    await pause.press('Enter');
    await expect(status).toHaveText('Paused');
    await expect(score).toHaveText(`Score waiting · ${finish}`);
    await expect(pause).toBeFocused();
    await playerButton(player, 'Verify replay').press('Enter');
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expect(score).toHaveText(`Score waiting · ${finish}`);
    const reset = playerButton(player, 'Reset');
    await reset.press('Enter');
    await expect(status).toHaveText('Ready');
    await expect(score).toBeEmpty();
    await expect(reset).toBeFocused();
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('plays saved Score tempo from an offline Player ZIP without speeding up simulation time', async ({
  browser,
  browserName,
  page,
}) => {
  const { envelope, point, seed, durationSeconds, title, scenarioId, scenarioName } =
    await tempoScoreFixture();
  getStudioProject(envelope.graph)!.tempoPoints = [point];
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-tempo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const archive = await downloadPackage(page, { scenarioId });
  const content = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(content.graph)?.tempoPoints).toEqual([point]);
  expect(content.options).toMatchObject({ durationSeconds, seed, scenarioId });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const status = player.getByLabel('Playback status', { exact: true });
    const verify = playerButton(player, 'Verify replay');
    await expect(status).toHaveText('Ready');
    await expect(verify).toBeDisabled();
    await playerButton(player, 'Play').click();
    await expect(status).toHaveText('Completed');
    await verify.click();
    await expect(player.getByText('Replay verified at 1.050 s', { exact: true })).toBeVisible();
    await expect(status).toHaveText('Completed');
    await expect(player.getByLabel('Active scenario', { exact: true })).toHaveText(scenarioName);
    await expect(player.getByText('Live frame 59', { exact: true })).toBeVisible();
    await expect(player.getByText('Simulation 1.050 s', { exact: true })).toBeVisible();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('samples presentation bindings from the selected scenario and an unlinked body in an offline ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  const fixture = await presentationBindingFixture();
  const { envelope, title, queueBinding, bodyBinding, seed, durationSeconds, scenarioId } = fixture;
  const project = authored(envelope);
  project.propertyBindings = [queueBinding, bodyBinding];
  await openPresentationBindingFixture(page, fixture);
  const archive = await downloadPackage(page, { scenarioId });
  const content = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  expect(published.propertyBindings).toEqual(project.propertyBindings);
  expect(published.physics).toEqual(project.physics);
  expect(published.bodies).toEqual(project.bodies);
  expect(published.sprites.some(({ bodyId }) => bodyId === fixture.bodyId)).toBe(false);
  expect(content.options).toMatchObject({ durationSeconds, seed, scenarioId });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const meter = stage.locator(`[data-sprite-id="${fixture.queueSprite}"]`);
    const marker = stage.locator(`[data-sprite-id="${fixture.bodySprite}"]`);
    const status = player.getByLabel('Playback status', { exact: true });
    const scenario = player.getByLabel('Active scenario', { exact: true });
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    await expect(meter).toHaveCSS('opacity', '0.85');
    await expect(marker).toHaveCSS('left', '40px');

    const playToHorizon = async (name: string, queue: string, opacity: string) => {
      await playerButton(player, 'Play').click();
      await expect(status).toHaveText('Completed');
      await expect(scenario).toHaveText(name);
      await expect(player.getByText('Live frame 31', { exact: true })).toBeVisible();
      await expect(player.getByText('Simulation 1.050 s', { exact: true })).toBeVisible();
      await expect(charts.getByLabel('Queue length', { exact: true })).toHaveText(queue);
      await expect(meter).toHaveCSS('opacity', opacity);
      await expect
        .poll(() =>
          marker.evaluate((element: HTMLElement) => Number.parseFloat(element.style.left)),
        )
        .toBeCloseTo(172, 3);
    };
    await playToHorizon(fixture.scenarioName, '12', '0.5');
    await player.getByRole('combobox', { name: 'Scenario', exact: true }).selectOption('');
    await expect(status).toHaveText('Ready');
    await expect(meter).toHaveCSS('opacity', '0.85');
    await playToHorizon('Base scenario', '18', '0.75');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('plays saved transition opacity from an offline Player ZIP over the frame background', async ({
  browser,
  browserName,
  page,
}) => {
  const { envelope, fadeIn, fadeOut, seed, durationSeconds, title, scenarioId, scenarioName } =
    await transitionScoreFixture();
  getStudioProject(envelope.graph)!.transitionPoints = [fadeIn, fadeOut];
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-transitions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const archive = await downloadPackage(page, { scenarioId });
  const content = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(content.graph)?.transitionPoints).toEqual([fadeIn, fadeOut]);
  expect(content.options).toMatchObject({ durationSeconds, seed, scenarioId });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
    await expect(player.getByLabel('Active scenario', { exact: true })).toHaveText(scenarioName);
    const frame = player.getByText('Live frame 31', { exact: true });
    const clock = player.getByText('Simulation 1.050 s', { exact: true });
    const artwork = player.locator('.studio-stage-artwork');
    await expect(frame).toBeVisible();
    await expect(clock).toBeVisible();
    await expect(artwork).toHaveCSS('opacity', '0.5');
    const [worker] = standalone.workers();
    expect(worker).toBeDefined();
    await expect(player.locator('[data-stage-frame]')).toHaveCSS(
      'background-color',
      'rgb(32, 48, 64)',
    );
    await standalone.emulateMedia({ reducedMotion: 'reduce' });
    await expect(artwork).toHaveCSS('opacity', '1');
    await expect(artwork).not.toHaveAttribute('inert');
    await expect(frame).toBeVisible();
    await expect(clock).toBeVisible();
    expect(standalone.workers()).toEqual([worker]);
    await standalone.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(artwork).toHaveCSS('opacity', '0.5');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('verifies Score WAV and video originals and plays them from an offline Player ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  const fixture = await mediaScoreFixture();
  const { wav, video, saved } = await authorScoreMedia(page, fixture);
  const archive = await downloadPackage(page, { scenarioId: fixture.scenarioId });
  const decode = new TextDecoder();
  const content = JSON.parse(decode.decode(archive.files['content.json'])) as StudioPlayerContent;
  const manifest = JSON.parse(decode.decode(archive.files['manifest.json'])) as Awaited<
    ReturnType<typeof buildStudioPlayerPackage>
  >['manifest'];
  const media = getStudioProject(content.graph)?.mediaAssets!;
  expect(media).toEqual(getStudioProject(saved.graph)?.mediaAssets);
  expect(manifest.media).toEqual(
    media.map(({ id, mime, byteLength: bytes, sha256 }) => ({ id, mime, bytes, sha256 })),
  );
  expect(media.map(({ data }) => data)).toEqual([
    wav.buffer.toString('base64'),
    video.buffer.toString('base64'),
  ]);
  expect(content.options).toMatchObject({
    seed: fixture.seed,
    durationSeconds: fixture.durationSeconds,
    scenarioId: fixture.scenarioId,
  });
  const altered = Buffer.from(media[0].data, 'base64');
  altered[200] ^= 0x01;
  media[0].data = altered.toString('base64');
  const changedContent = new TextEncoder().encode(JSON.stringify(content));
  const changedManifest = new TextEncoder().encode(
    JSON.stringify({
      ...manifest,
      content: {
        ...manifest.content,
        bytes: changedContent.length,
        sha256: createHash('sha256').update(changedContent).digest('hex'),
      },
    }),
  );
  const corrupted = zipSync({
    ...archive.files,
    'content.json': changedContent,
    'manifest.json': changedManifest,
  });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'changed-recording.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(corrupted),
    });
    await expect(standalone.getByRole('alert')).toContainText(
      'Studio media does not match its saved original.',
    );
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: fixture.title, exact: true })).toBeVisible();
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
    await expect(player.getByLabel('Active scenario', { exact: true })).toHaveText(
      fixture.scenarioName,
    );
    await expect(player.getByText('Live frame 31', { exact: true })).toBeVisible();
    await expect(player.getByText('Simulation 1.050 s', { exact: true })).toBeVisible();
    const film = player.getByRole('region', { name: 'Stage', exact: true }).locator('video');
    await expect
      .poll(() => sampleSwatchVideo(film))
      .toMatchObject({
        color: 'yellow',
        paused: true,
        height: 32,
        width: 48,
        duration: 1,
        volume: 0.4,
      });
    await expect.poll(async () => (await sampleSwatchVideo(film)).time).toBeCloseTo(0.85, 2);
    const sound = player.locator(':scope > audio');
    await expect
      .poll(() =>
        sound.evaluate((element: HTMLAudioElement) => ({
          paused: element.paused,
          volume: element.volume,
          duration: element.duration,
        })),
      )
      .toEqual({ paused: true, volume: 0.45, duration: 1 });
    await expect
      .poll(() => sound.evaluate((element: HTMLAudioElement) => element.currentTime))
      .toBeCloseTo(0.85, 2);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('discloses the published animation played by the reviewed Player ZIP', async ({
  context,
  browser,
  browserName,
  page,
}) => {
  const title = 'Studio · Reviewed Stage animation';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const sceneId = crypto.randomUUID();
  const privateSceneId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  const privateChannelId = crypto.randomUUID();
  const castId = crypto.randomUUID();
  const spriteId = crypto.randomUUID();
  const spanId = crypto.randomUUID();
  const privateSpanId = crypto.randomUUID();
  const opening = { id: crypto.randomUUID(), sceneId, frame: 15, name: 'Animated opening' };
  const accent = '#3abcde';
  const finalColor = '#acfe12';
  const privateColor = '#5533ef';
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };
  project.scenes.push(
    { id: sceneId, name: 'Published move', frameCount: 130 },
    { id: privateSceneId, name: 'Unpublished animation', frameCount: 60 },
  );
  project.channels.push(
    { id: channelId, sceneId, name: 'Shape lane' },
    { id: privateChannelId, sceneId: privateSceneId, name: 'Other lane' },
  );
  project.markers = [opening];
  project.cast.push({
    id: castId,
    name: 'Changing shape',
    content: { kind: 'shape', shape: 'rectangle', style: { fill: '#bb4411' } },
  });
  project.sprites.push({
    id: spriteId,
    castId,
    name: 'Moving rectangle',
    opacity: 1,
    transform: { xPx: 42, yPx: 20, widthPx: 70, heightPx: 40, rotationRad: 0 },
  });
  project.spans.push(
    { id: spanId, channelId, spriteId, firstFrame: 5, endFrame: 125 },
    { id: privateSpanId, channelId: privateChannelId, spriteId, firstFrame: 5, endFrame: 45 },
  );
  project.tracks = [
    {
      id: crypto.randomUUID(),
      spanId,
      property: 'position',
      keyframes: [
        { id: crypto.randomUUID(), frame: 0, value: { xPx: 42, yPx: 20 }, easing: 'ease-in-out' },
        { id: crypto.randomUUID(), frame: 10, value: { xPx: 157, yPx: 38 } },
      ],
    },
    {
      id: crypto.randomUUID(),
      spanId,
      property: 'color',
      keyframes: Array.from({ length: 101 }, (_, index) => ({
        id: crypto.randomUUID(),
        frame: 10 + index,
        value: index === 100 ? finalColor : accent,
      })),
    },
    {
      id: crypto.randomUUID(),
      spanId,
      property: 'scale',
      keyframes: [
        { id: crypto.randomUUID(), frame: 0, value: 0.8 },
        { id: crypto.randomUUID(), frame: 10, value: 1.25 },
      ],
    },
    {
      id: crypto.randomUUID(),
      spanId,
      property: 'rotation',
      keyframes: [{ id: crypto.randomUUID(), frame: 10, value: 0.25 }],
    },
    {
      id: crypto.randomUUID(),
      spanId,
      property: 'opacity',
      reversedSampling: true,
      keyframes: [{ id: crypto.randomUUID(), frame: 10, value: 0.65 }],
    },
    {
      id: crypto.randomUUID(),
      spanId: privateSpanId,
      property: 'color',
      keyframes: [{ id: crypto.randomUUID(), frame: 10, value: privateColor }],
    },
  ];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const traffic = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'published-animation.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog
    .getByRole('combobox', { name: 'Score start', exact: true })
    .selectOption(`marker:${opening.id}`);
  await dialog.getByLabel('Duration (seconds)', { exact: true }).fill('0.075');
  const included = await review(dialog);
  await included.getByText('Included Score scenes and timing', { exact: true }).press('Enter');
  await included.getByText('Included Stage artwork (1)', { exact: true }).press('Enter');
  await included.getByText('Rectangle · Changing shape', { exact: true }).press('Enter');
  await expect(
    included.getByText('Published move · Shape lane · Frames 5–124', { exact: true }),
  ).toBeVisible();
  const colors = included.getByRole('list', { name: 'Color keyframes', exact: true });
  await expect(colors).toHaveCount(0);
  await included.getByText('Animation tracks (5)', { exact: true }).press('Enter');
  const positions = included.getByRole('list', { name: 'Position keyframes', exact: true });
  await expect(positions.getByRole('listitem')).toHaveText([
    'Frame 5 · X 42 px · Y 20 px · Ease in and out to next key',
    'Frame 15 · X 157 px · Y 38 px',
  ]);
  const scales = included.getByRole('list', { name: 'Scale keyframes', exact: true });
  await expect(scales.getByRole('listitem')).toHaveText([
    'Frame 5 · 0.8× · Linear to next key',
    'Frame 15 · 1.25×',
  ]);
  await expect(included.getByText('Frame 15 · 0.25 rad', { exact: true })).toBeVisible();
  await expect(included.getByText('Frame 15 · 0.65', { exact: true })).toBeVisible();
  await expect(included.getByText(/^Reversed sampling/)).toBeVisible();
  await expect(colors.getByRole('listitem')).toHaveCount(100);
  await expect(colors.getByRole('listitem').first()).toHaveText(
    `Frame 15 · ${accent} · Linear to next key`,
  );
  const colorPage = included.getByRole('combobox', { name: 'Color keyframe page', exact: true });
  await colorPage.selectOption({ label: '101–101 of 101' });
  await expect(colors.getByRole('listitem')).toHaveText([`Frame 115 · ${finalColor}`]);
  await expect(included.getByText(privateColor, { exact: true })).toHaveCount(0);
  const expected = { left: '157px', top: '38px', color: 'rgb(58, 188, 222)' };

  const pose = async (viewer: Page, replay: boolean) => {
    const player = viewer.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
    await expect(sprite).toHaveCSS('left', expected.left);
    await expect(sprite).toHaveCSS('top', expected.top);
    await expect(sprite).toHaveCSS('opacity', '0.65');
    expect(await sprite.evaluate((element) => (element as HTMLElement).style.transform)).toBe(
      'rotate(0.25rad) scale(1.25)',
    );
    await expect(sprite.locator('.studio-stage-shape')).toHaveCSS(
      'background-color',
      expected.color,
    );
    if (!replay) return;
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expect(sprite).toHaveCSS('left', expected.left);
    await expect(sprite.locator('.studio-stage-shape')).toHaveCSS(
      'background-color',
      expected.color,
    );
  };
  const previewed = await preview(context, dialog, title);
  await pose(previewed.tab, false);
  await previewed.tab.close();
  const downloading = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const download = await downloading;
  const archive = await readFile((await download.path())!);
  const archiveHash = createHash('sha256').update(archive).digest('hex');
  expect(await reviewedDigest(page)).toEqual({ bytes: archive.length, hash: archiveHash });
  expect(traffic.writes).toEqual([]);

  const files = unzipSync(archive);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(content.graph)?.tracks).toEqual(project.tracks.slice(0, 5));
  const hosting = await servePackage(files, true);
  const hosted = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const audience = await hosted.newPage();
    await audience.goto(hosting.url);
    await pose(audience, true);
  } finally {
    await hosted.close();
    await hosting.close();
  }

  const shell = await servePackage(files, false);
  const offline = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const audience = await offline.newPage();
    await audience.goto(shell.url);
    const open = audience.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(offline, browserName === 'webkit');
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: archive,
    });
    await pose(audience, true);
    await expectOfflineAudience(audience, requests);
  } finally {
    await offline.close();
    await shell.close();
  }
});

test('keeps keyboard focus after enabling audio in a reviewed offline Player', async ({
  context,
  browser,
  browserName,
  page,
}) => {
  const title = 'Studio · Offline audio permission';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const wave = toneWav().buffer;
  const pcm = Buffer.concat(Array.from({ length: 10 }, () => wave.subarray(44)));
  const bytes = Buffer.concat([wave.subarray(0, 44), pcm]);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.writeUInt32LE(pcm.length, 40);
  const asset = {
    id: crypto.randomUUID(),
    kind: 'audio' as const,
    mime: 'audio/wav' as const,
    formatVersion: 1 as const,
    encoding: 'base64' as const,
    byteLength: bytes.length,
    durationMs: 10000,
    data: bytes.toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const castId = crypto.randomUUID();
  const sceneId = crypto.randomUUID();
  project.mediaAssets = [asset];
  project.cast.push({
    id: castId,
    name: 'Offline recording',
    content: { kind: 'media', assetId: asset.id },
  });
  project.scenes.push({ id: sceneId, name: 'Timed audio', frameCount: 300 });
  project.audioClips = [
    {
      id: crypto.randomUUID(),
      sceneId,
      castId,
      name: 'Opening tone',
      firstFrame: 3,
      endFrame: 300,
      volume: 0.4,
    },
  ];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const traffic = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'offline-audio-permission.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  const included = await review(dialog);
  await included
    .getByText('Included audio and video originals (1)', { exact: true })
    .press('Enter');
  await included.getByText('Offline recording · WAV audio · 10 s', { exact: true }).press('Enter');
  await expect(
    included.getByText('Timed audio · Frames 3–299 · Volume 40%', { exact: true }),
  ).toBeVisible();
  const previewed = await preview(context, dialog, title);
  await previewed.tab.close();
  const downloading = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const download = await downloading;
  const archive = await readFile((await download.path())!);
  const archiveHash = createHash('sha256').update(archive).digest('hex');
  expect(await reviewedDigest(page)).toEqual({ bytes: archive.length, hash: archiveHash });
  expect(traffic.writes).toEqual([]);
  await page.close();

  const hosting = await servePackage(unzipSync(archive), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const permission = await standalone.evaluateHandle(() => {
      let mode: 'blocked' | 'deny-retry' | 'allow-retry' = 'blocked';
      let finish: (() => void) | undefined;
      const native = HTMLMediaElement.prototype.play;
      const denied = () => new DOMException('Gesture required', 'NotAllowedError');
      HTMLMediaElement.prototype.play = function () {
        if (!(this instanceof HTMLAudioElement)) return native.call(this);
        if (mode === 'blocked') return Promise.reject(denied());
        if (mode === 'deny-retry') {
          return new Promise<void>((_, reject) => {
            finish = () => reject(denied());
          });
        }
        const played = native.call(this);
        return new Promise<void>((resolve, reject) => {
          finish = () => void played.then(resolve, reject);
        });
      };
      return {
        setMode: (next: typeof mode) => {
          mode = next;
        },
        waiting: () => finish !== undefined,
        release: () => {
          const complete = finish;
          finish = undefined;
          complete?.();
        },
      };
    });
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: archive,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const play = playerButton(player, 'Play');
    const pause = playerButton(player, 'Pause');
    const allow = playerButton(player, 'Enable media playback');
    const transport = player.getByRole('group', { name: 'Playback', exact: true });
    const status = player.getByLabel('Playback status', { exact: true });
    const audio = player.locator(':scope > audio');
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    const focusPermission = async () => {
      await open.focus();
      await standalone.keyboard.press(tab);
      await expect(allow).toBeFocused();
    };
    const activatePermission = async (result: 'deny-retry' | 'allow-retry') => {
      await permission.evaluate((gate, result) => gate.setMode(result), result);
      await standalone.keyboard.press('Enter');
      await expect.poll(() => permission.evaluate((gate) => gate.waiting())).toBe(true);
      await expect(allow).toBeFocused();
    };

    await play.press('Enter');
    await expect(status).toHaveText('Playing');
    await expect(allow).toBeVisible();
    await expect(audio).toHaveJSProperty('paused', true);
    await focusPermission();

    await activatePermission('deny-retry');
    await permission.evaluate((gate) => gate.release());
    await expect(allow).toBeFocused();
    await expect(audio).toHaveJSProperty('paused', true);
    await activatePermission('allow-retry');
    await permission.evaluate((gate) => gate.release());
    await expect(allow).toHaveCount(0);
    await expect(audio).toHaveJSProperty('paused', false);
    await expect(transport).toBeFocused();
    await expect(transport).toHaveCSS('outline-style', 'solid');
    await standalone.keyboard.press(tab);
    await expect(pause).toBeFocused();
    await standalone.keyboard.press('Enter');
    await expect(status).toHaveText('Paused');

    await playerButton(player, 'Reset').click();
    await expect(status).toHaveText('Ready');
    await permission.evaluate((gate) => gate.setMode('blocked'));
    await play.press('Enter');
    await expect(allow).toBeVisible();
    await focusPermission();
    await activatePermission('allow-retry');
    await standalone.keyboard.press(tab);
    await expect(pause).toBeFocused();
    await permission.evaluate((gate) => gate.release());
    await expect(allow).toHaveCount(0);
    await expect(pause).toBeFocused();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('preserves a published Stage frame without artwork in preview and offline Player', async ({
  browser,
  browserName,
  context,
  page,
}) => {
  const graph = blankGraph('Quiet opening on Stage');
  const project = emptyStudioProject();
  const opening = { id: crypto.randomUUID(), name: 'Opening without artwork', frameCount: 18 };
  const later = { id: crypto.randomUUID(), name: 'Unpublished artwork', frameCount: 18 };
  const stageFrame = { widthPx: 400, heightPx: 160, background: '#295a81' };
  const castId = crypto.randomUUID();
  const spriteId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  project.scenes.push(opening, later);
  project.stageFrame = stageFrame;
  project.cast.push({
    id: castId,
    name: 'Private shape',
    content: { kind: 'shape', shape: 'ellipse' },
  });
  project.sprites.push({
    id: spriteId,
    castId,
    name: 'Private shape',
    opacity: 1,
    transform: { xPx: 40, yPx: 30, widthPx: 80, heightPx: 80, rotationRad: 0 },
  });
  project.channels.push({ id: channelId, sceneId: later.id, name: 'Later artwork' });
  project.spans.push({ id: crypto.randomUUID(), channelId, spriteId, firstFrame: 0, endFrame: 18 });
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId: opening.id,
      frame: 0,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const { writes } = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'quiet-opening.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();

  async function expectFrame(stage: Locator) {
    const frame = stage.locator('[data-stage-frame]');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveCSS('background-color', 'rgb(41, 90, 129)');
    await expect(frame).toHaveCSS('width', '400px');
    await expect(frame).toHaveCSS('height', '160px');
    await expect(stage.locator('[data-sprite-id]')).toHaveCount(0);
  }

  const stage = page.locator('.studio-dock-stage');
  await expect(stage.locator(`[data-sprite-id="${spriteId}"]`)).toBeVisible();
  await playerButton(stage, 'Preview Stage').click();
  await expectFrame(stage);

  const dialog = await openExport(page);
  await expect(dialog.getByRole('checkbox', { name: opening.name, exact: true })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: later.name, exact: true })).not.toBeChecked();
  const included = await review(dialog);
  await expect(
    included.getByText(`Scenes included · ${opening.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    included.getByText('Stage frame · 400 × 160 px · Background #295a81', { exact: true }),
  ).toBeVisible();
  await expect(included.getByText(/^Included Stage artwork/)).toHaveCount(0);
  const { tab, player: previewPlayer } = await preview(context, dialog, graph.diagram.name);
  await expect(
    previewPlayer.getByRole('heading', { name: graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const digest = await reviewedDigest(page);
  const downloading = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const download = await downloading;
  const bytes = await readFile((await download.path())!);
  expect(digest).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const files = unzipSync(bytes);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(content.graph)).toMatchObject({
    stageFrame,
    scenes: [opening],
    cast: [],
    sprites: [],
    spans: [],
  });
  expect(writes).toEqual([]);
  await expectFrame(previewPlayer.getByRole('region', { name: 'Stage', exact: true }));
  await tab.close();
  await page.close();

  const hosted = await servePackage(files, true);
  const fresh = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const audience = await fresh.newPage();
    await audience.goto(hosted.url);
    await expectFrame(audience.getByRole('region', { name: 'Stage', exact: true }));
  } finally {
    await fresh.close();
    await hosted.close();
  }

  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const audienceStage = player.getByRole('region', { name: 'Stage', exact: true });
    await expectFrame(audienceStage);
    await playerButton(player, 'Play').click();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expectFrame(audienceStage);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('presents a rectangle drawn on Stage only from its Score frame in an offline Player ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  const title = 'Drawn Stage rectangle in Player';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = crypto.randomUUID();
  const firstFrame = 10;
  const frameCount = 24;
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount });
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId,
      frame: firstFrame,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'drawn-stage-rectangle.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('PageUp');
  await expect(playhead).toHaveAttribute('aria-valuenow', String(firstFrame));

  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = page.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await drawing.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await stage.locator('[data-stage-frame]').boundingBox())!;
  await page.mouse.move(x + width * 0.25, y + height * 0.25);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.625, y + height * 0.75, { steps: 6 });
  await page.mouse.up();
  await expect(drawing).toBeVisible();
  await expect(stage.locator('[data-sprite-id][data-selected="true"]')).toHaveCount(1);
  await drawing.press('Escape');
  await expect(drawing).toHaveCount(0);

  const saved = authored(await exportStudio(page));
  const [sprite] = saved.sprites;
  const [span] = saved.spans;
  expect(saved.cast).toMatchObject([
    { id: sprite.castId, name: 'Rectangle', content: { kind: 'shape', shape: 'rectangle' } },
  ]);
  expect(saved.spans).toMatchObject([{ spriteId: sprite.id, firstFrame, endFrame: frameCount }]);
  const stageSprite = stage.locator(`[data-sprite-id="${sprite.id}"]`);
  await expect(stageSprite).toHaveAttribute('data-span-id', span.id);
  await expect(stageSprite).toHaveAttribute('data-selected', 'true');
  await expect(stageSprite).toHaveCSS('outline-style', 'solid');
  const selectSprite = stageSprite.getByRole('button', {
    name: 'Select sprite Rectangle',
    exact: true,
  });
  await expect(selectSprite).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('region', { name: 'Cast panel', exact: true }).getByRole('button', {
      name: 'Rectangle',
      exact: true,
    }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(score.locator(`[data-span-id="${span.id}"]`).getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('textbox', { name: 'Sprite name', exact: true })).toHaveValue(
    'Rectangle',
  );
  const { xPx, yPx, widthPx, heightPx } = sprite.transform;
  for (const [actual, expected] of [
    [xPx, 80],
    [yPx, 45],
    [widthPx, 120],
    [heightPx, 90],
  ]) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(2);
  }
  const stagePreview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await stagePreview.click();
  await expect(stageSprite).toHaveAttribute('data-selected', 'false');
  await expect(selectSprite).toHaveCount(0);
  await stagePreview.click();
  await expect(stageSprite).toHaveAttribute('data-selected', 'true');
  await expect(selectSprite).toHaveAttribute('aria-pressed', 'true');

  const archive = await downloadPackage(page);
  const published = getStudioProject(
    (JSON.parse(new TextDecoder().decode(archive.files['content.json'])) as StudioPlayerContent)
      .graph,
  );
  expect(published).toMatchObject({ cast: saved.cast, sprites: saved.sprites, spans: saved.spans });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const audienceStage = player.getByRole('region', { name: 'Stage', exact: true });
    const artwork = audienceStage.locator(`[data-sprite-id="${sprite.id}"]`);
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(artwork).toHaveCount(0);

    await playerButton(player, 'Play').click();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(player.getByText(`Live frame ${firstFrame}`, { exact: true })).toBeVisible();
    await expect(artwork).toBeVisible();
    await expect(artwork).toHaveAttribute('data-span-id', span.id);
    await expect(artwork).toHaveAttribute('data-selected', 'false');
    await expect(artwork).toHaveCSS('left', `${xPx}px`);
    await expect(artwork).toHaveCSS('top', `${yPx}px`);
    await expect(artwork).toHaveCSS('width', `${widthPx}px`);
    await expect(artwork).toHaveCSS('height', `${heightPx}px`);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('composites overlapping artwork by active Score channel in Studio and the offline Player', async ({
  browser,
  browserName,
  page,
}) => {
  const title = 'Score controls Stage depth';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = crypto.randomUUID();
  const frameCount = 18;
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount });
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };
  project.stageLayerOrder = 'score';
  const channels = ['Background', 'Lower layer', 'Main layer', 'Foreground'].map((name) => ({
    id: crypto.randomUUID(),
    sceneId,
    name,
  }));
  project.channels.push(...channels);
  const [background, lower, main, foreground] = channels;

  function addRectangle(name: string, fill: string, xPx: number) {
    const castId = crypto.randomUUID();
    const id = crypto.randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id,
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx: 35, widthPx: 150, heightPx: 110, rotationRad: 0 },
    });
    return id;
  }

  const red = addRectangle('Red rectangle', '#d02030', 40);
  const blue = addRectangle('Blue rectangle', '#2070d0', 65);
  const redPixel = [208, 32, 48, 255];
  const bluePixel = [32, 112, 208, 255];
  const redEarly = {
    id: crypto.randomUUID(),
    spriteId: red,
    channelId: foreground.id,
    firstFrame: 0,
    endFrame: 6,
  };
  const lateFrame = 12;
  project.spans.push(
    redEarly,
    {
      id: crypto.randomUUID(),
      spriteId: red,
      channelId: background.id,
      firstFrame: 6,
      endFrame: lateFrame,
    },
    {
      id: crypto.randomUUID(),
      spriteId: red,
      channelId: foreground.id,
      firstFrame: lateFrame,
      endFrame: frameCount,
    },
    {
      id: crypto.randomUUID(),
      spriteId: blue,
      channelId: main.id,
      firstFrame: 0,
      endFrame: frameCount,
    },
  );
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId,
      frame: lateFrame,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };

  async function centerPixel(viewport: Locator) {
    const frame = viewport.locator('[data-stage-frame]');
    const [viewportBounds, frameBounds] = await Promise.all([
      viewport.boundingBox(),
      frame.boundingBox(),
    ]);
    const x = Math.round(frameBounds!.x + frameBounds!.width / 2 - viewportBounds!.x);
    const y = Math.round(frameBounds!.y + frameBounds!.height / 2 - viewportBounds!.y);
    const screenshot = await viewport.screenshot({ scale: 'css' });
    return viewport.page().evaluate(
      async ({ base64, x, y }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return [...context.getImageData(x, y, 1, 1).data];
      },
      { base64: screenshot.toString('base64'), x, y },
    );
  }

  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-stage-depth.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const stage = page.locator('.studio-stage .studio-stage-viewport');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const stageSettings = page.getByRole('button', { name: 'Stage settings', exact: true });
  const layerMode = page.getByRole('combobox', { name: 'Stage layer order mode', exact: true });

  await ruler.press('Home');
  await expect.poll(() => centerPixel(stage)).toEqual(redPixel);
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await expect.poll(() => centerPixel(stage)).toEqual(bluePixel);

  await ruler.press('Home');
  const earlySpan = score.locator(`[data-span-id="${redEarly.id}"]`).getByRole('button');
  const destination = score.locator(`[data-channel-id="${lower.id}"]`);
  await destination.scrollIntoViewIfNeeded();
  await earlySpan.scrollIntoViewIfNeeded();
  const from = (await earlySpan.boundingBox())!;
  const x = from.x + from.width / 2;
  await page.mouse.move(x, from.y + from.height / 2);
  await page.mouse.down();
  const to = (await destination.boundingBox())!;
  await page.mouse.move(x, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(
    destination.getByRole('button', {
      name: 'Red rectangle, Lower layer, frames 0 through 5',
      exact: true,
    }),
  ).toBeVisible();
  await expect.poll(() => centerPixel(stage)).toEqual(bluePixel);
  await ruler.press('End');
  await expect.poll(() => centerPixel(stage)).toEqual(redPixel);

  await stageSettings.click();
  await expect(layerMode).toHaveValue('score');
  await layerMode.selectOption({ label: 'Saved sprite order' });
  await expect.poll(() => centerPixel(stage)).toEqual(bluePixel);
  await layerMode.selectOption({ label: 'Score channels' });
  await expect.poll(() => centerPixel(stage)).toEqual(redPixel);

  const saved = authored(await exportStudio(page));
  expect(saved).toMatchObject({ stageLayerOrder: 'score', sprites: project.sprites });
  expect(saved.spans).toEqual([{ ...redEarly, channelId: lower.id }, ...project.spans.slice(1)]);
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await stageSettings.click();
  await expect(layerMode).toHaveValue('score');
  await ruler.press('Home');
  await expect.poll(() => centerPixel(stage)).toEqual(bluePixel);

  const archive = await downloadPackage(page);
  const published = getStudioProject(
    (JSON.parse(new TextDecoder().decode(archive.files['content.json'])) as StudioPlayerContent)
      .graph,
  );
  expect(published).toMatchObject({
    stageLayerOrder: 'score',
    sprites: saved.sprites,
    spans: saved.spans,
  });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player
      .getByRole('region', { name: 'Stage', exact: true })
      .locator('.studio-stage-viewport');
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect.poll(() => centerPixel(stage)).toEqual(bluePixel);
    await playerButton(player, 'Play').click();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(player.getByText(`Live frame ${lateFrame}`, { exact: true })).toBeVisible();
    await expect.poll(() => centerPixel(stage)).toEqual(redPixel);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('preserves authored layers and clipped interactive Stage artwork in a local Player ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  const envelope = JSON.parse(await readFile(framedStage, 'utf8')) as StudioEnvelope;
  const title = 'Studio · Framed and layered Stage';
  envelope.graph.diagram.name = title;
  const project = getStudioProject(envelope.graph)!;
  const sceneId = project.scenes[0].id;
  const markerId = crypto.randomUUID();
  project.stageFrame = { widthPx: 280, heightPx: 360, background: '#dddddd' };
  project.cast = [];
  project.sprites = [];
  project.spans = [];
  delete project.behaviorInstances;
  project.markers = [{ id: markerId, sceneId, frame: 35, name: 'Detail' }];
  project.cues = [
    { id: crypto.randomUUID(), sceneId, frame: 35, action: { kind: 'wait', signal: 'stay' } },
  ];
  function sprite(
    name: string,
    content: CastContent,
    [xPx, yPx, widthPx, heightPx]: [number, number, number, number],
    opacity = 1,
  ) {
    const castId = crypto.randomUUID();
    const id = crypto.randomUUID();
    project.cast.push({ id: castId, name, content });
    project.sprites.push({
      id,
      castId,
      name,
      opacity,
      transform: { xPx, yPx, widthPx, heightPx, rotationRad: 0 },
    });
    return id;
  }
  const shape = (fill: string): CastContent => ({
    kind: 'shape',
    shape: 'rectangle',
    style: { fill },
  });
  const button = (text: string): CastContent => ({
    kind: 'button',
    text,
    action: { kind: 'goto', markerId },
  });
  const red = sprite('Red rectangle', shape('#d02030'), [20, 105, 120, 75]);
  const blue = sprite('Blue rectangle', shape('#2070d0'), [75, 110, 110, 65]);
  sprite('Crossing rectangle', shape('#27b168'), [238, 199, 100, 46]);
  sprite('Visible control', button('See detail'), [20, 22, 105, 44]);
  const hidden = sprite('Offstage control', button('Beyond frame'), [300, 22, 100, 44]);
  sprite('Edge control', button('At the edge'), [236, 22, 90, 44]);
  const caption = (text: string): CastContent => ({ kind: 'text', text });
  sprite('Visible text', caption('Visible caption'), [20, 275, 160, 40]);
  sprite('Crossing text', caption('Partly clipped caption'), [240, 275, 120, 55]);
  sprite('Offstage text', caption('Fully clipped caption'), [300, 295, 160, 40]);
  sprite('Transparent text', caption('Transparent caption'), [20, 325, 160, 30], 0);

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'framed-layered-stage.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const editStage = page.locator('.studio-stage-viewport');
  await editStage
    .getByRole('button', { name: 'Select sprite Red rectangle', exact: true })
    .press('Enter');
  const layers = page.getByRole('group', { name: 'Stage layer order', exact: true });
  await layers.getByRole('button', { name: 'Bring to front', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();
  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(published.graph)!.sprites.at(-1)?.id).toBe(red);

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 360, height: 800 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    expect(
      await standalone.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);

    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const viewport = stage.locator('.studio-stage-viewport');
    const frame = viewport.locator('[data-stage-frame]');
    await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
    const sprites = viewport.locator('[data-sprite-id]');
    await expect(sprites.last()).toHaveAttribute('data-sprite-id', red);
    await expect(viewport.locator(`[data-sprite-id="${blue}"]`)).toBeVisible();
    await expect(frame).toHaveCSS('background-color', 'rgb(221, 221, 221)');
    const [stageBounds, frameBounds] = await Promise.all([
      viewport.boundingBox(),
      frame.boundingBox(),
    ]);
    expect(stageBounds).not.toBeNull();
    expect(frameBounds).not.toBeNull();
    const zoom = frameBounds!.width / project.stageFrame.widthPx;
    const points = [
      [100, 133],
      [264, 220],
      [288, 220],
    ].map(([x, y]) => ({
      x: Math.round(frameBounds!.x - stageBounds!.x + x * zoom),
      y: Math.round(frameBounds!.y - stageBounds!.y + y * zoom),
    }));
    expect(points[2].x).toBeLessThan(stageBounds!.width);
    const screenshot = await viewport.screenshot({ scale: 'css' });
    const [overlap, inside, outside] = await standalone.evaluate(
      async ({ base64, points }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data]);
      },
      { base64: screenshot.toString('base64'), points },
    );
    expect(overlap).toEqual([208, 32, 48, 255]);
    expect(inside).toEqual([39, 177, 104, 255]);
    expect(outside[3]).toBe(255);
    expect(outside).not.toEqual(inside);

    const artwork = await stage.getByRole('group', { name: 'Stage artwork' }).ariaSnapshot();
    expect(artwork).toContain('Visible caption');
    expect(artwork).toContain('Partly clipped caption');
    expect(artwork).not.toContain('Fully clipped caption');
    expect(artwork).not.toContain('Transparent caption');

    const visible = playerButton(stage, 'See detail');
    const edge = playerButton(stage, 'At the edge');
    await expect(visible).toBeEnabled();
    await expect(edge).toBeEnabled();
    await expect(playerButton(stage, 'Beyond frame')).toHaveCount(0);
    await expect(viewport.locator(`[data-sprite-id="${hidden}"] button`)).toHaveAttribute(
      'inert',
      '',
    );
    await visible.focus();
    await standalone.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(edge).toBeFocused();
    await edge.press('Enter');
    const detail = player.getByText('Live frame 35', { exact: true });
    await expect(detail).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await playerButton(player, 'Pause').tap();
    await playerButton(player, 'Reset').tap();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await edge.tap({ position: { x: 8, y: 15 } });
    await expect(detail).toBeVisible();
    await playerButton(player, 'Reset').tap();
    await visible.click();
    await expect(detail).toBeVisible();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('shows visible keyboard focus for an overlapped Stage action in an offline Player', async ({
  browser,
  browserName,
  page,
}) => {
  const graph = blankGraph('Overlapping Stage controls');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 60 });
  project.markers = [{ id: markerId, sceneId, frame: 15, name: 'Detail' }];
  project.cues = [
    { id: crypto.randomUUID(), sceneId, frame: 15, action: { kind: 'wait', signal: 'stay' } },
  ];
  project.stageFrame = { widthPx: 240, heightPx: 120, background: '#ffffff' };
  const button = (text: string): CastContent => ({
    kind: 'button',
    text,
    action: { kind: 'goto', markerId },
  });
  const place = (
    name: string,
    content: CastContent,
    [xPx, yPx, widthPx, heightPx]: [number, number, number, number],
  ) => {
    const castId = crypto.randomUUID();
    project.cast.push({ id: castId, name, content });
    project.sprites.push({
      id: crypto.randomUUID(),
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx, widthPx, heightPx, rotationRad: 0 },
    });
  };
  place('Read details', button('Read details'), [20, 10, 90, 44]);
  place('Go to detail', button('Go to detail'), [20, 67, 90, 32]);
  place(
    'Foreground',
    { kind: 'shape', shape: 'rectangle', style: { fill: '#b82861' } },
    [12, 59, 106, 48],
  );
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'overlapping-stage-controls.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const { files, bytes } = await downloadPackage(page);
  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'stage-focus.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const viewport = stage.locator('.studio-stage-viewport');
    const first = playerButton(stage, 'Read details');
    const covered = playerButton(stage, 'Go to detail');
    const samplePaint = async () => {
      const [surface, action] = await Promise.all([viewport.boundingBox(), covered.boundingBox()]);
      const y = Math.floor(action!.y - surface!.y + action!.height / 2);
      const points = [action!.width / 2, 1, 2, 3, 4].map((offset) => ({
        x: Math.ceil(action!.x - surface!.x + offset),
        y,
      }));
      const screenshot = await viewport.screenshot({ scale: 'css' });
      return standalone.evaluate(
        async ({ base64, points }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data]);
        },
        { base64: screenshot.toString('base64'), points },
      );
    };
    const foreground = [184, 40, 97, 255];
    expect(await samplePaint()).toEqual(Array(5).fill(foreground));
    await first.focus();
    await standalone.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(covered).toBeFocused();
    const focusName = stage.getByText('Focused action: Go to detail', { exact: true });
    const [center, ...rim] = await samplePaint();
    expect(rim).not.toEqual(Array(4).fill(foreground));
    expect(center).toEqual(foreground);
    await expect(focusName).toBeVisible();
    await standalone.setViewportSize({ width: 844, height: 390 });
    await expect(covered).toBeFocused();
    await expect(focusName).toBeVisible();
    await standalone.keyboard.press('Enter');
    await expect(player.getByText('Live frame 15', { exact: true })).toBeVisible();
    await standalone.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(focusName).toBeHidden();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('recovers keyboard focus when a Stage button hides during an offline Player activation', async ({
  browser,
  browserName,
  page,
}) => {
  const graph = blankGraph('Stage keyboard recovery');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const sceneId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 60 });
  project.stageFrame = { widthPx: 240, heightPx: 120, background: '#ffffff' };
  project.cues = [0, 10, 20, 30].map((frame) => ({
    id: crypto.randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: 'stay' },
  }));

  const addButton = (text: string, xPx: number, frame: number, yPx = 24) => {
    const spriteId = crypto.randomUUID();
    const castId = crypto.randomUUID();
    const spanId = crypto.randomUUID();
    const channelId = crypto.randomUUID();
    const markerId = crypto.randomUUID();
    project.cast.push({
      id: castId,
      name: text,
      content: { kind: 'button', text, action: { kind: 'goto', markerId } },
    });
    project.sprites.push({
      id: spriteId,
      castId,
      name: text,
      opacity: 1,
      transform: { xPx, yPx, widthPx: 94, heightPx: 42, rotationRad: 0 },
    });
    project.channels.push({ id: channelId, sceneId, name: text });
    project.spans.push({ id: spanId, spriteId, channelId, firstFrame: 0, endFrame: 55 });
    (project.markers ??= []).push({ id: markerId, sceneId, frame, name: text });
    return { spriteId, spanId };
  };
  const fade = addButton('Fade control', 18, 10);
  const move = addButton('Move control', 128, 20);
  const fadeStage = addButton('Fade Stage', 18, 30, 72);
  project.transitionPoints = [
    { id: crypto.randomUUID(), sceneId, frame: 24, durationFrames: 6, kind: 'fadeOut' },
  ];
  project.tracks = [
    {
      id: crypto.randomUUID(),
      spanId: fade.spanId,
      property: 'opacity',
      keyframes: [
        { id: crypto.randomUUID(), frame: 0, value: 1 },
        { id: crypto.randomUUID(), frame: 10, value: 0 },
      ],
    },
    {
      id: crypto.randomUUID(),
      spanId: move.spanId,
      property: 'position',
      keyframes: [
        { id: crypto.randomUUID(), frame: 0, value: { xPx: 128, yPx: 24 } },
        { id: crypto.randomUUID(), frame: 10, value: { xPx: 128, yPx: 24 } },
        { id: crypto.randomUUID(), frame: 20, value: { xPx: 300, yPx: 24 } },
      ],
    },
    {
      id: crypto.randomUUID(),
      spanId: fadeStage.spanId,
      property: 'opacity',
      keyframes: [
        { id: crypto.randomUUID(), frame: 0, value: 1 },
        { id: crypto.randomUUID(), frame: 10, value: 0 },
        { id: crypto.randomUUID(), frame: 20, value: 0 },
        { id: crypto.randomUUID(), frame: 24, value: 1 },
      ],
    },
  ];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-keyboard-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const { files, bytes } = await downloadPackage(page);
  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'stage-focus.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const artwork = stage.getByRole('group', { name: 'Stage artwork', exact: true });
    const first = playerButton(stage, 'Fade control');
    const next = playerButton(stage, 'Move control');
    const sprite = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);

    await playerButton(player, 'Play').click();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await playerButton(player, 'Pause').click();
    await expect(player.getByLabel('Playback status')).toHaveText('Paused');
    await first.focus();
    await standalone.keyboard.press('Enter');
    await expect(player.getByText('Live frame 10', { exact: true })).toBeVisible();
    await expect(sprite(fade.spriteId)).toHaveAttribute('data-span-id', fade.spanId);
    await expect(sprite(fade.spriteId)).toHaveAttribute('inert', '');
    await expect(sprite(fade.spriteId)).toHaveCSS('opacity', '0');
    await expect(next).toBeFocused();
    await expect(stage).toHaveCSS('outline-style', 'none');

    await standalone.keyboard.press('Enter');
    await expect(player.getByText('Live frame 20', { exact: true })).toBeVisible();
    await expect(sprite(move.spriteId)).toHaveAttribute('data-span-id', move.spanId);
    await expect(sprite(move.spriteId)).toHaveAttribute('inert', '');
    await expect(sprite(move.spriteId)).toHaveCSS('left', '300px');
    await expect(artwork).toBeFocused();
    await expect(stage).toHaveCSS('outline-style', 'solid');

    const reset = playerButton(player, 'Reset');
    await reset.click();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await playerButton(stage, 'Fade Stage').press('Enter');
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(stage.locator('.studio-stage-artwork')).toHaveAttribute('inert', '');
    await expect(stage.locator('.studio-stage-artwork')).toHaveCSS('opacity', '0');
    await expect(sprite(fadeStage.spriteId)).toHaveCSS('opacity', '1');
    await expect(stage).toBeFocused();
    await expect(stage).toHaveCSS('outline-style', 'solid');

    await reset.click();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await first.evaluate((button) => {
      // Move focus outside Stage before the Worker confirms the activation.
      button.addEventListener(
        'click',
        () => document.querySelector<HTMLElement>('input[type=file]')?.focus(),
        { once: true },
      );
    });
    await first.press('Enter');
    await expect(player.getByText('Live frame 10', { exact: true })).toBeVisible();
    await expect(open).toBeFocused();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('exports explicitly chosen Chart content for a saved Explain viewport', async ({
  browser,
  context,
  page,
}, testInfo) => {
  const {
    envelope,
    step,
    intake,
    review: reviewNode,
    caption,
    handoff,
    privateNode,
    privateLink,
  } = selectedChartPackageFixture();
  const { graph } = envelope;
  const highlightedStep = {
    ...step,
    id: crypto.randomUUID(),
    title: 'Highlight the handoff',
    view: undefined,
    edgeIds: [handoff.id],
  };
  getStudioProject(graph)!.explainSteps!.push(highlightedStep);
  const { writes } = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'selected-chart-content.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();

  const dialog = await openExport(page);
  await dialog.getByRole('checkbox', { name: step.title, exact: true }).check();
  await playerButton(dialog, 'Review package').click();
  await expect(dialog.getByRole('alert')).toContainText(`${step.title}” uses a saved Chart view`);
  await expect(playerButton(dialog, 'Download Player package')).toHaveCount(0);

  const chooseChart = dialog.getByText('Additional Chart content', { exact: true });
  await chooseChart.press('Enter');
  const publicContext = dialog.getByRole('checkbox', { name: caption.title, exact: true });
  const publicLink = dialog.getByRole('checkbox', {
    name: 'Handoff · Intake → Review',
    exact: true,
  });
  await dialog.getByRole('searchbox', { name: 'Search Chart nodes' }).fill('public context');
  await publicContext.press('Space');
  await publicLink.check();
  await review(dialog);
  await playerButton(dialog, 'Change selection').click();
  await chooseChart.click();
  await expect(publicContext).toBeChecked();
  await expect(publicLink).toBeChecked();
  await dialog.getByRole('checkbox', { name: highlightedStep.title, exact: true }).check();

  const reviewed = await review(dialog);
  await reviewed.getByText('Explain steps and Explore controls', { exact: true }).click();
  await expect(reviewed.getByText('Chart view · Saved 2D viewport', { exact: true })).toBeVisible();
  const highlightSummary = reviewed.getByText('Chart highlights', { exact: true });
  await expect(highlightSummary).toBeVisible();
  await highlightSummary.press('Enter');
  await expect(
    reviewed.getByRole('list', { name: 'Chart highlights', exact: true }).getByRole('listitem'),
  ).toHaveText(['Node · Intake', 'Node · Review', 'Connection · Handoff · Intake → Review']);
  await reviewed.getByText('Included Chart content', { exact: true }).click();
  const listedNodes = reviewed.getByRole('list', { name: 'Included Chart nodes', exact: true });
  await expect(listedNodes.getByRole('listitem')).toHaveText(
    [intake, reviewNode, caption].map(({ title, id }) => `${title} · ${id}`),
  );
  const listedEdges = reviewed.getByRole('list', {
    name: 'Included Chart connections',
    exact: true,
  });
  await expect(listedEdges.getByRole('listitem')).toHaveText([
    `Handoff · Intake → Review · ${handoff.id}`,
  ]);

  const checkPlayer = async (player: Locator) => {
    await expect(player.getByRole('heading', { name: step.title, exact: true })).toBeVisible();
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    await expect(charts.getByRole('img', { name: 'Chart diagram' })).toHaveAttribute(
      'viewBox',
      /^24 12 /,
    );
    await expect(charts.locator('[data-node-id]')).toHaveCount(3);
    await expect(charts.locator(`[data-edge-id="${handoff.id}"]`)).toBeVisible();
    await expect(charts.locator('[data-highlighted="true"]')).toHaveCount(0);
    await player
      .getByRole('combobox', { name: 'Explain step', exact: true })
      .selectOption({ label: highlightedStep.title });
    await expect(charts.locator('[data-node-id][data-highlighted="true"]')).toHaveText([
      /Intake/,
      /Review/,
    ]);
    await expect(charts.locator('[data-edge-id][data-highlighted="true"]')).toHaveAttribute(
      'data-edge-id',
      handoff.id,
    );
  };
  const audience = await preview(context, dialog, graph.diagram.name);
  await checkPlayer(audience.player);
  const previewHash = await reviewedDigest(page);
  await audience.tab.close();

  const pending = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const archive = await pending;
  const bytes = await readFile((await archive.path())!);
  expect(previewHash).toEqual({
    bytes: bytes.length,
    hash: createHash('sha256').update(bytes).digest('hex'),
  });
  const files = unzipSync(bytes);
  const content = Buffer.from(files['content.json']).toString('utf8');
  expect(content).not.toContain(privateNode.title);
  expect(content).not.toContain(privateLink.label);
  expect((JSON.parse(content) as StudioPlayerContent).graph.edges.map(({ id }) => id)).toEqual([
    handoff.id,
  ]);
  expect(writes).toEqual([]);

  const zipPath = testInfo.outputPath(archive.suggestedFilename());
  await writeFile(zipPath, bytes);
  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 900 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, true);
    await open.setInputFiles(zipPath);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await checkPlayer(player);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('publishes the new Chart source of an existing sprite in offline Player', async ({
  browser,
  page,
}, testInfo) => {
  const graph = blankGraph('Publish the new Stage link');
  const original = newNode(graph.diagram.id, { title: 'Private draft' });
  const published = newNode(graph.diagram.id, { title: 'Public answer' });
  graph.nodes.push(original, published);
  const project = emptyStudioProject();
  const sceneId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  const castId = crypto.randomUUID();
  const spriteId = crypto.randomUUID();
  const spanId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 48 });
  project.channels.push({ id: channelId, sceneId, name: 'Artwork' });
  project.cast.push({ id: castId, name: 'Published chart', content: { kind: 'chartNode' } });
  project.sprites.push({
    id: spriteId,
    nodeId: original.id,
    castId,
    name: 'Published sprite',
    opacity: 1,
    transform: { xPx: 40, yPx: 30, widthPx: 200, heightPx: 70, rotationRad: 0 },
  });
  project.spans.push({ id: spanId, channelId, spriteId, firstFrame: 0, endFrame: 48 });
  project.stageFrame = { widthPx: 360, heightPx: 180, background: '#ffffff' };
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-relink-package.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await page.getByRole('button', { name: 'Select sprite Published sprite', exact: true }).click();
  const chooser = page.getByRole('combobox', { name: 'Linked Chart node', exact: true });
  await chooser.selectOption(published.id);
  await expect(chooser).toHaveValue(published.id);
  const archive = await downloadPackage(page);
  const content = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const projected = getStudioProject(content.graph)!;
  expect(content.graph.nodes.map(({ id }) => id)).toEqual([published.id]);
  expect(projected.sprites).toEqual([{ ...project.sprites[0], nodeId: published.id }]);
  expect(projected.spans).toEqual(project.spans);

  const zipPath = testInfo.outputPath(archive.name);
  await writeFile(zipPath, archive.bytes);
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, true);
    await open.setInputFiles(zipPath);
    const stage = standalone.getByRole('region', { name: 'Stage', exact: true });
    await expect(stage.getByText(published.title, { exact: true })).toBeVisible();
    await expect(stage.getByText(original.title, { exact: true })).toHaveCount(0);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('publishes a Chart marker created in Inspector and activates it in an offline Player ZIP', async ({
  browser,
  page,
}, testInfo) => {
  const envelope = JSON.parse(await readFile(framedStage, 'utf8')) as StudioEnvelope;
  const title = 'Studio · Chart to Score marker';
  const targetSceneName = 'Review details';
  const stepTitle = 'Follow the review process';
  envelope.graph.diagram.name = title;
  const project = getStudioProject(envelope.graph)!;
  const [intake, review] = envelope.graph.nodes;
  delete project.behaviorInstances;
  delete envelope.graph.diagram.settings.behaviors;
  const [firstScene] = project.scenes;
  const targetScene = { id: crypto.randomUUID(), name: targetSceneName, frameCount: 60 };
  project.scenes.push(targetScene);
  const start = { id: crypto.randomUUID(), sceneId: firstScene.id, frame: 0, name: 'Start' };
  const targetFrame = 35;
  project.markers = [start];
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId: targetScene.id,
      frame: targetFrame,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  const resultsLabel = 'Review result';
  const detailsChannel = { id: crypto.randomUUID(), sceneId: targetScene.id, name: 'Results' };
  project.channels.push(detailsChannel);
  const castId = crypto.randomUUID();
  const spriteId = crypto.randomUUID();
  project.cast.push({
    id: castId,
    name: resultsLabel,
    content: { kind: 'text', text: resultsLabel },
  });
  project.sprites.push({
    id: spriteId,
    castId,
    name: resultsLabel,
    opacity: 1,
    transform: { xPx: 80, yPx: 120, widthPx: 200, heightPx: 80, rotationRad: 0 },
  });
  project.spans.push({
    id: crypto.randomUUID(),
    channelId: detailsChannel.id,
    spriteId,
    firstFrame: targetFrame,
    endFrame: targetScene.frameCount,
  });
  const stepId = crypto.randomUUID();
  project.explainSteps = [
    {
      id: stepId,
      title: stepTitle,
      instruction: 'Open the marker from the Intake node.',
      nodeIds: [intake.id, review.id],
      edgeIds: [],
      score: { markerId: start.id, mode: 'reset' },
      pauseForExperiment: true,
    },
  ];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-to-score-marker.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score
    .getByRole('combobox', { name: 'Scene to edit', exact: true })
    .selectOption(targetScene.id);
  const chartsEditor = page.locator('.studio-charts');
  await chartsEditor.getByRole('button', { name: /^fit view$/i }).click();
  await chartsEditor.locator(`.react-flow__node[data-id="${intake.id}"]`).click();
  const inspector = page.getByRole('region', {
    name: `Behaviors for ${intake.title}`,
    exact: true,
  });
  await inspector
    .getByRole('combobox', { name: 'Go to marker', exact: true })
    .selectOption({ label: 'Create marker at playhead…' });
  const addMarker = page.getByRole('dialog', { name: `Add and link marker · ${targetSceneName}` });
  await addMarker.getByLabel('Marker name', { exact: true }).fill('Details');
  await addMarker.getByLabel('Marker frame', { exact: true }).fill(String(targetFrame));
  await addMarker.getByRole('button', { name: 'Add marker', exact: true }).click();
  await expect(addMarker).toBeHidden();
  const saved = authored(await exportStudio(page));
  const target = saved.markers!.find(({ name }) => name === 'Details')!;
  const [binding] = saved.chartBindings!;
  expect(target).toMatchObject({ sceneId: targetScene.id, frame: targetFrame });
  expect(binding).toMatchObject({
    nodeId: intake.id,
    action: { kind: 'goto', markerId: target.id },
  });

  const archive = await downloadPackage(page, { explainSteps: [stepTitle] });
  const zipPath = testInfo.outputPath(archive.name);
  await writeFile(zipPath, archive.bytes);
  await page.close();
  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const publishedProject = getStudioProject(published.graph)!;
  expect(publishedProject.chartBindings).toEqual([binding]);
  expect(publishedProject.scenes).toEqual([firstScene, targetScene]);
  expect(publishedProject.markers).toContainEqual(target);

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    // Block network requests without blocking local File and Blob reads in WebKit.
    const requests: string[] = [];
    viewer.on('request', (request) => {
      if (/^https?:/i.test(request.url())) requests.push(request.url());
    });
    await viewer.route(/^https?:/, (route) => route.abort());
    await open.setInputFiles(zipPath);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    const activation = playerButton(charts, `Activate Chart node ${intake.title}`);
    const decorative = charts.locator(`[data-node-id="${review.id}"]`);
    const status = player.getByLabel('Playback status', { exact: true });
    const liveScene = player.getByLabel('Live scene', { exact: true });
    const detail = player.getByText('Live frame 35', { exact: true });
    const artwork = player
      .getByRole('region', { name: 'Stage', exact: true })
      .getByText(resultsLabel, { exact: true });

    await expect(decorative).toBeVisible();
    await expect(playerButton(charts, `Activate Chart node ${review.title}`)).toHaveCount(0);
    await decorative.locator('rect').tap({ position: { x: 6, y: 6 } });
    await expect(status).toHaveText('Ready');
    await expect(liveScene).toHaveText(firstScene.name);
    await expect(artwork).toHaveCount(0);
    await expect(activation).toBeEnabled();
    await activation.tap();
    await expect(liveScene).toHaveText(targetSceneName);
    await expect(detail).toBeVisible();
    await expect(artwork).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();

    await playerButton(player, 'Pause').tap();
    await expect(status).toHaveText('Paused');
    await playerButton(player, 'Verify replay').tap();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expect(liveScene).toHaveText(targetSceneName);
    await expect(detail).toBeVisible();

    await playerButton(player, 'Explain').click();
    const step = player.getByRole('region', { name: 'Current Explain step', exact: true });
    const selectedStep = player.getByRole('combobox', { name: 'Explain step', exact: true });
    await expect(step.getByRole('heading', { name: stepTitle, exact: true })).toBeVisible();
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible();
    await expect(liveScene).toHaveText(firstScene.name);
    await expect(artwork).toHaveCount(0);
    await expect(activation).toBeEnabled();
    await activation.focus();
    await expect(activation).toBeFocused();
    await activation.press('Enter');
    await expect(liveScene).toHaveText(targetSceneName);
    await expect(detail).toBeVisible();
    await expect(artwork).toBeVisible();
    await expect(selectedStep).toHaveValue(stepId);
    await expect(step.getByRole('heading', { name: stepTitle, exact: true })).toBeVisible();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('activates a tiny overlapped Chart node from the text view in the reviewed offline ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  const envelope = JSON.parse(await readFile(framedStage, 'utf8')) as StudioEnvelope;
  const title = 'Studio · Chart actions in overlapping artwork';
  envelope.graph.diagram.name = title;
  const project = getStudioProject(envelope.graph)!;
  delete project.behaviorInstances;
  delete envelope.graph.diagram.settings.behaviors;
  const [intake, review] = envelope.graph.nodes;
  Object.assign(review, { x: intake.x, y: intake.y, width: intake.width, height: intake.height });
  const distantId = crypto.randomUUID();
  envelope.graph.nodes.push({
    ...review,
    id: distantId,
    title: 'Distant reference',
    x: intake.x + 4_500,
  });
  const step = {
    id: crypto.randomUUID(),
    title: 'Read the complete Chart',
    instruction: '',
    nodeIds: [intake.id, review.id, distantId],
    edgeIds: [],
    pauseForExperiment: false,
  };
  project.explainSteps = [step];
  const destination = {
    id: crypto.randomUUID(),
    sceneId: project.scenes[0].id,
    frame: 35,
    name: 'Details',
  };
  project.markers = [destination];
  project.cues = [
    {
      id: crypto.randomUUID(),
      sceneId: destination.sceneId,
      frame: destination.frame,
      action: { kind: 'wait', signal: 'stay' },
    },
  ];
  project.chartBindings = [
    {
      id: crypto.randomUUID(),
      nodeId: intake.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId: destination.id },
    },
  ];

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'overlapping-chart-actions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const archive = await downloadPackage(page, { explainSteps: [step.title] });
  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  expect(published.graph.nodes.map(({ id }) => id)).toEqual(step.nodeIds);
  await page.close();
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const startup = await delayPlayerAcknowledgement(standalone, 'studio-state');
    const activations = await standalone.evaluateHandle(() => {
      const inputs: string[] = [];
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        message: StudioWorkerCommand,
        transfer?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (
          message?.kind === 'studio-activation-command' &&
          message.intent?.kind === 'chart-activate'
        )
          inputs.push(message.intent.nodeId);
        Reflect.apply(send, this, [message, transfer]);
      };
      return inputs;
    });
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });

    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    const actionName = `Activate Chart node ${intake.title}`;
    const diagramAction = playerButton(charts.locator('.standalone-chart-frame'), actionName);
    await expect(diagramAction).toBeEnabled();
    await diagramAction.scrollIntoViewIfNeeded();
    const point = await diagramAction.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const center = { x: x + width / 2, y: y + height / 2 };
      const painted = document
        .elementsFromPoint(center.x, center.y)
        .map((element) => element.closest('.standalone-chart-node'))
        .find(Boolean);
      return { ...center, width, height, paintedId: painted?.getAttribute('data-node-id') };
    });
    expect(point.width).toBeLessThan(24);
    expect(point.height).toBeLessThan(24);
    expect(point.paintedId).toBe(review.id);
    await standalone.touchscreen.tap(point.x, point.y);
    expect(await activations.jsonValue()).toEqual([]);
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();

    const chartText = charts.getByText('Chart as text', { exact: true });
    await chartText.press('Enter');
    const textView = charts.locator('.standalone-chart-text-content');
    const textAction = playerButton(textView, actionName);
    await expect(textView.getByRole('button')).toHaveCount(1);
    await expect(textAction).toBeEnabled();
    expect((await textAction.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    const activateWithKeyboard = async () => {
      await chartText.focus();
      await standalone.keyboard.press(tab);
      await expect(textAction).toBeFocused();
      await expect(textAction).toHaveCSS('outline-style', 'solid');
      await standalone.keyboard.press('Enter');
    };

    await startup.evaluate((gate) => gate.arm());
    await activateWithKeyboard();
    await expect.poll(() => startup.evaluate((gate) => gate.waiting())).toBe(true);
    await expect(textAction).toBeDisabled();
    await expect(textAction).toHaveAttribute('tabindex', '-1');
    await expect(textAction).toBeFocused();
    await expect(textAction).toHaveCSS('outline-style', 'solid');
    await expect(diagramAction).toBeDisabled();
    await expect(diagramAction).toHaveCSS('pointer-events', 'none');
    await standalone.keyboard.press('Enter');
    await diagramAction.dispatchEvent('click');
    await startup.evaluate((gate) => gate.release());
    const detail = player.getByText('Live frame 35', { exact: true });
    await expect(detail).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(textAction).toBeFocused();
    expect(await activations.jsonValue()).toEqual([intake.id]);

    await playerButton(player, 'Reset').click();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await textAction.tap();
    await expect(detail).toBeVisible();

    await playerButton(player, 'Reset').click();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await activateWithKeyboard();
    await expect(detail).toBeVisible();
    await expect(textAction).toBeFocused();
    await expect(textAction).toHaveCSS('outline-style', 'solid');
    expect(await activations.jsonValue()).toEqual([intake.id, intake.id, intake.id]);
    expect(await standalone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('activates scripted Stage artwork from an offline ZIP after reviewing its exact source', async ({
  browser,
  browserName,
  page,
}) => {
  const fixture = scriptedStageFixture();
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const archive = await downloadPackage(page);
  await page.close();
  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  expect(published.graph.diagram.settings.behaviors?.definitions).toEqual([fixture.definition]);
  expect(getStudioProject(published.graph)?.behaviorInstances).toContainEqual(fixture.binding);
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block', hasTouch: true });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(
      player.getByRole('heading', { name: scriptedStageTitle, exact: true }),
    ).toBeVisible();
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const activation = playerButton(stage, `Activate ${actor}`);
    const sprite = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    const status = player.getByLabel('Playback status', { exact: true });
    await expect(status).toHaveText('Ready');
    await expect(activation).toBeDisabled();
    await expect(playerButton(player, 'Play')).toBeDisabled();
    await expect(sprite).toHaveCSS('opacity', '1');

    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${fixture.definition.name} · v4`, { exact: true }).click();
    expect(
      await sources
        .getByLabel(`Source for ${fixture.definition.name}`, { exact: true })
        .textContent(),
    ).toBe(fixture.definition.source);
    await playerButton(sources, `Allow ${fixture.definition.name}`).click();
    await expect(activation).toBeEnabled();
    await expect(status).toHaveText('Ready');
    for (const ineligible of [futureActor, offstageActor, decorative]) {
      await expect(playerButton(stage, `Activate ${ineligible}`)).toHaveCount(0);
    }

    await activation.click();
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(sprite).toHaveCSS('opacity', '0.31');
    await expect(playerButton(stage, `Activate ${futureActor}`)).toBeEnabled();
    await activation.tap();
    await expect(sprite).toHaveCSS('opacity', '0.62');
    await activation.focus();
    await expect(activation).toBeFocused();
    await activation.press('Enter');
    await expect(sprite).toHaveCSS('opacity', '0.83');
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('expires the independent Stage outline on the logical clock in an offline Player ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  const fixture = highlightedStageFixture();
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const archive = await downloadPackage(page);
  await page.close();
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const status = player.getByLabel('Playback status', { exact: true });
    const clock = player.getByText(/^Simulation /);
    const artwork = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    const outline = stage.locator(`[data-highlight-sprite="${fixture.spriteId}"]`);
    const highlight = stage.getByRole('status', { name: 'Stage highlights', exact: true });
    const activation = playerButton(stage, `Activate ${actor}`);
    const expectBase = async () => {
      await expect(artwork).toHaveCSS('opacity', '0.62');
      await expect(artwork.locator('.studio-stage-shape')).toHaveCSS(
        'background-color',
        'rgb(51, 119, 85)',
      );
    };

    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${fixture.definition.name} · v4`, { exact: true }).click();
    await expect(
      sources.getByLabel(`Source for ${fixture.definition.name}`, { exact: true }),
    ).toHaveJSProperty('textContent', fixture.definition.source);
    await playerButton(sources, `Allow ${fixture.definition.name}`).click();
    await playerButton(player, 'Play').click();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expectBase();
    await expect(outline).toHaveCount(0);
    await expect(highlight).toHaveText('');

    await activation.press('Enter');
    await expect(outline).toBeVisible();
    await expect(highlight).toHaveText(`Highlighted: ${actor}`);
    await playerButton(player, 'Pause').click();
    await expect(status).toHaveText('Paused');
    const frozenClock = (await clock.textContent())!;
    await expect(outline).toHaveCSS('outline-color', 'rgb(235, 35, 134)');
    await expect(outline).toHaveCSS('opacity', '1');
    await expectBase();
    await playerButton(player, 'Verify replay').click();
    await expect(
      player.getByText(frozenClock.replace('Simulation ', 'Replay verified at '), { exact: true }),
    ).toBeVisible();
    await expect(clock).toHaveText(frozenClock);
    await expect(outline).toBeVisible();
    await expect(highlight).toHaveText(`Highlighted: ${actor}`);

    await playerButton(player, 'Play').click();
    await expect(outline).toHaveCount(0);
    await expect(highlight).toHaveText('');
    await expect(clock).not.toHaveText(frozenClock);
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expectBase();
    await activation.press('Enter');
    await expect(outline).toBeVisible();
    await expect(highlight).toHaveText(`Highlighted: ${actor}`);
    await playerButton(player, 'Reset').click();
    await expect(outline).toHaveCount(0);
    await expect(highlight).toHaveText('');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('ignores a delayed Stage activation after changing Explain steps in an offline Player ZIP', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const { envelope, definition, sceneId, spriteId } = scriptedStageFixture();
  const project = getStudioProject(envelope.graph)!;
  const checkpoints = [
    { title: 'Try the artwork', frame: 0 },
    { title: 'Review the next step', frame: 15 },
  ];
  project.explainSteps = checkpoints.map(({ title, frame }) => {
    const markerId = crypto.randomUUID();
    project.markers!.push({ id: markerId, name: title, sceneId, frame });
    return {
      id: crypto.randomUUID(),
      title,
      instruction: '',
      nodeIds: [],
      edgeIds: [],
      score: { markerId, mode: 'reset' },
      pauseForExperiment: true,
    };
  });
  const { content } = projectStudioPlayer(
    envelope.graph,
    {
      sceneIds: [sceneId],
      explainStepIds: project.explainSteps.map(({ id }) => id),
      controlIds: [],
    },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const acknowledgement = await delayPlayerAcknowledgement(standalone);
    await open.setInputFiles({
      name: 'stage-acknowledgement.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const activation = playerButton(stage, `Activate ${actor}`);
    const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
    const status = player.getByLabel('Playback status', { exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
    await expect(sources.getByLabel(`Source for ${definition.name}`, { exact: true })).toHaveText(
      definition.source,
    );
    await playerButton(sources, `Allow ${definition.name}`).click();

    const step = player.getByRole('region', { name: 'Current Explain step', exact: true });
    const paused = step.getByText('Experiment paused', { exact: true });
    await playerButton(player, 'Explain').click();
    await expect(step.getByRole('heading', { name: checkpoints[0].title })).toBeVisible();
    await expect(paused).toBeVisible();
    await expect(status).toHaveText('Paused');
    await acknowledgement.evaluate((gate) => gate.arm());
    await activation.click();
    await expect.poll(() => acknowledgement.evaluate((gate) => gate.waiting())).toBe(true);

    await playerButton(player, 'Next step').click();
    await expect(step.getByRole('heading', { name: checkpoints[1].title })).toBeVisible();
    await expect(paused).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(player.getByText('Live frame 15', { exact: true })).toBeVisible();
    await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();

    await acknowledgement.evaluate((gate) => gate.release());
    await expect(paused).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(sprite).toHaveCSS('opacity', '1');
    await activation.press('Enter');
    await expect(paused).toBeHidden();
    await expect(status).toHaveText('Playing');
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(sprite).toHaveCSS('opacity', '0.81');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('pauses and resets offline Player without waiting for an old Stage acknowledgement', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const { envelope, definition, sceneId, spriteId } = scriptedStageFixture();
  const { content } = projectStudioPlayer(
    envelope.graph,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const acknowledgement = await delayPlayerAcknowledgement(standalone);
    await open.setInputFiles({
      name: 'stage-pause-reset.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
    const activation = playerButton(stage, `Activate ${actor}`);
    const play = playerButton(player, 'Play');
    const status = player.getByLabel('Playback status', { exact: true });
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await expect(play).toBeDisabled();
    await sources.getByText(`${definition.name} · v4`, { exact: true }).press('Enter');
    await expect(sources.getByLabel(`Source for ${definition.name}`, { exact: true })).toHaveText(
      definition.source,
    );
    await playerButton(sources, `Allow ${definition.name}`).press('Enter');
    await play.press('Enter');
    await expect(status).toHaveText('Playing');
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();

    const currentPlayCommands = await acknowledgement.evaluate((gate) => gate.playCommands());
    await acknowledgement.evaluate((gate) => gate.arm());
    await activation.press('Enter');
    await expect.poll(() => acknowledgement.evaluate((gate) => gate.waiting())).toBe(true);
    expect(await acknowledgement.evaluate((gate) => gate.accepted())).toBe(true);
    await expect(sprite).toHaveCSS('opacity', '0.81');

    await playerButton(player, 'Pause').press('Enter');
    await expect(status).toHaveText('Paused', { timeout: 2500 });
    expect(await acknowledgement.evaluate((gate) => gate.waiting())).toBe(true);
    const pausedAt = (await clock.textContent())!;
    await acknowledgement.evaluate((gate) => gate.release());
    await expect(status).toHaveText('Paused');
    await expect(clock).toHaveText(pausedAt);
    expect(await acknowledgement.evaluate((gate) => gate.playCommands())).toBe(currentPlayCommands);

    await acknowledgement.evaluate((gate) => gate.arm());
    await activation.press('Enter');
    await expect.poll(() => acknowledgement.evaluate((gate) => gate.waiting())).toBe(true);
    expect(await acknowledgement.evaluate((gate) => gate.accepted())).toBe(true);

    await playerButton(player, 'Reset').press('Enter');
    await expect(status).toHaveText('Ready', { timeout: 2500 });
    expect(await acknowledgement.evaluate((gate) => gate.waiting())).toBe(true);
    await acknowledgement.evaluate((gate) => gate.release());
    await expect(status).toHaveText('Ready');
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(sprite).toHaveCSS('opacity', '1');
    expect(await acknowledgement.evaluate((gate) => gate.playCommands())).toBe(currentPlayCommands);
    await expect(player.getByRole('alert')).toHaveCount(0);

    await activation.press('Enter');
    await expect(status).toHaveText('Playing');
    await expect(sprite).toHaveCSS('opacity', '0.81');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('rejects audience actions until an offline Player Reset is published', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const { envelope, definition, sceneId, spriteId, markerId } = scriptedStageFixture();
  const { graph } = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  graph.diagram.settings.studio = project;
  graph.diagram.settings.behaviors = envelope.graph.diagram.settings.behaviors;
  const [chartNode] = graph.nodes;
  project.chartBindings = [
    {
      id: crypto.randomUUID(),
      nodeId: chartNode.id,
      trigger: 'activate',
      action: { kind: 'goto', markerId },
    },
  ];
  const routeId = crypto.randomUUID();
  project.exploreControls = [
    {
      id: routeId,
      label: 'Delivery route',
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: graph.edges[1].id },
      input: { kind: 'boolean', initial: true },
    },
  ];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [routeId] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const gate = await delayPlayerAcknowledgement(page, 'studio-state');
    await open.setInputFiles({
      name: 'reset-boundary.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const status = player.getByLabel('Playback status', { exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
    const stageAction = playerButton(stage, `Activate ${actor}`);
    const charts = player.getByRole('region', { name: 'Charts', exact: true });
    const chartAction = playerButton(charts, `Activate Chart node ${chartNode.title}`);
    const route = player.getByRole('checkbox', { name: 'Delivery route', exact: true });
    const play = playerButton(player, 'Play');
    const pause = playerButton(player, 'Pause');
    const reset = playerButton(player, 'Reset');
    const stop = playerButton(player, 'Stop run');

    await player.getByText(`${definition.name} · v4`, { exact: true }).press('Enter');
    await playerButton(player, `Allow ${definition.name}`).press('Enter');
    await stageAction.press('Enter');
    await expect(sprite).toHaveCSS('opacity', '0.81');
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await pause.press('Enter');
    await expect(status).toHaveText('Paused');
    await expect(stageAction).toBeEnabled();
    await expect(chartAction).toBeEnabled();
    await expect(route).toBeEnabled();
    const before = await gate.evaluate((hold) => hold.commands());

    const holdReset = async () => {
      await gate.evaluate((hold) => hold.arm());
      await reset.press('Enter');
      await expect.poll(() => gate.evaluate((hold) => hold.waiting())).toBe(true);
      await expect(status).toHaveText('Resetting…');
      await expect(reset).toBeFocused();
      await expect(stop).toBeEnabled();
    };
    await holdReset();
    for (const control of [stageAction, chartAction, route, play, reset]) {
      await expect(control).toBeDisabled();
      await control.evaluate((element: HTMLElement) => element.click());
    }
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await gate.evaluate((hold) => hold.release());
    await expect(status).toHaveText('Ready');
    await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(sprite).toHaveCSS('opacity', '1');
    await expect(route).toBeChecked();
    expect(await gate.evaluate((hold) => hold.commands())).toEqual([...before, 'studio-reset']);

    await stageAction.press('Enter');
    await expect(sprite).toHaveCSS('opacity', '0.81');
    await pause.press('Enter');
    await expect(status).toHaveText('Paused');
    await holdReset();
    await stop.press('Enter');
    await expect(status).toHaveText('Ready');
    await expect(play).toBeFocused();
    await gate.evaluate((hold) => hold.release());
    await expect.poll(() => page.workers().length).toBe(0);
    await expect(sprite).toHaveCSS('opacity', '1');
    await expect(player.getByRole('alert')).toHaveCount(0);
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('identifies the frame Behavior stopped by the Score budget and resets offline', async ({
  browser,
  browserName,
  page,
}) => {
  const graph = blankGraph('Score budget recovery');
  const project = emptyStudioProject();
  const sceneId = crypto.randomUUID();
  const repeat = { id: crypto.randomUUID(), name: 'Repeated cue', sceneId, frame: 12 };
  const finish = { id: crypto.randomUUID(), name: 'Finish', sceneId, frame: 36 };
  const definition = {
    id: crypto.randomUUID(),
    name: 'Announce repeated cue',
    version: 4,
    source: 'parameter name as text\non frameEntered\n  signal score name\nend',
  };
  const attachment = {
    id: crypto.randomUUID(),
    definitionId: definition.id,
    sceneId,
    frame: repeat.frame,
    enabled: true,
    parameters: { name: 'repeat' },
  };
  project.scenes.push({ id: sceneId, name: 'Cue practice', frameCount: 900 });
  project.stageFrame = { widthPx: 300, heightPx: 170, background: '#ffffff' };
  project.markers = [repeat, finish];
  project.frameBehaviors = [attachment];
  project.cues = [
    { id: crypto.randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'opening' } },
    {
      id: crypto.randomUUID(),
      sceneId,
      frame: repeat.frame,
      action: { kind: 'wait', signal: 'repeat', markerId: repeat.id },
    },
    {
      id: crypto.randomUUID(),
      sceneId,
      frame: finish.frame,
      action: { kind: 'wait', signal: 'finish' },
    },
  ];
  for (const [index, marker] of project.markers.entries()) {
    const castId = crypto.randomUUID();
    const name = `Go to ${marker.name}`;
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'button', text: name, action: { kind: 'goto', markerId: marker.id } },
    });
    project.sprites.push({
      id: crypto.randomUUID(),
      castId,
      name,
      opacity: 1,
      transform: { xPx: 20, yPx: 20 + index * 64, widthPx: 180, heightPx: 46, rotationRad: 0 },
    });
  }
  graph.diagram.settings.studio = project;
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-budget-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const play = playerButton(player, 'Play');
    const reset = playerButton(player, 'Reset');
    const status = player.getByLabel('Playback status', { exact: true });
    const repeatButton = playerButton(stage, 'Go to Repeated cue');
    const finishButton = playerButton(stage, 'Go to Finish');
    const artwork = stage.getByRole('group', { name: 'Stage artwork', exact: true });
    await expect(play).toBeDisabled();
    await expect(repeatButton).toBeDisabled();
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${definition.name} · v4`, { exact: true }).press('Enter');
    await expect(sources.getByLabel(`Source for ${definition.name}`, { exact: true })).toHaveText(
      definition.source,
    );
    await playerButton(sources, `Allow ${definition.name}`).press('Enter');
    await play.press('Enter');
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await repeatButton.press('Enter');

    const fault = player.getByRole('region', { name: 'Behavior fault', exact: true });
    await expect(status).toHaveText('Paused on Behavior fault');
    const alert = fault.getByRole('alert');
    await expect(alert).toContainText('Score signal chain is too deep.');
    await expect(
      alert.getByText(`${definition.name} · Line 3, column 3`, { exact: true }),
    ).toBeVisible();
    await expect(fault.getByText(/^Cue practice · Frame 12 · Tick \d+$/)).toBeVisible();
    await expect(fault.getByText('frameEntered', { exact: true })).toBeVisible();
    await expect(fault.getByText(attachment.id, { exact: true })).toBeVisible();
    await expect(play).toBeDisabled();
    await expect(repeatButton).toBeVisible();
    await expect(repeatButton).toBeDisabled();
    await expect(finishButton).toBeDisabled();
    await expect(reset).toBeEnabled();
    await expect(artwork).toBeFocused();
    await expect(stage).toHaveCSS('outline-style', 'solid');
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    await standalone.keyboard.press(`Shift+${tab}`);
    await expect(playerButton(player, 'Stop run')).toBeFocused();
    await standalone.keyboard.press(`Shift+${tab}`);
    await expect(playerButton(player, 'Verify replay')).toBeFocused();
    await standalone.keyboard.press(`Shift+${tab}`);
    await expect(reset).toBeFocused();

    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const pausedAt = (await clock.textContent())!;
    await standalone.keyboard.press(`Shift+${tab}`);
    await expect(fault.getByText('Inspect fault source', { exact: true })).toBeFocused();
    await standalone.keyboard.press('Enter');
    const code = fault.getByLabel(`${definition.name} source`, { exact: true });
    await expect(code.locator('[aria-current="location"]')).toBeFocused();
    await expect(code.locator('[aria-current="location"]')).toHaveText('signal score name');
    await expect(clock).toHaveText(pausedAt);

    await standalone.keyboard.press(tab);
    // Some browsers stop on the source block when leaving its focused line.
    if (await code.evaluate((element) => element.matches(':focus')))
      await standalone.keyboard.press(tab);
    await expect(reset).toBeFocused();
    await standalone.keyboard.press('Enter');
    await expect(fault).toHaveCount(0);
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(play).toBeEnabled();
    await finishButton.press('Enter');
    await expect(player.getByText(`Live frame ${finish.frame}`, { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await expect(fault).toHaveCount(0);

    await repeatButton.evaluate((button) => {
      button.addEventListener(
        'click',
        () => document.querySelector<HTMLElement>('input[type=file]')?.focus(),
        { once: true },
      );
    });
    await repeatButton.press('Enter');
    await expect(status).toHaveText('Paused on Behavior fault');
    await standalone.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    await expect(open).toBeFocused();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('delivers a delayed sprite message while Score waits in an offline Player ZIP', async ({
  browser,
  page,
}) => {
  await checkOfflineMessage(browser, page, false);
});

test('broadcasts multiple typed arguments to a waiting offline Player and verifies replay', async ({
  browser,
  page,
}) => {
  await checkOfflineMessage(browser, page, true);
});

test('routes a broadcast through Cast, frame and movie handlers in an offline Player ZIP', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const span = project.spans.find(({ spriteId }) => spriteId === fixture.futureId)!;
  span.firstFrame = 0;
  const { castId } = project.sprites.find(({ id }) => id === fixture.futureId)!;
  project.sprites.find(({ id }) => id === fixture.decorativeId)!.castId = castId;
  const script = (name: string, source: string) => ({
    id: crypto.randomUUID(),
    name,
    version: 4,
    source,
  });
  const sender = script(
    'Send artwork update',
    `on spriteActivated
  send "update" to all sprites with 20, "reveal"
end`,
  );
  const sprite = script(
    'Timed placement',
    `global progress as number = 0
on spriteMessage
  set progress to 1
end`,
  );
  const member = script(
    'Count Cast placements',
    `global progress as number = 0
property visits as number = 0
on castMessage
  set visits to visits + 1
  set progress to progress + (visits * 10)
  pass
end`,
  );
  const frame = script(
    'Forward from opening frame',
    `global progress as number = 0
on frameMessage
  set progress to progress + 2
  pass
end`,
  );
  const movie = script(
    'Reveal each placement',
    `global progress as number = 0
on movieMessage
  if textArgument(2) == "reveal" then
    set opacity of sprite to numberArgument(1) + progress
  end if
  set progress to 0
end`,
  );
  const definitions = [sender, sprite, frame, movie, member];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  const bind = ({ id }: typeof sender) => ({
    id: crypto.randomUUID(),
    definitionId: id,
    enabled: true,
    parameters: {},
  });
  project.behaviorInstances = [
    { ...bind(sender), spriteId: fixture.spriteId },
    { ...bind(sprite), spriteId: fixture.futureId, spanId: span.id },
  ];
  project.castBehaviors = [{ ...bind(member), castId }];
  project.frameBehaviors = [{ ...bind(frame), sceneId: fixture.sceneId, frame: 0 }];
  project.movieBehaviors = [bind(movie)];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [fixture.sceneId], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  expect(getStudioProject(content.graph)?.castBehaviors).toEqual(project.castBehaviors);
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: 'cast-messages.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    const activate = playerButton(stage, `Activate ${actor}`);
    // Review the Cast source last. Each included script must be approved independently.
    for (const definition of definitions) {
      await expect(activate).toBeDisabled();
      await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
      await expect(
        sources.getByLabel(`Source for ${definition.name}`, { exact: true }),
      ).toHaveJSProperty('textContent', definition.source);
      await playerButton(sources, `Allow ${definition.name}`).click();
    }
    const timed = stage.locator(`[data-sprite-id="${fixture.futureId}"]`);
    const untimed = stage.locator(`[data-sprite-id="${fixture.decorativeId}"]`);
    await expect(timed).toHaveCSS('opacity', '1');
    await expect(untimed).toHaveCSS('opacity', '1');
    await activate.click();
    // The timed placement runs a sprite handler first. The untimed one starts at
    // the same Cast binding, which now records its second visit.
    await expect(timed).toHaveCSS('opacity', '0.33');
    await expect(untimed).toHaveCSS('opacity', '0.42');
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await playerButton(player, 'Pause').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Paused');
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const time = (await clock.textContent())!.slice('Simulation '.length);
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(`Replay verified at ${time}`, { exact: true })).toBeVisible();
    await playerButton(player, 'Reset').click();
    await expect(timed).toHaveCSS('opacity', '1');
    await expect(untimed).toHaveCSS('opacity', '1');
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('resets inactivity on real Stage pointer and keyboard input in an offline Player ZIP', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const movie = {
    id: crypto.randomUUID(),
    name: 'Idle clock',
    version: 4,
    source: `parameter recipient as text
on movieStarted
  set timeout to 2000 ms using both
  the timeoutLength = 120
  the timeoutScript = "attract"
  the timeoutPlay = TRUE
  pause
  start timer "blink" every 250 ms to sprite recipient
end
on timeOut "attract"
  if the pauseState and the timeoutLapsed == 0 then
    put event.handler
  end if
  continue
  cancel timer "blink"
  cancel timeout
  send "idle" to sprite recipient
end`,
  };
  const receiver = {
    ...fixture.definition,
    name: 'Show timer',
    source: `on spriteTimer
  if float(the timer) / 60 == the milliseconds / 1000 then
    set opacity of sprite to 65
  end if
end
on spriteMessage
  if event.message == "idle" then
    set opacity of sprite to 20
  end if
end`,
  };
  const definitions = [movie, receiver];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  project.movieBehaviors = [
    {
      id: crypto.randomUUID(),
      definitionId: movie.id,
      enabled: true,
      parameters: { recipient: fixture.spriteId },
    },
  ];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [fixture.sceneId], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    // Observe the actual Worker clock and input journal without wall-clock sleeps.
    const clock = await page.evaluateHandle(() => {
      const NativeWorker = window.Worker;
      let state: StudioRunState | undefined;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', ({ data }) => {
            if (data.kind === 'studio-state') state = data.state;
          });
        }
      };
      return () => ({
        inputs: state?.inputs,
        due: state?.behaviors?.inactivity?.dueTick,
        fired: state?.behaviors?.trace.find(({ event }) => event.kind === 'timeOut')?.event.tick,
        paused: state?.behaviors?.timeoutState?.pauseState,
        output: state?.behaviors?.output?.map((row) => row.text),
      });
    });
    await open.setInputFiles({ name: 'idle.zip', mimeType: 'application/zip', buffer: bytes });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    const play = playerButton(player, 'Play');
    for (const definition of definitions) {
      await expect(play).toBeDisabled();
      await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
      await expect(
        sources.getByLabel(`Source for ${definition.name}`, { exact: true }),
      ).toHaveJSProperty('textContent', definition.source);
      await playerButton(sources, `Allow ${definition.name}`).click();
    }
    await play.click();
    const artwork = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    await expect(artwork).toHaveCSS('opacity', '0.65');
    await expect(stage).toHaveAttribute('tabindex', '0');
    expect(await clock.evaluate((read) => read().paused)).toBe(true);
    let due = 6000;
    for (const [index, input] of (['pointer', 'keyboard'] as const).entries()) {
      if (input === 'pointer') await stage.locator('.standalone-stage-surface').click();
      else await page.keyboard.press('k');
      await expect.poll(() => clock.evaluate((read) => read().inputs?.length)).toBe(index + 1);
      const current = await clock.evaluate((read) => read());
      const entry = current.inputs![index];
      expect(entry.intent).toEqual({ kind: 'stage-activity', input });
      expect(current.due).toBe(entry.tick + 6000);
      expect(current.due).toBeGreaterThan(due);
      due = current.due!;
    }
    await expect(artwork).toHaveCSS('opacity', '0.2');
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await playerButton(player, 'Pause').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Paused');
    expect(await clock.evaluate((read) => read())).toMatchObject({
      fired: due,
      paused: false,
      output: ['attract'],
    });
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

async function checkOfflineMessage(browser: Browser, page: Page, broadcast: boolean) {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const sender = {
    ...fixture.definition,
    name: 'Send result message',
    source: broadcast
      ? `property heard as boolean = false
on spriteActivated
  send "show-result" to all sprites with 60, "show", true after 4500 ticks into heard
  if heard then
    set opacity of sprite to 90
  end if
end`
      : `parameter recipient as text
on spriteActivated
  set opacity of sprite to 90
  send "show-result" to sprite recipient with 60 after 4500 ticks
end`,
  };
  const receiver = {
    id: crypto.randomUUID(),
    name: 'Reveal result artwork',
    version: 4,
    source: broadcast
      ? `on spriteMessage
  if event.message == "show-result" and event.argumentCount == 3 and textArgument(2) == "show" and booleanArgument(3) then
    set opacity of sprite to numberArgument(1)
  end if
end`
      : `on spriteMessage
  if event.message == "show-result" and event.payloadType == "number" then
    set opacity of sprite to event.numberValue
  end if
end`,
  };
  const span = project.spans.find(({ spriteId }) => spriteId === fixture.futureId)!;
  span.firstFrame = 0;
  graph.diagram.settings.behaviors = { definitions: [sender, receiver], bindings: [] };
  const senderBinding = { ...fixture.binding, enabled: false, parameters: {} };
  const receiverBinding = {
    id: crypto.randomUUID(),
    definitionId: receiver.id,
    spriteId: fixture.futureId,
    spanId: span.id,
    enabled: true,
    parameters: {},
  };
  project.behaviorInstances = [senderBinding, receiverBinding];

  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, { spriteId: fixture.spriteId, definition: sender });
  const editor = page.getByRole('region', { name: `Sprite Behaviors for ${actor}`, exact: true });
  const attachment = editor.getByRole('group', { name: sender.name, exact: true });
  const enabled = attachment.getByRole('checkbox', { name: 'Enabled', exact: true });
  if (!broadcast) {
    await expect(enabled).toBeDisabled();
    await attachment
      .getByRole('combobox', { name: /Message recipient.*recipient/ })
      .selectOption({ label: futureActor });
  }
  await enabled.click();
  await expect(enabled).toBeChecked();

  const archive = await downloadPackage(page);
  await page.close();
  const content = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  expect(published.spans).toContainEqual(span);
  expect(published.behaviorInstances).toEqual(
    expect.arrayContaining([
      {
        ...senderBinding,
        enabled: true,
        parameters: broadcast ? {} : { recipient: fixture.futureId },
      },
      receiverBinding,
    ]),
  );
  expect(content.graph.diagram.settings.behaviors?.definitions).toEqual([sender, receiver]);

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, true);
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });

    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sendingSprite = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    const result = stage.locator(`[data-sprite-id="${fixture.futureId}"]`);
    const activate = playerButton(stage, `Activate ${actor}`);
    const play = playerButton(player, 'Play');
    const status = player.getByLabel('Playback status', { exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await expect(activate).toBeDisabled();
    for (const definition of [sender, receiver]) {
      await expect(play).toBeDisabled();
      await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
      expect(
        await sources.getByLabel(`Source for ${definition.name}`, { exact: true }).textContent(),
      ).toBe(definition.source);
      await playerButton(sources, `Allow ${definition.name}`).click();
    }

    await expect(result).toHaveCSS('opacity', '1');
    await activate.click();
    await expect(sendingSprite).toHaveCSS('opacity', '0.9');
    await playerButton(player, 'Pause').click();
    await expect(status).toHaveText('Paused');
    await expect(result).toHaveCSS('opacity', '1');
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();

    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const time = (await clock.textContent())!.slice('Simulation '.length);
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(`Replay verified at ${time}`, { exact: true })).toBeVisible();
    await expect(clock).toHaveText(`Simulation ${time}`);
    await expect(result).toHaveCSS('opacity', '1');
    await play.click();
    await expect(result).toHaveCSS('opacity', '0.6');
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    await playerButton(player, 'Reset').click();
    await expect(result).toHaveCSS('opacity', '1');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
}

test('publishes the Stage bounce and runs the extracted player offline after exact source review', async ({
  browser,
  browserName,
  page,
}) => {
  await openStudio(page);
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: 'Open bouncing ball example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bouncing ball', level: 1 })).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();
  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const ball = getStudioProject(published.graph)?.sprites.find(({ name }) => name === 'Ball');
  expect(ball?.id).toBeTruthy();
  const hosting = await servePackage(archive.files, true);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: 'Bouncing ball', level: 1 })).toBeVisible();
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sprite = stage.locator(`[data-sprite-id="${ball!.id}"]`);
    const art = sprite.locator('.studio-stage-shape');
    const results = stage.getByRole('region', { name: 'Physics values', exact: true });
    const verify = playerButton(player, 'Verify replay');
    await expect(art).toHaveCSS('background-color', 'rgb(53, 104, 220)');
    await expect(playerButton(player, 'Play')).toBeDisabled();
    await expect(verify).toBeDisabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');

    const definitions = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await definitions.getByText(/^Floor contact · v\d+$/).tap();
    await expect(definitions.getByLabel('Source for Floor contact')).toContainText(
      'on spriteContactBegin',
    );
    await playerButton(definitions, 'Allow Floor contact').tap();
    await playerButton(player, 'Play').tap();
    await expect(verify).toBeDisabled();
    await expect(results.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
    await expect(art).toHaveCSS('background-color', 'rgb(224, 93, 50)');
    await playerButton(player, 'Pause').tap();
    const status = player.getByLabel('Playback status', { exact: true });
    await expect(status).toHaveText('Paused');
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const time = (await clock.textContent())!.slice('Simulation '.length);
    const frame = player.getByText(/^Live frame \d+$/);
    const frozenFrame = await frame.textContent();
    const frozenValues = await results.textContent();
    const frozenPose = await sprite.getAttribute('style');
    await verify.tap();
    const verified = player.getByText(`Replay verified at ${time}`, { exact: true });
    await expect(verified).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(clock).toHaveText(`Simulation ${time}`);
    await expect(frame).toHaveText(frozenFrame!);
    await expect(results).toHaveText(frozenValues!);
    await expect(sprite).toHaveAttribute('style', frozenPose!);
    await expect(art).toHaveCSS('background-color', 'rgb(224, 93, 50)');
    await playerButton(player, 'Reset').tap();
    await expect(verified).toHaveCount(0);
    await expect(verify).toBeDisabled();
    await expect(art).toHaveCSS('background-color', 'rgb(53, 104, 220)');
    await playerButton(player, 'Play').tap();
    await expect(art).toHaveCSS('background-color', 'rgb(224, 93, 50)');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('removes and restores a captured physics body through reviewed script in an offline Player', async ({
  browser,
  page,
}) => {
  const title = 'Add and remove body';
  await openStudio(page);
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: 'Open add and remove body example', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();

  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const project = getStudioProject(published.graph)!;
  const ball = project.sprites.find(({ name }) => name === 'Ball')!;
  const button = project.sprites.find(({ name }) => name === 'Toggle ball')!;
  const [definition] = published.graph.diagram.settings.behaviors!.definitions;
  expect(definition).toMatchObject({ name: 'Toggle ball membership', version: 4 });
  expect(definition.source).toContain('remove body target');
  expect(definition.source).toContain('add body target');
  expect(project.bodies).toContainEqual(
    expect.objectContaining({ id: ball.bodyId, type: 'dynamic' }),
  );
  expect(project.behaviorInstances).toContainEqual(
    expect.objectContaining({
      spriteId: button.id,
      definitionId: definition.id,
      parameters: { target: ball.bodyId },
    }),
  );

  const hosting = await servePackage(archive.files, true);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    const requests = await keepOffline(viewer, true);
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sprite = stage.locator(`[data-body-id="${ball.bodyId}"][data-sprite-id="${ball.id}"]`);
    const physics = stage.getByRole('region', { name: 'Physics values', exact: true });
    const bodyReadout = physics.getByText('Ball', { exact: true });
    const toggle = playerButton(stage, 'Activate Toggle ball');
    const status = player.getByLabel('Playback status', { exact: true });
    await expect(sprite).toBeVisible();
    await expect(bodyReadout).toBeVisible();
    const initialPose = (await sprite.getAttribute('style'))!;
    await expect(toggle).toBeDisabled();
    await expect(playerButton(player, 'Play')).toBeDisabled();
    expect(standalone.workers()).toHaveLength(0);

    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText('Toggle ball membership · v4', { exact: true }).click();
    const code = sources.getByLabel('Source for Toggle ball membership', { exact: true });
    await expect(code).toBeVisible();
    expect(await code.textContent()).toBe(definition.source);
    await playerButton(sources, 'Allow Toggle ball membership').click();
    await expect(toggle).toBeEnabled();
    expect(standalone.workers()).toHaveLength(0);

    const startingWorker = standalone.waitForEvent('worker');
    await toggle.click();
    const worker = await startingWorker;
    expect(worker.url()).toMatch(/^(blob|data):/);
    await expect(sprite).toHaveCount(0);
    await expect(bodyReadout).toHaveCount(0);
    await expect(toggle).toBeEnabled();
    await playerButton(player, 'Pause').tap();
    await expect(status).toHaveText('Paused');
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const time = (await clock.textContent())!.slice('Simulation '.length);
    await playerButton(player, 'Verify replay').tap();
    await expect(player.getByText(`Replay verified at ${time}`, { exact: true })).toBeVisible();
    await expect(clock).toHaveText(`Simulation ${time}`);
    await expect(sprite).toHaveCount(0);

    await toggle.tap();
    await expect(status).toHaveText('Playing');
    await expect(sprite).toHaveAttribute('style', initialPose);
    await expect(bodyReadout).toBeVisible();
    await toggle.press('Enter');
    await expect(sprite).toHaveCount(0);
    expect(standalone.workers()).toEqual([worker]);

    await playerButton(player, 'Reset').tap();
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(sprite).toHaveAttribute('style', initialPose);
    await expect(bodyReadout).toBeVisible();
    await toggle.press('Space');
    await expect(sprite).toHaveCount(0);
    expect(standalone.workers()).toEqual([worker]);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('resets the selected starting bodies from a reviewed offline Player ZIP', async ({
  browser,
  page,
}) => {
  const graph = createStudioPhysicsExample('membership');
  const title = 'Starting bodies';
  graph.diagram.name = title;
  const project = getStudioProject(graph)!;
  const bodyId = project.bodies![0].id;
  const start = { id: crypto.randomUUID(), name: 'Ball starts absent', initialBodyIds: [] };
  const alternative = {
    id: crypto.randomUUID(),
    name: 'Ball starts present',
    initialBodyIds: [bodyId],
  };
  const hidden = { id: crypto.randomUUID(), name: 'Private physics trial', initialBodyIds: [] };
  project.physicsScenarios = [start, alternative, hidden];
  const definition = graph.diagram.settings.behaviors!.definitions[0];
  definition.name = 'Add ball';
  definition.source = 'parameter target as text\non spriteActivated\n  add body target\nend';
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'starting-bodies.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  await dialog.getByRole('combobox', { name: 'Start physics scenario', exact: true }).selectOption({
    label: start.name,
  });
  await dialog.getByRole('checkbox', { name: alternative.name, exact: true }).check();
  await dialog.getByRole('button', { name: 'Review package', exact: true }).click();
  const review = dialog.getByRole('region', { name: 'Package content', exact: true });
  await review.getByText('Published physics scenarios (2)', { exact: true }).click();
  await expect(review.getByText(`Start physics scenario · ${start.name}`)).toBeVisible();
  await expect(review.getByText('No bodies initially present', { exact: true })).toBeVisible();
  await expect(review.getByText('Initially present · Ball', { exact: true })).toBeVisible();
  await expect(review.getByText(hidden.name, { exact: true })).toHaveCount(0);
  const saved = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const download = await saved;
  const files = unzipSync(await readFile((await download.path())!));
  await page.close();

  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  expect(published.physicsScenarios?.map(({ name }) => name)).toEqual([
    start.name,
    alternative.name,
  ]);
  const [publishedStart, publishedAlternative] = published.physicsScenarios!;
  const ball = published.sprites.find(({ name }) => name === 'Ball')!;
  expect(content.options.physicsScenarioId).toBe(publishedStart.id);
  expect(publishedStart.initialBodyIds).toEqual([]);
  expect(publishedAlternative.initialBodyIds).toEqual([ball.bodyId]);
  expect(published.bodies).toContainEqual(expect.objectContaining({ id: ball.bodyId }));

  const hosting = await servePackage(files, true);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    const requests = await keepOffline(viewer, true);
    const scenario = player.getByRole('combobox', { name: 'Physics scenario', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sprite = stage.locator(`[data-body-id="${ball.bodyId}"][data-sprite-id="${ball.id}"]`);
    const status = player.getByLabel('Playback status', { exact: true });
    const reset = playerButton(player, 'Reset');
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await expect(scenario.locator('option')).toHaveText([
      'All bodies',
      start.name,
      alternative.name,
    ]);
    await expect(scenario).toHaveValue(publishedStart.id);
    await expect(status).toHaveText('Ready');
    await expect(sprite).toHaveCount(0);
    expect(standalone.workers()).toHaveLength(0);

    await sources.getByText('Add ball · v4', { exact: true }).click();
    await playerButton(sources, 'Allow Add ball').tap();
    const startingWorker = standalone.waitForEvent('worker');
    await playerButton(stage, 'Activate Toggle ball').tap();
    const worker = await startingWorker;
    expect(worker.url()).toMatch(/^(blob|data):/);
    await expect(sprite).toBeVisible();
    await expect(status).toHaveText('Playing');
    await reset.tap();
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(sprite).toHaveCount(0);
    await expect(scenario).toHaveValue(publishedStart.id);

    await scenario.selectOption(publishedAlternative.id);
    await expect(sprite).toBeVisible();
    await playerButton(player, 'Play').tap();
    await expect(status).toHaveText('Playing');
    await reset.tap();
    await expect(status).toHaveText('Ready');
    await expect(sprite).toBeVisible();
    await expect(scenario).toHaveValue(publishedAlternative.id);

    await scenario.selectOption('');
    await expect(player.getByLabel('Active physics scenario')).toHaveText('All bodies');
    await expect(sprite).toBeVisible();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('keeps Explain reset physics scenarios separate from the audience preference in an offline ZIP', async ({
  browser,
  page,
}) => {
  const graph = createStudioPhysicsExample('impulse');
  const title = 'Explain starting bodies';
  graph.diagram.name = title;
  const project = getStudioProject(graph)!;
  delete graph.diagram.settings.behaviors;
  delete project.behaviorInstances;
  const sceneId = project.scenes[0].id;
  const start = { id: crypto.randomUUID(), sceneId, frame: 0, name: 'Start' };
  const checkpoint = { id: crypto.randomUUID(), sceneId, frame: 24, name: 'Checkpoint' };
  project.markers = [start, checkpoint];
  const light = project.sprites.find(({ name }) => name === 'Light ball')!;
  const heavy = project.sprites.find(({ name }) => name === 'Heavy ball')!;
  const preference = {
    id: crypto.randomUUID(),
    name: 'Light only',
    initialBodyIds: [light.bodyId!],
  };
  const explainOnly = {
    id: crypto.randomUUID(),
    name: 'Heavy only',
    initialBodyIds: [heavy.bodyId!],
  };
  const hidden = { id: crypto.randomUUID(), name: 'Private physics trial', initialBodyIds: [] };
  project.physicsScenarios = [preference, explainOnly, hidden];
  const steps = [
    {
      title: 'Start with the heavy ball',
      score: { markerId: start.id, mode: 'reset', physicsScenarioId: explainOnly.id },
    },
    { title: 'Continue the same world', score: { markerId: checkpoint.id, mode: 'continue' } },
    {
      title: 'Reset with all bodies',
      score: { markerId: start.id, mode: 'reset', physicsScenarioId: null },
    },
    { title: 'Reset with the audience choice', score: { markerId: start.id, mode: 'reset' } },
    {
      title: 'Private step',
      score: { markerId: start.id, mode: 'reset', physicsScenarioId: hidden.id },
    },
  ] satisfies Pick<NonNullable<typeof project.explainSteps>[number], 'title' | 'score'>[];
  project.explainSteps = steps.map((step) => ({
    ...step,
    id: crypto.randomUUID(),
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
  }));
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-starting-bodies.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  await dialog.getByRole('checkbox', { name: preference.name, exact: true }).check();
  for (const step of steps.slice(0, -1)) {
    await dialog.getByRole('checkbox', { name: step.title, exact: true }).check();
  }
  await dialog.getByRole('button', { name: 'Review package', exact: true }).click();
  const review = dialog.getByRole('region', { name: 'Package content', exact: true });
  await review.getByText('Explain steps and Explore controls', { exact: true }).click();
  await expect(
    review.getByText(`Reset physics scenario · ${explainOnly.name}`, { exact: true }),
  ).toBeVisible();
  await expect(
    review.getByText('Reset physics scenario · All bodies', { exact: true }),
  ).toBeVisible();
  await review.getByText('Published physics scenarios (2)', { exact: true }).click();
  await expect(
    review
      .getByRole('listitem')
      .filter({ hasText: explainOnly.name })
      .filter({ hasText: 'Explain only' }),
  ).toBeVisible();
  await expect(review.getByText(hidden.name, { exact: true })).toHaveCount(0);
  const saved = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const download = await saved;
  const files = unzipSync(await readFile((await download.path())!));
  await page.close();

  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const published = getStudioProject(content.graph)!;
  const [publishedPreference, publishedExplainOnly] = published.physicsScenarios!;
  expect(published.physicsScenarios?.map(({ name }) => name)).toEqual([
    preference.name,
    explainOnly.name,
  ]);
  expect(content.exposedPhysicsScenarioIds).toEqual([publishedPreference.id]);
  expect(published.explainSteps?.map(({ score }) => score?.physicsScenarioId)).toEqual([
    publishedExplainOnly.id,
    undefined,
    null,
    undefined,
  ]);
  const stageSprite = (name: string) => published.sprites.find((sprite) => sprite.name === name)!;
  const hosting = await servePackage(files, true);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    const requests = await keepOffline(viewer, true);
    const scenario = player.getByRole('combobox', { name: 'Physics scenario', exact: true });
    const active = player.getByLabel('Active physics scenario', { exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const lightBall = stage.locator(`[data-sprite-id="${stageSprite('Light ball').id}"]`);
    const heavyBall = stage.locator(`[data-sprite-id="${stageSprite('Heavy ball').id}"]`);
    const step = player.getByRole('region', { name: 'Current Explain step', exact: true });
    const next = playerButton(player, 'Next step');
    await expect(scenario.locator('option')).toHaveText(['All bodies', preference.name]);
    await scenario.selectOption(publishedPreference.id);
    await expect(active).toHaveText(preference.name);
    const firstWorker = standalone.waitForEvent('worker');
    await playerButton(player, 'Explain').tap();
    const worker = await firstWorker;
    expect(worker.url()).toMatch(/^(blob|data):/);
    await expect(step.getByRole('heading')).toHaveText(steps[0].title);
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible();
    await expect(active).toHaveText(explainOnly.name);
    await expect(lightBall).toHaveCount(0);
    await expect(heavyBall).toBeVisible();

    await next.tap();
    await expect(step.getByRole('heading')).toHaveText(steps[1].title);
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible();
    await expect(player.getByText('Live frame 24', { exact: true })).toBeVisible();
    await expect(active).toHaveText(explainOnly.name);
    await expect(lightBall).toHaveCount(0);
    await expect(heavyBall).toBeVisible();
    expect(standalone.workers()).toEqual([worker]);

    await next.tap();
    await expect(step.getByRole('heading')).toHaveText(steps[2].title);
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible();
    await expect(active).toHaveText('All bodies');
    await expect(lightBall).toBeVisible();
    await expect(heavyBall).toBeVisible();

    await next.tap();
    await expect(step.getByRole('heading')).toHaveText(steps[3].title);
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible();
    await expect(active).toHaveText(preference.name);
    await expect(lightBall).toBeVisible();
    await expect(heavyBall).toHaveCount(0);
    await playerButton(player, 'Free play').tap();
    await expect(scenario).toHaveValue(publishedPreference.id);
    await expect(lightBall).toBeVisible();
    await expect(heavyBall).toHaveCount(0);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('publishes explicit model scenarios and keeps Explain-only scenarios out of Player Free play', async ({
  context,
  browser,
  browserName,
  page,
}) => {
  const graph = createStudioExploreExample('queue');
  const title = graph.diagram.name;
  const opening = {
    id: 'public-queue',
    name: 'Public baseline',
    demandMultiplier: 1.5,
    overrides: {},
  };
  const guided = {
    id: 'guided-queue',
    name: 'Guided comparison',
    demandMultiplier: 2,
    overrides: {},
  };
  const higher = { id: 'higher-queue', name: 'Higher demand', demandMultiplier: 3, overrides: {} };
  const lower = { id: 'lower-queue', name: 'Lower demand', demandMultiplier: 0.5, overrides: {} };
  const omitted = { id: 'private-queue', name: 'Private draft', overrides: {} };
  graph.simulation!.scenarios = [opening, guided, higher, lower, omitted];
  const project = getStudioProject(graph)!;
  const sceneId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Comparison at opening', frameCount: 90 });
  const markerId = crypto.randomUUID();
  project.markers = [{ id: markerId, sceneId, name: 'Comparison', frame: 12 }];
  const step = {
    id: crypto.randomUUID(),
    title: 'Compare the guided model',
    instruction: 'Review the model in context.',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    score: { markerId, mode: 'reset' as const, scenarioId: guided.id },
  };
  project.explainSteps = [step];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const traffic = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'scenario-publication-scope.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(opening.id);
  await dialog.getByRole('checkbox', { name: step.title, exact: true }).check();
  const additional = dialog.getByRole('group', { name: 'Additional model scenarios', exact: true });
  await additional.getByRole('checkbox', { name: lower.name, exact: true }).check();
  await additional.getByRole('checkbox', { name: higher.name, exact: true }).check();
  await dialog.getByLabel('Duration (seconds)', { exact: true }).fill('2');
  const included = await review(dialog);
  await included.getByText('Published model scenarios (4)', { exact: true }).press('Enter');
  await expect(
    included.getByText(`Start model scenario · ${opening.name}`, { exact: true }),
  ).toBeVisible();
  for (const { name } of [opening, higher, lower, guided]) {
    await expect(included.getByRole('listitem').filter({ hasText: name })).toHaveText(
      `${name} · ${name === guided.name ? 'Explain only' : 'Free play'}`,
    );
  }
  await included.getByText('Explain steps and Explore controls', { exact: true }).press('Enter');
  await expect(
    included.getByText(`Reset model scenario · ${guided.name}`, { exact: true }),
  ).toBeVisible();

  async function checkAudience(player: Locator, scenario: typeof higher) {
    const active = player.getByLabel('Active scenario', { exact: true });
    const scenarios = player.getByRole('combobox', { name: 'Scenario', exact: true });
    await expect(active).toHaveText(opening.name);
    await expect(scenarios.getByRole('option')).toHaveText([
      'Base scenario',
      opening.name,
      higher.name,
      lower.name,
    ]);
    await scenarios.selectOption(scenario.id);
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
    await expect(active).toHaveText(scenario.name);
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();

    await playerButton(player, 'Explain').click();
    await expect(player.getByRole('region', { name: 'Current Explain step' })).toContainText(
      step.title,
    );
    await expect(active).toHaveText(guided.name);
    await expect(player.getByText('Live frame 12', { exact: true })).toBeVisible();
    await playerButton(player, 'Free play').click();
    await expect(scenarios).toHaveValue(scenario.id);
    await expect(active).toHaveText(scenario.name);
  }

  const prepared = await preview(context, dialog, title);
  await checkAudience(prepared.player, higher);
  await prepared.tab.close();
  const downloading = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const download = await downloading;
  const archive = await readFile((await download.path())!);
  expect(await reviewedDigest(page)).toEqual({
    bytes: archive.length,
    hash: createHash('sha256').update(archive).digest('hex'),
  });
  expect(traffic.writes).toEqual([]);
  const files = unzipSync(archive);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(content.graph.simulation?.scenarios).toEqual([opening, guided, higher, lower]);
  expect(content.exposedScenarioIds).toEqual([opening.id, higher.id, lower.id]);

  const hosting = await servePackage(files, true);
  const shell = await servePackage(files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const hosted = await viewer.newPage();
    await hosted.goto(hosting.url);
    await checkAudience(hosted.getByRole('region', { name: 'Studio Player', exact: true }), lower);
    await hosted.close();

    const offline = await viewer.newPage();
    await offline.goto(shell.url);
    const open = offline.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: archive,
    });
    await checkAudience(
      offline.getByRole('region', { name: 'Studio Player', exact: true }),
      higher,
    );
    await expectOfflineAudience(offline, requests);
  } finally {
    await viewer.close();
    await shell.close();
    await hosting.close();
  }
});

test('plays a completed Explain run again from its captured opening in offline Player', async ({
  baseURL,
  browser,
  browserName,
}) => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const opening = { id: 'public-queue', name: 'Public baseline', overrides: {} };
  const guided = { id: 'guided-queue', name: 'Guided comparison', overrides: {} };
  graph.simulation!.scenarios = [opening, guided];
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Guided timeline', frameCount: 150 });
  project.markers = [{ id: markerId, sceneId, name: 'Guided opening', frame: 12 }];
  const first: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Introduction',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
  };
  const second: StudioExplainStep = {
    ...first,
    id: crypto.randomUUID(),
    title: 'Compare the guided model',
    score: { markerId, mode: 'reset', scenarioId: guided.id },
  };
  project.explainSteps = [first, second];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [sceneId], explainStepIds: [first.id, second.id], controlIds: [] },
    { seed: 42, durationSeconds: 2, scenarioId: opening.id },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const gate = await delayPlayerAcknowledgement(page, 'studio-state');
    await open.setInputFiles({
      name: 'explain-replay.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const step = player.getByRole('region', { name: 'Current Explain step', exact: true });
    const status = player.getByLabel('Playback status', { exact: true });
    const scenario = player.getByLabel('Active scenario', { exact: true });
    const frame = player.getByText(/^Live frame [0-9]+$/);
    const play = playerButton(player, 'Play');
    await playerButton(player, 'Explain').press('Enter');
    await expect(step.getByRole('heading', { name: first.title, exact: true })).toBeVisible();
    await playerButton(player, 'Next step').press('Enter');
    await expect(status).toHaveText('Paused');
    await expect(scenario).toHaveText(guided.name);
    await expect(player.getByText('Live frame 12', { exact: true })).toBeVisible();

    await play.press('Enter');
    await expect(status).toHaveText('Completed');
    const finalFrame = await frame.innerText();
    const [worker] = page.workers();
    expect(worker).toBeDefined();
    await expect(play).toBeEnabled();
    await gate.evaluate((hold) => hold.arm());
    await play.press('Enter');
    await expect.poll(() => gate.evaluate((hold) => hold.waiting())).toBe(true);
    await expect(status).toHaveText('Resetting…');
    await expect(
      player.getByRole('combobox', { name: 'Explain step', exact: true }),
    ).toBeDisabled();
    await expect(playerButton(player, 'Previous step')).toBeDisabled();
    await expect(playerButton(player, 'Stop run')).toBeEnabled();
    await gate.evaluate((hold) => hold.release());
    await expect(status).toHaveText('Playing');
    await expect(play).toBeFocused();
    await expect(step.getByRole('heading', { name: second.title, exact: true })).toBeVisible();
    await expect(scenario).toHaveText(guided.name);
    await expect(player.getByLabel('Live scene', { exact: true })).toHaveText('Guided timeline');
    await expect(status).toHaveText('Completed');
    await expect(frame).toHaveText(finalFrame);
    expect(page.workers()).toEqual([worker]);

    await playerButton(player, 'Reset').press('Enter');
    await expect(step.getByRole('heading', { name: first.title, exact: true })).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(scenario).toHaveText(opening.name);
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('restarts markerless Explain from the package opening after a later reset in offline Player', async ({
  browser,
  browserName,
  page,
}) => {
  const graph = createStudioExploreExample('redundancy');
  graph.diagram.name = 'Published Explain opening';
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  const openingScene = { id: crypto.randomUUID(), name: 'Opening timeline', frameCount: 48 };
  const laterScene = { id: crypto.randomUUID(), name: 'Later timeline', frameCount: 48 };
  const openingMarker = {
    id: crypto.randomUUID(),
    name: 'Package opening mark',
    sceneId: openingScene.id,
    frame: 4,
  };
  const laterMarker = {
    id: crypto.randomUUID(),
    name: 'Late example mark',
    sceneId: laterScene.id,
    frame: 30,
  };
  const introductory = {
    id: 'authored-intro',
    name: 'Package introductory scenario',
    overrides: {},
  };
  const advanced = { id: 'authored-later', name: 'Later example scenario', overrides: {} };
  graph.simulation!.scenarios = [introductory, advanced];
  const first: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Try the opening',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    exploreControlIds: [load.id],
  };
  const second: StudioExplainStep = {
    ...first,
    id: crypto.randomUUID(),
    title: 'Reset into the later example',
    score: { markerId: laterMarker.id, mode: 'reset', scenarioId: advanced.id },
  };
  project.scenes.push(openingScene, laterScene);
  project.markers = [openingMarker, laterMarker];
  project.explainSteps = [first, second];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };

  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-opening.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const archive = await downloadPackage(page, {
    controls: [load.label],
    explainSteps: [first.title, second.title],
    scenarioId: introductory.id,
    startMarkerId: openingMarker.id,
  });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const scenario = player.getByLabel('Active scenario', { exact: true });
    const scene = player.getByLabel('Live scene', { exact: true });
    const step = player.getByRole('region', { name: 'Current Explain step', exact: true });
    const status = player.getByLabel('Playback status', { exact: true });
    const offeredLoad = player.getByRole('article', { name: load.label, exact: true });
    const loadValue = offeredLoad.getByRole('spinbutton', {
      name: 'Offered load value',
      exact: true,
    });

    await playerButton(player, 'Explain').press('Enter');
    await expect(step.getByRole('heading', { name: first.title, exact: true })).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(scenario).toHaveText(introductory.name);
    await expect(scene).toHaveText(openingScene.name);
    await expect(player.getByText('Live frame 4', { exact: true })).toBeVisible();

    await playerButton(player, 'Next step').press('Enter');
    await expect(step.getByRole('heading', { name: second.title, exact: true })).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(scenario).toHaveText(advanced.name);
    await expect(scene).toHaveText(laterScene.name);
    await expect(player.getByText('Live frame 30', { exact: true })).toBeVisible();
    await offeredLoad
      .getByRole('slider', { name: 'Offered load slider', exact: true })
      .press('End');
    await playerButton(offeredLoad, 'Apply Offered load').click();
    await expect(offeredLoad.getByText('7200 items/hour', { exact: true })).toBeVisible();

    await playerButton(player, 'Previous step').press('Enter');
    await expect(step.getByRole('heading', { name: first.title, exact: true })).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(scenario).toHaveText(advanced.name);
    await expect(scene).toHaveText(laterScene.name);
    await expect(loadValue).toHaveValue('7200');

    await playerButton(player, 'Reset').press('Enter');
    await expect(status).toHaveText('Paused');
    await expect(scenario).toHaveText(introductory.name);
    await expect(scene).toHaveText(openingScene.name);
    await expect(player.getByText('Live frame 4', { exact: true })).toBeVisible();
    await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
    await expect(loadValue).toHaveValue('3600');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('plays the exported Mass and impulse comparison offline with desktop keys and mobile touch', async ({
  browser,
  page,
}) => {
  const title = 'Mass and impulse';
  const source = 'on spriteEntered\n  apply impulse 4 0 to body event.bodyId\nend';
  const balls = [
    { name: 'Light ball', massKg: 1, speed: '4.00' },
    { name: 'Heavy ball', massKg: 4, speed: '1.00' },
  ];
  await openStudio(page);
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: 'Open mass and impulse example', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();

  const decode = (file: string) => JSON.parse(new TextDecoder().decode(archive.files[file]));
  const published = decode('content.json') as StudioPlayerContent;
  const project = getStudioProject(published.graph)!;
  expect(decode('manifest.json')).toMatchObject({
    revision: { diagramId: published.graph.diagram.id, version: published.graph.diagram.version },
    physics: { engine: 'planck@1.4.2', stepTicks: 50 },
    languageVersions: [4],
  });
  const sprites = balls.map(({ name, massKg }) => {
    const sprite = project.sprites.find((item) => item.name === name)!;
    expect(project.bodies?.find(({ id }) => id === sprite.bodyId)).toMatchObject({
      type: 'dynamic',
      massKg,
      velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
    });
    return sprite;
  });

  const hosting = await servePackage(archive.files, true);
  const packageOrigin = new URL(hosting.url).origin;
  try {
    for (const { name, viewport, touch } of [
      { name: 'Desktop keyboard', viewport: { width: 1440, height: 900 }, touch: false },
      { name: 'Narrow touch', viewport: { width: 390, height: 844 }, touch: true },
    ]) {
      await test.step(name, async () => {
        const viewer = await browser.newContext({
          viewport,
          hasTouch: touch,
          serviceWorkers: 'block',
        });
        try {
          const offHostRequests: string[] = [];
          await viewer.route(
            (url) => /^https?:$/.test(url.protocol) && url.origin !== packageOrigin,
            (route) => {
              offHostRequests.push(route.request().url());
              return route.abort();
            },
          );
          const standalone = await viewer.newPage();
          await standalone.goto(hosting.url);
          const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
          await expect(player.getByRole('heading', { name: title, level: 1 })).toBeVisible();
          const requests = await keepOffline(viewer, true);
          const play = playerButton(player, 'Play');
          const status = player.getByLabel('Playback status', { exact: true });
          const stage = player.getByRole('region', { name: 'Stage', exact: true });
          const results = stage.getByRole('region', { name: 'Physics values', exact: true });
          const readout = (label: string) =>
            results.getByText(label, { exact: true }).locator('..');
          const pose = () =>
            Promise.all(
              sprites.map(({ id }) =>
                stage.locator(`[data-sprite-id="${id}"]`).evaluate((element: HTMLElement) => ({
                  x: Number.parseFloat(element.style.left),
                  y: Number.parseFloat(element.style.top),
                })),
              ),
            );
          const activate = (control: Locator) => (touch ? control.tap() : control.press('Enter'));
          const initial = await pose();
          expect(standalone.workers()).toHaveLength(0);
          await expect(play).toBeDisabled();
          for (const { name, massKg } of balls) {
            await expect(readout(name)).toContainText(`${massKg} kg`);
            await expect(readout(name)).toContainText('Speed 0.00 m/s');
          }

          const definitions = player.getByRole('region', { name: 'Behavior sources', exact: true });
          await activate(definitions.getByText('Same impulse · v4', { exact: true }));
          const code = definitions.getByLabel('Source for Same impulse', { exact: true });
          await expect(code).toBeVisible();
          expect(await code.textContent()).toBe(source);
          await activate(playerButton(definitions, 'Allow Same impulse'));
          await expect(play).toBeEnabled();
          expect(standalone.workers()).toHaveLength(0);
          const startingWorker = standalone.waitForEvent('worker');
          await activate(play);
          expect((await startingWorker).url()).toMatch(/^(blob|data):/);
          for (const { name, speed } of balls)
            await expect(readout(name)).toContainText(`Speed ${speed} m/s`);
          await expect.poll(async () => (await pose())[1].x - initial[1].x).toBeGreaterThan(1);
          await activate(playerButton(player, 'Pause'));
          await expect(status).toHaveText('Paused');
          const moved = await pose();
          expect(moved.map(({ y }) => y)).toEqual(initial.map(({ y }) => y));
          expect((moved[0].x - initial[0].x) / (moved[1].x - initial[1].x)).toBeCloseTo(4, 2);

          await activate(playerButton(player, 'Reset'));
          await expect(status).toHaveText('Ready');
          await expect(player.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
          expect(await pose()).toEqual(initial);
          for (const { name } of balls) await expect(readout(name)).toContainText('Speed 0.00 m/s');
          expect(offHostRequests).toEqual([]);
          await expectOfflineAudience(standalone, requests);
        } finally {
          await viewer.close();
        }
      });
    }
  } finally {
    await hosting.close();
  }
});

test('shows the packaged budget and cost rates that limit the same audience run', async ({
  browser,
  browserName,
  context,
  page,
}) => {
  const graph = createStudioExploreExample('queue');
  const title = 'Published operating assumptions';
  graph.diagram.name = title;
  const model = graph.simulation!;
  model.description = 'Queue at a service desk.';
  model.economics = { maximumBudget: 28.75 };
  const work = model.nodes.find((node) => node.type === 'work')!;
  work.work.costPerHour = 3600;
  const support = {
    id: 'support-pool',
    name: 'Support pool',
    unit: 'seat',
    capacity: 1,
    costPerHour: 0,
  };
  model.resources = [support];
  const capped = {
    id: 'public-budget',
    name: 'Budget cap trial',
    overrides: { economics: { maximumBudget: 1.25 } },
  };
  const uncapped = {
    id: 'guided-uncapped',
    name: 'Guided uncapped trial',
    overrides: { economics: null, resources: { [support.id]: { costPerHour: null } } },
  };
  const privateBudget = {
    id: 'excluded-budget',
    name: 'Private budget',
    overrides: { economics: { maximumBudget: 914.63 } },
  };
  model.scenarios = [capped, uncapped, privateBudget];
  const project = getStudioProject(graph)!;
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  project.scenes.push({ id: sceneId, name: 'Workshop', frameCount: 150 });
  project.markers = [{ id: markerId, sceneId, name: 'Uncapped workshop', frame: 12 }];
  const step = {
    id: crypto.randomUUID(),
    title: 'Compare without the cap',
    instruction: 'Continue the same queue with no budget cap.',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    score: { markerId, mode: 'reset' as const, scenarioId: uncapped.id },
  };
  project.explainSteps = [step];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const traffic = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'published-economics.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const dialog = await openExport(page);
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(capped.id);
  await dialog.getByRole('checkbox', { name: step.title, exact: true }).check();
  await dialog.getByLabel('Duration (seconds)', { exact: true }).fill('3');
  const included = await review(dialog);
  const economy = included.getByText('Included model budget and costs', { exact: true });
  await economy.press('Enter');
  await included.getByText('Base scenario costs', { exact: true }).press('Enter');
  const base = included.locator('dl[aria-label="Base scenario costs"]');
  const values = (scope: Locator, label: string) =>
    scope
      .locator('div')
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator('dd');
  await expect(values(base, 'Maximum budget')).toHaveText('28.75 SEK');
  await expect(values(base, 'Work · Service desk · Cost per hour')).toHaveText('3600 SEK per hour');
  await expect(values(base, 'Resource · Support pool · Cost per hour')).toHaveText(
    '0 SEK per hour',
  );

  const cappedLabel = `Scenario cost overrides · ${capped.name}`;
  await included.getByText(cappedLabel, { exact: true }).press('Enter');
  const cappedCosts = included.locator(`dl[aria-label="${cappedLabel}"]`);
  await expect(values(cappedCosts, 'Maximum budget')).toHaveText('1.25 SEK');
  const uncappedLabel = `Scenario cost overrides · ${uncapped.name}`;
  await included.getByText(uncappedLabel, { exact: true }).press('Enter');
  const uncappedCosts = included.locator(`dl[aria-label="${uncappedLabel}"]`);
  await expect(values(uncappedCosts, 'Maximum budget')).toHaveText('Clears the saved value');
  await expect(values(uncappedCosts, 'Resource · Support pool · Cost per hour')).toHaveText(
    'Clears the saved value',
  );
  await expect(
    included.getByText(`Scenario cost overrides · ${privateBudget.name}`, { exact: true }),
  ).toHaveCount(0);

  async function checkBudget(player: Locator) {
    await expect(player.getByLabel('Active scenario', { exact: true })).toHaveText(capped.name);
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Failed');
    await expect(player.getByRole('alert')).toHaveText('Maximum simulation budget reached.');
    await expect(player.getByText('Simulation 1.250 s', { exact: true })).toBeVisible();
  }

  const detached = await preview(context, dialog, title);
  await checkBudget(detached.player);
  await detached.tab.close();
  const downloading = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const download = await downloading;
  const archive = await readFile((await download.path())!);
  expect(await reviewedDigest(page)).toEqual({
    bytes: archive.length,
    hash: createHash('sha256').update(archive).digest('hex'),
  });
  expect(traffic.writes).toEqual([]);
  const files = unzipSync(archive);
  const packed = JSON.parse(new TextDecoder().decode(files['content.json'])) as StudioPlayerContent;
  expect(packed.graph.simulation?.economics).toEqual(model.economics);
  expect(packed.graph.simulation?.scenarios).toEqual([capped, uncapped]);
  expect(packed.graph.simulation?.nodes.find(({ id }) => id === work.id)).toEqual(work);
  expect(packed.graph.simulation?.resources).toEqual([support]);
  expect(packed.exposedScenarioIds).toEqual([capped.id]);

  const shell = await servePackage(files, false);
  const offline = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const viewer = await offline.newPage();
    await viewer.goto(shell.url);
    const open = viewer.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(offline, browserName === 'webkit');
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: archive,
    });
    const player = viewer.getByRole('region', { name: 'Studio Player', exact: true });
    await checkBudget(player);
    await playerButton(player, 'Explain').click();
    await expect(player.getByRole('region', { name: 'Current Explain step' })).toContainText(
      step.title,
    );
    await expect(player.getByLabel('Active scenario', { exact: true })).toHaveText(uncapped.name);
    await expect(player.getByText('Live frame 12', { exact: true })).toBeVisible();
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
    await expect(player.getByText('Simulation 3.000 s', { exact: true })).toBeVisible();
    await expectOfflineAudience(viewer, requests);
  } finally {
    await offline.close();
    await shell.close();
  }
});

test('discloses packaged particle attributes that drive audience routing', async ({
  context,
  browser,
  browserName,
  page,
}) => {
  const graph = createStudioExploreExample('redundancy');
  const title = graph.diagram.name;
  const model = graph.simulation!;
  const category = model.particleTypes[0];
  const router = model.nodes.find((node) => node.type === 'router')!;
  const baseTag = 'normal-queue';
  const workshopTag = 'expedited-queue';
  category.attributes = {
    dispatchLane: baseTag,
    fragile: false,
    itemCount: 0,
    inspectionCode: 'base inspection',
    ...Object.fromEntries(
      Array.from({ length: 97 }, (_, index) => [`audit-${index + 1}`, index + 1]),
    ),
  };
  category.metadata = { editorComment: 'Different private workspace metadata' };
  const criterion = {
    field: 'attribute' as const,
    key: 'dispatchLane',
    operator: 'eq' as const,
    value: workshopTag,
  };
  router.router.rules![0].condition = criterion;
  const source = model.nodes.find((node) => node.type === 'source')!;
  const secondary = {
    ...category,
    id: 'inspection-sample',
    name: 'Inspection sample',
    attributes: { retired: 'Sample record' },
  };
  model.particleTypes.push(secondary);
  const scenario = {
    id: 'scenario-workshop',
    name: 'Workshop routing',
    description: 'Shows expedited routing during the workshop.',
    overrides: {
      nodes: { [source.id]: { name: 'Workshop arrivals' } },
      particleTypes: {
        [category.id]: {
          attributes: {
            dispatchLane: workshopTag,
            fragile: true,
            itemCount: 2,
            inspectionCode: null,
          },
        },
        [secondary.id]: { attributes: null },
      },
    },
  };
  const omitted = {
    id: 'scenario-unpublished',
    name: 'Routine internal review',
    overrides: {
      particleTypes: { [category.id]: { attributes: { dispatchLane: 'unpublished-lane' } } },
    },
  };
  model.scenarios = [scenario, omitted];
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const traffic = await auditAudienceTraffic(context, page);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'routing-attributes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const dialog = await openExport(page);
  for (const name of ['Offered load', 'Primary route', 'Reserve route'])
    await dialog.getByRole('checkbox', { name, exact: true }).check();
  await dialog
    .getByRole('combobox', { name: 'Start scenario', exact: true })
    .selectOption(scenario.id);
  await dialog.getByLabel('Duration (seconds)', { exact: true }).fill('2');
  const included = await review(dialog);
  await included.getByText('Included model descriptions', { exact: true }).press('Enter');
  await included.getByText('Included Chart content', { exact: true }).press('Enter');
  await included.getByText('Included playback settings', { exact: true }).press('Enter');
  await expect(included.getByText(scenario.description, { exact: true })).toBeVisible();
  const attributesSummary = included.getByText('Included particle attributes', { exact: true });
  const attributes = attributesSummary.locator('..');
  await attributesSummary.press('Enter');
  const base = attributes.getByLabel('Base scenario · Item attributes', { exact: true });
  await expect(base).toHaveCount(0);
  await attributes.getByText('Base scenario', { exact: true }).press('Enter');
  const baseGroup = attributes.getByText('Base scenario', { exact: true }).locator('..');
  await expect(baseGroup.getByText(category.id, { exact: true })).toBeVisible();
  await expect(
    baseGroup.getByText(`Source nodes · ${source.name} (${source.id})`, { exact: true }),
  ).toBeVisible();
  const value = (list: Locator, name: string) =>
    list.getByText(name, { exact: true }).locator('..').locator('dd');
  await expect(value(base, 'dispatchLane')).toHaveText(JSON.stringify(baseTag));
  await expect(value(base, 'fragile')).toHaveText('false');
  await expect(value(base, 'itemCount')).toHaveText('0');
  await expect(base.locator('dt')).toHaveCount(100);
  await baseGroup
    .getByRole('combobox', { name: 'Item attribute page', exact: true })
    .selectOption({ label: '101–101 of 101' });
  await expect(base.locator('dt')).toHaveCount(1);
  await expect(value(base, 'audit-97')).toHaveText('97');

  const scenarioLabel = `Scenario override · ${scenario.name}`;
  const scenarioSummary = attributes.getByText(scenarioLabel, { exact: true });
  const scenarioGroup = scenarioSummary.locator('..');
  await scenarioSummary.press('Enter');
  const override = attributes.getByLabel(`${scenarioLabel} · Item attributes`, { exact: true });
  await expect(value(override, 'dispatchLane')).toHaveText(JSON.stringify(workshopTag));
  await expect(value(override, 'fragile')).toHaveText('true');
  await expect(value(override, 'itemCount')).toHaveText('2');
  await expect(value(override, 'inspectionCode')).toHaveText('Clears the attribute');
  await expect(
    scenarioGroup.getByText(`Source nodes · Workshop arrivals (${source.id})`, { exact: true }),
  ).toBeVisible();
  await expect(scenarioGroup.getByText('Clears all attributes', { exact: true })).toBeVisible();
  await expect(included.getByText('unpublished-lane', { exact: false })).toHaveCount(0);

  const expectRoute = async (viewer: Page, destination: string) => {
    const player = viewer.getByRole('region', { name: 'Studio Player', exact: true });
    const readout = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
    await playerButton(player, 'Play').click();
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText('Completed');
    await expect(readout).toContainText(`Last route: ${destination}`);
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expect(readout).toContainText(`Last route: ${destination}`);
  };

  const previewed = await preview(context, dialog, title);
  await expectRoute(previewed.tab, 'Primary route');
  await previewed.tab.close();
  const downloading = page.waitForEvent('download');
  await playerButton(dialog, 'Download Player package').click();
  const download = await downloading;
  const archive = await readFile((await download.path())!);
  const archiveHash = createHash('sha256').update(archive).digest('hex');
  expect(await reviewedDigest(page)).toEqual({ bytes: archive.length, hash: archiveHash });
  expect(traffic.writes).toEqual([]);

  const files = unzipSync(archive);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(content.graph.simulation?.particleTypes.map(({ attributes }) => attributes)).toEqual([
    category.attributes,
    secondary.attributes,
  ]);
  expect(content.graph.simulation?.particleTypes[0].metadata).toBeUndefined();
  expect(content.graph.simulation?.scenarios).toEqual([scenario]);
  const shell = await servePackage(files, false);
  const offline = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const audience = await offline.newPage();
    await audience.goto(shell.url);
    const open = audience.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(offline, browserName === 'webkit');
    await open.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: archive,
    });
    await expectRoute(audience, 'Primary route');
    await audience.getByRole('combobox', { name: 'Scenario', exact: true }).selectOption('');
    await expectRoute(audience, 'Reserve route');
    await expectOfflineAudience(audience, requests);
  } finally {
    await offline.close();
    await shell.close();
  }
});

test('keeps focus while changing route and numeric Explore controls in a reviewed Player', async ({
  browserName,
  context,
  page,
}) => {
  await openRedundancyExample(page);
  const dialog = await openExport(page);
  for (const name of ['Offered load', 'Primary route', 'Reserve route'])
    await dialog.getByRole('checkbox', { name, exact: true }).check();
  await review(dialog);
  const { tab, player } = await preview(context, dialog, 'Redundancy example');
  await tab.setViewportSize({ width: 390, height: 844 });
  const controls = player.getByRole('region', { name: 'Explore controls', exact: true });
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
  const acknowledgement = await delayPlayerAcknowledgement(tab, 'studio-explore-result');
  const tabKey = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  await expect(primary).toBeChecked();
  await primary.focus();
  await acknowledgement.evaluate((worker) => worker.arm());
  await tab.keyboard.press('Space');
  await expect.poll(() => acknowledgement.evaluate((worker) => worker.waiting())).toBe(true);
  await expect(primary).toBeDisabled();
  await expect(primary).toBeFocused();
  await expect(primary).toHaveCSS('outline-style', 'solid');
  const applied = await primary.isChecked();
  await tab.keyboard.press('Space');
  await expect(primary).toHaveJSProperty('checked', applied);
  await acknowledgement.evaluate((worker) => worker.release());
  await expect(primary).not.toBeChecked();
  await expect(primary).toBeEnabled();
  await expect(primary).toBeFocused();
  await tab.keyboard.press(tabKey);
  await expect(reserve).toBeFocused();

  const offeredLoad = controls.getByRole('article', { name: 'Offered load', exact: true });
  const slider = offeredLoad.getByRole('slider', { name: 'Offered load slider', exact: true });
  const input = offeredLoad.getByRole('spinbutton', { name: 'Offered load value', exact: true });
  const apply = playerButton(offeredLoad, 'Apply Offered load');
  await slider.press('End');
  await tab.keyboard.press(tabKey);
  await expect(input).toBeFocused();
  await tab.keyboard.press(tabKey);
  await expect(apply).toBeFocused();
  await tab.keyboard.press('Enter');
  await expect(offeredLoad.getByText('7200 items/hour', { exact: true })).toBeVisible();
  await expect(input).toBeEnabled();
  await expect(apply).toBeDisabled();
  await expect(apply).toBeFocused();
  await expect(apply).toHaveCSS('outline-style', 'solid');
  await tab.keyboard.press(tabKey);
  await expect(primary).toBeFocused();
  await tab.close();
});

test('opens a local redundancy ZIP offline and verifies replay with the published controls', async ({
  browser,
  browserName,
  page,
}, testInfo) => {
  await openRedundancyExample(page);
  const archive = await downloadPackage(page, {
    controls: ['Offered load', 'Primary route', 'Reserve route'],
  });
  const content = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const project = getStudioProject(content.graph)!;
  expect(project.scenes).toEqual([]);
  expect(project.sprites).toEqual([]);
  expect(project.stageFrame).toBeUndefined();
  const modelAssumptions = content.graph.simulation!.description!;
  expect(modelAssumptions).toContain('abstract items');
  const zipPath = testInfo.outputPath(archive.name);
  await writeFile(zipPath, archive.bytes);
  await page.close();
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1100, height: 900 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    // Block network requests without blocking local File and Blob reads in WebKit.
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles(zipPath);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(
      player.getByRole('heading', { name: 'Redundancy example', level: 1 }),
    ).toBeVisible();
    const assumptions = player.getByText('Model assumptions', { exact: true });
    const description = player.getByText(modelAssumptions, { exact: true });
    await expect(description).toBeHidden();
    await assumptions.press('Enter');
    await expect(description).toBeVisible();
    await assumptions.press('Enter');
    await expect(description).toBeHidden();
    const controls = player.getByRole('region', { name: 'Explore controls', exact: true });
    const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
    const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
    const offeredLoad = controls.getByRole('article', { name: 'Offered load', exact: true });
    const slider = offeredLoad.getByRole('slider', { name: 'Offered load slider', exact: true });
    const proposal = offeredLoad.getByRole('spinbutton', {
      name: 'Offered load value',
      exact: true,
    });
    const apply = playerButton(offeredLoad, 'Apply Offered load');
    const verify = playerButton(player, 'Verify replay');
    await expect(primary).toBeChecked();
    await expect(reserve).toBeChecked();
    await expect(verify).toBeDisabled();
    await expect(proposal).toHaveValue('3600');
    await expect(apply).toBeDisabled();
    await playerButton(player, 'Play').press('Enter');
    await expect(verify).toBeDisabled();
    const charts = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
    const stage = player.getByRole('region', { name: 'Stage Explore readout', exact: true });
    await expect(player.locator('[data-stage-frame]')).toHaveCount(0);
    await expect(charts.getByText('Last route: Primary route', { exact: true })).toBeVisible();
    await primary.press('Space');
    await expect(primary).not.toBeChecked();
    await expect(charts.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await expect(stage.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await reserve.click();
    await expect(reserve).not.toBeChecked();
    await expect(charts.getByText(/^Failed deliveries: [1-9]\d*$/)).toBeVisible();
    await expect(stage.getByText('Last route: No open route', { exact: true })).toBeVisible();

    await reserve.press('Space');
    await expect(reserve).toBeChecked();
    await expect(charts.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await expect(stage.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await playerButton(player, 'Pause').click();
    const status = player.getByLabel('Playback status', { exact: true });
    await expect(status).toHaveText('Paused');
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const time = (await clock.textContent())!.slice('Simulation '.length);
    const frozenCharts = (await charts.textContent())!;
    const frozenStage = (await stage.textContent())!;
    const delivered = charts.getByText(/^Delivered: \d+$/).locator('strong');
    const frozenDeliveries = Number(await delivered.textContent());
    await slider.press('End');
    await expect(proposal).toHaveValue('7200');
    await expect(offeredLoad.getByText('3600 items/hour', { exact: true })).toBeVisible();
    await expect(apply).toBeEnabled();
    await verify.click();
    const verified = player.getByText(`Replay verified at ${time}`, { exact: true });
    await expect(verified).toBeVisible();
    await expect(status).toHaveText('Paused');
    await expect(clock).toHaveText(`Simulation ${time}`);
    await expect(charts).toHaveText(frozenCharts);
    await expect(stage).toHaveText(frozenStage);
    await expect(primary).not.toBeChecked();
    await expect(reserve).toBeChecked();
    await expect(proposal).toHaveValue('7200');
    await expect(apply).toBeEnabled();

    await playerButton(player, 'Play').press('Enter');
    await expect
      .poll(async () => Number(await delivered.textContent()))
      .toBeGreaterThan(frozenDeliveries);
    await expect(charts.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await expect(proposal).toHaveValue('7200');
    await playerButton(player, 'Reset').click();
    await expect(primary).toBeChecked();
    await expect(reserve).toBeChecked();
    await expect(verified).toHaveCount(0);
    await expect(verify).toBeDisabled();
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(proposal).toHaveValue('3600');
    await expect(slider).toHaveValue('3600');
    await expect(apply).toBeDisabled();
    await expect(
      charts.getByText('Last route: Waiting for traffic', { exact: true }),
    ).toBeVisible();
    await expect(stage.getByText('Failed deliveries: 0', { exact: true })).toBeVisible();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('keeps the active Player on rejected ZIP replacement and opens only the latest valid ZIP', async ({
  browser,
  browserName,
  page,
}) => {
  await openRedundancyExample(page);
  const archive = await downloadPackage(page, {
    controls: ['Offered load', 'Primary route', 'Reserve route'],
  });
  const replacement = await downloadPackage(page, { controls: ['Reserve route'] });
  await page.close();

  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const loadZip = (name: string, buffer: Buffer) =>
      open.setInputFiles({ name, buffer, mimeType: 'application/zip' });
    const reads = await standalone.evaluateHandle(() => {
      const readFile = File.prototype.arrayBuffer;
      let held: { name: string; release: () => void } | undefined;
      File.prototype.arrayBuffer = async function (this: File) {
        const bytes = await readFile.call(this);
        if (this.name.startsWith('delayed-')) {
          await new Promise<void>((release) => {
            held = { name: this.name, release };
          });
        }
        return bytes;
      };
      return {
        pending: () => held?.name,
        release: async () => {
          held?.release();
          held = undefined;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        },
      };
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const checking = standalone.getByText('Checking Player files…', { exact: true });
    const error = standalone.getByRole('alert');
    const status = player.getByLabel('Playback status', { exact: true });
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const controls = player.getByRole('region', { name: 'Explore controls', exact: true });
    const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
    const proposal = controls.getByRole('spinbutton', { name: 'Offered load value', exact: true });
    const slider = controls.getByRole('slider', { name: 'Offered load slider', exact: true });
    const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
    const charts = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
    const play = playerButton(player, 'Play');
    const pause = playerButton(player, 'Pause');

    await loadZip(archive.name, archive.bytes);
    await expect(status).toHaveText('Ready');
    const originalPlayer = await player.elementHandle();
    const workerStarted = standalone.waitForEvent('worker');
    await play.click();
    const originalWorker = await workerStarted;
    await expect(primary).toBeEnabled();
    await expect(primary).toBeChecked();
    await primary.press('Space');
    await expect(primary).not.toBeChecked();
    await expect(charts.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await pause.click();
    await expect(status).toHaveText('Paused');
    const pausedAt = (await clock.textContent())!;
    await slider.press('End');
    await expect(proposal).toHaveValue('7200');
    await proposal.focus();

    const assertPausedPlayer = async () => {
      await expect(status).toHaveText('Paused');
      await expect(clock).toHaveText(pausedAt);
      await expect(primary).not.toBeChecked();
      await expect(proposal).toHaveValue('7200');
      await expect(proposal).toBeFocused();
      expect(
        await player.evaluate((element, original) => element === original, originalPlayer),
      ).toBe(true);
      expect(standalone.workers()).toEqual([originalWorker]);
    };

    await loadZip('delayed-invalid.zip', Buffer.from('not a ZIP'));
    await expect(checking).toBeVisible();
    await expect.poll(() => reads.evaluate((gate) => gate.pending())).toBe('delayed-invalid.zip');
    await assertPausedPlayer();
    await reads.evaluate((gate) => gate.release());
    await expect(error).toHaveText('Invalid or unsupported Player ZIP package.');
    await expect(checking).toBeHidden();
    await assertPausedPlayer();

    const manifest = JSON.parse(Buffer.from(replacement.files['manifest.json']).toString('utf8'));
    const future = {
      ...replacement.files,
      'manifest.json': Buffer.from(JSON.stringify({ ...manifest, formatVersion: 2 })),
    };
    const incomplete = { ...replacement.files };
    const asset = Object.keys(incomplete).find((path) => path.startsWith('assets/'));
    expect(asset, 'The reviewed package includes a runtime asset').toBeDefined();
    delete incomplete[asset!];

    for (const [file, entries, diagnostic] of [
      ['future.zip', future, 'Unsupported Player package or execution contract version.'],
      ['incomplete.zip', incomplete, 'Player package does not contain its declared files.'],
    ] as const) {
      await loadZip(file, Buffer.from(zipSync(entries)));
      await expect(error).toHaveText(diagnostic);
      await expect(checking).toBeHidden();
      await assertPausedPlayer();
    }

    await play.click();
    await expect(clock).not.toHaveText(pausedAt);
    expect(standalone.workers()).toEqual([originalWorker]);
    await pause.click();
    await expect(status).toHaveText('Paused');
    await loadZip('delayed-older.zip', archive.bytes);
    await expect.poll(() => reads.evaluate((gate) => gate.pending())).toBe('delayed-older.zip');
    await expect(open).toBeEnabled();
    await expect(status).toHaveText('Paused');
    await play.focus();

    await loadZip(replacement.name, replacement.bytes);
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect(reserve).toBeChecked();
    await expect(primary).toHaveCount(0);
    await expect(proposal).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(await originalPlayer.evaluate((element) => element.isConnected)).toBe(false);
    await expect.poll(() => standalone.workers().length).toBe(0);
    await reads.evaluate((gate) => gate.release());
    await expect(checking).toBeHidden();
    await expect(error).toHaveCount(0);
    await expect(reserve).toBeChecked();
    await expect(primary).toHaveCount(0);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('cancels a delayed Player replay result, verifies again, and stops a pending replay', async ({
  browser,
  browserName,
  page,
}) => {
  await openStudio(page);
  const archive = await downloadPackage(page);
  await page.close();
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const replay = await standalone.evaluateHandle(() => {
      const NativeWorker = window.Worker;
      let delayNext = false;
      let terminated = 0;
      let delayed: { result: StudioReplayVerification; deliver: () => void } | undefined;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', (message) => {
            if (
              !delayNext ||
              message.data.kind !== 'studio-replay-result' ||
              !message.data.verification
            )
              return;
            delayNext = false;
            message.stopImmediatePropagation();
            delayed = {
              result: message.data.verification,
              deliver: () => this.onmessage?.call(this, message),
            };
          });
        }

        terminate() {
          terminated += 1;
          super.terminate();
        }
      };
      return {
        arm: () => {
          delayNext = true;
        },
        result: () => delayed?.result,
        terminated: () => terminated,
        release: async () => {
          const held = delayed;
          delayed = undefined;
          held?.deliver();
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        },
      };
    });
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const play = playerButton(player, 'Play');
    const pause = playerButton(player, 'Pause');
    const verify = playerButton(player, 'Verify replay');
    const cancel = playerButton(player, 'Cancel replay');
    const stop = playerButton(player, 'Stop run');
    const status = player.getByLabel('Playback status', { exact: true });
    const clock = player.getByText(/^Simulation \d+\.\d{3} s$/);
    const frame = player.getByText(/^Live frame \d+$/);
    const verified = player.getByText(/^Replay verified at /);
    const beginDelayedReplay = async () => {
      await replay.evaluate((gate) => gate.arm());
      await verify.click();
      await expect
        .poll(() => replay.evaluate((gate) => gate.result()))
        .toMatchObject({ version: 1 });
      await expect(status).toHaveText(/^Verifying replay/);
      await expect(play).toBeDisabled();
      await expect(cancel).toBeEnabled();
      await expect(stop).toBeEnabled();
    };

    await play.click();
    await expect(clock).not.toHaveText('Simulation 0.000 s');
    await pause.click();
    await expect(status).toHaveText('Paused');
    const pausedClock = (await clock.textContent())!;
    const pausedFrame = (await frame.textContent())!;

    await beginDelayedReplay();
    await cancel.press('Enter');
    await expect(status).toHaveText('Paused');
    await expect(play).toBeEnabled();
    await expect(verify).toBeFocused();
    await expect(clock).toHaveText(pausedClock);
    await expect(frame).toHaveText(pausedFrame);
    await replay.evaluate((gate) => gate.release());
    await expect(verified).toHaveCount(0);

    await verify.click();
    await expect(verified).toHaveText(pausedClock.replace(/^Simulation /, 'Replay verified at '));
    await expect(status).toHaveText('Paused');
    await expect(clock).toHaveText(pausedClock);
    await expect(frame).toHaveText(pausedFrame);
    await play.click();
    await expect(clock).not.toHaveText(pausedClock);
    await pause.click();
    await expect(status).toHaveText('Paused');

    await beginDelayedReplay();
    const previousTerminations = await replay.evaluate((gate) => gate.terminated());
    await stop.press('Enter');
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await expect
      .poll(() => replay.evaluate((gate) => gate.terminated()))
      .toBe(previousTerminations + 1);
    await replay.evaluate((gate) => gate.release());
    await expect(status).toHaveText('Ready');
    await expect(verify).toBeDisabled();
    await expect(play).toBeEnabled();
    await expect(play).toBeFocused();
    await expect(verified).toHaveCount(0);
    await expect(player.getByRole('alert')).toHaveCount(0);
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

const scoreCases = [
  {
    fixture: countdown,
    title: 'Studio · Countdown',
    async verify(player: Locator) {
      const stage = player.getByRole('region', { name: 'Stage', exact: true });
      await expect(
        stage.getByText('Countdown · 30 Score frames per second', { exact: true }),
      ).toBeVisible();
      await expect(stage.getByText('3', { exact: true })).toHaveCount(0);
      await playerButton(player, 'Play').tap();
      await expect(stage.getByText('3', { exact: true })).toBeVisible();
      await expect(stage.getByText('2', { exact: true })).toBeVisible();
      await expect(stage.getByText('1', { exact: true })).toBeVisible();
      await expect(stage.getByText('Go!', { exact: true })).toBeVisible();
      await playerButton(player, 'Reset').tap();
      await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
      await expect(stage.getByText('3', { exact: true })).toHaveCount(0);
    },
  },
  {
    fixture: queue,
    title: 'Studio · Normalday and Rush',
    async verify(player: Locator) {
      const stage = player.getByRole('region', { name: 'Stage', exact: true });
      const charts = player.getByRole('region', { name: 'Charts', exact: true });
      const queueLength = charts.getByLabel('Queue length', { exact: true });
      await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
      await playerButton(player, 'Play').tap();
      await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
      await expect.poll(async () => Number(await queueLength.textContent())).toBeGreaterThan(10);
      await expect(queueLength).toHaveText('0');
      await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
      await expect(
        charts.getByLabel('Live model values', { exact: true }).getByText('24', { exact: true }),
      ).toBeVisible();
    },
  },
];

for (const example of scoreCases) {
  test(`plays ${example.title} on Standalone Stage with the shared logical clock offline`, async ({
    browser,
    browserName,
    page,
  }) => {
    await openStudio(page, example.fixture, example.title);
    const archive = await downloadPackage(page);
    await page.close();
    const hosting = await servePackage(archive.files, true);
    const viewer = await browser.newContext({
      serviceWorkers: 'block',
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    try {
      const standalone = await viewer.newPage();
      await standalone.goto(hosting.url);
      const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
      await expect(player.getByRole('heading', { name: example.title, level: 1 })).toBeVisible();
      const requests = await keepOffline(viewer, browserName === 'webkit');
      await example.verify(player);
      await expectOfflineAudience(standalone, requests);
    } finally {
      await viewer.close();
      await hosting.close();
    }
  });
}

test('offline Player moves another sprite from held keys and releases them on focus loss', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const target = fixture.decorativeId;
  const controls = {
    ...fixture.definition,
    name: 'Drive the artwork',
    source: `parameter artwork as text
on spriteKey
  if keyPressed("KeyA") and keyPressed(0) and keyPressed("a") then
    if keyPressed("b") and the keyPressed == "b" and the keyCode == 11 then
      send "position" to sprite artwork with 170
    else
      send "position" to sprite artwork with 90
    end if
  else
    if keyPressed("b") and keyPressed(the keyCode) and keyPressed() == the key then
      send "position" to sprite artwork with 215
    else
      send "position" to sprite artwork with 15
    end if
  end if
end`,
  };
  const receiver = {
    id: crypto.randomUUID(),
    version: 4,
    name: 'Move across Stage',
    source: `on spriteMessage
  if event.message == "position" then
    set x of sprite to event.numberValue
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [controls, receiver], bindings: [] };
  project.behaviorInstances = [
    { ...fixture.binding, parameters: { artwork: target } },
    {
      id: crypto.randomUUID(),
      spriteId: target,
      definitionId: receiver.id,
      enabled: true,
      parameters: {},
    },
  ];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [fixture.sceneId], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 40 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const buffer = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(buffer), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    await open.setInputFiles({ name: 'keys.zip', mimeType: 'application/zip', buffer });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name } of [controls, receiver]) {
      await sources.getByText(`${name} · v4`, { exact: true }).click();
      await playerButton(sources, `Allow ${name}`).click();
    }
    await playerButton(player, 'Play').click();
    const actor = stage.locator(`[data-stage-key-target="${fixture.spriteId}"]`);
    const moved = stage.locator(`[data-sprite-id="${target}"]`);
    await actor.click();
    await expect(actor).toBeFocused();
    await page.keyboard.down('a');
    await expect(moved).toHaveCSS('left', '90px');
    await page.keyboard.down('b');
    await expect(moved).toHaveCSS('left', '170px');
    await page.keyboard.up('a');
    await expect(moved).toHaveCSS('left', '215px');
    // Tab out while B remains down. Its release belongs to the new focus target.
    await page.keyboard.press('Tab');
    await expect(actor).not.toBeFocused();
    await page.keyboard.up('b');
    await actor.focus();
    await page.keyboard.down('a');
    await expect(moved).toHaveCSS('left', '90px');
    await page.keyboard.up('a');
    await expect(moved).toHaveCSS('left', '15px');
    await playerButton(player, 'Pause').click();
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('captures Stage pointer drags, text hits and releases outside the offline Player ZIP', async ({
  browser,
  browserName,
  baseURL,
}) => {
  await exercisePlayerPointer(browser, browserName, baseURL, false);
});

test('captures reflected text under perspective and replays its exact glyph indices offline', async ({
  browser,
  browserName,
  baseURL,
}) => {
  await exercisePlayerPointer(browser, browserName, baseURL, true);
});

async function exercisePlayerPointer(
  browser: Browser,
  browserName: string,
  baseURL: string | undefined,
  warped: boolean,
) {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = authored(fixture.envelope);
  const target = project.sprites.find(({ id }) => id === fixture.spriteId)!;
  // The axis-aligned text fragments of adjacent narrow glyphs overlap at 45 degrees.
  target.transform.rotationRad = Math.PI / 4;
  if (warped) {
    target.transform.flipH = true;
    target.transform.skewDeg = -20;
    target.transform.quad = [
      { x: 0.16, y: 0.2 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
  }
  project.cast.find(({ id }) => id === target.castId)!.content = { kind: 'text', text: 'A iii' };
  const definition = {
    ...fixture.definition,
    name: 'Capture the pointer',
    source: `on spritePointer
  if event.phase == "down" then
    set opacity of sprite to 80
  end if
  if event.phase == "drag" then
    set opacity of sprite to 55
  end if
  if event.phase == "upOutside" then
    set opacity of sprite to 25
  end if
  if event.phase == "doubleClick" then
    set opacity of sprite to 75
  end if
end
on spriteActivated
  set opacity of sprite to 95
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [{ ...fixture.binding, parameters: {} }];
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [fixture.sceneId], explainStepIds: [], controlIds: [] },
    { seed: 42, durationSeconds: 30 },
  );
  const { archive } = await buildFixturePackage(content, baseURL);
  const bytes = Buffer.from(await archive.arrayBuffer());
  const hosting = await servePackage(unzipSync(bytes), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await viewer.newPage();
    await page.goto(hosting.url);
    const open = page.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer, browserName === 'webkit');
    const journal = await page.evaluateHandle(() => {
      const NativeWorker = window.Worker;
      let state: StudioRunState | undefined;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', ({ data }) => {
            if (data.kind === 'studio-state') state = data.state;
          });
        }
      };
      return () => state?.inputs.map(({ intent }) => intent) ?? [];
    });
    await open.setInputFiles({
      name: 'pointer.zip',
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = page.getByRole('region', { name: 'Studio Player', exact: true });
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
    await playerButton(sources, `Allow ${definition.name}`).click();
    await playerButton(player, 'Play').click();
    const sprite = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    await expect(sprite).toHaveAttribute('data-stage-pointer-sprite', 'true');
    if (warped) await expect(sprite).toHaveCSS('transform', /^matrix3d\(/);
    await sprite.scrollIntoViewIfNeeded();
    const point = await sprite.locator('.studio-stage-shape').evaluate((shape) => {
      const range = document.createRange();
      const text = (shape.querySelector('.studio-stage-text-content') ?? shape).firstChild!;
      range.setStart(text, 3);
      range.setEnd(text, 4);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    const surface = (await stage.locator('.standalone-stage-surface').boundingBox())!;
    const frame = (await stage.locator('[data-stage-frame]').boundingBox())!;
    const zoom = frame.width / 300;
    await page.mouse.move(point.x, point.y);
    await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.keyboard.up('Shift');
    await expect(sprite).toHaveCSS('opacity', '0.8');
    const first = await journal.evaluate((read) => read()[0]);
    expect(first).toMatchObject({
      kind: 'stage-pointer',
      phase: 'down',
      spriteId: fixture.spriteId,
      pointerType: 'mouse',
      button: 'primary',
      shift: true,
      charIndex: 4,
      wordIndex: 2,
      lineIndex: 1,
    });
    if (first.kind !== 'stage-pointer') throw new Error('Expected pointer journal entry.');
    expect(Math.abs(first.x - (point.x - frame.x) / zoom)).toBeLessThan(2);
    expect(Math.abs(first.y - (point.y - frame.y) / zoom)).toBeLessThan(2);
    await page.mouse.move(point.x, surface.y - 6, { steps: 12 });
    await expect(sprite).toHaveCSS('opacity', '0.55');
    await page.mouse.up();
    await expect(sprite).toHaveCSS('opacity', '0.25');
    const drag = await journal.evaluate((read) => read());
    expect(drag.at(-1)).toMatchObject({
      kind: 'stage-pointer',
      phase: 'upOutside',
      spriteId: fixture.spriteId,
    });
    expect(drag.some(({ kind }) => kind === 'sprite-activate')).toBe(false);
    await page.mouse.click(point.x, point.y, { button: 'right' });
    await expect
      .poll(() => journal.evaluate((read) => read().at(-1)))
      .toMatchObject({
        kind: 'stage-pointer',
        phase: 'down',
        button: 'secondary',
      });
    await page.mouse.dblclick(point.x, point.y);
    await expect
      .poll(() =>
        journal.evaluate((read) => read().filter(({ kind }) => kind === 'sprite-activate').length),
      )
      .toBe(2);
    await expect
      .poll(() =>
        journal.evaluate((read) =>
          read().some(
            (intent) => intent.kind === 'stage-pointer' && intent.phase === 'doubleClick',
          ),
        ),
      )
      .toBe(true);
    await playerButton(player, 'Pause').click();
    await playerButton(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
    await expectOfflineAudience(page, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
}
