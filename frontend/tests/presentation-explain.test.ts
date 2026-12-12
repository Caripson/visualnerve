import { afterEach, expect, it, vi } from 'vitest';
import { StorageError } from '../src/model/errors';
import { blankGraph, newNode } from '../src/model/types';
import {
  PresentationPlayer,
  type PlayerDependencies,
  type StudioExplainHost,
} from '../src/presentation/runtime';
import { presentationSteps } from '../src/presentation/sequence';
import { createSimulationGraph } from '../src/simulation/document';
import { createBasicModel } from '../src/simulation/examples';
import { withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  type StudioExplainStep,
  type StudioExploreControl,
} from '../src/studio/document';

function explainFixture(withControls = false) {
  const title = 'A process walkthrough';
  const graph = withControls ? createSimulationGraph(title, createBasicModel()) : blankGraph(title);
  const checkout = newNode(graph.diagram.id, { title: 'Checkout' });
  graph.nodes.push(checkout);
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  const missing = crypto.randomUUID();
  const steps: StudioExplainStep[] = [
    {
      id: crypto.randomUUID(),
      title: 'Take a look',
      instruction: 'Find the open checkout.',
      nodeIds: [checkout.id],
      edgeIds: [],
      view: { mode: '2d', viewport: { x: 10, y: 12, zoom: 1.2 } },
      pauseForExperiment: false,
    },
    {
      id: crypto.randomUUID(),
      title: 'Try a change',
      instruction: 'Change the number of staff.',
      nodeIds: [checkout.id, missing],
      edgeIds: [crypto.randomUUID()],
      score: { markerId, mode: 'reset' },
      pauseForExperiment: true,
    },
    {
      id: crypto.randomUUID(),
      title: 'Review',
      instruction: 'Compare the queue length.',
      nodeIds: [],
      edgeIds: [],
      pauseForExperiment: false,
    },
  ];
  const controls = (graph.simulation?.edges ?? [])
    .slice(0, 2)
    .map<StudioExploreControl>((edge, index) => ({
      id: crypto.randomUUID(),
      label: `Route ${index + 1}`,
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: edge.id },
      input: { kind: 'boolean', initial: true },
    }));
  for (const [index, control] of controls.entries())
    steps[index + 1].exploreControlIds = [control.id];
  const project = {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Checkout', frameCount: 100 }],
    markers: [{ id: markerId, sceneId, name: 'Queue peak', frame: 35 }],
    explainSteps: steps,
    ...(controls.length ? { exploreControls: controls } : {}),
  };
  let current = withStudioProject(graph, project);
  const physics = { id: crypto.randomUUID(), pixelsPerMetre: 100, gravityMps2: 9.81 };
  const host = {
    prepareStep: vi.fn<NonNullable<StudioExplainHost['prepareStep']>>(),
    enterStep: vi.fn<StudioExplainHost['enterStep']>(),
    setPaused: vi.fn<NonNullable<StudioExplainHost['setPaused']>>(),
    setControl: vi.fn<NonNullable<StudioExplainHost['setControl']>>(),
  };
  const deps: PlayerDependencies = {
    graph: () => current,
    explainHost: () => host,
    voice: vi.fn(async () => 'voice'),
    prepare: vi.fn(async () => new Blob()),
    preloadVoice: vi.fn(async () => undefined),
    focus: vi.fn(async () => undefined),
    focusStep: vi.fn(async () => undefined),
    cancelCamera: vi.fn(),
    narration: {
      unlock: vi.fn(async () => undefined),
      play: vi.fn(async () => 1),
      pause: vi.fn(),
      resume: vi.fn(),
      stop: vi.fn(),
      dispose: vi.fn(),
    },
  };
  return {
    player: new PresentationPlayer(deps),
    deps,
    host,
    steps,
    controls,
    graph: current,
    checkout,
    reorder: () => {
      current = withStudioProject(current, {
        ...project,
        explainSteps: [steps[2], steps[0], steps[1]],
      });
    },
    setPhysicsScenario: (physicsScenarioId: null | undefined) => {
      const step = {
        ...steps[1],
        score: {
          ...steps[1].score!,
          ...(physicsScenarioId !== undefined ? { physicsScenarioId } : {}),
        },
      };
      current = withStudioProject(current, {
        ...project,
        physics,
        explainSteps: [steps[0], step, steps[2]],
      });
      return step;
    },
  };
}

