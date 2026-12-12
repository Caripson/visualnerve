import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { getStudioProject } from '../src/studio/document';
import { projectStudioPlayer, type StudioPlayerContent } from '../src/studio/player/document';
import {
  buildStudioPlayerPackage,
  validateStudioPlayerRuntime,
} from '../src/studio/player/package';
import { openWorkspace, routeCompiledStudio } from '../tests/studio-e2e/fixtures';
import {
  collectRendererHeap,
  measureAction,
  quantile,
  readNavigation,
  samplePlayback,
  type Surface,
} from './browser-metrics';
import {
  createStudioPerfProject,
  studioPerfDurationSeconds,
  studioPerfProfiles,
  studioPerfSeed,
  type StudioPerfProfile,
} from './studio-fixtures';

const viewport = { width: 1440, height: 900 };
const surfaces: readonly Surface[] = ['editor', 'player'];
const compiledBuild = process.env.VN_STUDIO_ALPHA_BUILD;
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

function setting(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  return value;
}

function profiles(): StudioPerfProfile[] {
  const values = process.env.VN_PERF_PROFILES?.split(',') ?? Object.keys(studioPerfProfiles);
  return values.map((value) => {
    if (!Object.hasOwn(studioPerfProfiles, value))
      throw new Error(`Unknown load profile ${value}.`);
    return value as StudioPerfProfile;
  });
}

async function seedStudio(browser: Browser, baseURL: string, buffer: Buffer, title: string) {
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const password = await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'studio-performance.json',
      mimeType: 'application/json',
      buffer,
    });
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Score controls', exact: true })
        .getByText('Ready', { exact: true }),
    ).toBeVisible();
    return { password, state: await context.storageState({ indexedDB: true }) };
  } finally {
    await context.close();
  }
}

const mimeTypes: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

async function hostPackage(files: Record<string, Uint8Array>) {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname.slice(1) || 'index.html';
    const file = Object.hasOwn(files, path) && files[path];
    if (!file) {
      response.writeHead(404).end();
      return;
    }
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

async function buildBenchmarkPackage(content: StudioPlayerContent, baseURL: string) {
  const signal = AbortSignal.timeout(90_000);
  if (!compiledBuild)
    return buildStudioPlayerPackage(content, new URL('/player-runtime/', baseURL), signal);

  const runtimeDirectory = join(compiledBuild, 'player-runtime');
  const descriptor = await readFile(join(runtimeDirectory, 'runtime.json'));
  const runtime = await validateStudioPlayerRuntime(JSON.parse(descriptor.toString('utf8')));
  const files = await Promise.all(
    runtime.files.map(
      async ({ path }) => [path, await readFile(join(runtimeDirectory, path))] as const,
    ),
  );
  const host = await hostPackage({ ...Object.fromEntries(files), 'runtime.json': descriptor });
  try {
    return await buildStudioPlayerPackage(content, new URL(host.url), signal);
  } finally {
    host.close();
  }
}

async function unlockStudio(
  page: Page,
  baseURL: string,
  password: string,
  { title, sprites }: (typeof studioPerfProfiles)[StudioPerfProfile],
) {
  await page.goto(new URL('?studio=1', baseURL).href);
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).evaluate(
    (button, expected) => {
      button.addEventListener(
        'click',
        () => {
          const unlock = performance.mark('benchmark-unlock');
          const visible = (element: Element | null | undefined) => {
            if (!element || getComputedStyle(element).visibility !== 'visible') return false;
            const { width, height } = element.getBoundingClientRect();
            return width > 0 && height > 0;
          };
          const observeFrame = () => {
            const workspace = document.querySelector('.studio-workspace');
            const stage = workspace?.querySelector('.studio-dock-stage');
            if (stage?.querySelectorAll('[data-sprite-id]').length === expected.sprites) {
              const charts = workspace?.querySelector('.studio-dock-charts');
              const title = [...document.querySelectorAll('h1')].find(
                (heading) => heading.textContent?.trim() === expected.title,
              );
              if (visible(title) && visible(stage) && visible(charts)) {
                performance.measure('benchmark-editor-ready', 'benchmark-unlock');
                return;
              }
            }
            if (performance.now() - unlock.startTime < 30_000) requestAnimationFrame(observeFrame);
          };
          requestAnimationFrame(observeFrame);
        },
        { capture: true, once: true },
      );
    },
    { title, sprites },
  );
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
}

