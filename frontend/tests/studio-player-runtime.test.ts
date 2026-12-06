import { expect, it, vi } from 'vitest';
import type {
  StudioActivationIntent,
  StudioControlCommand,
  StudioExploreIntent,
  StudioReplayVerification,
  StudioRunCapture,
  StudioWorkerViewUpdate,
} from '../src/simulation/protocol';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { withStudioProject } from '../src/studio/authoring';
import { setStudioChartBinding } from '../src/studio/chart-authoring';
import {
  getStudioProject,
  type StudioEnvelope,
  type StudioExplainStep,
} from '../src/studio/document';
import { createStudioExploreExample } from '../src/studio/explore-examples';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import { projectStudioPlayer } from '../src/studio/player/document';
import { StudioPlayerRuntime } from '../src/studio/player/runtime';
import queueFile from './fixtures/studio/queue-score.json?raw';

function workers() {
  const dispose = vi.fn();
  const commands = vi.fn<(command: StudioControlCommand) => void>();
  const open = vi.fn(
    (capture: StudioRunCapture, update: (value: StudioWorkerViewUpdate) => void) => {
      const run = new StudioWorkerRun(capture, StudioPhysicsRuntime);
      let resetRevision = 0;
      function publish() {
        update({ kind: 'studio-state', state: run.state(), resetRevision });
      }
      publish();
      return {
        dispose,
        send(command: StudioControlCommand) {
          commands(command);
          switch (command.kind) {
            case 'studio-play':
              run.play();
              run.advance(run.tick + 100);
              break;
            case 'studio-pause':
              run.pause();
              break;
            case 'studio-reset':
              run.reset();
              resetRevision += 1;
              break;
            case 'studio-input':
              run.input(command.intent);
              if (run.pausedExploreTarget !== undefined) run.advance(run.pausedExploreTarget);
              break;
            case 'studio-explain-marker':
              run.enterExplainMarker(command.markerId, command.pause);
              run.advance(run.tick + 100);
              break;
            default:
              throw new Error('Unexpected public Player command.');
          }
          publish();
        },
      };
    },
  );
  return { open, commands, dispose };
}

it('requires exact source review before opening a worker, with approval kept only in the active package session', async () => {
  const graph = createStudioPhysicsExample('impulse');
  const project = getStudioProject(graph)!;
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: project.scenes.map(({ id }) => id),
      explainStepIds: [],
      controlIds: [],
    },
    { seed: 1, durationSeconds: 2 },
  );
  const { open, dispose } = workers();
  const runtime = new StudioPlayerRuntime(content, open);
  const source = runtime.sources[0];
  await expect(runtime.play()).rejects.toThrow('Review and allow');
  expect(() => runtime.approve(source.id, source.version, `${source.source}\n`)).toThrow('exact');
  expect(open).not.toHaveBeenCalled();
  runtime.approve(source.id, source.version, source.source);
  await runtime.play();
  expect(open).toHaveBeenCalledOnce();
  for (const [name, speed] of [
    ['Light ball', 4],
    ['Heavy ball', 1],
  ] as const) {
    const bodyId = runtime.project.sprites.find((sprite) => sprite.name === name)?.bodyId;
    const body = runtime.getState().live?.physics?.bodies.find(({ id }) => id === bodyId);
    expect(body?.velocity.xMps).toBeCloseTo(speed);
  }
  runtime.clear();
  expect(dispose).toHaveBeenCalledOnce();
  expect(runtime.getState().live).toBeUndefined();
  await expect(new StudioPlayerRuntime(content, open).play()).rejects.toThrow('Review and allow');
  expect(open).toHaveBeenCalledOnce();
});

