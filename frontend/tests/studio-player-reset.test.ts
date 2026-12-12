import { afterEach, expect, it, vi } from 'vitest';
import type {
  StudioRunCapture,
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import { createStudioSimulationClient } from '../src/simulation/studio-client';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { withStudioProject } from '../src/studio/authoring';
import { setStudioChartBinding } from '../src/studio/chart-authoring';
import { getStudioProject, type StudioEnvelope } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import { projectStudioPlayer } from '../src/studio/player/document';
import { StudioPlayerRuntime } from '../src/studio/player/runtime';
import checkout from './fixtures/studio/queue-score.json?raw';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

function packagedCheckoutAndBounce(durationSeconds = 4) {
  const { graph } = JSON.parse(checkout) as StudioEnvelope;
  const bounce = createStudioPhysicsExample('bounce');
  const project = getStudioProject(bounce)!;
  const [scene] = project.scenes;
  const workId = graph.simulation!.nodes.find(({ type }) => type === 'work')!.id;
  const source = graph.simulation!.nodes.find(({ type }) => type === 'source')!;
  const scenarioId = 'two-checkout-staff';
  const controlId = crypto.randomUUID();
  graph.diagram.settings.behaviors = bounce.diagram.settings.behaviors;
  graph.simulation!.scenarios = [
    {
      id: scenarioId,
      name: 'Two checkout staff',
      overrides: {
        nodes: {
          [workId]: { work: { capacity: 2 } },
          [source.id]: { source: { burst: 4, ratePerHour: 36_000, distribution: 'poisson' } },
        },
      },
    },
  ];
  const authored = withStudioProject(graph, {
    ...project,
    exploreControls: [
      {
        id: controlId,
        label: 'Checkout staff',
        help: '',
        unit: 'people',
        target: { kind: 'work-capacity', nodeId: workId },
        input: { kind: 'number', initial: 2, min: 1, max: 3, step: 1 },
      },
    ],
  });
  const seed = 42;
  const { content } = projectStudioPlayer(
    authored,
    { sceneIds: [scene.id], explainStepIds: [], controlIds: [controlId] },
    { seed, durationSeconds, scenarioId },
  );
  return { content, workId, scenarioId, seed, controlId };
}

async function workerTransport(
  intercept?: (update: StudioWorkerUpdate, deliver: () => void) => void,
) {
  let capture: StudioRunCapture | undefined;
  let startup: StudioRunState | undefined;
  const commands: StudioWorkerCommand['kind'][] = [];
  const clientPort = {
    onmessage: undefined as ((event: { data: StudioWorkerUpdate }) => void) | undefined,
    postMessage(command: StudioWorkerCommand) {
      const data = structuredClone(command);
      commands.push(data.kind);
      if (data.kind === 'studio-start') capture = data.capture;
      queueMicrotask(() => scope.onmessage!({ data }));
    },
    terminate: vi.fn(),
  };
  const scope = {
    onmessage: undefined as ((event: { data: StudioWorkerCommand }) => void) | undefined,
    postMessage(update: StudioWorkerUpdate) {
      const data = structuredClone(update);
      if (!startup && data.kind === 'studio-state') startup = data.state;
      const deliver = () => queueMicrotask(() => clientPort.onmessage?.({ data }));
      if (intercept) intercept(data, deliver);
      else deliver();
    },
  };
  vi.resetModules();
  vi.stubEnv('DEV', true);
  vi.stubGlobal('self', scope);
  await import('../src/simulation/worker');
  return {
    spawn: vi.fn(() => clientPort as unknown as Worker),
    terminate: clientPort.terminate,
    commands,
    captured: () => capture!,
    started: () => startup!,
  };
}

it('keeps canonical Player state and one clock through 100 play, pause and reset cycles', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const { content, workId, scenarioId, seed, controlId } = packagedCheckoutAndBounce();
  const original = structuredClone(content);
  const host = await workerTransport();
  const runtime = new StudioPlayerRuntime(content, (capture, update) =>
    createStudioSimulationClient(capture, update, host.spawn),
  );
  const [source] = runtime.sources;
  runtime.approve(source.id, source.version, source.source);
  const active = new Set<() => void>();
  const subscribe = runtime.subscribe;
  vi.spyOn(runtime, 'subscribe').mockImplementation((listener) => {
    const unsubscribe = subscribe(listener);
    active.add(listener);
    return () => {
      active.delete(listener);
      return unsubscribe();
    };
  });
  const notice = vi.fn();
  const unsubscribe = runtime.subscribe(notice);
  let initial: StudioRunState | undefined;
  const expectedPauses = new Map<number, StudioRunState>();
  try {
    for (let cycle = 1; cycle <= 100; cycle++) {
      await runtime.play();
      await runtime.setControl(controlId, 1);
      expect(vi.getTimerCount(), `active clock in cycle ${cycle}`).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      await runtime.pause();
      const paused = runtime.getState().live!;

      // The timer can stop on either side of a logical boundary at the end of one wall second.
      // Compare canonical state against an independent run at the same tick.
      let expectedPause = expectedPauses.get(paused.tick);
      if (!expectedPause) {
        const capture = host.captured();
        expect(capture.options).toMatchObject({ scenarioId, seed, durationSeconds: 4 });
        const independentlyStarted = new StudioWorkerRun(capture, StudioPhysicsRuntime);
        initial = structuredClone(independentlyStarted.state());
        expect(host.started()).toStrictEqual(initial);
        expect(initial.model.nodes[workId].capacity).toBe(2);
        expect(initial.behaviors?.instanceProperties[0].values.hits).toBe(0);
        independentlyStarted.play();
        independentlyStarted.input({ kind: 'explore-set', controlId, value: 1 });
        for (let slice = 0; !independentlyStarted.advance(paused.tick); slice++)
          expect(slice).toBeLessThan(20);
        independentlyStarted.pause();
        expectedPause = structuredClone(independentlyStarted.state());
        independentlyStarted.dispose();
        expectedPauses.set(paused.tick, expectedPause);

        expect(expectedPause).toMatchObject({ status: 'paused', pendingInputs: 0 });
        expect(expectedPause.tick).toBeGreaterThan(2_000);
        expect(expectedPause.model.events).toContainEqual(
          expect.objectContaining({ type: 'PROCESS_COMPLETED', nodeId: workId }),
        );
        expect(
          expectedPause.model.events.filter(
            ({ type, timeSeconds }) => type === 'PARTICLE_CREATED' && timeSeconds > 0,
          ).length,
        ).toBeGreaterThan(1);
        expect(expectedPause.model.nodes[workId].capacity).toBe(1);
        expect(expectedPause.inputs).toEqual([
          { tick: 0, sequence: 1, intent: { kind: 'explore-set', controlId, value: 1 } },
        ]);
        expect(expectedPause.behaviors?.instanceProperties[0].values.hits).toBe(1);
        expect(expectedPause.behaviors?.spriteColor).toHaveLength(1);
        expect(expectedPause.physics?.contacts.filter(({ kind }) => kind === 'begin')).toHaveLength(
          1,
        );
        expect(
          expectedPause.trace.filter((row) => row.kind === 'arrival' && row.via === 'signal'),
        ).toHaveLength(1);
      }

      expect(paused, `canonical paused state in cycle ${cycle}`).toStrictEqual(expectedPause);
      expect(vi.getTimerCount(), `paused clock in cycle ${cycle}`).toBe(0);
      const notificationsAtPause = notice.mock.calls.length;
      await vi.advanceTimersByTimeAsync(450);
      expect(runtime.getState().live).toBe(paused);
      expect(notice).toHaveBeenCalledTimes(notificationsAtPause);

      await runtime.reset();
      expect(runtime.getState().live, `fresh state in cycle ${cycle}`).toStrictEqual(initial);
      expect(runtime.currentScenario()).toBe(scenarioId);
      expect(vi.getTimerCount(), `reset clock in cycle ${cycle}`).toBe(0);
      expect([...active], `remaining observers in cycle ${cycle}`).toEqual([notice]);
      expect(structuredClone(content), `authored project in cycle ${cycle}`).toStrictEqual(
        original,
      );
    }
    expect(host.commands).toEqual([
      'studio-start',
      ...Array.from({ length: 100 }, () => [
        'studio-play',
        'studio-explore-command',
        'studio-pause',
        'studio-reset',
      ]).flat(),
    ]);
    expect(host.spawn).toHaveBeenCalledOnce();
    expect(host.terminate).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
    runtime.clear();
  }
  expect(active.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(host.terminate).toHaveBeenCalledOnce();
}, 30_000);

it.each(['transport', 'timeout'] as const)(
  'releases an admitted Explore change awaiting its receipt through %s',
  async (release) => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { content, workId, controlId } = packagedCheckoutAndBounce(30);
    let releaseReceipt: (() => void) | undefined;
    const host = await workerTransport((update, deliver) => {
      if (update.kind === 'studio-explore-result' && !releaseReceipt && 'tick' in update) {
        releaseReceipt = deliver;
      } else deliver();
    });
    const runtime = new StudioPlayerRuntime(content, (capture, update) =>
      createStudioSimulationClient(capture, update, host.spawn),
    );
    const [source] = runtime.sources;
    runtime.approve(source.id, source.version, source.source);
    const initialCommands = ['studio-start', 'studio-play', 'studio-explore-command'];
    try {
      await runtime.play();
      const outcome = runtime.setControl(controlId, 1).then(
        () => undefined,
        (error: unknown) => error,
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(releaseReceipt).toBeDefined();
      if (release === 'timeout') {
        await vi.advanceTimersByTimeAsync(9_999);
        expect(host.commands).toEqual(initialCommands);
        expect(runtime.getState().live).toMatchObject({
          status: 'running',
          explore: { values: { [controlId]: 1 } },
          inputs: [{ intent: { kind: 'explore-set', controlId, value: 1 } }],
        });
        await vi.advanceTimersByTimeAsync(1);
        expect(await outcome).toMatchObject({
          message: 'The Explore change could not be confirmed. It may have been applied.',
        });
      }

      const pause = runtime.pause();
      const reset = runtime.reset();
      await vi.advanceTimersByTimeAsync(0);
      expect(host.commands).toEqual([...initialCommands, 'studio-pause', 'studio-reset']);
      if (release === 'transport') expect(await outcome).toMatchObject({ name: 'AbortError' });
      await Promise.all([pause, reset]);
      const restored = runtime.getState().live;
      expect(restored).toMatchObject({
        status: 'paused',
        tick: 0,
        model: { nodes: { [workId]: { capacity: 2 } } },
        explore: { values: { [controlId]: 2 } },
        inputs: [],
      });

      releaseReceipt!();
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.getState().live).toBe(restored);
      expect(host.commands).toEqual([...initialCommands, 'studio-pause', 'studio-reset']);
      expect(host.spawn).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      runtime.clear();
    }
  },
);