async function readyState(
  page: Page,
  surface: Surface,
  load: (typeof studioPerfProfiles)[StudioPerfProfile],
) {
  const root = page.locator(surface === 'editor' ? '.studio-workspace' : '.standalone-player');
  const stage = root.locator(surface === 'editor' ? '.studio-dock-stage' : '[aria-label="Stage"]');
  const charts = root.locator(
    surface === 'editor' ? '.studio-dock-charts' : '[aria-label="Charts"]',
  );
  await expect(
    page.getByRole('heading', { name: load.title, level: 1, exact: true }),
  ).toBeVisible();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(load.sprites);
  await expect(charts).toBeVisible();
  const ready =
    surface === 'editor'
      ? await (
          await page.waitForFunction(
            () => performance.getEntriesByName('benchmark-editor-ready')[0]?.duration,
          )
        ).jsonValue()
      : await page.evaluate(() => performance.now());
  const chartNodes = charts.locator(surface === 'editor' ? '.react-flow__node' : '[data-node-id]');
  const chartEdges = charts.locator(surface === 'editor' ? '.react-flow__edge' : '[data-edge-id]');
  const startFit = performance.now();
  if (surface === 'editor')
    await charts.getByRole('button', { name: 'Fit view', exact: true }).click();
  await expect(chartNodes, `${surface} Chart nodes`).toHaveCount(load.nodes);
  await expect(chartEdges, `${surface} Chart edges`).toHaveCount(load.edges);
  return {
    readyMs: ready,
    fitChartWallMs: surface === 'editor' ? performance.now() - startFit : null,
    chartNodesInDom: load.nodes,
    chartEdgesInDom: load.edges,
  };
}

function serialStats(values: number[]) {
  return { values, p95Ms: quantile(values, 0.95) };
}

async function browserSample(
  browser: Browser,
  parameters: {
    baseURL: string;
    seeded: Awaited<ReturnType<typeof seedStudio>>;
    surface: Surface;
    playerUrl: string;
    load: (typeof studioPerfProfiles)[StudioPerfProfile];
    playbackMs: number;
    cpuThrottle: number;
    cycles: number;
    cpuProfilePath?: string;
  },
) {
  const {
    baseURL,
    seeded,
    surface,
    playerUrl,
    load,
    playbackMs,
    cpuThrottle,
    cycles,
    cpuProfilePath,
  } = parameters;
  const context = await browser.newContext({
    viewport,
    serviceWorkers: 'block',
    storageState: surface === 'editor' ? seeded.state : undefined,
  });
  try {
    if (compiledBuild && surface === 'editor') await routeCompiledStudio(context, compiledBuild);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    if (surface === 'editor') await unlockStudio(page, baseURL, seeded.password, load);
    else await page.goto(playerUrl);
    const ready = await readyState(page, surface, load);
    const navigation = await readNavigation(page);
    const before = await collectRendererHeap(cdp);
    const play = [await measureAction(page, surface, 'Play', 'Playing')];
    if (cpuProfilePath) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    const playback = await samplePlayback(page, surface, playbackMs).finally(async () => {
      if (!cpuProfilePath) return;
      const { profile } = await cdp.send('Profiler.stop');
      await writeFile(cpuProfilePath, JSON.stringify(profile));
    });
    const pause = [await measureAction(page, surface, 'Pause', 'Paused')];
    const reset = [await measureAction(page, surface, 'Reset', 'Ready')];
    const heapSamples = [
      { cycle: 0, bytes: before },
      { cycle: 1, bytes: await collectRendererHeap(cdp) },
    ];
    for (let cycle = 2; cycle <= cycles; cycle++) {
      play.push(await measureAction(page, surface, 'Play', 'Playing'));
      pause.push(await measureAction(page, surface, 'Pause', 'Paused'));
      reset.push(await measureAction(page, surface, 'Reset', 'Ready'));
      if (cycle % 10 === 0 || cycle === cycles)
        heapSamples.push({ cycle, bytes: await collectRendererHeap(cdp) });
    }
    if (surface === 'editor') {
      await measureAction(page, surface, 'Stop run', 'Ready');
      await expect(
        page.locator('.studio-score-transport-buttons').getByRole('button', { name: 'Stop run' }),
      ).toHaveCount(0);
    }
    return {
      surface,
      navigation,
      ...ready,
      playback,
      controlMs: { play: serialStats(play), pause: serialStats(pause), reset: serialStats(reset) },
      rendererHeapAfterGc: heapSamples,
    };
  } finally {
    await context.close();
  }
}

