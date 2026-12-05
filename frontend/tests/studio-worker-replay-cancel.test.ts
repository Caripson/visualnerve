// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { createBasicModel } from '../src/simulation/examples';
import type {
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import { createStudioSimulationClient } from '../src/simulation/studio-client';
import { emptyStudioProject } from '../src/studio/document';

async function deliverMessages() {
  await Promise.resolve();
  await Promise.resolve();
}

async function openPausedRun() {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  vi.resetModules();
  const commands: StudioWorkerCommand[] = [];
  const messages: StudioWorkerUpdate[] = [];
  const states: StudioRunState[] = [];
  const port = {
    onmessage: undefined as ((event: { data: StudioWorkerUpdate }) => void) | undefined,
    postMessage(command: StudioWorkerCommand) {
      commands.push(command);
      queueMicrotask(() => scope.onmessage?.({ data: command }));
    },
    terminate: vi.fn(),
  };
  const scope = {
    onmessage: undefined as ((event: { data: StudioWorkerCommand }) => void) | undefined,
    postMessage(update: StudioWorkerUpdate) {
      const data = structuredClone(update);
      messages.push(data);
      queueMicrotask(() => port.onmessage?.({ data }));
    },
  };
  vi.stubGlobal('self', scope);
  const { StudioWorkerRun } = await import('../src/simulation/studio-worker');
  const recreate = vi.spyOn(StudioWorkerRun.prototype, 'recreate');
  const dispose = vi.spyOn(StudioWorkerRun.prototype, 'dispose');
  await import('../src/simulation/worker');
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Replay', frameCount: 121 }];
  const client = createStudioSimulationClient(
    {
      project,
      model: createBasicModel({ particles: 12, processingSeconds: 0.137 }),
      options: { durationSeconds: 4, seed: 42, runId: 'replay-cancel' },
    },
    (update) => {
      if (update.kind === 'error') throw new Error(update.message);
      states.push(update.state);
    },
    () => port as unknown as Worker,
  );
  client.send({ kind: 'studio-play' });
  await vi.advanceTimersByTimeAsync(200);
  client.send({ kind: 'studio-pause' });
  await deliverMessages();
  expect(states.at(-1)).toMatchObject({ status: 'paused', score: { started: true } });
  return { client, commands, messages, states, port, recreate, dispose };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('discards the matching in-progress candidate and ignores delayed cancellation of an older replay', async () => {
  const { client, commands, messages, states, port, recreate, dispose } = await openPausedRun();
  const reason = new DOMException('Cancel replay', 'AbortError');
  const canceled = new AbortController();
  const paused = states.at(-1)!;
  const originalPublications = states.length;
  try {
    const first = client.verifyReplay(canceled.signal);
    const rejection = expect(first).rejects.toBe(reason);
    await deliverMessages();
    expect(commands.at(-1)).toEqual({ kind: 'studio-replay', requestId: '1' });
    await vi.advanceTimersToNextTimerAsync();
    expect(recreate).toHaveBeenCalledOnce();
    const original = recreate.mock.contexts[0];
    const canceledCandidate = recreate.mock.results[0].value;
    expect(states).toHaveLength(originalPublications);
    expect(dispose).not.toHaveBeenCalled();

    canceled.abort(reason);
    await rejection;
    await deliverMessages();
    expect(commands.at(-1)).toEqual({ kind: 'studio-replay-cancel', requestId: '1' });
    expect(messages.at(-1)).toMatchObject({
      kind: 'studio-replay-result',
      requestId: '1',
      error: { status: 409 },
    });
    expect(dispose.mock.contexts).toEqual([canceledCandidate]);
    expect(states).toHaveLength(originalPublications);
    expect(vi.getTimerCount()).toBe(0);
    const abortedCommands = commands.length;
    await expect(client.verifyReplay(canceled.signal)).rejects.toBe(reason);
    expect(commands).toHaveLength(abortedCommands);

    const later = new AbortController();
    const second = client.verifyReplay(later.signal);
    await deliverMessages();
    expect(commands.at(-1)).toEqual({ kind: 'studio-replay', requestId: '2' });
    expect(recreate.mock.contexts).toEqual([original, original]);
    port.postMessage({ kind: 'studio-replay-cancel', requestId: '1' });
    await deliverMessages();
    expect(dispose.mock.contexts).toEqual([canceledCandidate]);
    await vi.runAllTimersAsync();
    await expect(second).resolves.toEqual({
      version: 1,
      tick: paused.tick,
      inputCount: 0,
      commandCount: 2,
    });
    expect(dispose.mock.contexts).toEqual([canceledCandidate, original]);
    expect(states).toHaveLength(originalPublications + 1);
    expect(states.at(-1)).toStrictEqual(paused);
    expect(messages.some(({ kind }) => kind === 'studio-replay-progress')).toBe(false);
    const settledCommands = commands.length;
    later.abort(reason);
    expect(commands).toHaveLength(settledCommands);
    port.postMessage({ kind: 'studio-replay-cancel', requestId: '2' });
    await deliverMessages();
    expect(dispose.mock.contexts).toEqual([canceledCandidate, original]);
    expect(states).toHaveLength(originalPublications + 1);
  } finally {
    client.dispose();
  }
});

it('reports bounded replay progress without settling or publishing the candidate', async () => {
  const { client, commands, messages, states, port } = await openPausedRun();
  for (let index = 0; index < 4; index++) client.send({ kind: 'studio-leave-preview' });
  await deliverMessages();
  const paused = states.at(-1)!;
  const originalPublications = states.length;
  let now = performance.now();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const progress = vi.fn();
  const settled = vi.fn();
  try {
    const verification = client.verifyReplay(undefined, progress);
    void verification.then(settled, settled);
    await deliverMessages();
    expect(commands.at(-1)).toEqual({
      kind: 'studio-replay',
      requestId: '1',
      reportProgress: true,
    });
    await vi.advanceTimersToNextTimerAsync();
    expect(messages.at(-1)).toEqual({ kind: 'studio-replay-progress', requestId: '1' });
    port.onmessage?.({ data: { kind: 'studio-replay-progress', requestId: 'old' } });
    expect(progress).toHaveBeenCalledOnce();
    expect(settled).not.toHaveBeenCalled();

    now += 499;
    await vi.advanceTimersToNextTimerAsync();
    expect(progress).toHaveBeenCalledOnce();
    now += 1;
    await vi.advanceTimersToNextTimerAsync();
    expect(progress).toHaveBeenCalledTimes(2);
    expect(settled).not.toHaveBeenCalled();
    expect(states).toHaveLength(originalPublications);

    await vi.runAllTimersAsync();
    await expect(verification).resolves.toMatchObject({ tick: paused.tick, commandCount: 6 });
    expect(states.at(-1)).toStrictEqual(paused);
    port.onmessage?.({ data: { kind: 'studio-replay-progress', requestId: '1' } });
    expect(progress).toHaveBeenCalledTimes(2);
  } finally {
    client.dispose();
  }
});
