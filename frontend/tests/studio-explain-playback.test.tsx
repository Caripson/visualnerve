import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { waitForStudioExplainHost } from '../src/presentation/service';
import { createBasicModel } from '../src/simulation/examples';
import {
  simulationService,
  StudioControlReset,
  type StudioSimulationView,
} from '../src/simulation/service';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { useEditor } from '../src/state/editor';
import { workspace } from '../src/storage/workspace';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, type StudioExplainStep } from '../src/studio/document';
import { StudioPhysicsRuntime } from '../src/studio/physics-runtime';
import { captureStudioStageChart } from '../src/studio/stage-projection';
import { useStudioExplainPlayback } from '../src/studio/useStudioExplainPlayback';

const preferredId = '68b5ad08-69ec-49b3-850b-0fa905cde0b0';
const alternateId = '54764753-2458-4a2d-9a9a-7ac202a8aec6';

async function setup() {
  const graph = blankGraph('Explain physics');
  const model = createBasicModel();
  model.scenarios = [{ id: 'rush', name: 'Rush hour', overrides: {} }];
  graph.simulation = model;
  const sceneId = crypto.randomUUID();
  const markerId = crypto.randomUUID();
  const project = {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Scene', frameCount: 6 }],
    markers: [{ id: markerId, sceneId, frame: 2, name: 'Observe' }],
    physics: { id: crypto.randomUUID(), pixelsPerMetre: 100, gravityMps2: 9.81 },
    bodies: [],
    physicsScenarios: [
      { id: preferredId, name: 'Playback selection', initialBodyIds: [] },
      { id: alternateId, name: 'Step selection', initialBodyIds: [] },
    ],
  };
  const saved = withStudioProject(graph, project);
  useEditor.setState({ graph: saved });
  vi.spyOn(workspace, 'settled').mockResolvedValue();
  const queue = { current: Promise.resolve() };
  const startOptions = () => ({ physicsScenarioId: preferredId, useModelBehaviors: true });
  const signal = new AbortController().signal;
  const diagramId = graph.diagram.id;
  renderHook(() => useStudioExplainPlayback(diagramId, queue, startOptions, async () => {}));
  const host = await waitForStudioExplainHost(diagramId, signal);
  const step: StudioExplainStep = {
    id: crypto.randomUUID(),
    title: 'Observe',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    pauseForExperiment: true,
    score: { markerId, mode: 'reset', scenarioId: 'rush' },
  };
  function existingRun() {
    const id = 'active-explain-run';
    return {
      id,
      diagramId,
      diagramVersion: saved.diagram.version,
      snapshotId: 1,
      resetRevision: 0,
      project,
      stageChart: captureStudioStageChart(saved, project),
      model,
      options: { runId: id, seed: 1, durationSeconds: 30 },
      physicsScenarioId: alternateId,
      opening: { useModelBehaviors: true },
    };
  }
  return { host, signal, saved, step, existingRun };
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  useEditor.setState({ graph: null });
  vi.restoreAllMocks();
});

