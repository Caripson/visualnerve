import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type {
  StudioReplayVerification,
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../../src/simulation/protocol';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';
import {
  actor,
  approveScriptedStageSource,
  highlightedStageFixture,
  openScriptedStage,
  queueWithBouncingBall,
  scriptedStageFixture,
} from './scripted-stage';

const fixture = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));

test('starts Score at a newly selected marker or scene start after Reset', async ({ page }) => {
  await openWorkspace(page);
  const project = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const sequence = authored(project);
  const [openingCue, laterCue] = sequence.cues!;
  const laterMarker = sequence.markers![1];
  openingCue.action = { kind: 'wait', signal: 'openingOnly' };
  laterCue.action = { kind: 'wait', signal: 'laterOnly' };
  const scenarioId = 'opening-checkout';
  const work = project.graph.simulation!.nodes.find(({ type }) => type === 'work')!;
  project.graph.simulation!.scenarios = [
    {
      id: scenarioId,
      name: 'Two cashiers',
      overrides: { nodes: { [work.id]: { work: { capacity: 2 } } } },
    },
  ];
  const physicsScenarioId = crypto.randomUUID();
  sequence.physics = { id: crypto.randomUUID(), pixelsPerMetre: 100, gravityMps2: 9.81 };
  sequence.bodies = [];
  sequence.physicsScenarios = [{ id: physicsScenarioId, name: 'Empty Stage', initialBodyIds: [] }];
  const probe = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    const starts: {
      runId?: string;
      seed: number;
      durationSeconds: number;
      scenarioId?: string;
      physicsScenarioId?: string;
    }[] = [];
    let state: StudioRunState | undefined;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') state = data.state;
        });
      }

      postMessage(message: StudioWorkerCommand) {
        if (message.kind === 'studio-start') {
          const { runId, seed, durationSeconds, scenarioId } = message.capture.options;
          starts.push({
            runId,
            seed,
            durationSeconds,
            scenarioId,
            physicsScenarioId: message.capture.physicsScenarioId,
          });
        }
        super.postMessage(message);
      }
    };
    return {
      starts: () => [...starts],
      arrivals: () => state?.trace.filter(({ kind }) => kind === 'arrival' || kind === 'cue'),
    };
  });
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'choose-score-start.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const saved = await exportStudio(page);
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score
    .getByRole('combobox', { name: 'Score scenario', exact: true })
    .selectOption(scenarioId);
  await score
    .getByRole('combobox', { name: 'Physics scenario', exact: true })
    .selectOption(physicsScenarioId);
  const marker = score.getByRole('combobox', { name: 'Score marker', exact: true });
  const play = score.getByRole('button', { name: 'Play', exact: true });
  const pause = score.getByRole('button', { name: 'Pause', exact: true });
  const reset = async () => {
    await score.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  };
  const playAt = async (frame: number, signal: string) => {
    await play.click();
    await expect(score.getByText(`Live frame ${frame}`, { exact: true })).toBeVisible();
    await expect(score.getByText(`Waiting for ${signal}`, { exact: true })).toBeVisible();
  };
  await playAt(0, 'openingOnly');
  const initial = await probe.evaluate((value) => value.starts());
  expect(initial).toHaveLength(1);
  expect(initial[0]).toMatchObject({ scenarioId, physicsScenarioId });

  await pause.click();
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await marker.selectOption(laterMarker.id);
  await playAt(0, 'openingOnly');
  expect(await probe.evaluate((value) => value.starts())).toEqual(initial);

  await reset();
  await expect(marker).toHaveValue('');
  await marker.selectOption(laterMarker.id);
  await playAt(30, 'laterOnly');
  const afterMarker = await probe.evaluate((value) => value.starts());
  expect(afterMarker).toHaveLength(2);
  const { runId: initialRunId, ...captureOptions } = initial[0];
  const { runId: markerRunId, ...markerOptions } = afterMarker[1];
  expect(markerRunId).not.toBe(initialRunId);
  expect(markerOptions).toEqual(captureOptions);
  expect(await probe.evaluate((value) => value.arrivals())).toEqual([
    expect.objectContaining({ kind: 'arrival', via: 'start', markerId: laterMarker.id, tick: 0 }),
    expect.objectContaining({ kind: 'cue', cueId: laterCue.id, tick: 0 }),
  ]);

  await reset();
  await expect(marker).toHaveValue(laterMarker.id);
  await playAt(30, 'laterOnly');
  expect(await probe.evaluate((value) => value.starts())).toEqual(afterMarker);

  await reset();
  await marker.selectOption('');
  await playAt(0, 'openingOnly');
  expect(await probe.evaluate((value) => value.starts())).toHaveLength(3);
  expect(await probe.evaluate((value) => value.arrivals())).toEqual([
    expect.objectContaining({ kind: 'arrival', via: 'start', tick: 0 }),
    expect.objectContaining({ kind: 'cue', cueId: openingCue.id, tick: 0 }),
  ]);
  const after = await exportStudio(page);
  expect(authored(after)).toEqual(authored(saved));
  expect(after.graph.simulation).toEqual(saved.graph.simulation);
  await probe.dispose();
});

