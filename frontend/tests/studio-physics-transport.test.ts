import { afterEach, expect, it, vi } from 'vitest';
import { StorageError } from '../src/model/errors';
import { createStudioSimulationClient } from '../src/simulation/client';
import { createBasicModel } from '../src/simulation/examples';
import type {
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import { emptyStudioProject } from '../src/studio/document';
import type { StudioPhysicsCommand } from '../src/studio/physics-definition';

const impulse: StudioPhysicsCommand = { kind: 'impulse', bodyId: 'ball', x: 2, y: 1 };

function capture(): StudioRunCapture {
  const project = emptyStudioProject();
  project.scenes = [{ id: 'scene', name: 'Ball', frameCount: 6 }];
  project.physics = { id: 'world', pixelsPerMetre: 100, gravityMps2: 0 };
  project.bodies = [
    {
      id: 'ball',
      type: 'dynamic',
      collider: { id: 'circle', kind: 'circle', radiusM: 0.25 },
      pose: { xM: 0, yM: 1, rotationRad: 0 },
      velocity: { xMps: 0, yMps: 0, angularRadps: 0 },
      massKg: 1,
      friction: 0,
      restitution: 0,
      linearDamping: 0,
      angularDamping: 0,
    },
  ];
  return {
    project,
    model: createBasicModel(),
    options: { durationSeconds: 1, seed: 1, runId: 'transport' },
  };
}

class TestWorker {
  static current: TestWorker;
  commands: StudioWorkerCommand[] = [];
  onmessage?: (event: { data: StudioWorkerUpdate }) => void;
  onerror?: (event: { message: string }) => void;
  onmessageerror?: () => void;
  terminate = vi.fn();

  constructor() {
    TestWorker.current = this;
  }

  postMessage(command: StudioWorkerCommand) {
    this.commands.push(structuredClone(command));
  }

  physicsRequests() {
    return this.commands.filter((command) => command.kind === 'studio-physics-command');
  }

  result(index: number, reply: { tick: number } | { error: { status: number; message: string } }) {
    this.onmessage?.({
      data: {
        kind: 'studio-physics-result',
        requestId: this.physicsRequests()[index].requestId,
        ...reply,
      },
    });
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('matches concurrent acknowledgments and keeps rejected physics requests out of run state', async () => {
  vi.stubGlobal('Worker', TestWorker);
  const update = vi.fn();
  const client = createStudioSimulationClient(capture(), update);
  try {
    const worker = TestWorker.current;
    const first = client.sendPhysics(impulse);
    const second = client.sendPhysics(impulse);
    const settledFirst = vi.fn();
    void first.then(settledFirst, settledFirst);
    expect(new Set(worker.physicsRequests().map(({ requestId }) => requestId)).size).toBe(2);
    const conflict = expect(second).rejects.toMatchObject({
      status: 409,
      message: 'Inactive body.',
    });
    worker.result(1, { error: { status: 409, message: 'Inactive body.' } });
    await conflict;
    expect(settledFirst).not.toHaveBeenCalled();
    worker.result(0, { tick: 50 });
    await expect(first).resolves.toBe(50);
    expect(update).not.toHaveBeenCalled();
  } finally {
    client.dispose();
  }
});

it('aborts an Explore acknowledgement without resending it or consuming a physics reply', async () => {
  vi.stubGlobal('Worker', TestWorker);
  const client = createStudioSimulationClient(capture(), vi.fn());
  try {
    const worker = TestWorker.current;
    const controller = new AbortController();
    const intent = { kind: 'explore-set', controlId: 'route', value: false } as const;
    const reason = new StorageError(403, 'Explore request grant revoked.');
    const pending = client.sendExplore(intent, controller.signal);
    const aborted = expect(pending).rejects.toBe(reason);
    const request = worker.commands.find((command) => command.kind === 'studio-explore-command')!;
    controller.abort(reason);
    await aborted;
    await expect(client.sendExplore(intent, controller.signal)).rejects.toBe(reason);
    const next = client.sendPhysics(impulse);
    worker.onmessage?.({
      data: { kind: 'studio-explore-result', requestId: request.requestId, tick: 0 },
    });
    worker.result(0, { tick: 100 });
    await expect(next).resolves.toBe(100);
    expect(worker.commands.map(({ kind }) => kind)).toEqual([
      'studio-start',
      'studio-explore-command',
      'studio-physics-command',
    ]);
  } finally {
    client.dispose();
  }
});

it('settles pending requests when a worker fails or the run is disposed', async () => {
  vi.stubGlobal('Worker', TestWorker);
  const update = vi.fn();
  const failed = createStudioSimulationClient(capture(), update);
  const worker = TestWorker.current;
  const pending = expect(failed.sendPhysics(impulse)).rejects.toMatchObject({
    status: 500,
    message: 'Worker unavailable.',
  });
  worker.onerror?.({ message: 'Worker unavailable.' });
  await pending;
  expect(update).toHaveBeenCalledExactlyOnceWith({ kind: 'error', message: 'Worker unavailable.' });
  expect(worker.terminate).toHaveBeenCalledOnce();
  await expect(failed.sendPhysics(impulse)).rejects.toMatchObject({ status: 500 });

  const stopped = createStudioSimulationClient(capture(), vi.fn());
  const stoppedWorker = TestWorker.current;
  const stopping = expect(stopped.sendPhysics(impulse)).rejects.toMatchObject({ status: 409 });
  stopped.dispose();
  await stopping;
  stoppedWorker.result(0, { tick: 50 });
  expect(stoppedWorker.terminate).toHaveBeenCalledOnce();
});

it('acknowledges real worker admission and reports shape and preview conflicts without a run fault', async () => {
  vi.resetModules();
  vi.stubEnv('DEV', true);
  const messages: StudioWorkerUpdate[] = [];
  const worker: {
    postMessage: (response: StudioWorkerUpdate) => void;
    onmessage?: (event: { data: StudioWorkerCommand }) => void;
  } = { postMessage: (response) => messages.push(structuredClone(response)) };
  vi.stubGlobal('self', worker);
  await import('../src/simulation/worker');
  const send = (data: StudioWorkerCommand) => worker.onmessage?.({ data });
  const physics = (requestId: string, command: StudioPhysicsCommand = impulse) =>
    send({ kind: 'studio-physics-command', requestId, command });
  const response = (requestId: string) =>
    messages.find((row) => row.kind === 'studio-physics-result' && row.requestId === requestId);
  physics('unstarted');
  expect(response('unstarted')).toMatchObject({ error: { status: 409 } });
  send({ kind: 'studio-start', capture: capture() });
  await vi.waitFor(() => expect(messages.some(({ kind }) => kind === 'studio-state')).toBe(true));
  physics('malformed', { ...impulse, x: Infinity });
  await vi.waitFor(() => expect(response('malformed')).toMatchObject({ error: { status: 422 } }));
  send({ kind: 'studio-preview', position: { sceneId: 'scene', frame: 2 } });
  physics('preview');
  await vi.waitFor(() => expect(response('preview')).toMatchObject({ error: { status: 409 } }));
  send({ kind: 'studio-leave-preview' });
  physics('accepted');
  await vi.waitFor(() =>
    expect(response('accepted')).toEqual({
      kind: 'studio-physics-result',
      requestId: 'accepted',
      tick: 50,
    }),
  );
  expect(messages.some(({ kind }) => kind === 'error')).toBe(false);
  const published = messages.filter((row) => row.kind === 'studio-state').at(-1);
  expect(published?.state).toMatchObject({ status: 'paused', pendingInputs: 1 });
  physics('remove', { kind: 'remove', bodyId: 'ball' });
  await vi.waitFor(() => expect(response('remove')).toMatchObject({ tick: 50 }));
  physics('duplicate-remove', { kind: 'remove', bodyId: 'ball' });
  physics('impulse-after-remove');
  await vi.waitFor(() =>
    expect(response('duplicate-remove')).toMatchObject({ error: { status: 409 } }),
  );
  expect(response('impulse-after-remove')).toMatchObject({ error: { status: 409 } });
  expect(messages.some(({ kind }) => kind === 'error')).toBe(false);
});

it('waits for authoritative admission in the service and revokes pending API commands with the run', async () => {
  vi.resetModules();
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_DEV', '1');
  vi.stubGlobal('location', new URL('http://127.0.0.1:5183/?studio=1'));
  vi.stubGlobal('Worker', TestWorker);
  const { blankGraph } = await import('../src/model/types');
  const { SimulationService } = await import('../src/simulation/service');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { revokeStudioBridgeGrant } = await import('../src/studio/bridge-authority');
  const db = new WorkspaceDatabase(`studio-physics-ack-${crypto.randomUUID()}`);
  const service = new SimulationService(db);
  try {
    await db.initialize();
    await db.settings.put({ key: 'storage-consent', value: true });
    await db.settings.put({ key: 'mcp-access', value: 'write' });
    const graph = blankGraph('Inspectable physics capture');
    const { project } = capture();
    project.scenes[0].id = crypto.randomUUID();
    project.physics!.id = crypto.randomUUID();
    const body = project.bodies![0];
    body.id = crypto.randomUUID();
    body.collider.id = crypto.randomUUID();
    const physicsScenarioId = crypto.randomUUID();
    project.physicsScenarios = [
      { id: physicsScenarioId, name: 'Ball only', initialBodyIds: [body.id] },
    ];
    graph.diagram.settings.studio = project;
    await db.diagrams.put(graph.diagram);
    await expect(
      service.startStudio(graph, { physicsScenarioId: crypto.randomUUID() }),
    ).rejects.toMatchObject({
      status: 422,
    });
    const run = await service.startStudio(graph, { origin: 'api', physicsScenarioId });
    const worker = TestWorker.current;
    expect(run.physicsScenarioId).toBe(physicsScenarioId);
    expect(worker.commands[0]).toMatchObject({
      kind: 'studio-start',
      capture: { physicsScenarioId, initialBodyIds: [body.id], project: { bodies: [body] } },
    });
    const control = () =>
      service.controlStudio(graph.diagram.id, run.id, {
        kind: 'studio-input',
        intent: { kind: 'physics-command', command: { ...impulse, bodyId: body.id } },
      });

    const first = control();
    const conflict = expect(first).rejects.toMatchObject({
      status: 409,
      message: 'Inactive body.',
    });
    await vi.waitFor(() => expect(worker.physicsRequests()).toHaveLength(1));
    worker.result(0, { error: { status: 409, message: 'Inactive body.' } });
    await conflict;
    expect(service.studioView(graph.diagram.id)?.error).toBeUndefined();

    const second = control();
    const settled = vi.fn();
    void second.then(settled, settled);
    await vi.waitFor(() => expect(worker.physicsRequests()).toHaveLength(2));
    expect(settled).not.toHaveBeenCalled();
    worker.result(1, { tick: 50 });
    await expect(second).resolves.toBe(50);

    const revoked = expect(control()).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('revoked'),
    });
    await vi.waitFor(() => expect(worker.physicsRequests()).toHaveLength(3));
    revokeStudioBridgeGrant();
    await revoked;
    expect(service.studioView(graph.diagram.id)).toBeUndefined();
    expect(worker.terminate).toHaveBeenCalledOnce();
  } finally {
    service.dispose();
    await db.delete();
  }
});
