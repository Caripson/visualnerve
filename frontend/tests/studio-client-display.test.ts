import { afterEach, expect, it, vi } from 'vitest';
import { createBasicModel } from '../src/simulation/examples';
import type {
  StudioRunCapture,
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
  StudioWorkerViewUpdate,
} from '../src/simulation/protocol';
import {
  awaitStudioInputConfirmation,
  createStudioSimulationClient,
} from '../src/simulation/studio-client';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import { emptyStudioProject } from '../src/studio/document';

function displayTransport() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++nextFrame;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));

  const capture: StudioRunCapture = {
    project: {
      ...emptyStudioProject(),
      scenes: [{ id: 'preview', name: 'Preview', frameCount: 60 }],
    },
    model: createBasicModel(),
    options: { durationSeconds: 2, seed: 1, runId: 'display' },
  };
  const run = new StudioWorkerRun(capture);
  const initial = run.state();
  run.dispose();
  const worker = {
    onmessage: undefined as ((event: MessageEvent<StudioWorkerUpdate>) => void) | undefined,
    postMessage: vi.fn<(command: StudioWorkerCommand) => void>(),
    terminate: vi.fn(),
  };
  const update = vi.fn<(event: StudioWorkerViewUpdate) => void>();
  const client = createStudioSimulationClient(
    capture,
    update,
    () => worker as unknown as Worker,
    true,
  );

  return {
    client,
    worker,
    update,
    frames,
    paint(timestamp = performance.now()) {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(timestamp);
    },
    publish(
      tick: number,
      {
        status = 'running',
        periodic = true,
        resetRevision = 0,
      }: { status?: StudioRunState['status']; periodic?: boolean; resetRevision?: number } = {},
    ) {
      const snapshot: StudioWorkerViewUpdate = {
        kind: 'studio-state',
        state: { ...initial, status, tick },
        resetRevision,
        ...(periodic ? { periodic: true } : {}),
      };
      worker.onmessage?.(new MessageEvent('message', { data: snapshot }));
      return snapshot;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('delivers the newest periodic snapshot once per display frame', () => {
  const display = displayTransport();
  display.publish(100);
  const firstPaint = display.publish(200);
  expect(display.update).not.toHaveBeenCalled();
  expect(display.frames.size).toBe(1);
  display.paint();
  expect(display.update).toHaveBeenCalledExactlyOnceWith(firstPaint);
  expect(vi.getTimerCount()).toBe(0);

  display.publish(300);
  const secondPaint = display.publish(400);
  expect(display.update).toHaveBeenCalledTimes(1);
  display.paint();
  expect(display.update.mock.calls).toEqual([[firstPaint], [secondPaint]]);
});

it('makes room for paint when updates back up and retries the normal frame cadence', () => {
  const display = displayTransport();
  const firstPaint = display.publish(100);
  display.paint(10);
  display.publish(200);
  const delayedPaint = display.publish(300);
  display.paint(60);

  display.publish(400);
  display.paint(95);
  expect(display.update.mock.calls).toEqual([[firstPaint], [delayedPaint]]);
  const nextPaint = display.publish(500);
  display.paint(126);
  expect(display.update).toHaveBeenLastCalledWith(nextPaint);

  const recovery = display.publish(4000);
  display.paint(1265);
  expect(display.update).toHaveBeenLastCalledWith(recovery);
  const following = display.publish(4100);
  display.paint(1298);
  expect(display.update).toHaveBeenLastCalledWith(following);
});

it.each(['studio-pause', 'studio-play'] as const)(
  'delivers the %s snapshot immediately and discards queued periodic state',
  (kind) => {
    const display = displayTransport();
    display.publish(100);
    display.client.send({ kind });
    expect(display.worker.postMessage).toHaveBeenLastCalledWith({ kind });

    const authoritative = display.publish(100, {
      status: kind === 'studio-pause' ? 'paused' : 'running',
      periodic: false,
    });
    expect(display.update).toHaveBeenCalledExactlyOnceWith(authoritative);
    expect(display.frames.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    display.paint();
    vi.runOnlyPendingTimers();
    expect(display.update).toHaveBeenCalledTimes(1);
  },
);

it('delivers the newest snapshot by timer when the browser does not paint', () => {
  const display = displayTransport();
  display.publish(100);
  const latest = display.publish(200);
  expect(display.update).not.toHaveBeenCalled();

  vi.runOnlyPendingTimers();
  expect(display.update).toHaveBeenCalledExactlyOnceWith(latest);
  expect(display.frames.size).toBe(0);

  const resumed = display.publish(300);
  display.paint();
  expect(display.update.mock.calls).toEqual([[latest], [resumed]]);
});

it('cancels display work on disposal and ignores late worker messages', () => {
  const display = displayTransport();
  display.publish(100);
  display.client.dispose();
  display.publish(200);
  display.publish(201, { status: 'paused', periodic: false });

  expect(display.worker.terminate).toHaveBeenCalledOnce();
  expect(display.frames.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  display.paint();
  vi.runOnlyPendingTimers();
  expect(display.update).not.toHaveBeenCalled();
});

it('expires only the missing input confirmation and lets the next command receive its own tick', async () => {
  const { client, worker } = displayTransport();
  const signal = new AbortController().signal;
  const intent = { kind: 'explore-set', controlId: 'route', value: false } as const;
  const message = 'Explore confirmation missing. The input may have been applied.';
  const send = () =>
    awaitStudioInputConfirmation(signal, message, (confirmation) =>
      client.sendExplore(intent, confirmation),
    );
  const expired = expect(send()).rejects.toMatchObject({ status: 504, message });
  await vi.advanceTimersByTimeAsync(10_000);
  await expired;
  expect(worker.postMessage.mock.calls.map(([command]) => command.kind)).toEqual([
    'studio-start',
    'studio-explore-command',
  ]);
  expect(worker.terminate).not.toHaveBeenCalled();

  const completed = vi.fn();
  const next = send().then(completed);
  const confirm = (requestId: string, tick: number) => {
    const data: StudioWorkerUpdate = { kind: 'studio-explore-result', requestId, tick };
    worker.onmessage?.(new MessageEvent('message', { data }));
  };
  confirm('1', 17);
  await Promise.resolve();
  expect(completed).not.toHaveBeenCalled();
  confirm('2', 23);
  await next;
  expect(completed).toHaveBeenCalledExactlyOnceWith(23);
  expect(vi.getTimerCount()).toBe(0);
  client.dispose();
});

it('confirms overlapping resets only after publishing the matching Worker generations', async () => {
  const { client, worker, update, publish, paint } = displayTransport();
  const { signal } = new AbortController();
  const published = () => update.mock.lastCall?.[0];
  client.send({ kind: 'studio-reset' });
  const first = vi.fn(published);
  const second = vi.fn(published);
  const firstResult = client.sendReset(signal).then(first);
  const secondResult = client.sendReset(signal).then(second);
  expect(worker.postMessage.mock.calls.slice(1)).toEqual([
    [{ kind: 'studio-reset', resetRevision: 1 }],
    [{ kind: 'studio-reset', resetRevision: 2 }],
    [{ kind: 'studio-reset', resetRevision: 3 }],
  ]);
  publish(0, { status: 'paused', periodic: false, resetRevision: 1 });
  await Promise.resolve();
  expect(first).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();

  const reset = publish(0, { status: 'paused', periodic: false, resetRevision: 2 });
  expect(await firstResult).toBe(reset);
  expect(second).not.toHaveBeenCalled();
  const next = publish(1, { resetRevision: 3 });
  await Promise.resolve();
  expect(second).not.toHaveBeenCalled();
  paint();
  expect(await secondResult).toBe(next);
  client.dispose();
});

it('expires or aborts a reset wait without confusing a later reset', async () => {
  const { client, worker, publish } = displayTransport();
  const authority = new AbortController();
  const message = 'Studio Reset could not be confirmed. It may have taken effect.';
  const reset = () => awaitStudioInputConfirmation(authority.signal, message, client.sendReset);
  const expired = expect(reset()).rejects.toMatchObject({ status: 504, message });
  await vi.advanceTimersByTimeAsync(10_000);
  await expired;
  expect(worker.terminate).not.toHaveBeenCalled();

  const revoked = new Error('Revoked');
  const pending = expect(reset()).rejects.toBe(revoked);
  publish(0, { status: 'paused', periodic: false, resetRevision: 1 });
  authority.abort(revoked);
  await pending;

  const current = new AbortController();
  const earlier = client.sendReset(current.signal);
  const later = client.sendReset(current.signal);
  publish(0, { status: 'paused', periodic: false, resetRevision: 4 });
  await Promise.all([earlier, later]);
  expect(vi.getTimerCount()).toBe(0);
  client.dispose();
});

it('waits for the paused boundary and the published cleanup before confirming an explicit stop', async () => {
  const { client, worker, publish, update } = displayTransport();
  const controller = new AbortController();
  const done = vi.fn();
  const stopped = client.sendFinalize(controller.signal).then(done);
  expect(worker.postMessage).toHaveBeenLastCalledWith({
    kind: 'studio-projection-command',
    control: { kind: 'studio-pause' },
    requestId: '1',
  });
  const reply = (data: StudioWorkerUpdate) =>
    worker.onmessage?.(new MessageEvent('message', { data }));
  publish(8, { status: 'paused', periodic: false });
  reply({ kind: 'studio-projection-result', requestId: '1' });
  await vi.advanceTimersByTimeAsync(0);
  expect(worker.postMessage).toHaveBeenLastCalledWith({
    kind: 'studio-finalize-command',
    requestId: '2',
  });
  expect(done).not.toHaveBeenCalled();
  const state = publish(8, { status: 'completed', periodic: false });
  expect(update).toHaveBeenLastCalledWith(state);
  reply({ kind: 'studio-finalize-result', requestId: '2' });
  await stopped;
  expect(done).toHaveBeenCalledOnce();
  client.dispose();
});

it('does not send an exit command after revocation during a sliced pause', async () => {
  const { client, worker } = displayTransport();
  const controller = new AbortController();
  const stopped = client.sendFinalize(controller.signal);
  const revoked = new Error('revoked');
  controller.abort(revoked);
  await expect(stopped).rejects.toBe(revoked);
  worker.onmessage?.(
    new MessageEvent('message', { data: { kind: 'studio-projection-result', requestId: '1' } }),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(worker.postMessage.mock.calls.map(([command]) => command.kind)).toEqual([
    'studio-start',
    'studio-projection-command',
  ]);
  client.dispose();
});