async function settle() {
  for (let index = 0; index < 12; index++) await Promise.resolve();
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

afterEach(() => vi.useRealTimers());

it('cancels a pending Explain step on Stop and re-enters it only on a fresh Play', async () => {
  const { player, host, graph, steps } = explainFixture();
  player.open('explain');
  await settle();
  player.explainRunStopped(graph.diagram.id);
  expect(player.getState()).toMatchObject({ explainStepId: steps[0].id, status: 'playing' });

  const preparation = deferred();
  host.prepareStep.mockReturnValueOnce(preparation.promise);
  player.skip(1);
  await settle();
  const [, pendingSignal] = host.prepareStep.mock.lastCall!;
  expect(player.getState()).toMatchObject({ explainStepId: steps[1].id, status: 'moving' });

  player.explainRunStopped(graph.diagram.id);
  expect(pendingSignal.aborted).toBe(true);
  preparation.resolve();
  await settle();
  expect(host.enterStep).toHaveBeenCalledOnce();
  expect(player.getState()).toMatchObject({ explainStepId: steps[1].id, status: 'paused' });

  await player.play();
  expect(host.enterStep).toHaveBeenCalledTimes(2);
  expect(host.enterStep).toHaveBeenLastCalledWith(steps[1], expect.any(AbortSignal), 'initial');
  expect(host.setPaused).toHaveBeenCalledExactlyOnceWith(steps[1], false, expect.any(AbortSignal));
  expect(player.getState()).toMatchObject({ explainStepId: steps[1].id, status: 'playing' });
  player.close();
});

it('enters a selected step once and uses manual navigation and explicit restart', async () => {
  vi.useFakeTimers();
  const { player, host, deps, steps } = explainFixture();
  player.options({ audio: true, preload: true });
  expect(() => player.open('explain', 'unknown')).toThrow(/existing Explain step/);
  player.open('explain', steps[1].id);
  await settle();
  expect(player.getState()).toMatchObject({
    source: 'explain',
    index: 1,
    title: steps[1].title,
    status: 'paused',
    explainStepId: steps[1].id,
  });
  expect(host.enterStep).toHaveBeenCalledExactlyOnceWith(
    steps[1],
    expect.any(AbortSignal),
    'initial',
  );

  await player.play();
  player.pause();
  player.pause();
  await player.play();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(player.getState()).toMatchObject({ index: 1, status: 'playing' });
  expect(host.setPaused.mock.calls.map(([, paused]) => paused)).toEqual([false, true, false]);
  expect(host.enterStep).toHaveBeenCalledOnce();
  expect(deps.narration.play).not.toHaveBeenCalled();
  expect(deps.prepare).not.toHaveBeenCalled();

  player.skip(1);
  await settle();
  player.skip(1);
  player.skip(-1);
  await settle();
  player.seekStep(steps[0].id);
  await settle();
  player.seekStep(steps[0].id);
  player.restart();
  await settle();
  expect(host.enterStep.mock.calls.map(([step, , reason]) => [step.id, reason])).toEqual([
    [steps[1].id, 'initial'],
    [steps[2].id, 'next'],
    [steps[1].id, 'back'],
    [steps[0].id, 'jump'],
    [steps[0].id, 'restart'],
  ]);
  expect(host.prepareStep.mock.calls.map(([step]) => step.id)).toEqual([
    steps[1].id,
    steps[2].id,
    steps[1].id,
    steps[0].id,
    steps[0].id,
  ]);
  expect(player.getState().explainStepId).toBe(steps[0].id);
  player.close();
});

it('aborts stale host work on rapid entry changes and on close', async () => {
  const { player, host, steps } = explainFixture();
  let rejectOld: (error: Error) => void = () => undefined;
  host.enterStep.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectOld = reject;
      }),
  );
  player.open('explain');
  await settle();
  const first = host.enterStep.mock.calls[0][1];
  player.seekStep(steps[2].id);
  await settle();
  expect(first.aborted).toBe(true);
  rejectOld(new Error('Outdated run'));
  await settle();
  expect(player.getState()).toMatchObject({
    status: 'playing',
    explainStepId: steps[2].id,
    message: '',
  });
  player.close();
  expect(host.enterStep.mock.calls[1][1].aborted).toBe(true);
  expect(player.getState().explainStepId).toBeNull();
});

it('resumes playback on the first Play after an experiment entry is interrupted', async () => {
  const { player, host, steps } = explainFixture();
  const experiment = steps[1];
  const pending = deferred();
  host.enterStep.mockReturnValueOnce(pending.promise);
  player.open('explain', experiment.id);
  await settle();
  expect(player.getState().status).toBe('moving');
  const interrupted = host.enterStep.mock.calls[0][1];
  player.pause('Camera taken over. Press Play to continue.', true);
  expect(interrupted.aborted).toBe(true);
  expect(player.getState().status).toBe('paused');
  pending.resolve();

  await player.play();
  expect(host.enterStep).toHaveBeenCalledTimes(2);
  expect(host.setPaused).toHaveBeenCalledExactlyOnceWith(
    experiment,
    false,
    expect.any(AbortSignal),
  );
  expect(player.getState()).toMatchObject({
    explainStepId: experiment.id,
    status: 'playing',
    message: '',
  });
  player.close();
});