it.each(['waiting', 'timed out'] as const)(
  'refuses Player commands while Reset publication is %s',
  async (delay) => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const { content, controlId } = packagedCheckoutAndBounce(30);
    let releaseReset: (() => void) | undefined;
    let publishOldPause: (() => void) | undefined;
    const host = await workerTransport((update, deliver) => {
      if (update.kind === 'studio-state' && update.resetRevision === 1 && !releaseReset)
        releaseReset = deliver;
      else {
        if (
          update.kind === 'studio-state' &&
          update.resetRevision === 0 &&
          update.state.status === 'paused'
        )
          publishOldPause = deliver;
        deliver();
      }
    });
    const runtime = new StudioPlayerRuntime(content, (capture, update) =>
      createStudioSimulationClient(capture, update, host.spawn),
    );
    const [source] = runtime.sources;
    runtime.approve(source.id, source.version, source.source);
    const outcome = (command: Promise<unknown>) => command.catch((error: unknown) => error);
    try {
      await runtime.play();
      await runtime.pause();
      const saved = runtime.getState().live;
      const resetting = outcome(runtime.reset());
      await vi.advanceTimersByTimeAsync(0);
      expect(releaseReset).toBeDefined();
      if (delay === 'timed out') {
        await vi.advanceTimersByTimeAsync(10_000);
        expect(await resetting).toMatchObject({ message: /Player Reset could not be confirmed/ });
        publishOldPause!();
        await vi.advanceTimersByTimeAsync(0);
        expect(runtime.getState().error).toMatch(/Player Reset could not be confirmed/);
      }
      const edit = outcome(runtime.setControl(controlId, 3));
      const play = outcome(runtime.play());
      const duplicate = outcome(runtime.reset());
      expect(runtime.getState().live).toBe(saved);
      releaseReset!();
      await vi.advanceTimersByTimeAsync(0);
      expect(await edit).toMatchObject({ name: 'AbortError' });
      expect(await play).toMatchObject({ name: 'AbortError' });
      expect(await duplicate).toMatchObject({ name: 'AbortError' });
      if (delay === 'waiting') expect(await resetting).toBeUndefined();
      expect(runtime.getState().live).toMatchObject({ status: 'paused', tick: 0, inputs: [] });
      expect(host.commands).toEqual([
        'studio-start',
        'studio-play',
        'studio-pause',
        'studio-reset',
      ]);

      await runtime.setControl(controlId, 1);
      expect(runtime.getState().live?.inputs).toEqual([
        { tick: 0, sequence: 1, intent: { kind: 'explore-set', controlId, value: 1 } },
      ]);
    } finally {
      runtime.clear();
    }
  },
);

