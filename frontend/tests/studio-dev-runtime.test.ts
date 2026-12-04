import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { mcpSetupNote } from '../src/integration/setup';
import type {
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';

const studioUrl = 'http://127.0.0.1:5183/?studio=1';

function configure(dev: boolean, flag: string | undefined, url: string | undefined) {
  vi.resetModules();
  vi.stubEnv('DEV', dev);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_DEV', flag);
  vi.stubGlobal('location', url === undefined ? undefined : new URL(url));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  'http://localhost:5183/?studio=1',
  'http://127.0.0.1:6197/?studio=1',
  'https://[::1]:5183/?studio=1',
])('allows explicitly opted-in dev at %s', async (url) => {
  configure(true, '1', url);
  expect((await import('../src/studio/feature')).studioDevEnabled).toBe(true);
});

it.each([
  [false, '1', studioUrl],
  [true, undefined, studioUrl],
  [true, 'true', studioUrl],
  [true, '1', 'http://127.0.0.1:5183/'],
  [true, '1', 'http://localhost:5183/?studio=0'],
  [true, '1', 'http://localhost.example.test:5183/?studio=1'],
  [true, '1', 'http://192.168.0.2:5183/?studio=1'],
  [true, '1', 'https://visualnerve.caripson.com/app/?studio=1'],
  [true, '1', 'https://app.visualnerve.com/?studio=1'],
  [true, '1', 'ftp://localhost:5183/?studio=1'],
  [true, '1', undefined],
] as const)('leaves Studio off with dev=%s, flag=%s and URL %s', async (dev, flag, url) => {
  configure(dev, flag, url);
  expect((await import('../src/studio/feature')).studioDevEnabled).toBe(false);
});

it('opens and revokes an encrypted Studio vault independently of the ordinary workspace', async () => {
  configure(true, '1', studioUrl);
  vi.stubGlobal('crypto', webcrypto);
  const { database } = await import('../src/storage/database');
  const legacyValue = { key: 'isolation-probe', value: 'Ordinary workspace' };
  await database.settings.put(legacyValue);
  database.close();
  const open = vi.spyOn(indexedDB, 'open');
  const { vaultSession, workspaceStorage } = await import('../src/storage/runtime');
  try {
    expect(vaultSession).toBeDefined();
    expect(workspaceStorage.name).toBe('visual-nerve-studio-dev-vault');
    await vaultSession!.initialize();
    await expect(workspaceStorage.settings.get(legacyValue.key)).rejects.toMatchObject({
      code: 'WORKSPACE_LOCKED',
    });
    const password = 'Disposable Studio workspace password';
    await vaultSession!.setup(password);
    expect(await workspaceStorage.settings.get(legacyValue.key)).toBeUndefined();
    const studioValue = { key: legacyValue.key, value: 'Studio workspace' };
    await workspaceStorage.settings.put(studioValue);
    await vaultSession!.lock();
    await expect(workspaceStorage.settings.get(legacyValue.key)).rejects.toMatchObject({
      code: 'WORKSPACE_LOCKED',
    });
    await vaultSession!.unlock(password);
    expect(await workspaceStorage.settings.get(legacyValue.key)).toEqual(studioValue);
    expect(new Set(open.mock.calls.map(([name]) => name))).toEqual(
      new Set(['visual-nerve-studio-dev-vault']),
    );
    await database.open();
    expect(await database.settings.get(legacyValue.key)).toEqual(legacyValue);
    const { usesEncryptedWorkspace, isEncryptedWorkspaceSurface } =
      await import('../src/security/surface');
    expect(usesEncryptedWorkspace()).toBe(true);
    expect(isEncryptedWorkspaceSurface()).toBe(false);
  } finally {
    workspaceStorage.close();
    await vaultSession?.dispose();
    open.mockRestore();
    await database.delete();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('visual-nerve-studio-dev-vault');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Studio vault fixture was left open.'));
    });
  }
});

it('links the MCP setup instructions to the opted-in Studio workspace on the same origin', () => {
  const instructions = mcpSetupNote(studioUrl, 'ws://127.0.0.1:47417/bridge', true, '?studio=1');
  expect(instructions).toContain(`Browser workspace: ${studioUrl}`);
  expect(instructions).toContain('Required bridge origin: --allowed-origin http://127.0.0.1:5183');
});