it('disposes a worker that misses its initial response and retries with the same source approval', async () => {
  vi.useFakeTimers();
  try {
    const graph = createStudioPhysicsExample('impulse');
    const project = getStudioProject(graph)!;
    const { content } = projectStudioPlayer(
      graph,
      { sceneIds: project.scenes.map(({ id }) => id), explainStepIds: [], controlIds: [] },
      { seed: 1, durationSeconds: 2 },
    );
    const { open, commands, dispose } = workers();
    let deliverOldState!: () => void;
    const runtime = new StudioPlayerRuntime(content, (capture, update) => {
      if (open.mock.calls.length) return open(capture, update);
      return open(capture, (message) => {
        deliverOldState = () => update(message);
      });
    });
    const [source] = runtime.sources;
    runtime.approve(source.id, source.version, source.source);
    const initialRevision = runtime.getState().exploreRevision;
    const failure = expect(runtime.play()).rejects.toThrow(
      'The presentation worker did not respond',
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.getState().initializing).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    await failure;
    expect(dispose).toHaveBeenCalledOnce();
    expect(commands).not.toHaveBeenCalled();
    expect(runtime.getState()).toMatchObject({
      initializing: false,
      live: undefined,
      error: 'The presentation worker did not respond.',
      exploreRevision: initialRevision,
    });

    await runtime.play();
    expect(open).toHaveBeenCalledTimes(2);
    const running = runtime.getState().live;
    expect(running?.status).toBe('running');
    deliverOldState();
    expect(runtime.getState().live).toBe(running);
    expect(runtime.getState().error).toBeUndefined();
    expect(runtime.getState().approved.has(source.id)).toBe(true);
    runtime.clear();
  } finally {
    vi.useRealTimers();
  }
});

it('verifies only the started and paused run, and discards a late verification from a closed run', async () => {
  const graph = createStudioPhysicsExample('bounce');
  const [scene] = getStudioProject(graph)!.scenes;
  const { content } = projectStudioPlayer(
    graph,
    { sceneIds: [scene.id], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 2 },
  );
  const { open, dispose } = workers();
  const verify = vi.fn<(signal?: AbortSignal) => Promise<StudioReplayVerification>>();
  const runtime = new StudioPlayerRuntime(content, (capture, update) => ({
    ...open(capture, update),
    verifyReplay: verify,
  }));
  const [source] = runtime.sources;
  await expect(runtime.verifyReplay()).rejects.toThrow('Review and allow');
  runtime.approve(source.id, source.version, source.source);
  await expect(runtime.verifyReplay()).rejects.toThrow('current run starts successfully');
  expect(open).not.toHaveBeenCalled();
  await runtime.play();
  await expect(runtime.verifyReplay()).rejects.toThrow('Pause the run');
  expect(verify).not.toHaveBeenCalled();

  await runtime.pause();
  const before = runtime.getState().live!;
  const confirmation: StudioReplayVerification = {
    version: 1,
    tick: before.tick,
    commandCount: 2,
    inputCount: 0,
  };
  verify.mockResolvedValueOnce(confirmation);
  await expect(runtime.verifyReplay()).resolves.toEqual(confirmation);
  expect(runtime.getState()).toMatchObject({
    lastReplay: confirmation,
    replaying: false,
    live: before,
  });
  expect(open).toHaveBeenCalledOnce();
  await runtime.play();
  expect(runtime.getState().lastReplay).toBeUndefined();
  await runtime.pause();

  let complete!: (verification: StudioReplayVerification) => void;
  verify.mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const pending = expect(runtime.verifyReplay()).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(runtime.getState().replaying).toBe(true));
  const signal = verify.mock.lastCall?.[0];
  expect(signal?.aborted).toBe(false);
  runtime.clear();
  expect(signal?.aborted).toBe(true);
  expect(dispose).toHaveBeenCalledOnce();
  await runtime.play();
  const current = runtime.getState().live;
  complete(confirmation);
  await pending;
  expect(runtime.getState()).toMatchObject({ replaying: false, live: current });
  expect(runtime.getState().lastReplay).toBeUndefined();
  expect(runtime.getState().error).toBeUndefined();
  runtime.clear();
});

it('admits only a published Explore control with its authored value bounds', async () => {
  const graph = createStudioExploreExample('redundancy');
  const [load, primary] = getStudioProject(graph)!.exploreControls!;
  const { content } = projectStudioPlayer(
    graph,
    {
      sceneIds: [],
      explainStepIds: [],
      controlIds: [load.id],
    },
    { seed: 1, durationSeconds: 8 },
  );
  const { open, commands } = workers();
  let rejectReset = false;
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    const client = open(capture, update);
    return {
      ...client,
      send(command) {
        if (rejectReset && command.kind === 'studio-reset')
          update({ kind: 'error', message: 'Reset failed.' });
        else client.send(command);
      },
    };
  });
  const initialRevision = runtime.getState().exploreRevision;
  await expect(runtime.setControl(primary.id, false)).rejects.toThrow('not exposed');
  await expect(runtime.setControl(load.id, 100000)).rejects.toThrow('0 to 7200');
  expect(open).not.toHaveBeenCalled();
  await runtime.setControl(load.id, 7200);
  expect(commands).toHaveBeenCalledExactlyOnceWith({
    kind: 'studio-input',
    intent: { kind: 'explore-set', controlId: load.id, value: 7200 },
  });
  expect(runtime.getState().live?.explore?.values[load.id]).toBe(7200);
  const captureRevision = runtime.getState().exploreRevision;
  expect(captureRevision).toBeGreaterThan(initialRevision);
  await expect(runtime.setControl(load.id, -1)).rejects.toThrow('nonnegative');
  await runtime.setControl(load.id, 1800);
  expect(open).toHaveBeenCalledOnce();
  expect(runtime.getState().live?.explore?.values[load.id]).toBe(1800);
  expect(runtime.getState().exploreRevision).toBe(captureRevision);
  await runtime.reset();
  expect(runtime.getState().live?.explore?.values[load.id]).toBe(3600);
  const resetRevision = runtime.getState().exploreRevision;
  expect(resetRevision).toBeGreaterThan(captureRevision);
  rejectReset = true;
  await expect(runtime.reset()).rejects.toThrow('Reset failed');
  expect(runtime.getState().exploreRevision).toBe(resetRevision);
});