it('releases a paused Player when a Chart activation loses its admission receipt', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const { graph } = JSON.parse(checkout) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const [node] = graph.nodes;
  const marker = project.markers![1];
  const { content } = projectStudioPlayer(
    setStudioChartBinding(graph, node.id, marker.id),
    { sceneIds: project.scenes.map(({ id }) => id), explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 30 },
  );
  let releaseReceipt: (() => void) | undefined;
  const host = await workerTransport((update, deliver) => {
    if (update.kind === 'studio-activation-result' && 'tick' in update) {
      expect(releaseReceipt).toBeUndefined();
      releaseReceipt = deliver;
    } else deliver();
  });
  const runtime = new StudioPlayerRuntime(content, (capture, update) =>
    createStudioSimulationClient(capture, update, host.spawn),
  );
  try {
    const outcome = runtime.activateChart(node.id).then(
      () => undefined,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(releaseReceipt).toBeDefined();
    const admitted = runtime.getState().live!;
    expect(admitted).toMatchObject({ status: 'paused', tick: 0, pendingInputs: 1, inputs: [] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toMatchObject({
      message: 'The activation could not be confirmed. It may have been accepted.',
    });
    expect(runtime.getState().live).toBe(admitted);
    expect(host.commands).toEqual(['studio-start', 'studio-activation-command']);
    releaseReceipt!();
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.getState().live).toBe(admitted);

    await runtime.play();
    await vi.advanceTimersByTimeAsync(250);
    await runtime.pause();
    expect(host.commands).toEqual([
      'studio-start',
      'studio-activation-command',
      'studio-play',
      'studio-pause',
    ]);
    expect(runtime.getState().live?.inputs).toEqual([
      expect.objectContaining({
        intent: { kind: 'chart-activate', nodeId: node.id },
        chartActivation: expect.objectContaining({ markerId: marker.id }),
      }),
    ]);
    await runtime.reset();
    expect(runtime.getState().live).toMatchObject({ tick: 0, inputs: [], pendingInputs: 0 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    runtime.clear();
  }
});

it('extends replay verification on worker progress and times out only in a visible tab', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const { content } = packagedCheckoutAndBounce(30);
  let reportProgress: (() => void) | undefined;
  const host = await workerTransport((update, deliver) => {
    if (update.kind !== 'studio-replay-progress' && update.kind !== 'studio-replay-result')
      deliver();
  });
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    const client = createStudioSimulationClient(capture, update, host.spawn);
    return {
      ...client,
      verifyReplay(signal, onProgress) {
        reportProgress = onProgress;
        return client.verifyReplay(signal, onProgress);
      },
    };
  });
  const [source] = runtime.sources;
  runtime.approve(source.id, source.version, source.source);
  try {
    await runtime.play();
    await vi.advanceTimersByTimeAsync(250);
    await runtime.pause();
    const paused = runtime.getState().live!;
    const outcome = runtime.verifyReplay().then(
      () => undefined,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(29_999);
    expect(runtime.getState().replaying).toBe(true);
    expect(reportProgress).toBeDefined();
    reportProgress!();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(runtime.getState().replaying).toBe(true);

    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runtime.getState().replaying).toBe(true);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await outcome).toMatchObject({
      message: 'Replay verification did not respond. You can try again.',
    });
    expect(runtime.getState()).toMatchObject({ live: paused, replaying: false });
    expect(runtime.getState().lastReplay).toBeUndefined();
    expect(host.commands.filter((kind) => kind === 'studio-replay-cancel')).toEqual([
      'studio-replay-cancel',
    ]);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    visibility.mockRestore();
    runtime.clear();
  }
});
