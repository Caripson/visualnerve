import { afterEach, expect, it, vi } from 'vitest';
import { StorageError } from '../src/model/errors';
import { blankGraph, newNode } from '../src/model/types';
import {
  PresentationPlayer,
  type PlayerDependencies,
  type StudioExplainHost,
} from '../src/presentation/runtime';
import { presentationSteps } from '../src/presentation/sequence';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, type StudioExplainStep } from '../src/studio/document';

function explainFixture() {
  const graph = blankGraph('A process walkthrough');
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
  const project = {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Checkout', frameCount: 100 }],
    markers: [{ id: markerId, sceneId, name: 'Queue peak', frame: 35 }],
    explainSteps: steps,
  };
  let current = withStudioProject(graph, project);
  const host = {
    enterStep: vi.fn<StudioExplainHost['enterStep']>(),
    setPaused: vi.fn<NonNullable<StudioExplainHost['setPaused']>>(),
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
    graph: current,
    checkout,
    reorder: () => {
      current = withStudioProject(current, {
        ...project,
        explainSteps: [steps[2], steps[0], steps[1]],
      });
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