it('waits for the Worker Reset revision and invalidates Explore proposals when a later state confirms it', async () => {
  vi.useFakeTimers();
  try {
    const graph = createStudioExploreExample('queue');
    const [load] = getStudioProject(graph)!.exploreControls!;
    const { content } = projectStudioPlayer(
      graph,
      { sceneIds: [], explainStepIds: [], controlIds: [load.id] },
      { seed: 1, durationSeconds: 8 },
    );
    const { open } = workers();
    let publishPreviousRevision!: () => void;
    const runtime = new StudioPlayerRuntime(content, (capture, update) => {
      let suppressResetState = false;
      const client = open(capture, (message) => {
        if (suppressResetState) return;
        publishPreviousRevision ||= () => update(structuredClone(message));
        update(message);
      });
      return {
        ...client,
        send(command) {
          if (command.kind === 'studio-reset') publishPreviousRevision();
          suppressResetState = command.kind === 'studio-reset';
          client.send(command);
          suppressResetState = false;
        },
      };
    });

    await runtime.setControl(load.id, 5400);
    const captureRevision = runtime.getState().exploreRevision;
    expect(runtime.getState().live?.explore?.values[load.id]).toBe(5400);
    const outcome = runtime.reset().then(
      () => undefined,
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.getState().exploreRevision).toBe(captureRevision);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toMatchObject({ message: 'The presentation worker did not respond.' });

    await runtime.play();
    expect(runtime.getState().live?.explore?.values[load.id]).toBe(3600);
    expect(runtime.getState().exploreRevision).toBe(captureRevision + 1);
    const running = runtime.getState().live;
    publishPreviousRevision();
    expect(runtime.getState().live).toBe(running);
    await runtime.pause();
    expect(runtime.getState().exploreRevision).toBe(captureRevision + 1);
    runtime.clear();
    expect(runtime.getState().live).toBeUndefined();
    expect(runtime.getState().exploreRevision).toBe(captureRevision + 2);
  } finally {
    vi.useRealTimers();
  }
});

it.each(['pause', 'reset'] as const)(
  'can %s while an Explore input is waiting for acknowledgement',
  async (transport) => {
    const graph = createStudioExploreExample('queue');
    const [load] = getStudioProject(graph)!.exploreControls!;
    const { content } = projectStudioPlayer(
      graph,
      { sceneIds: [], explainStepIds: [], controlIds: [load.id] },
      { seed: 1, durationSeconds: 8 },
    );
    const { open, commands } = workers();
    const sent = vi.fn();
    const runtime = new StudioPlayerRuntime(content, (capture, update) => {
      const client = open(capture, update);
      return {
        ...client,
        async sendExplore(intent: StudioExploreIntent, signal?: AbortSignal) {
          sent(intent.value);
          if (intent.value === 5400)
            return new Promise<number>((_resolve, reject) => {
              signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
            });
          client.send({ kind: 'studio-input', intent });
          return 0;
        },
      };
    });

    try {
      await runtime.play();
      const waiting = runtime.setControl(load.id, 5400).catch((issue: unknown) => issue);
      await vi.waitFor(() => expect(sent).toHaveBeenCalledExactlyOnceWith(5400));
      const queued = runtime.setControl(load.id, 7200).catch((issue: unknown) => issue);
      const interrupted = runtime[transport]();
      await vi.waitFor(
        () => expect(commands).toHaveBeenCalledWith({ kind: `studio-${transport}` }),
        { timeout: 500 },
      );
      await interrupted;
      expect(await waiting).toMatchObject({ name: 'AbortError' });
      expect(await queued).toMatchObject({ name: 'AbortError' });
      expect(sent).toHaveBeenCalledExactlyOnceWith(5400);
      expect(runtime.getState()).toMatchObject({
        error: undefined,
        live: { status: 'paused', explore: { values: { [load.id]: 3600 } } },
      });

      await runtime.setControl(load.id, 1800);
      expect(runtime.getState().live?.explore?.values[load.id]).toBe(1800);
      expect(open).toHaveBeenCalledOnce();
    } finally {
      runtime.clear();
    }
  },
);