it('allows selected controls from the active Explain entry and cancels work across re-entry', async () => {
  const { player, host, steps, controls } = explainFixture(true);
  const [, experiment, review] = steps;
  const [route, otherRoute] = controls;
  const runId = crypto.randomUUID();
  const nextRunId = crypto.randomUUID();
  const selected = { kind: 'explore-set', controlId: route.id, value: false } as const;
  const unselected = { ...selected, controlId: otherRoute.id };

  player.open('explain', experiment.id);
  await settle();
  await expect(player.setExplainControl(experiment.id, runId, unselected)).rejects.toMatchObject({
    status: 422,
  });
  expect(host.setControl).not.toHaveBeenCalled();

  const queued = deferred();
  const dispatch = vi.fn();
  host.setControl
    .mockImplementationOnce(async (activeRunId, intent, signal) => {
      await queued.promise;
      signal.throwIfAborted();
      dispatch(activeRunId, intent);
    })
    .mockImplementation((activeRunId, intent, signal) => {
      signal.throwIfAborted();
      dispatch(activeRunId, intent);
    });

  const pending = player.setExplainControl(experiment.id, runId, selected);
  const cancelled = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const signal = host.setControl.mock.calls[0][2];
  expect(signal.aborted).toBe(false);
  expect(dispatch).not.toHaveBeenCalled();

  player.skip(1);
  await settle();
  expect(signal.aborted).toBe(true);
  expect(player.getState()).toMatchObject({ explainStepId: review.id, status: 'playing' });
  await expect(player.setExplainControl(experiment.id, runId, selected)).rejects.toMatchObject({
    status: 409,
  });
  player.skip(-1);
  await settle();
  expect(host.enterStep.mock.calls.map(([step, , reason]) => [step.id, reason])).toEqual([
    [experiment.id, 'initial'],
    [review.id, 'next'],
    [experiment.id, 'back'],
  ]);

  queued.resolve();
  await cancelled;
  expect(host.setControl).toHaveBeenCalledOnce();
  expect(dispatch).not.toHaveBeenCalled();
  expect(player.getState()).toMatchObject({ explainStepId: experiment.id, status: 'paused' });
  await player.setExplainControl(experiment.id, nextRunId, selected);
  expect(dispatch).toHaveBeenCalledExactlyOnceWith(nextRunId, selected);
  player.close();
});

it('waits for the authorized host step before returning an Explain command', async () => {
  const { player, host, steps } = explainFixture();
  const complete = deferred();
  host.enterStep.mockReturnValueOnce(complete.promise);
  const grant = new AbortController();
  const authority = {
    signal: grant.signal,
    check: vi.fn(async () => grant.signal.throwIfAborted()),
    beforeWrite: vi.fn(async () => undefined),
  };
  const committed = vi.fn();
  const pending = player
    .explainCommand(authority, (command) => player.open('explain', steps[1].id, command))
    .then(committed);
  await settle();
  expect(host.enterStep).toHaveBeenCalledWith(
    steps[1],
    expect.any(AbortSignal),
    'initial',
    expect.objectContaining(authority),
  );
  expect(committed).not.toHaveBeenCalled();
  complete.resolve();
  await pending;
  expect(committed).toHaveBeenCalledWith(
    expect.objectContaining({ status: 'paused', explainStepId: steps[1].id }),
  );
  player.close();
});

it('cancels the originating Explain command when its grant expires during camera focus', async () => {
  const { player, host, deps, steps } = explainFixture();
  const grant = new AbortController();
  const focus = deferred();
  vi.mocked(deps.focusStep!).mockReturnValueOnce(focus.promise);
  const pending = player.explainCommand(
    {
      signal: grant.signal,
      check: async () => grant.signal.throwIfAborted(),
      beforeWrite: async () => undefined,
    },
    (command) => player.open('explain', steps[1].id, command),
  );
  const rejected = expect(pending).rejects.toMatchObject({ status: 403 });
  await settle();
  expect(player.getState().status).toBe('moving');
  grant.abort(new StorageError(403, 'The originating Studio MCP grant was revoked.'));
  focus.resolve();
  await rejected;
  expect(host.enterStep).not.toHaveBeenCalled();
  expect(player.getState().status).toBe('paused');
  player.close();
});

