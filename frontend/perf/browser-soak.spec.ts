import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { dirname, extname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test, type Page, type Worker } from '@playwright/test';
import { unzipSync } from 'fflate';
import { validateGraph } from '../src/model/validation';
import { getStudioProject } from '../src/studio/document';
import { projectStudioPlayer } from '../src/studio/player/document';
import { buildStudioPlayerPackage } from '../src/studio/player/package';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from '../src/studio/score-tempo';
import { openWorkspace } from '../tests/studio-e2e/fixtures';
import { collectRendererHeap, measureAction, type Surface } from './browser-metrics';
import {
  createStudioPerfProject,
  studioPerfProfiles,
  studioPerfSeed,
  type StudioPerfProfile,
} from './studio-fixtures';

const framesPerSecond = studioScoreTicksPerSecond / studioScoreFrameTicks;
const minimumSimulationPerWallSecond = 0.9;
const samplingGraceSeconds = 0.5;
const surfaces: readonly Surface[] = ['editor', 'player'];
const mimeTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};
const selectors = {
  editor: {
    status: '.studio-score-position [role="status"]',
    timing: '.studio-score-position',
    stage: '.studio-dock-stage',
  },
  player: {
    status: '[aria-label="Playback status"]',
    timing: '.standalone-player-live',
    stage: '.standalone-player [aria-label="Stage"]',
  },
};

function integerSetting(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  return value;
}

function makeProject(profile: StudioPerfProfile, wallSeconds: number) {
  const envelope = createStudioPerfProject(profile);
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const [scene] = project.scenes;
  const marker = project.markers?.[0];
  if (!marker) throw new Error('The Studio soak fixture needs its Score start marker.');
  const originalFrameCount = scene.frameCount;
  const loopFrames = Math.min(30, Math.max(2, Math.floor(wallSeconds / 3))) * framesPerSecond;
  // Keep the run horizon separate from the Score loop so playback remains live at the last sample.
  const durationSeconds = wallSeconds + 180;
  scene.frameCount = durationSeconds * framesPerSecond;
  for (const span of project.spans) span.endFrame = loopFrames;
  for (const track of project.tracks ?? []) {
    for (const keyframe of track.keyframes)
      keyframe.frame = Math.round((keyframe.frame * (loopFrames - 1)) / (originalFrameCount - 1));
  }
  project.cues = [
    {
      id: '550c58c3-3628-42fb-8464-f24fe34e865a',
      sceneId: scene.id,
      frame: loopFrames - 1,
      action: { kind: 'loop', markerId: marker.id },
    },
  ];
  validateGraph(graph);
  return { envelope, loopFrames, durationSeconds };
}

async function buildPackage(
  graph: ReturnType<typeof makeProject>['envelope']['graph'],
  durationSeconds: number,
  baseURL: string,
) {
  const project = getStudioProject(graph)!;
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: project.scenes.map(({ id }) => id),
      explainStepIds: project.explainSteps?.map(({ id }) => id) ?? [],
      controlIds: [],
    },
    { seed: studioPerfSeed, durationSeconds },
  );
  const { archive, manifest } = await buildStudioPlayerPackage(
    content,
    new URL('/player-runtime/', baseURL),
    AbortSignal.timeout(90_000),
  );
  return { bytes: Buffer.from(await archive.arrayBuffer()), manifest };
}