it('admits only captured Chart activations without writing the diagram', async () => {
  configure(true, '1', studioUrl);
  const { blankGraph, newNode } = await import('../src/model/types');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { SimulationService } = await import('../src/simulation/service');
  const { StudioWorkerRun } = await import('../src/simulation/studio-worker');
  const { emptyStudioProject } = await import('../src/studio/document');
  const commands: StudioWorkerCommand[] = [];
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (event: MessageEvent<StudioWorkerUpdate>) => void;
      run?: InstanceType<typeof StudioWorkerRun>;

      postMessage(command: StudioWorkerCommand) {
        commands.push(structuredClone(command));
        if (command.kind === 'studio-start') this.run = new StudioWorkerRun(command.capture);
        else if (command.kind === 'studio-activation-command') {
          const tick = this.run!.input(command.intent);
          const data: StudioWorkerUpdate = {
            kind: 'studio-activation-result',
            requestId: command.requestId,
            tick,
          };
          this.onmessage?.(new MessageEvent('message', { data }));
        }
      }

      terminate() {
        this.run?.dispose();
      }
    },
  );
  const db = new WorkspaceDatabase(`studio-activation-runtime-${crypto.randomUUID()}`);
  const service = new SimulationService(db);
  try {
    await db.initialize();
    await db.settings.put({ key: 'storage-consent', value: true });
    const graph = blankGraph('Chart activation', 'flowchart');
    const source = newNode(graph.diagram.id);
    const unbound = newNode(graph.diagram.id);
    graph.nodes = [source, unbound];
    const sceneId = crypto.randomUUID();
    const markerId = crypto.randomUUID();
    graph.diagram.settings.studio = {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Intro', frameCount: 20 }],
      markers: [{ id: markerId, sceneId, frame: 4, name: 'Reveal' }],
      chartBindings: [
        {
          id: crypto.randomUUID(),
          nodeId: source.id,
          trigger: 'activate',
          action: { kind: 'goto', markerId },
        },
      ],
    };
    await db.diagrams.put(graph.diagram);
    await db.nodes.bulkPut(graph.nodes);
    const before = await db.graph(graph.diagram.id);
    const live = await service.startStudio(graph);

    await expect(
      service.controlStudio(graph.diagram.id, live.id, {
        kind: 'studio-input',
        intent: { kind: 'chart-activate', nodeId: unbound.id },
      }),
    ).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining('no Score activation binding'),
    });
    expect(commands.map(({ kind }) => kind)).toEqual(['studio-start']);

    const activate = {
      kind: 'studio-input',
      intent: { kind: 'chart-activate', nodeId: source.id },
    } as const;
    await expect(service.controlStudio(graph.diagram.id, live.id, activate)).resolves.toBe(0);
    expect(commands.at(-1)).toEqual({
      kind: 'studio-activation-command',
      intent: activate.intent,
      requestId: expect.any(String),
    });
    expect(await db.graph(graph.diagram.id)).toEqual(before);
  } finally {
    service.dispose();
    await db.delete();
  }
});