it('plays and resets markerless Explain experiments on the same captured worker', async () => {
  const graph = createStudioExploreExample('redundancy');
  const project = getStudioProject(graph)!;
  const [, primary, reserve] = project.exploreControls!;
  const step = (
    title: string,
    controlId: string,
    pauseForExperiment: boolean,
  ): StudioExplainStep => ({
    id: crypto.randomUUID(),
    title,
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    exploreControlIds: [controlId],
    pauseForExperiment,
  });
  const hidden = step('Internal route', reserve.id, false);
  const experiment = step('Try the open route', primary.id, true);
  const continuing = step('Run with the new route', primary.id, false);
  const steps = [hidden, experiment, continuing];
  const { content } = projectStudioPlayer(
    withStudioProject(graph, { ...project, explainSteps: steps }),
    {
      sceneIds: [],
      explainStepIds: steps.map(({ id }) => id),
      controlIds: [primary.id],
    },
    { seed: 1, durationSeconds: 8 },
  );
  const { open, commands } = workers();
  const runtime = new StudioPlayerRuntime(content, open);
  const host = runtime.explainHost;
  const signal = new AbortController().signal;
  expect(runtime.project.scenes).toEqual([]);
  await host.enterStep(hidden, signal, 'initial');
  expect(open).not.toHaveBeenCalled();

  await host.enterStep(experiment, signal, 'next');
  expect(runtime.getState().live).toMatchObject({ status: 'paused', tick: 0 });
  expect(commands).not.toHaveBeenCalled();
  await host.setPaused!(experiment, false, signal);
  expect(runtime.getState().live?.status).toBe('running');
  expect(runtime.getState().live!.tick).toBeGreaterThan(0);
  await host.setPaused!(experiment, true, signal);
  await runtime.setControl(primary.id, false, undefined, { explainStepId: experiment.id, signal });
  const tick = runtime.getState().live!.tick;

  await host.enterStep(continuing, signal, 'next');
  expect(runtime.getState().live).toMatchObject({
    status: 'running',
    explore: { values: { [primary.id]: false } },
  });
  expect(runtime.getState().live!.tick).toBeGreaterThan(tick);
  expect(open).toHaveBeenCalledOnce();

  await host.enterStep(experiment, signal, 'restart');
  expect(runtime.getState().live).toMatchObject({
    status: 'paused',
    tick: 0,
    explore: { values: { [primary.id]: true } },
  });
  expect(open).toHaveBeenCalledOnce();
  runtime.clear();
});

it('restarts a static Explain opening without retaining the later Score run', async () => {
  const { graph } = JSON.parse(queueFile) as StudioEnvelope;
  const project = getStudioProject(graph)!;
  const opening: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Read the opening',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: false,
    exploreControlIds: [],
  };
  const later: StudioExplainStep = {
    ...opening,
    id: crypto.randomUUID(),
    title: 'Show the running model',
    pauseForExperiment: true,
    score: { markerId: project.markers![1].id, mode: 'reset' },
  };
  const { content } = projectStudioPlayer(
    withStudioProject(graph, { ...project, explainSteps: [opening, later] }),
    { sceneIds: [], explainStepIds: [opening.id, later.id], controlIds: [] },
    { seed: 1, durationSeconds: 8 },
  );
  const { open, dispose } = workers();
  const runtime = new StudioPlayerRuntime(content, open);
  const { enterStep } = runtime.explainHost;
  const signal = new AbortController().signal;

  await enterStep(opening, signal, 'initial');
  expect(open).not.toHaveBeenCalled();
  await enterStep(later, signal, 'next');
  expect(runtime.getState().live?.score.started).toBe(true);
  await enterStep(opening, signal, 'back');
  expect(runtime.getState().live?.score.started).toBe(true);
  expect(dispose).not.toHaveBeenCalled();

  await enterStep(opening, signal, 'restart');
  expect(dispose).toHaveBeenCalledOnce();
  expect(runtime.getState().live).toBeUndefined();
  expect(open).toHaveBeenCalledOnce();
});