it('waits for the requested Explain surface before focusing or admitting Score work', async () => {
  const { player, host, deps, steps } = explainFixture();
  const firstView = deferred();
  host.prepareStep.mockReturnValueOnce(firstView.promise);
  player.open('explain', steps[1].id);
  await settle();
  expect(host.prepareStep.mock.calls[0][0]).toMatchObject({
    id: steps[1].id,
    nodeIds: [steps[1].nodeIds[0]],
    edgeIds: [],
  });
  expect(deps.focusStep).not.toHaveBeenCalled();
  expect(host.enterStep).not.toHaveBeenCalled();

  const grant = new AbortController();
  const nextView = deferred();
  host.prepareStep.mockReturnValueOnce(nextView.promise);
  const next = player.explainCommand(
    {
      signal: grant.signal,
      check: async () => grant.signal.throwIfAborted(),
      beforeWrite: async () => undefined,
    },
    (command) => player.skip(1, command),
  );
  const rejected = expect(next).rejects.toMatchObject({ status: 403 });
  await settle();
  expect(host.prepareStep.mock.calls[0][1].aborted).toBe(true);
  expect(host.prepareStep.mock.calls[1][0].id).toBe(steps[2].id);
  firstView.resolve();
  await settle();
  expect(deps.focusStep).not.toHaveBeenCalled();
  grant.abort(new StorageError(403, 'The originating Studio MCP grant was revoked.'));
  nextView.resolve();
  await rejected;
  expect(deps.focusStep).not.toHaveBeenCalled();
  expect(host.enterStep).not.toHaveBeenCalled();
  expect(player.getState()).toMatchObject({ status: 'paused', explainStepId: steps[2].id });
  player.close();
});

it('returns a conflict when local navigation supersedes a pending Explain command', async () => {
  const { player, host, deps, steps } = explainFixture();
  const focus = deferred();
  vi.mocked(deps.focusStep!).mockReturnValueOnce(focus.promise);
  const pending = player.explainCommand(
    {
      signal: new AbortController().signal,
      check: async () => undefined,
      beforeWrite: async () => undefined,
    },
    (command) => player.open('explain', steps[1].id, command),
  );
  const interrupted = expect(pending).rejects.toMatchObject({ status: 409 });
  await settle();
  player.seekStep(steps[2].id);
  await settle();
  focus.resolve();
  await interrupted;
  expect(host.enterStep).toHaveBeenCalledExactlyOnceWith(steps[2], expect.any(AbortSignal), 'jump');
  expect(player.getState()).toMatchObject({ status: 'playing', explainStepId: steps[2].id });
  player.close();
});

it('filters missing diagram targets, keeps the selected identity when reordered and cancels stale camera work', async () => {
  const { player, host, deps, steps, graph, checkout, reorder } = explainFixture();
  const projected = presentationSteps(graph, 'explain');
  expect(projected[1]).toMatchObject({
    nodeIds: [checkout.id],
    edgeIds: [],
    missingObjectCount: 2,
  });
  expect(projected[0].view).toEqual(steps[0].view);
  player.open('explain', steps[1].id);
  await settle();
  reorder();
  player.changed();
  expect(player.getState()).toMatchObject({
    index: 2,
    explainStepId: steps[1].id,
    status: 'paused',
  });
  await player.play();
  expect(host.enterStep).toHaveBeenCalledOnce();
  expect(deps.focusStep).toHaveBeenCalledTimes(2);
  expect(host.setPaused).toHaveBeenCalledExactlyOnceWith(steps[1], false, expect.any(AbortSignal));
  player.close();
});

it('re-enters a paused reset step when its saved physics starting set changes', async () => {
  const { player, host, setPhysicsScenario } = explainFixture();
  const allBodies = setPhysicsScenario(null);
  player.open('explain', allBodies.id);
  await settle();
  expect(host.enterStep).toHaveBeenCalledExactlyOnceWith(
    allBodies,
    expect.any(AbortSignal),
    'initial',
  );

  const inherited = setPhysicsScenario(undefined);
  player.changed();
  expect(player.getState()).toMatchObject({ explainStepId: inherited.id, status: 'paused' });
  expect(host.enterStep).toHaveBeenCalledOnce();

  await player.play();
  expect(host.enterStep).toHaveBeenCalledTimes(2);
  expect(host.enterStep).toHaveBeenLastCalledWith(inherited, expect.any(AbortSignal), 'initial');
  expect(host.setPaused).toHaveBeenCalledExactlyOnceWith(inherited, false, expect.any(AbortSignal));
  expect(player.getState().status).toBe('playing');
  player.close();
});
