import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { expect, test, type Browser, type CDPSession, type Locator } from '@playwright/test';
import { unzipSync } from 'fflate';
import { blankGraph } from '../src/model/types';
import { validateGraph } from '../src/model/validation';
import type { StudioRunState, StudioWorkerUpdate } from '../src/simulation/protocol';
import { emptyStudioProject, type StudioEnvelope } from '../src/studio/document';
import { projectStudioPlayer } from '../src/studio/player/document';
import { studioPhysicsStepTicks } from '../src/studio/physics-definition';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from '../src/studio/score-tempo';
import { openWorkspace } from '../tests/studio-e2e/fixtures';
import { measureAction, samplePlayback, type Surface } from './browser-metrics';
import {
  buildPerformancePackage,
  hostPlayerFiles,
  performanceBuildHashes,
} from './browser-package';
import { createPhysicsLoad, physicsLoadId as id, physicsLoadMaxCircles } from './physics-load';
import { studioPerfSeed } from './studio-fixtures';

const durationSeconds = 5;
const viewport = { width: 1440, height: 900 };
const compiledBuild = process.env.VN_STUDIO_ALPHA_BUILD;
const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const stageSelectors = {
  editor: '.studio-dock-stage',
  player: '.standalone-player [aria-label="Stage"]',
};

type PhysicsProbe = Window & { physicsRun?: StudioRunState };

function makeProject(circles: number) {
  const graph = blankGraph(`Studio physics load · ${circles} circles`);
  Object.assign(graph.diagram, {
    id: id(10),
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
  const project = emptyStudioProject();
  const sceneId = id(2);
  const frameCount = (durationSeconds * studioScoreTicksPerSecond) / studioScoreFrameTicks;
  const pixelsPerMetre = 100;
  project.stageFrame = { widthPx: 1040, heightPx: 760, background: '#eef3f6' };
  project.scenes = [{ id: sceneId, name: 'Physics load', frameCount }];
  project.physics = { id: id(1), pixelsPerMetre, gravityMps2: 9.81 };
  const obstacle = {
    id: id(11),
    name: 'Obstacle',
    content: { kind: 'shape', shape: 'rectangle', style: { fill: '#3e5363' } },
  } as const;
  const ball = {
    id: id(12),
    name: 'Circle',
    content: { kind: 'shape', shape: 'ellipse', style: { fill: '#236e84' } },
  } as const;
  project.cast = [obstacle, ball];
  project.bodies = createPhysicsLoad(circles, studioPerfSeed).map((body, index) => {
    const spriteId = id(3000 + index);
    const channelId = id(4000 + index);
    const name = `${body.type === 'static' ? 'Obstacle' : 'Circle'} ${index + 1}`;
    const { collider } = body;
    if (collider.kind !== 'circle' && collider.kind !== 'rectangle')
      throw new Error('Unexpected load collider.');
    const widthPx =
      (collider.kind === 'circle' ? 2 * collider.radiusM : collider.widthM) * pixelsPerMetre;
    const heightPx =
      (collider.kind === 'circle' ? 2 * collider.radiusM : collider.heightM) * pixelsPerMetre;
    // Translate the same obstacle layout into the viewable Stage frame.
    const pose = { xM: body.pose.xM + 5.2, yM: body.pose.yM - 7.1, rotationRad: 0 };
    project.sprites.push({
      id: spriteId,
      castId: body.type === 'static' ? obstacle.id : ball.id,
      name,
      transform: {
        xPx: pose.xM * pixelsPerMetre - widthPx / 2,
        yPx: -pose.yM * pixelsPerMetre - heightPx / 2,
        widthPx,
        heightPx,
        rotationRad: 0,
      },
      opacity: 1,
      bodyId: body.id,
    });
    project.channels.push({ id: channelId, sceneId, name });
    project.spans.push({
      id: id(5000 + index),
      channelId,
      spriteId,
      firstFrame: 0,
      endFrame: frameCount,
    });
    return { ...body, pose };
  });
  graph.diagram.settings.studio = project;
  validateGraph(graph);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, sceneId, bodies: project.bodies.length };
}

async function rendererTiming(cdp: CDPSession) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const seconds = (name: string) => {
    const value = metrics.find((metric) => metric.name === name)?.value;
    if (value === undefined) throw new Error(`Missing Chromium metric ${name}.`);
    return value;
  };
  return {
    layout: seconds('LayoutDuration'),
    style: seconds('RecalcStyleDuration'),
    script: seconds('ScriptDuration'),
  };
}

function stageBallHeight(stage: Locator) {
  return stage.evaluate(
    (element, { ball, floor }) => {
      const circle = element.querySelector(`[data-sprite-id="${ball}"]`)?.getBoundingClientRect();
      const obstacle = element
        .querySelector(`[data-sprite-id="${floor}"]`)
        ?.getBoundingClientRect();
      if (!circle?.height || !obstacle?.width)
        throw new Error('Physics sprites were not laid out.');
      return (obstacle.top - circle.top) / obstacle.width;
    },
    { ball: id(3003), floor: id(3000) },
  );
}