it('enforces Explain step scopes within the package and aborts a stale edit before dispatch', async () => {
  const graph = createStudioExploreExample('redundancy');
  const project = getStudioProject(graph)!;
  const [load, primary, reserve] = project.exploreControls!;
  const baseline = {
    id: crypto.randomUUID(),
    title: 'Routes',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
  };
  const scoped = { ...baseline, exploreControlIds: [reserve.id, primary.id, load.id] };
  const empty = { ...baseline, id: crypto.randomUUID(), exploreControlIds: [] };
  const legacy = { ...baseline, id: crypto.randomUUID() };
  const steps = [scoped, empty, legacy];
  const { content } = projectStudioPlayer(
    withStudioProject(graph, { ...project, explainSteps: steps }),
    {
      sceneIds: [],
      explainStepIds: steps.map(({ id }) => id),
      controlIds: [load.id, primary.id],
    },
    { seed: 1, durationSeconds: 8 },
  );
  const { open, commands, dispose } = workers();
  let releaseInitialState: (() => void) | undefined;
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    let ready = false;
    return open(capture, (message) => {
      if (ready) update(message);
      else
        releaseInitialState = () => {
          ready = true;
          update(message);
        };
    });
  });
  expect(runtime.controlsForStep(scoped.id)).toEqual([primary, load]);
  expect(runtime.controlsForStep(empty.id)).toEqual([]);
  expect(runtime.controlsForStep(legacy.id)).toEqual([load, primary]);
  const signal = new AbortController().signal;
  await expect(
    runtime.setControl(reserve.id, false, undefined, { explainStepId: scoped.id, signal }),
  ).rejects.toThrow('not exposed');
  await expect(
    runtime.setControl(primary.id, false, undefined, { explainStepId: empty.id, signal }),
  ).rejects.toThrow('not exposed');
  expect(open).not.toHaveBeenCalled();

  const lifetime = new AbortController();
  const pending = expect(
    runtime.setControl(primary.id, false, undefined, {
      explainStepId: scoped.id,
      signal: lifetime.signal,
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
  lifetime.abort();
  await pending;
  releaseInitialState!();
  expect(commands).not.toHaveBeenCalled();
  expect(runtime.getState().live?.explore?.values[primary.id]).toBe(true);

  await runtime.setControl(primary.id, false, undefined, { explainStepId: legacy.id, signal });
  expect(commands).toHaveBeenCalledExactlyOnceWith({
    kind: 'studio-input',
    intent: { kind: 'explore-set', controlId: primary.id, value: false },
  });
  expect(runtime.getState().live?.explore?.values[primary.id]).toBe(false);
  expect(open).toHaveBeenCalledOnce();
  expect(dispose).not.toHaveBeenCalled();
  runtime.clear();
});

it('dispatches only packaged Chart activations and journals the bound marker on the same worker', async () => {
  const graph = (JSON.parse(queueFile) as StudioEnvelope).graph;
  const [unbound, node] = graph.nodes;
  const project = getStudioProject(graph)!;
  const [, marker] = project.markers!;
  const { content } = projectStudioPlayer(
    setStudioChartBinding(graph, node.id, marker.id),
    {
      sceneIds: project.scenes.map(({ id }) => id),
      explainStepIds: [],
      controlIds: [],
    },
    { seed: 1, durationSeconds: 8 },
  );
  const [binding] = getStudioProject(content.graph)!.chartBindings!;
  const { open, commands } = workers();
  const acknowledge = vi.fn<(intent: StudioActivationIntent, signal?: AbortSignal) => void>();
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    const client = open(capture, update);
    return {
      ...client,
      async sendActivation(intent: StudioActivationIntent, signal?: AbortSignal) {
        signal?.throwIfAborted();
        acknowledge(intent, signal);
        client.send({ kind: 'studio-input', intent });
        return 0;
      },
    };
  });
  expect([...runtime.chartActivationIds]).toEqual([node.id]);
  await expect(runtime.activateChart(unbound.id)).rejects.toThrow('saved activation');
  const cancelled = new AbortController();
  const stale = runtime.activateChart(node.id, undefined, cancelled.signal);
  cancelled.abort();
  await expect(stale).rejects.toMatchObject({ name: 'AbortError' });
  expect(open).not.toHaveBeenCalled();
  expect(acknowledge).not.toHaveBeenCalled();

  const intent = { kind: 'chart-activate', nodeId: node.id } as const;
  await runtime.activateChart(node.id);
  expect(acknowledge).toHaveBeenCalledExactlyOnceWith(intent, expect.any(AbortSignal));
  expect(commands.mock.calls.map(([command]) => command)).toEqual([
    { kind: 'studio-input', intent },
    { kind: 'studio-play' },
  ]);
  expect(runtime.getState().live?.inputs).toEqual([
    expect.objectContaining({
      intent,
      chartActivation: { nodeId: node.id, bindingId: binding.id, markerId: marker.id },
    }),
  ]);
  expect(runtime.getState().live?.score.position).toMatchObject({ sceneId: marker.sceneId });
  await runtime.pause();
  await runtime.activateChart(node.id);
  expect(open).toHaveBeenCalledOnce();
  expect(runtime.getState().live?.inputs.filter((entry) => entry.chartActivation)).toHaveLength(2);
  runtime.clear();
});