test('keeps queue, Score and physics deterministic with sparse or suspended display callbacks', async ({
  page,
}) => {
  const project = queueWithBouncingBall();
  await openScriptedStage(page, project);
  await approveScriptedStageSource(page, project, 'Ball');
  const probe = await page.evaluateHandle(() => {
    let state: Extract<StudioWorkerUpdate, { kind: 'studio-state' }>['state'] | undefined;
    let rate: number | undefined;
    let requested = 0;
    let delivered = 0;
    const requestFrame = window.requestAnimationFrame.bind(window);
    const cancelFrame = window.cancelAnimationFrame.bind(window);
    // Restrict only the document's display scheduler. The Worker stays on its real clock.
    window.requestAnimationFrame = (callback) => {
      requested++;
      const report = (now: number) => {
        delivered++;
        callback(now);
      };
      if (rate === undefined) return requestFrame(report);
      const interval = rate === 0 ? 60_000 : Math.ceil(1000 / rate);
      return -window.setTimeout(() => report(performance.now()), interval);
    };
    window.cancelAnimationFrame = (id) => {
      if (id < 0) window.clearTimeout(-id);
      else cancelFrame(id);
    };
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') state = data.state;
        });
      }
    };
    return {
      setRate: (next?: number) => {
        rate = next;
        requested = 0;
        delivered = 0;
      },
      snapshot: () => ({ state, requested, delivered }),
    };
  });

  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const button = (name: string) => score.getByRole('button', { name, exact: true });
  const clock = score.getByText(/^Simulation \d+\.\d{3} s$/);
  const before = await exportStudio(page);
  const results = [];
  for (const rate of [undefined, 15, 30, 60, 120, 0]) {
    await probe.evaluate((value, next) => value.setRate(next), rate);
    await button('Play').press('Enter');
    await expect(clock).toHaveText(/^Simulation [12]\.\d{3} s$/);
    await expect(score.getByText(/^Completed(?: · Score held)?$/)).toBeVisible();
    const sample = await probe.evaluate((value) => value.snapshot());
    expect(sample.requested).toBeGreaterThan(0);
    if (rate === 0) expect(sample.delivered).toBe(0);
    else expect(sample.delivered).toBeGreaterThan(0);
    expect(sample.state).toMatchObject({ status: 'completed', tick: 9000, inputs: [] });
    results.push(sample.state);
    await probe.evaluate((value) => value.setRate());
    await button('Verify replay').press('Enter');
    await expect(score.getByText(/^Replay verified at 3\.000 s/)).toBeVisible();
    await button('Reset').press('Enter');
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  }

  const [reference, ...otherResults] = results;
  expect(reference!.model.events.length).toBeGreaterThan(0);
  expect(reference!.physics?.contacts).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: 'begin' })]),
  );
  expect(reference!.score.position.frame).toBeGreaterThanOrEqual(24);
  expect(reference!.behaviors?.trace).toEqual(
    expect.arrayContaining([expect.objectContaining({ outcome: 'handled' })]),
  );
  for (const result of otherResults) expect(result).toEqual(reference);
  await button('Stop run').press('Enter');
  const after = await exportStudio(page);
  expect(authored(after)).toEqual(authored(before));
  expect(after.graph.simulation).toEqual(before.graph.simulation);
  await probe.dispose();
});

test('cancels a delayed Score replay and ignores another stale result after Reset', async ({
  page,
}) => {
  await openWorkspace(page);
  const replay = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let delayNext = false;
    let delayed: { result: StudioReplayVerification; deliver: () => void } | undefined;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const result = message.data;
          if (!delayNext || result.kind !== 'studio-replay-result' || !('verification' in result))
            return;
          delayNext = false;
          message.stopImmediatePropagation();
          delayed = {
            result: result.verification,
            deliver: () => this.onmessage?.call(this, message),
          };
        });
      }
    };
    return {
      arm: () => {
        delayNext = true;
      },
      result: () => delayed?.result,
      release: async () => {
        const held = delayed;
        delayed = undefined;
        held?.deliver();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      },
    };
  });
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  const original = await exportStudio(page);
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const button = (name: string) => score.getByRole('button', { name, exact: true });
  const clock = score.getByText(/^Simulation \d+\.\d{3} s$/);
  const frame = score.getByText(/^Live frame \d+$/);
  const queue = page.getByLabel('Studio queue length');
  const verified = score.getByText(/^Replay verified at /);
  const alert = score.getByRole('alert');
  const beginDelayedReplay = async () => {
    await replay.evaluate((gate) => gate.arm());
    await button('Verify replay').click();
    await expect.poll(() => replay.evaluate((gate) => gate.result())).toMatchObject({ version: 1 });
    await expect(button('Cancel replay')).toBeEnabled();
  };
  const pauseRush = async () => {
    await button('Play').click();
    await expect(frame).toHaveText('Live frame 30');
    await button('Pause').click();
    await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  };

  await pauseRush();
  const pausedClock = (await clock.textContent())!;
  const pausedQueue = (await queue.textContent())!;
  expect(Number(pausedQueue)).toBeGreaterThan(10);
  await beginDelayedReplay();
  await button('Cancel replay').press('Enter');
  await expect(button('Verify replay')).toBeEnabled();
  await replay.evaluate((gate) => gate.release());
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  await expect(clock).toHaveText(pausedClock);
  await expect(frame).toHaveText('Live frame 30');
  await expect(queue).toHaveText(pausedQueue);
  await expect(verified).toHaveCount(0);
  await expect(alert).toHaveCount(0);

  await beginDelayedReplay();
  await button('Reset').click();
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  await expect(clock).toHaveText('Simulation 0.000 s');
  await expect(frame).toHaveText('Live frame 0');
  await expect(queue).toHaveText('0');
  await expect(button('Cancel replay')).toHaveCount(0);
  await expect(button('Verify replay')).toBeDisabled();
  await pauseRush();
  await expect(button('Verify replay')).toBeEnabled();
  await replay.evaluate((gate) => gate.release());
  await expect(verified).toHaveCount(0);
  await expect(alert).toHaveCount(0);

  const currentClock = (await clock.textContent())!;
  await button('Verify replay').click();
  await expect(verified).toHaveText(currentClock.replace(/^Simulation /, 'Replay verified at '));
  await expect(clock).toHaveText(currentClock);
  await expect(frame).toHaveText('Live frame 30');
  const current = await exportStudio(page);
  expect(authored(current)).toEqual(authored(original));
  expect(current.graph.simulation).toEqual(original.graph.simulation);
});