it('freezes the selected scenario’s active reviewed native Behaviors in the Studio worker', async () => {
  configure(true, '1', studioUrl);
  const { approveBehaviorSource, resetBehaviorTrust, revokeBehaviorSource } =
    await import('../src/behaviors/trust');
  const { createSimulationGraph } = await import('../src/simulation/document');
  const { createBasicModel } = await import('../src/simulation/examples');
  const { SimulationService } = await import('../src/simulation/service');
  const { StudioWorkerRun } = await import('../src/simulation/studio-worker');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { Repository } = await import('../src/storage/repository');
  const { emptyStudioProject } = await import('../src/studio/document');
  const starts: StudioRunCapture[] = [];
  vi.stubGlobal(
    'Worker',
    class {
      postMessage(command: StudioWorkerCommand) {
        if (command.kind === 'studio-start') starts.push(structuredClone(command.capture));
      }
      terminate() {}
    },
  );
  const db = new WorkspaceDatabase(`studio-scenario-behaviors-${crypto.randomUUID()}`);
  const service = new SimulationService(db);
  try {
    await db.initialize();
    await db.settings.put({ key: 'storage-consent', value: true });
    await db.settings.put({ key: 'mcp-access', value: 'write' });
    const graph = createSimulationGraph('Rush hour', createBasicModel({ particles: 4 }));
    const { id: diagramId } = graph.diagram;
    const workId = graph.simulation!.nodes.find(({ type }) => type === 'work')!.id;
    const base = {
      id: 'base',
      name: 'Default Behavior',
      version: 2,
      source: 'property visits as number = 0\non queueChanged\n  set visits to visits + 1\nend',
    };
    const scoped = {
      id: 'scoped',
      name: 'Scenario Behavior',
      version: 2,
      source: `parameter receiver as node
parameter threshold as number
property visits as number = 0
on queueChanged
  if queue.previousLength <= threshold and queue.length > threshold then
    set visits to visits + 1
    send "rush" to node receiver
  end if
end`,
    };
    graph.diagram.settings.behaviors = {
      definitions: [base, scoped],
      bindings: [
        { id: 'normal', definitionId: base.id, nodeId: workId, enabled: true, parameters: {} },
        {
          id: 'rush',
          definitionId: scoped.id,
          nodeId: workId,
          enabled: false,
          parameters: { receiver: workId, threshold: 100 },
        },
      ],
    };
    const sceneId = crypto.randomUUID();
    graph.diagram.settings.studio = {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Queue', frameCount: 6 }],
    };
    graph.simulation!.scenarios = [
      {
        id: 'rush',
        name: 'Rush',
        overrides: {
          nodes: { [workId]: { work: { capacity: 2 } } },
          behaviors: {
            normal: { enabled: false },
            rush: { enabled: true, parameters: { threshold: 1 } },
          },
        },
      },
      { id: 'silent', name: 'Silent', overrides: { behaviors: { normal: { enabled: false } } } },
    ];
    const repo = new Repository(db);
    const saved = await repo.importGraph(graph);
    resetBehaviorTrust(diagramId);
    const options = { useModelBehaviors: true, durationSeconds: 0.2, origin: 'api' as const };
    await expect(
      service.startStudio(saved, { ...options, scenarioId: 'rush' }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });
    expect(starts).toEqual([]);
    approveBehaviorSource(diagramId, scoped);
    await service.startStudio(saved, { ...options, scenarioId: 'rush' });
    expect(starts).toHaveLength(1);
    const [captured] = starts;
    expect(captured.options.scenarioId).toBe('rush');
    expect(captured.options.behaviors).toEqual({
      definitions: [scoped],
      bindings: [
        {
          id: 'rush',
          definitionId: scoped.id,
          nodeId: workId,
          parameters: { receiver: workId, threshold: 1 },
        },
      ],
      initialState: { rush: { visits: 0 } },
    });
    const worker = new StudioWorkerRun(captured);
    worker.play();
    while (!worker.advance(600)) {}
    expect(worker.state().model.nodes[workId].capacity).toBe(2);
    expect(worker.state().model.behaviorTrace).toContainEqual(
      expect.objectContaining({ kind: 'send', bindingId: 'rush', message: 'rush' }),
    );
    revokeBehaviorSource(diagramId, scoped.id);
    expect(service.studioView(diagramId)).toBeUndefined();
    await expect(service.startStudio(saved, options)).rejects.toMatchObject({
      status: 403,
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });

    const silent = await service.startStudio(saved, { ...options, scenarioId: 'silent' });
    expect(starts.at(-1)?.options.behaviors).toBeUndefined();
    service.stopStudio(diagramId, silent.id);
    const library = saved.diagram.settings.behaviors!;
    await repo.saveGraph(
      {
        ...saved,
        diagram: {
          ...saved.diagram,
          settings: {
            ...saved.diagram.settings,
            behaviors: {
              ...library,
              bindings: library.bindings.map((binding) =>
                binding.id === 'rush' ? { ...binding, enabled: true } : binding,
              ),
            },
          },
        },
      },
      saved.diagram.version,
    );
    await expect(
      service.startStudio(saved, { ...options, scenarioId: 'silent' }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('saved Studio Behavior changed'),
    });
    expect(starts).toHaveLength(2);
  } finally {
    resetBehaviorTrust();
    service.dispose();
    await db.delete();
  }
});