it('uses the acknowledged Stage input for a marker-only button before and after Reset', async () => {
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const sceneId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  const spriteId = crypto.randomUUID();
  const castId = crypto.randomUUID();
  const exit = { id: crypto.randomUUID(), sceneId, frame: 15, name: 'Leave the button span' };
  const destination = { id: crypto.randomUUID(), sceneId, frame: 30, name: 'Button destination' };
  project.scenes = [{ id: sceneId, name: 'Marker button', frameCount: 900 }];
  project.channels = [{ id: channelId, sceneId, name: 'Button channel' }];
  project.cast = [
    {
      id: castId,
      name: 'Continue',
      content: {
        kind: 'button',
        text: 'Continue',
        action: { kind: 'goto', markerId: destination.id },
      },
    },
  ];
  project.sprites = [
    {
      id: spriteId,
      castId,
      name: 'Continue',
      transform: { xPx: 10, yPx: 10, widthPx: 90, heightPx: 30, rotationRad: 0 },
      opacity: 1,
    },
  ];
  project.spans = [{ id: crypto.randomUUID(), spriteId, channelId, firstFrame: 0, endFrame: 10 }];
  project.markers = [exit, destination];
  project.cues = [0, exit.frame, destination.frame].map((frame) => ({
    id: crypto.randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: `continue-${frame}` },
  }));
  const { content } = projectStudioPlayer(
    withStudioProject(graph, project),
    { sceneIds: [sceneId], explainStepIds: [], controlIds: [] },
    { seed: 1, durationSeconds: 8 },
  );
  const { open } = workers();
  const acknowledge = vi.fn<(intent: StudioActivationIntent, signal?: AbortSignal) => void>();
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    const client = open(capture, update);
    return {
      ...client,
      async sendActivation(intent: StudioActivationIntent, signal?: AbortSignal) {
        signal?.throwIfAborted();
        acknowledge(intent, signal);
        client.send({ kind: 'studio-input', intent });
        return 0;
      },
    };
  });
  const activate = { kind: 'sprite-activate', spriteId, input: 'keyboard' } as const;
  await runtime.activateSprite(spriteId, 'keyboard');
  expect(acknowledge).toHaveBeenCalledExactlyOnceWith(activate, expect.any(AbortSignal));
  expect(runtime.getState().live).toMatchObject({
    score: { position: { sceneId, frame: destination.frame } },
    inputs: [{ intent: activate, tick: 0 }],
    trace: expect.arrayContaining([
      expect.objectContaining({
        kind: 'spriteActivation',
        spriteId,
        input: 'keyboard',
        outcome: 'handled',
      }),
    ]),
  });

  await runtime.reset();
  const leave = { kind: 'goto', markerId: exit.id } as const;
  open.mock.results[0]!.value.send({ kind: 'studio-input', intent: leave });
  await runtime.activateSprite(spriteId, 'keyboard');
  expect(acknowledge).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledOnce();
  expect(runtime.getState().live).toMatchObject({
    score: { position: { sceneId, frame: exit.frame } },
    inputs: [
      { intent: leave, tick: 0 },
      { intent: activate, tick: 0 },
    ],
    trace: expect.arrayContaining([
      expect.objectContaining({
        kind: 'spriteActivation',
        spriteId,
        input: 'keyboard',
        outcome: 'inactive',
      }),
    ]),
  });
  runtime.clear();
});