async function hostPackage(archive: Buffer) {
  const files = unzipSync(archive);
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname.slice(1) || 'index.html';
    const file = Object.hasOwn(files, path) && files[path];
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Length': file.byteLength,
      'Content-Type': mimeTypes[extname(path)] ?? 'application/octet-stream',
    });
    response.end(file);
  });
  await new Promise<void>((ready, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', ready);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

async function openEditor(page: Page, fixture: Buffer, title: string, idleMinutes: number) {
  await openWorkspace(page);
  // Change only this disposable workspace's documented inactivity limit. Keep automatic lock on.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(settings.getByLabel('Automatic session lock', { exact: true })).toBeChecked();
  await settings
    .getByLabel('Lock after inactivity (minutes)', { exact: true })
    .fill(String(idleMinutes));
  await settings.getByRole('button', { name: 'Save session limits', exact: true }).click();
  await expect(
    settings.getByRole('status').filter({ hasText: 'Session limits saved' }),
  ).toBeVisible();
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'studio-browser-soak.json',
    mimeType: 'application/json',
    buffer: fixture,
  });
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page
    .locator('.studio-dock-charts')
    .getByRole('button', { name: 'Fit view', exact: true })
    .click();
}

async function viewState(page: Page, surface: Surface) {
  return page.evaluate(({ status, timing, stage }) => {
    const text = document.querySelector(timing)?.textContent ?? '';
    const parse = (match: RegExpMatchArray | null) => (match ? Number(match[1]) : null);
    return {
      status: document.querySelector(status)?.textContent?.trim() ?? null,
      simulationSeconds: parse(text.match(/Simulation ([0-9]+(?:[.][0-9]+)?) s/)),
      scoreFrame: parse(text.match(/Live frame ([0-9]+)/)),
      visibility: document.visibilityState,
      spritesInDom: document.querySelectorAll(`${stage} [data-sprite-id]`).length,
    };
  }, selectors[surface]);
}

type Checkpoint = Awaited<ReturnType<typeof viewState>> & {
  phase: 'ready' | 'playing' | 'released';
  capturedAt: string;
  wallSeconds: number;
  playbackProgress: {
    wallSeconds: number;
    simulationSeconds: number;
    simulationPerWallSecond: number;
  } | null;
  rendererHeapUsedBytes: number;
  workers: number;
  originalRunWorkerAlive: boolean | null;
};