test('samples the real Studio editor and shipped Player with the same authored projects', async ({
  browser,
  baseURL,
}, testInfo) => {
  if (!baseURL) throw new Error('The Studio benchmark needs an editor URL.');
  const attempts = setting('VN_PERF_ATTEMPTS', 5, 1, 25);
  const playbackMs = setting('VN_PERF_PLAYBACK_MS', 2500, 1000, 12000);
  const cpuThrottle = setting('VN_PERF_CPU_THROTTLE', 1, 1, 8);
  const cycles = setting('VN_PERF_CYCLES', 3, 1, 100);
  const selection = profiles();
  const output = resolve(process.env.VN_PERF_OUTPUT ?? testInfo.outputPath('studio-chromium.json'));
  const cpuProfileDirectory = process.env.VN_PERF_CPU_PROFILE_DIR;
  if (cpuProfileDirectory) await mkdir(cpuProfileDirectory, { recursive: true });
  const results: Array<
    Awaited<ReturnType<typeof browserSample>> & { profile: StudioPerfProfile; attempt: number }
  > = [];
  const fixtures: Array<{
    profile: StudioPerfProfile;
    sourceSha256: string;
    playerContentSha256: string;
    runtimeId: string;
    nodes: number;
    edges: number;
    sprites: number;
  }> = [];
  const failures: {
    profile: StudioPerfProfile;
    surface: Surface;
    attempt: number;
    error: string;
  }[] = [];
  const harnessRevision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const build = compiledBuild
    ? {
        editorSha256: digest(await readFile(join(compiledBuild, 'editor/app.js'))),
        appShellSha256: digest(await readFile(join(compiledBuild, 'app/index.html'))),
        playerDescriptorSha256: digest(
          await readFile(join(compiledBuild, 'player-runtime/runtime.json')),
        ),
      }
    : undefined;
  const report = {
    formatVersion: 1,
    capturedAt: new Date().toISOString(),
    revision: compiledBuild ? process.env.VN_STUDIO_ALPHA_REVISION : harnessRevision,
    harnessRevision,
    build,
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
      browserType: browser.browserType().name(),
      browserFlags: testInfo.project.use.launchOptions?.args ?? [],
      playwright: execFileSync(
        process.execPath,
        ['-p', 'require("@playwright/test/package.json").version'],
        { encoding: 'utf8' },
      ).trim(),
      viewport,
      headless: true,
      cpuThrottle,
      cpuProfiling: !!cpuProfileDirectory,
      editorMode: compiledBuild
        ? 'compiled staging editor served from disk on its HTTPS origin'
        : 'loopback Vite with VITE_VISUAL_NERVE_STUDIO_DEV=1',
      editorReadyMeasurement:
        'first animation frame with visible diagram title, Stage and Charts after unlock',
      playerMode: 'production-built Player served from the verified ZIP on loopback',
      seed: studioPerfSeed,
      attempts,
      playbackMs,
      cycles,
      profiles: selection,
    },
    fixtures,
    results,
    failures,
  };
  await mkdir(dirname(output), { recursive: true });
  const persist = () => writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
  await persist();
  for (const profile of selection) {
    const graph = createStudioPerfProject(profile);
    const load = studioPerfProfiles[profile];
    const buffer = Buffer.from(JSON.stringify(graph));
    const project = getStudioProject(graph.graph)!;
    const { content } = projectStudioPlayer(
      graph.graph,
      {
        sceneIds: project.scenes.map(({ id }) => id),
        explainStepIds: project.explainSteps?.map(({ id }) => id) ?? [],
        controlIds: [],
      },
      { seed: studioPerfSeed, durationSeconds: studioPerfDurationSeconds },
    );
    const { archive, manifest } = await buildBenchmarkPackage(content, baseURL);
    fixtures.push({
      profile,
      sourceSha256: digest(buffer),
      playerContentSha256: manifest.content.sha256,
      runtimeId: manifest.runtime.id,
      nodes: load.nodes,
      edges: load.edges,
      sprites: load.sprites,
    });
    const player = await hostPackage(unzipSync(new Uint8Array(await archive.arrayBuffer())));
    try {
      const seeded = await seedStudio(browser, baseURL, buffer, load.title);
      for (let attempt = 1; attempt <= attempts; attempt++) {
        for (const surface of surfaces) {
          try {
            const sample = await browserSample(browser, {
              baseURL,
              seeded,
              surface,
              playerUrl: player.url,
              load,
              playbackMs,
              cpuThrottle,
              cycles,
              cpuProfilePath: cpuProfileDirectory
                ? resolve(cpuProfileDirectory, `${profile}-${surface}-${attempt}.cpuprofile`)
                : undefined,
            });
            results.push({ ...sample, profile, attempt });
            console.log(
              `${profile} ${surface} ${attempt}/${attempts}: ${sample.playback.callbackHz.toFixed(1)} callbacks/s, ready ${sample.readyMs.toFixed(0)} ms`,
            );
          } catch (issue) {
            const error = issue instanceof Error ? issue.message : String(issue);
            failures.push({ profile, surface, attempt, error });
            console.warn(`${profile} ${surface} ${attempt}/${attempts}: ${error}`);
          }
          await persist();
        }
      }
    } finally {
      player.close();
    }
  }
  console.log(`Raw samples written to ${output}`);
  expect(failures, 'Incomplete or failed sample attempts').toEqual([]);
});