interface LifecycleProbe {
  starts: number;
  stops: number;
  resets: number;
  activations: number;
  errors: string[];
  state?: Extract<StudioWorkerUpdate, { kind: 'studio-state' }>['state'];
}

type LifecycleWindow = Window & { studioLifecycle?: LifecycleProbe };

test('preserves physics and Behavior activation over 100 Play, Pause and Reset cycles', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const project = scriptedStageFixture();
  const { physics, bodies } = authored(highlightedStageFixture().envelope);
  Object.assign(authored(project.envelope), { physics, bodies });

  await page.addInitScript(() => {
    const observed: LifecycleProbe = { starts: 0, stops: 0, resets: 0, activations: 0, errors: [] };
    (window as LifecycleWindow).studioLifecycle = observed;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      private startedStudio = false;

      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') observed.state = data.state;
          else if (data.kind === 'error') observed.errors.push(data.message);
          else if (data.kind === 'studio-activation-result') {
            if ('error' in data) observed.errors.push(data.error.message);
            else observed.activations++;
          }
        });
      }

      postMessage(
        data: StudioWorkerCommand,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (data.kind === 'studio-start') {
          this.startedStudio = true;
          observed.starts++;
        }
        if (data.kind === 'studio-reset') observed.resets++;
        if (Array.isArray(options)) super.postMessage(data, options);
        else super.postMessage(data, options);
      }

      terminate() {
        if (this.startedStudio) observed.stops++;
        super.terminate();
      }
    };
  });

  await openScriptedStage(page, project);
  await approveScriptedStageSource(page, project);
  const original = await exportStudio(page);
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const button = (name: string) => score.getByRole('button', { name, exact: true });
  const status = (name: string) => score.getByText(name, { exact: true });
  const stage = page.locator('.studio-dock-stage');
  await stage.getByRole('button', { name: 'Preview Stage', exact: true }).click();
  const activate = stage.getByRole('button', { name: `Activate ${actor}`, exact: true });
  const sprite = stage.locator(`[data-sprite-id="${project.spriteId}"]`);
  const state = () => page.evaluate(() => (window as LifecycleWindow).studioLifecycle?.state);

  for (let cycle = 1; cycle <= 100; cycle++) {
    await button('Play').click();
    await expect(status('Waiting for opening')).toBeVisible();
    await activate.press('Enter');
    await expect(status('Waiting for detail')).toBeVisible();
    await expect(sprite).toHaveCSS('opacity', '0.81');
    await button('Pause').click();
    await expect(status('Paused')).toBeVisible();
    expect((await state())?.inputs, `Cycle ${cycle} activation journal`).toMatchObject([
      { intent: { kind: 'sprite-activate', spriteId: project.spriteId, input: 'keyboard' } },
    ]);
    await button('Reset').click();
    await expect(status('Ready')).toBeVisible();
    await expect(sprite).toHaveCSS('opacity', '1');
    expect((await state())?.inputs, `Cycle ${cycle} reset journal`).toEqual([]);
  }

  expect((await state())?.score.position.frame).toBe(0);
  await button('Stop run').click();
  await expect(button('Stop run')).toHaveCount(0);
  const counts = await page.evaluate(() => {
    const observed = (window as LifecycleWindow).studioLifecycle;
    if (!observed) throw new Error('The Studio worker observer is not installed.');
    const { starts, stops, resets, activations, errors } = observed;
    return { starts, stops, resets, activations, errors };
  });
  expect(counts).toEqual({ starts: 1, stops: 1, resets: 100, activations: 100, errors: [] });
  const persisted = await exportStudio(page);
  expect(authored(persisted)).toEqual(authored(original));
  expect(persisted.graph.simulation).toEqual(original.graph.simulation);
});