for (const surface of surfaces) {
  test(`keeps Studio ${surface} running through the wall-clock browser soak and releases its worker`, async ({
    page,
    browser,
    context,
    baseURL,
  }, testInfo) => {
    if (!baseURL) throw new Error('The Studio soak needs its loopback Vite server.');
    const wallSeconds = integerSetting('VN_SOAK_SECONDS', 1800, 5, 7200);
    const intervalSeconds = integerSetting('VN_SOAK_SAMPLE_SECONDS', 60, 1, 60);
    const profileName = process.env.VN_SOAK_PROFILE ?? 'reference';
    if (!Object.hasOwn(studioPerfProfiles, profileName))
      throw new Error(`Unknown Studio soak profile ${profileName}.`);
    const profile = profileName as StudioPerfProfile;
    const load = studioPerfProfiles[profile];
    testInfo.setTimeout((wallSeconds + 300) * 1000);
    const idleMinutes = Math.max(15, Math.ceil(wallSeconds / 60) + 10);
    const output = resolve(
      process.env.VN_SOAK_OUTPUT_DIR ?? testInfo.outputPath('studio-soak'),
      `${surface}.json`,
    );
    const temporaryOutput = `${output}.tmp-${process.pid}`;
    const startedAt = new Date().toISOString();
    const { envelope, loopFrames, durationSeconds } = makeProject(profile, wallSeconds);
    const fixture = Buffer.from(JSON.stringify(envelope));
    const checkpoints: Checkpoint[] = [];
    const pageErrors: string[] = [];
    const report = {
      formatVersion: 1,
      startedAt,
      updatedAt: startedAt,
      finishedAt: null as string | null,
      status: 'preparing' as 'preparing' | 'playing' | 'passed' | 'failed',
      error: null as string | null,
      revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      trackedEditsAtStart: execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
        encoding: 'utf8',
      }).trim(),
      environment: {
        os: `${platform()} ${release()}`,
        arch: arch(),
        cpu: cpus()[0]?.model,
        logicalCpus: cpus().length,
        memoryBytes: totalmem(),
        browser: browser.version(),
        browserFlags: testInfo.project.use.launchOptions?.args ?? [],
        viewport: page.viewportSize(),
        workersConfigured: testInfo.config.workers,
        headless: true,
        sourceWatch: false,
        hotReload: false,
        surface,
        editorInactivityMinutes: surface === 'editor' ? idleMinutes : null,
      },
      fixture: {
        profile,
        sha256: createHash('sha256').update(fixture).digest('hex'),
        playerRuntimeId: null as string | null,
        playerContentSha256: null as string | null,
        ...load,
        seed: studioPerfSeed,
        loopFrames,
        authoredDurationSeconds: durationSeconds,
      },
      requestedWallSeconds: wallSeconds,
      intervalSeconds,
      minimumSimulationPerWallSecond,
      samplingGraceSeconds,
      checkpoints,
      pageErrors,
    };
    await mkdir(dirname(output), { recursive: true });
    const persist = async () => {
      report.updatedAt = new Date().toISOString();
      await writeFile(temporaryOutput, `${JSON.stringify(report, null, 2)}\n`);
      await rename(temporaryOutput, output);
    };
    await persist();
    console.log(`Studio ${surface} soak report: ${output}`);
    page.on('pageerror', (issue) => pageErrors.push(issue.message));
    page.on('crash', () => pageErrors.push('Chromium reported that the page crashed.'));
    let playerHost: Awaited<ReturnType<typeof hostPackage>> | undefined;
    try {
      if (surface === 'editor') await openEditor(page, fixture, load.title, idleMinutes);
      else {
        const { bytes, manifest } = await buildPackage(envelope.graph, durationSeconds, baseURL);
        report.fixture.playerRuntimeId = manifest.runtime.id;
        report.fixture.playerContentSha256 = manifest.content.sha256;
        playerHost = await hostPackage(bytes);
        await page.goto(playerHost.url);
      }
      await expect(
        page.getByRole('heading', { name: load.title, level: 1, exact: true }),
      ).toBeVisible();
      await expect(page.locator(selectors[surface].status)).toHaveText('Ready');
      await expect(page.locator(`${selectors[surface].stage} [data-sprite-id]`)).toHaveCount(
        load.sprites,
      );
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      const baselineWorkers = new Set(page.workers());
      const recordedRunWorkers = new Set<Worker>();
      const newWorkers = () => page.workers().filter((worker) => !baselineWorkers.has(worker));
      page.on('worker', (worker) => {
        if (!baselineWorkers.has(worker)) recordedRunWorkers.add(worker);
      });
      let runWorker: Worker | undefined;
      let playbackOrigin: { wallSeconds: number; simulationSeconds: number } | undefined;
      const checkpoint = async (phase: Checkpoint['phase'], start?: number) => {
        const rendererHeapUsedBytes = await collectRendererHeap(cdp);
        const workers = page.workers();
        const view = await viewState(page, surface);
        const wallSeconds = start === undefined ? 0 : (performance.now() - start) / 1000;
        const elapsed = playbackOrigin ? wallSeconds - playbackOrigin.wallSeconds : 0;
        let playbackProgress: Checkpoint['playbackProgress'] = null;
        if (
          phase === 'playing' &&
          playbackOrigin &&
          elapsed > 0 &&
          view.simulationSeconds !== null
        ) {
          const advanced = view.simulationSeconds - playbackOrigin.simulationSeconds;
          playbackProgress = {
            wallSeconds: elapsed,
            simulationSeconds: advanced,
            simulationPerWallSecond: advanced / elapsed,
          };
        }
        const point: Checkpoint = {
          phase,
          capturedAt: new Date().toISOString(),
          wallSeconds,
          playbackProgress,
          rendererHeapUsedBytes,
          workers: workers.length,
          originalRunWorkerAlive: runWorker === undefined ? null : workers.includes(runWorker),
          ...view,
        };
        checkpoints.push(point);
        await persist();
        console.log(
          `${surface} ${phase} ${point.wallSeconds.toFixed(1)} s wall · ${point.simulationSeconds} s simulation · ${point.rendererHeapUsedBytes} heap bytes · ${point.workers} workers`,
        );
        return point;
      };
      await checkpoint('ready');
      await measureAction(page, surface, 'Play', 'Playing');
      const start = performance.now();
      await expect.poll(() => newWorkers().length).toBe(1);
      [runWorker] = newWorkers();
      report.status = 'playing';
      const first = await checkpoint('playing', start);
      expect(first.simulationSeconds).not.toBeNull();
      expect(first.scoreFrame).not.toBeNull();
      expect(first.visibility).toBe('visible');
      let previousSimulation = first.simulationSeconds!;
      playbackOrigin = { wallSeconds: first.wallSeconds, simulationSeconds: previousSimulation };
      const observedFrames = new Set([first.scoreFrame]);
      for (let seconds = Math.min(intervalSeconds, wallSeconds); ; ) {
        await sleep(Math.max(0, start + seconds * 1000 - performance.now()));
        const point = await checkpoint('playing', start);
        expect(point.status, 'Score should remain live').toBe('Playing');
        expect(point.visibility).toBe('visible');
        expect(point.simulationSeconds, 'The same run should continue advancing').toBeGreaterThan(
          previousSimulation,
        );
        const progress = point.playbackProgress;
        if (!progress) throw new Error('The playback progress checkpoint is missing.');
        expect(
          progress.simulationSeconds,
          `Sustained playback at ${progress.wallSeconds.toFixed(1)} s wall time`,
        ).toBeGreaterThanOrEqual(
          progress.wallSeconds * minimumSimulationPerWallSecond - samplingGraceSeconds,
        );
        expect(point.scoreFrame).not.toBeNull();
        expect(point.spritesInDom).toBe(load.sprites);
        expect(point.workers).toBe(baselineWorkers.size + 1);
        expect(point.originalRunWorkerAlive).toBe(true);
        observedFrames.add(point.scoreFrame);
        previousSimulation = point.simulationSeconds!;
        if (seconds === wallSeconds) {
          expect(point.wallSeconds).toBeGreaterThanOrEqual(wallSeconds);
          break;
        }
        seconds = Math.min(wallSeconds, seconds + intervalSeconds);
      }
      expect(observedFrames.size, 'Score should show more than one live frame').toBeGreaterThan(1);
      expect(recordedRunWorkers.size, 'One execution worker should cover the full run').toBe(1);

      if (surface === 'editor') await measureAction(page, surface, 'Stop run', 'Ready');
      else {
        // Opening another verified archive unmounts the active package in the same renderer.
        const { graph } = createStudioPerfProject(profile);
        graph.diagram.name = 'Studio soak · Replacement package';
        const replacement = await buildPackage(graph, 30, baseURL);
        await page.getByLabel('Open Player package', { exact: true }).setInputFiles({
          name: 'replacement.zip',
          mimeType: 'application/zip',
          buffer: replacement.bytes,
        });
        await expect(
          page.getByRole('heading', { name: graph.diagram.name, exact: true }),
        ).toBeVisible();
      }
      await expect.poll(() => newWorkers().length).toBe(0);
      await expect(page.locator(selectors[surface].status)).toHaveText('Ready');
      const released = await checkpoint('released', start);
      expect(released.originalRunWorkerAlive).toBe(false);
      expect(released.workers).toBe(baselineWorkers.size);
      expect(pageErrors).toEqual([]);
      report.status = 'passed';
    } catch (issue) {
      report.status = 'failed';
      report.error = issue instanceof Error ? issue.message : String(issue);
      throw issue;
    } finally {
      report.finishedAt = new Date().toISOString();
      playerHost?.close();
      await persist();
    }
  });
}