it('continues an Explain run at the next marker and uses a new run for a reset entry', async () => {
  const graph = (JSON.parse(queueFile) as StudioEnvelope).graph;
  const project = getStudioProject(graph)!;
  const [normal, rush] = project.markers!;
  const step = (
    title: string,
    markerId: string,
    mode: 'continue' | 'reset',
  ): StudioExplainStep => ({
    id: crypto.randomUUID(),
    title,
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId, mode },
    pauseForExperiment: true,
  });
  const steps = [
    step('Start', normal.id, 'continue'),
    step('Rush', rush.id, 'continue'),
    step('Restart', normal.id, 'reset'),
  ];
  const { content } = projectStudioPlayer(
    withStudioProject(graph, { ...project, explainSteps: steps }),
    {
      sceneIds: [],
      explainStepIds: steps.map(({ id }) => id),
      controlIds: [],
    },
    { seed: 1, durationSeconds: 8 },
  );
  const { open, dispose } = workers();
  const runtime = new StudioPlayerRuntime(content, open);
  const signal = new AbortController().signal;
  await runtime.explainHost.enterStep(steps[0], signal, 'initial');
  expect(runtime.getState().live).toMatchObject({
    status: 'paused',
    score: { position: { frame: 0 } },
  });
  const firstTick = runtime.getState().live!.tick;
  await runtime.explainHost.enterStep(steps[1], signal, 'next');
  expect(runtime.getState().live).toMatchObject({
    status: 'paused',
    score: { position: { frame: 30 } },
  });
  expect(runtime.getState().live!.tick).toBeGreaterThanOrEqual(firstTick);
  expect(open).toHaveBeenCalledOnce();
  await runtime.explainHost.enterStep(steps[2], signal, 'jump');
  expect(runtime.getState().live).toMatchObject({
    status: 'paused',
    tick: firstTick,
    score: { position: { frame: 0 } },
  });
  expect(open).toHaveBeenCalledTimes(2);
  expect(dispose).toHaveBeenCalledOnce();
});

it('waits for the admitted Explain ordinal at its retimed boundary', async () => {
  const graph = (JSON.parse(queueFile) as StudioEnvelope).graph;
  const project = getStudioProject(graph)!;
  const [normal, rush] = project.markers!;
  const opening: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Opening',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: normal.id, mode: 'reset' },
    pauseForExperiment: true,
  };
  const continuation: StudioExplainStep = {
    ...opening,
    id: crypto.randomUUID(),
    title: 'Rush',
    score: { markerId: rush.id, mode: 'continue' },
  };
  const { content } = projectStudioPlayer(
    withStudioProject(graph, { ...project, explainSteps: [opening, continuation] }),
    { sceneIds: [], explainStepIds: [opening.id, continuation.id], controlIds: [] },
    { seed: 1, durationSeconds: 8 },
  );
  const { open } = workers();
  const sendExplainMarker = vi.fn(async () => ({ tick: 1, explainMarkerOrdinal: 1 }));
  let publish!: (value: StudioWorkerViewUpdate) => void;
  const runtime = new StudioPlayerRuntime(content, (capture, update) => {
    publish = update;
    return { ...open(capture, update), sendExplainMarker };
  });
  const signal = new AbortController().signal;
  const { enterStep } = runtime.explainHost;
  vi.useFakeTimers();
  try {
    await enterStep(opening, signal, 'initial');
    const worker = open.mock.results[0]!.value;
    const hold = { kind: 'studio-input', intent: { kind: 'hold' } } as const;
    worker.send(hold);
    worker.send({ kind: 'studio-explain-marker', markerId: rush.id, pause: true });
    const previousRevision = runtime.getState().live!;
    expect(previousRevision.inputs.at(-1)).toMatchObject({ sequence: 2, explainMarkerOrdinal: 1 });

    await runtime.reset();
    worker.send(hold);
    worker.send({ kind: 'studio-explain-marker', pause: true });
    const before = runtime.getState().live!;
    expect(before).toMatchObject({ status: 'paused', tick: 0, inputs: [{ sequence: 1 }] });

    let completed = false;
    const waiting = Promise.resolve(enterStep(continuation, signal, 'next')).then(
      () => {
        completed = true;
      },
      (issue: unknown) => issue,
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(sendExplainMarker).toHaveBeenCalledExactlyOnceWith(
      rush.id,
      true,
      expect.any(AbortSignal),
    );
    publish({ kind: 'studio-state', resetRevision: 0, state: previousRevision });
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.getState().live).toBe(before);
    expect(completed).toBe(false);

    const jump = { kind: 'goto', markerId: rush.id } as const;
    const ordinary = { tick: 1, sequence: 2, intent: jump };
    const explain = { tick: 4, sequence: 3, intent: jump, explainMarkerOrdinal: 1 };
    const publishInputs = async (
      inputs: typeof before.inputs,
      tick: number,
      status: 'paused' | 'running',
    ) => {
      publish({
        kind: 'studio-state',
        resetRevision: 1,
        state: { ...before, inputs, tick, status },
      });
      await vi.advanceTimersByTimeAsync(0);
    };
    await publishInputs([{ ...explain, sequence: 1 }], 4, 'paused');
    expect(completed).toBe(false);
    await publishInputs([...before.inputs, ordinary], 1, 'paused');
    expect(completed).toBe(false);
    const applied = [...before.inputs, ordinary, explain];
    await publishInputs(applied, 4, 'running');
    expect(completed).toBe(false);
    await publishInputs(applied, 4, 'paused');
    expect(await waiting).toBeUndefined();
    expect(completed).toBe(true);
    expect(open).toHaveBeenCalledOnce();
  } finally {
    runtime.clear();
    vi.useRealTimers();
  }
});