async function sample(
  browser: Browser,
  options: {
    baseURL: string;
    surface: Surface;
    fixture: Buffer;
    playerURL: string;
    bodies: number;
    cpuThrottle: number;
  },
) {
  const { baseURL, surface, fixture, playerURL, bodies, cpuThrottle } = options;
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.Worker = class extends window.Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
            if (data.kind === 'studio-state') (window as PhysicsProbe).physicsRun = data.state;
          });
        }
      };
    });
    if (surface === 'editor') {
      await openWorkspace(page);
      await page.getByLabel('Import file', { exact: true }).setInputFiles({
        name: 'studio-physics-load.json',
        mimeType: 'application/json',
        buffer: fixture,
      });
    } else await page.goto(playerURL);
    const stage = page.locator(stageSelectors[surface]);
    await expect(stage.locator('[data-sprite-id]')).toHaveCount(bodies);
    const openingHeight = await stageBallHeight(stage);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    const playMs = await measureAction(page, surface, 'Play', 'Playing');
    const before = await rendererTiming(cdp);
    const playback = await samplePlayback(page, surface, 1500);
    const after = await rendererTiming(cdp);
    await expect(stage.locator('[data-sprite-id]')).toHaveCount(bodies);
    const movedHeight = await stageBallHeight(stage);
    expect(Math.abs(movedHeight - openingHeight)).toBeGreaterThan(0.01);
    const pauseMs = await measureAction(page, surface, 'Pause', 'Paused');
    const resetMs = await measureAction(page, surface, 'Reset', 'Ready');
    await expect.poll(() => stageBallHeight(stage)).toBeCloseTo(openingHeight, 2);
    const reset = await page.evaluate(() => (window as PhysicsProbe).physicsRun?.physics);
    expect(reset?.tick).toBe(0);
    expect(reset?.contacts).toEqual([]);
    expect(reset?.bodies).toHaveLength(bodies);

    await measureAction(page, surface, 'Play', 'Playing');
    await page.waitForFunction(() => (window as PhysicsProbe).physicsRun?.status === 'completed');
    const final = await page.evaluate(() => (window as PhysicsProbe).physicsRun?.physics);
    expect(final?.tick).toBe(durationSeconds * studioScoreTicksPerSecond);
    expect(final?.stepTicks).toBe(studioPhysicsStepTicks);
    expect(final?.bodies).toHaveLength(bodies);
    expect(final?.contacts.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    if (surface === 'editor') {
      await measureAction(page, surface, 'Stop run', 'Ready');
      await expect.poll(() => page.workers().length).toBe(0);
    }

    return {
      surface,
      cpuThrottle,
      playback,
      rendererMsDuringSample: {
        layout: 1000 * (after.layout - before.layout),
        style: 1000 * (after.style - before.style),
        script: 1000 * (after.script - before.script),
      },
      controlMs: { play: playMs, pause: pauseMs, reset: resetMs },
      renderedBallHeight: { opening: openingHeight, moved: movedHeight },
      finalPhysicsSha256: digest(JSON.stringify(final)),
      fixedStepTicks: final!.stepTicks,
      finalTick: final!.tick,
      retainedContacts: final!.contacts.length,
    };
  } finally {
    await context.close();
  }
}

test('samples moving Stage sprites at three physics loads in Studio and Player', async ({
  browser,
  baseURL,
}, testInfo) => {
  const attempts = Number(process.env.VN_PERF_ATTEMPTS ?? 3);
  const cpuThrottle = Number(process.env.VN_PERF_CPU_THROTTLE ?? 1);
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5)
    throw new Error('VN_PERF_ATTEMPTS must be an integer from 1 to 5 for this benchmark.');
  if (!Number.isInteger(cpuThrottle) || cpuThrottle < 1 || cpuThrottle > 8)
    throw new Error('VN_PERF_CPU_THROTTLE must be an integer from 1 to 8.');
  if (!baseURL) throw new Error('Studio benchmark requires a base URL.');
  const loads = [];
  for (const circles of [10, 32, physicsLoadMaxCircles]) {
    const { envelope, sceneId, bodies } = makeProject(circles);
    const fixture = Buffer.from(JSON.stringify(envelope));
    const { content } = projectStudioPlayer(
      envelope.graph,
      { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
      { seed: studioPerfSeed, durationSeconds },
    );
    const { archive, manifest } = await buildPerformancePackage(content, baseURL, compiledBuild);
    const player = await hostPlayerFiles(unzipSync(new Uint8Array(await archive.arrayBuffer())));
    const samples = [];
    try {
      for (let attempt = 0; attempt < attempts; attempt++) {
        const surfaces: Surface[] = attempt % 2 ? ['player', 'editor'] : ['editor', 'player'];
        for (const surface of surfaces) {
          const result = await sample(browser, {
            baseURL,
            surface,
            fixture,
            playerURL: player.url,
            bodies,
            cpuThrottle,
          });
          samples.push(result);
          console.log(
            circles,
            surface,
            'frame p95',
            result.playback.frameTimeP95Ms,
            result.finalPhysicsSha256,
          );
        }
      }
    } finally {
      player.close();
    }
    expect(new Set(samples.map(({ finalPhysicsSha256 }) => finalPhysicsSha256)).size).toBe(1);
    loads.push({
      circles,
      bodies,
      fixtureSha256: digest(fixture),
      runtimeId: manifest.runtime.id,
      samples,
    });
  }
  await writeFile(
    process.env.VN_PERF_OUTPUT ?? testInfo.outputPath('studio-physics-browser.json'),
    JSON.stringify(
      {
        revision: process.env.VN_STUDIO_ALPHA_REVISION,
        build: await performanceBuildHashes(compiledBuild),
        browser: browser.version(),
        environment: {
          architecture: arch(),
          system: platform(),
          release: release(),
          cpu: cpus()[0]?.model,
          memoryBytes: totalmem(),
          viewport,
        },
        seed: studioPerfSeed,
        durationSeconds,
        loads,
      },
      null,
      2,
    ),
  );
});