it.each(['continue', 'reset', 'timeout'] as const)(
  'waits for the admitted Explain marker across a debugger pause and handles %s',
  async (action) => {
    const { host, signal, step, existingRun } = await setup();
    const markerId = step.score!.markerId;
    step.score = { mode: 'continue', markerId };
    const existing = existingRun();
    const worker = new StudioWorkerRun(existing, StudioPhysicsRuntime);
    const state = worker.state();
    worker.dispose();
    let live: StudioSimulationView = { ...existing, state };
    vi.spyOn(simulationService, 'studioView').mockImplementation(() => live);
    vi.spyOn(simulationService, 'controlStudio').mockResolvedValue({
      tick: 0,
      explainMarkerOrdinal: 1,
    });
    let publish = () => {};
    const unsubscribe = vi.fn();
    vi.spyOn(simulationService, 'subscribe').mockImplementation((inspect) => {
      publish = inspect;
      return unsubscribe;
    });
    vi.useFakeTimers();
    const result = Promise.resolve(host.enterStep(step, signal, 'next')).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(0);
    live = {
      ...live,
      snapshotId: 2,
      debugPause: {
        pauseId: 1,
        reason: 'breakpoint',
        definitionId: 'movie',
        instanceId: 'binding',
        event: 'frameEntered',
        tick: 0,
        frame: 2,
        eventFields: [],
        frames: [],
      },
    };
    publish();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(unsubscribe).not.toHaveBeenCalled();
    live = {
      ...live,
      debugPause: undefined,
      snapshotId: 3,
      resetRevision: action === 'reset' ? 1 : 0,
    };
    publish();
    if (action === 'reset') expect(await result).toBeInstanceOf(StudioControlReset);
    else if (action === 'timeout') {
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await result).toMatchObject({
        status: 409,
        message: 'Score did not confirm the Explain step.',
      });
    } else {
      expect(unsubscribe).not.toHaveBeenCalled();
      live = {
        ...live,
        snapshotId: 4,
        state: {
          ...state,
          inputs: [
            { tick: 0, sequence: 1, explainMarkerOrdinal: 1, intent: { kind: 'goto', markerId } },
          ],
        },
      };
      publish();
      expect(await result).toBeUndefined();
    }
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it.each([
  { reason: 'initial', chosen: alternateId, expected: alternateId },
  { reason: 'jump', chosen: null, expected: undefined },
  { reason: 'restart', chosen: undefined, expected: preferredId },
  { reason: 'back', chosen: alternateId, expected: alternateId },
  { reason: 'next', chosen: undefined, expected: preferredId },
] as const)('uses the reset physics choice on $reason', async ({ reason, chosen, expected }) => {
  const { host, signal, saved, step, existingRun } = await setup();
  const starts = new Error('Inspect the fresh run options');
  const start = vi.spyOn(simulationService, 'startStudioForExplain').mockRejectedValue(starts);
  const existing = existingRun();
  vi.spyOn(simulationService, 'studioView').mockReturnValue(existing);
  const stop = vi.spyOn(simulationService, 'stopStudio').mockImplementation(() => {});
  if (chosen !== undefined) step.score!.physicsScenarioId = chosen;

  await expect(host.enterStep(step, signal, reason)).rejects.toBe(starts);
  expect(stop).not.toHaveBeenCalled();
  expect(start).toHaveBeenCalledExactlyOnceWith(
    saved,
    {
      ...(expected === undefined ? {} : { physicsScenarioId: expected }),
      useModelBehaviors: true,
      scenarioId: 'rush',
      start: { markerId: step.score!.markerId },
    },
    { runId: existing.id, signal: expect.any(AbortSignal), pauseAtStart: true },
  );
});

it('keeps the existing run when navigating to a step whose saved physics choice was removed', async () => {
  const { host, signal, step, existingRun } = await setup();
  vi.spyOn(simulationService, 'studioView').mockReturnValue(existingRun());
  const stop = vi.spyOn(simulationService, 'stopStudio');
  const start = vi.spyOn(simulationService, 'startStudioForExplain');
  step.score!.physicsScenarioId = crypto.randomUUID();

  await expect(host.enterStep(step, signal, 'next')).rejects.toMatchObject({
    status: 409,
    message: 'The saved physics scenario is missing.',
  });
  expect(stop).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
});

it('continues the existing run regardless of the current physics playback selection', async () => {
  const { host, signal, step, existingRun } = await setup();
  const existing = existingRun();
  vi.spyOn(simulationService, 'studioView').mockReturnValue(existing);
  const controlError = new Error('Inspect the continued run command');
  const control = vi.spyOn(simulationService, 'controlStudio').mockRejectedValue(controlError);
  const stop = vi.spyOn(simulationService, 'stopStudio');
  const start = vi.spyOn(simulationService, 'startStudioForExplain');
  const markerId = step.score!.markerId;
  step.score = { mode: 'continue', markerId };

  await expect(host.enterStep(step, signal, 'back')).rejects.toBe(controlError);
  expect(control).toHaveBeenCalledExactlyOnceWith(
    existing.diagramId,
    existing.id,
    { kind: 'studio-explain-marker', markerId, pause: true },
    undefined,
    expect.any(AbortSignal),
  );
  expect(stop).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
});

it('waits for the Worker to confirm a markerless Explain restart at the initial boundary', async () => {
  const { host, signal, step, existingRun } = await setup();
  const existing = { ...existingRun(), physicsScenarioId: preferredId };
  const state = new StudioWorkerRun(existing, StudioPhysicsRuntime).state();
  let live = { ...existing, state };
  vi.spyOn(simulationService, 'studioView').mockImplementation(() => live);
  vi.spyOn(simulationService, 'controlStudio').mockResolvedValue(undefined);
  let publish = () => {};
  const subscription = vi.spyOn(simulationService, 'subscribe').mockImplementation((inspect) => {
    publish = inspect;
    return () => {};
  });
  const confirmed = vi.fn();
  const restart = Promise.resolve(
    host.enterStep(
      { ...step, score: undefined, exploreControlIds: [crypto.randomUUID()] },
      signal,
      'restart',
    ),
  ).then(confirmed);
  await vi.waitFor(() => expect(subscription).toHaveBeenCalled());

  live = { ...live, snapshotId: 2 };
  publish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(confirmed).not.toHaveBeenCalled();

  live = { ...live, snapshotId: 3, resetRevision: 1 };
  publish();
  await restart;
  expect(confirmed).toHaveBeenCalledOnce();
});

it('replaces a marker-started run on restart even when its scenario matches the opening', async () => {
  const { host, signal, saved, step, existingRun } = await setup();
  const existing = {
    ...existingRun(),
    physicsScenarioId: preferredId,
    opening: { useModelBehaviors: true, start: { markerId: step.score!.markerId } },
  };
  vi.spyOn(simulationService, 'studioView').mockReturnValue(existing);
  const candidateFailure = new Error('The opening worker did not start');
  const start = vi
    .spyOn(simulationService, 'startStudioForExplain')
    .mockRejectedValue(candidateFailure);
  const control = vi.spyOn(simulationService, 'controlStudio');
  const stop = vi.spyOn(simulationService, 'stopStudio');

  await expect(
    host.enterStep(
      { ...step, score: undefined, exploreControlIds: [crypto.randomUUID()] },
      signal,
      'restart',
    ),
  ).rejects.toBe(candidateFailure);
  expect(start).toHaveBeenCalledExactlyOnceWith(
    saved,
    { physicsScenarioId: preferredId, useModelBehaviors: true },
    { runId: existing.id, signal: expect.any(AbortSignal), pauseAtStart: undefined },
  );
  expect(control).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
});

it('stops the later run under the Explain grant when restarting at a static opening', async () => {
  const { host, signal, step, existingRun } = await setup();
  const existing = existingRun();
  vi.spyOn(simulationService, 'studioView').mockReturnValue(existing);
  const start = vi.spyOn(simulationService, 'startStudioForExplain');
  const control = vi.spyOn(simulationService, 'controlStudio').mockResolvedValue(undefined);
  const check = vi.fn().mockResolvedValue(undefined);
  const beforeWrite = vi.fn().mockResolvedValue(undefined);

  await host.enterStep({ ...step, score: undefined }, signal, 'restart', {
    signal,
    check,
    beforeWrite,
  });
  expect(control).toHaveBeenCalledExactlyOnceWith(
    existing.diagramId,
    existing.id,
    { kind: 'studio-stop', reason: 'explain-restart' },
    expect.any(Function),
    expect.any(AbortSignal),
  );
  expect(check).toHaveBeenCalledTimes(2);
  expect(start).not.toHaveBeenCalled();
});