it('preserves a paused Behavior fault instead of entering the Explain experiment until Reset', async () => {
  const graph = (JSON.parse(queueFile) as StudioEnvelope).graph;
  const project = getStudioProject(graph)!;
  const [normal] = project.markers!;
  const [span] = project.spans;
  const definition = {
    id: crypto.randomUUID(),
    name: 'Overflow on entrance',
    version: 4,
    source:
      'parameter amount as number\non spriteEntered\n  set opacity of sprite to amount + 1\nend',
  };
  const binding = {
    id: crypto.randomUUID(),
    spriteId: span.spriteId,
    spanId: span.id,
    definitionId: definition.id,
    enabled: true,
    parameters: { amount: 100 },
  };
  const step: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Inspect the opening frame',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: normal.id, mode: 'reset' },
    pauseForExperiment: true,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  const { content } = projectStudioPlayer(
    withStudioProject(graph, { ...project, behaviorInstances: [binding], explainSteps: [step] }),
    { sceneIds: [], explainStepIds: [step.id], controlIds: [] },
    { seed: 1, durationSeconds: 8 },
  );
  const { open, commands, dispose } = workers();
  const runtime: StudioPlayerRuntime = new StudioPlayerRuntime(content, (capture, update) => {
    const client = open(capture, update);
    return {
      ...client,
      send(command) {
        if (command.kind === 'studio-reset') {
          // A pending update can echo the latched fault before Reset confirms a fresh state.
          const state = structuredClone(runtime.getState().live!);
          update({ kind: 'studio-state', state, resetRevision: 0 });
          queueMicrotask(() => client.send(command));
        } else client.send(command);
      },
    };
  });
  runtime.approve(definition.id, definition.version, definition.source);
  const signal = new AbortController().signal;
  const message = 'Sprite opacity percent must be an integer from 0 through 100.';
  await expect(runtime.explainHost.enterStep(step, signal, 'initial')).rejects.toThrow(message);
  const paused = runtime.getState().live;
  expect(paused).toMatchObject({
    status: 'paused',
    score: { started: true, position: { frame: normal.frame } },
    behaviorFault: {
      instanceId: binding.id,
      definitionId: definition.id,
      name: definition.name,
      line: 3,
      event: { kind: 'spriteEntered', spanId: span.id },
    },
  });

  await expect(runtime.play()).rejects.toThrow(message);
  await expect(runtime.explainHost.enterStep(step, signal, 'restart')).rejects.toThrow(message);
  expect(runtime.getState().live).toBe(paused);
  expect(open).toHaveBeenCalledOnce();
  expect(commands).toHaveBeenCalledExactlyOnceWith({ kind: 'studio-explain-marker', pause: true });

  await runtime.reset();
  expect(runtime.getState().live).toMatchObject({ status: 'paused', score: { started: false } });
  expect(runtime.getState().live?.behaviorFault).toBeUndefined();
  expect(runtime.getState().live?.behaviors?.trace).toEqual([]);
  expect(runtime.getState().approved.has(definition.id)).toBe(true);
  expect(open).toHaveBeenCalledOnce();
  expect(dispose).not.toHaveBeenCalled();
});
