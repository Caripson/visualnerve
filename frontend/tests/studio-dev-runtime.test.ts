import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import type { StudioDebugPause } from '../src/behaviors/debug-types';
import { mcpSetupNote } from '../src/integration/setup';
import type {
  StudioRunCapture,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../src/simulation/protocol';
import type { StudioSimulationStart } from '../src/simulation/service';

const studioUrl = 'http://127.0.0.1:5183/?studio=1';
const stagingStudioUrl = 'https://visualnerve.caripson.com/app/?studio=1';
const releaseUrl = 'https://app.visualnerve.com/';

function configure(
  dev: boolean,
  flag: string | undefined,
  url: string | undefined,
  stagingPreview?: string,
  release?: string,
) {
  vi.resetModules();
  vi.stubEnv('DEV', dev);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_DEV', flag);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_PREVIEW', stagingPreview);
  vi.stubEnv('VITE_VISUAL_NERVE_STUDIO_RELEASE', release);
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
  expect((await import('../src/studio/feature')).studioEnabled).toBe(true);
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
  expect((await import('../src/studio/feature')).studioEnabled).toBe(false);
});

it.each([
  [stagingStudioUrl, true],
  ['https://visualnerve.caripson.com/app?studio=1', false],
  ['https://visualnerve.caripson.com/app/', false],
  ['https://visualnerve.caripson.com/?studio=1', false],
  ['http://visualnerve.caripson.com/app/?studio=1', false],
  ['https://visualnerve.caripson.com:4340/app/?studio=1', false],
  ['https://app.visualnerve.com/?studio=1', false],
  ['https://visualnerve.caripson.com.example/app/?studio=1', false],
  [studioUrl, false],
] as const)('scopes the compiled staging preview at %s', async (url, enabled) => {
  configure(false, undefined, url, '1');
  expect((await import('../src/studio/feature')).studioEnabled).toBe(enabled);
});

it.each([
  [releaseUrl, true],
  [`${releaseUrl}?studio=1`, true],
  [`${releaseUrl}app/`, false],
  ['https://www.visualnerve.com/', false],
  ['https://app.visualnerve.com.example/', false],
  ['http://app.visualnerve.com/', false],
  ['https://app.visualnerve.com:4340/', false],
  [stagingStudioUrl, false],
  [studioUrl, false],
] as const)('scopes the compiled Studio release at %s', async (url, enabled) => {
  configure(false, undefined, url, undefined, '1');
  const { studioEnabled, studioPreviewEnabled } = await import('../src/studio/feature');
  expect(studioEnabled).toBe(enabled);
  expect(studioPreviewEnabled).toBe(false);
});

it('opens the existing production vault after Studio becomes available', async () => {
  configure(false, undefined, releaseUrl);
  vi.stubGlobal('crypto', webcrypto);
  const ordinary = await import('../src/storage/runtime');
  const password = 'Disposable release workspace password';
  const saved = { key: 'studio-release-probe', value: 'Saved before Studio' };
  const vault = ordinary.vaultSession!;
  try {
    expect((await import('../src/studio/feature')).studioEnabled).toBe(false);
    await vault.initialize();
    await vault.setup(password);
    await ordinary.workspaceStorage.settings.put(saved);
  } finally {
    await vault.dispose();
    ordinary.workspaceStorage.close();
  }

  configure(false, undefined, releaseUrl, undefined, '1');
  const released = await import('../src/storage/runtime');
  const studioVault = released.vaultSession!;
  try {
    expect(released.workspaceStorage.name).toBe('visual-nerve-vault');
    await studioVault.initialize();
    await studioVault.unlock(password);
    expect(await released.workspaceStorage.settings.get(saved.key)).toEqual(saved);
  } finally {
    await studioVault.dispose();
    released.workspaceStorage.close();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('visual-nerve-vault');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Production vault fixture was left open.'));
    });
  }
});

it('gives staging Studio the exact opt-in browser URL in MCP setup', () => {
  const instructions = mcpSetupNote(
    stagingStudioUrl,
    'wss://localhost:9443/bridge',
    true,
    '?studio=1',
  );
  expect(instructions).toContain(`Browser workspace: ${stagingStudioUrl}\n`);
  expect(instructions).toContain('--allowed-origin https://visualnerve.caripson.com\n');
});

it.each([studioUrl, stagingStudioUrl])('isolates the Studio vault at %s', async (url) => {
  const stage = url === stagingStudioUrl;
  configure(!stage, stage ? undefined : '1', url, stage ? '1' : undefined);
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

async function studioPreviewFixture() {
  configure(true, '1', studioUrl);
  const { blankGraph } = await import('../src/model/types');
  const { WorkspaceDatabase } = await import('../src/storage/database');
  const { SimulationService } = await import('../src/simulation/service');
  const { StudioWorkerRun } = await import('../src/simulation/studio-worker');
  const { emptyStudioProject, getStudioProject } = await import('../src/studio/document');
  const { StudioPhysicsRuntime } = await import('../src/studio/physics-runtime');
  const workers: PreviewWorker[] = [];
  class PreviewWorker {
    commands: StudioWorkerCommand[] = [];
    onmessage?: (event: MessageEvent<StudioWorkerUpdate>) => void;
    run?: InstanceType<typeof StudioWorkerRun>;
    resetRevision = 0;
    terminated = false;
    constructor() {
      workers.push(this);
    }
    postMessage(command: StudioWorkerCommand) {
      this.commands.push(command);
      if (command.kind === 'studio-start')
        this.run = new StudioWorkerRun(command.capture, StudioPhysicsRuntime);
      else if (command.kind === 'studio-play-command') {
        this.run!.play();
        this.ack();
        this.emit({ kind: 'studio-play-result', requestId: command.requestId });
      } else if (command.kind === 'studio-finalize-command') {
        this.run!.finalize();
        this.ack();
        this.emit({ kind: 'studio-finalize-result', requestId: command.requestId });
      } else if (command.kind === 'studio-score-command') {
        const tick = this.run!.input(command.intent);
        this.ack();
        this.emit({ kind: 'studio-score-result', requestId: command.requestId, tick });
      } else if (command.kind === 'studio-reset') {
        this.run!.reset();
        this.resetRevision++;
        this.ack();
      } else if (
        command.kind === 'studio-projection-command' ||
        command.kind === 'studio-preview' ||
        command.kind === 'studio-pause' ||
        command.kind === 'studio-leave-preview'
      ) {
        const control = command.kind === 'studio-projection-command' ? command.control : command;
        if (control.kind === 'studio-preview') this.run!.seekPreview(control.position);
        else if (control.kind === 'studio-pause') this.run!.pause();
        else this.run!.leavePreview();
        this.ack();
        if (command.kind === 'studio-projection-command')
          this.emit({ kind: 'studio-projection-result', requestId: command.requestId });
      }
    }
    emit(data: StudioWorkerUpdate) {
      this.onmessage?.(new MessageEvent('message', { data }));
    }
    ack() {
      this.emit({
        kind: 'studio-state',
        state: this.run!.state(),
        resetRevision: this.resetRevision,
      });
    }
    terminate() {
      this.terminated = true;
      this.run?.dispose();
    }
  }
  vi.stubGlobal('Worker', PreviewWorker);
  const held = new Set<string>();
  const requests: string[] = [];
  vi.stubGlobal('navigator', {
    locks: {
      async request<T>(name: string, options: LockOptions, callback: (lock: object | null) => T) {
        if (!options.ifAvailable) throw new Error('Expected a nonblocking lock.');
        requests.push(name);
        if (held.has(name)) return callback(null);
        held.add(name);
        try {
          await Promise.resolve();
          return await callback({ name });
        } finally {
          held.delete(name);
        }
      },
      async query() {
        return { held: [...held].map((name) => ({ name })) };
      },
    },
  });
  const db = new WorkspaceDatabase(`studio-preview-start-${crypto.randomUUID()}`);
  const service = new SimulationService(db);
  await db.initialize();
  await db.settings.put({ key: 'storage-consent', value: true });
  const sceneId = crypto.randomUUID();
  async function saveDiagram(name: string) {
    const graph = blankGraph(name, 'flowchart');
    graph.diagram.settings.studio = {
      ...emptyStudioProject(),
      scenes: [{ id: sceneId, name: 'Intro', frameCount: 20 }],
    };
    await db.diagrams.put(graph.diagram);
    return graph;
  }
  const graph = await saveDiagram('Preview to run');
  const diagramId = graph.diagram.id;
  const position = { sceneId, frame: 7 };
  async function pausedPreview(beforeWrite?: StudioSimulationStart['beforeWrite']) {
    const run = await service.startStudio(graph, { beforeWrite });
    await service.controlStudio(diagramId, run.id, { kind: 'studio-preview', position });
    return service.studioView(diagramId)!;
  }
  async function cleanup() {
    service.dispose();
    await db.delete();
  }
  return {
    db,
    service,
    workers,
    graph,
    diagramId,
    position,
    pausedPreview,
    cleanup,
    requests,
    held,
    saveDiagram,
    projectOf: getStudioProject,
  };
}

async function studioDebugFixture() {
  const fixture = await studioPreviewFixture();
  const { db, graph, diagramId, projectOf } = fixture;
  const { approveBehaviorSource, resetBehaviorTrust } = await import('../src/behaviors/trust');
  const source = 'on startMovie\n  set x to 3\n  put x\nend';
  const definition = { id: crypto.randomUUID(), name: 'Intro', version: 4, source };
  const instanceId = crypto.randomUUID();
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  projectOf(graph)!.movieBehaviors = [
    { id: instanceId, definitionId: definition.id, enabled: true, parameters: {} },
  ];
  await db.diagrams.put(graph.diagram);
  resetBehaviorTrust(diagramId);
  approveBehaviorSource(diagramId, definition);
  const point = { sourceId: definition.id, source, line: 3 };
  const pause: StudioDebugPause = {
    pauseId: 1,
    reason: 'breakpoint',
    definitionId: definition.id,
    instanceId,
    event: 'movieStarted',
    tick: 0,
    frame: 0,
    eventFields: [],
    frames: [
      {
        line: 3,
        column: 3,
        locals: [{ name: 'x', value: '3', type: 'number' }],
        properties: [],
        parameters: [],
        globals: [],
      },
    ],
  };
  return {
    ...fixture,
    point,
    pause,
    cleanup: async () => {
      resetBehaviorTrust();
      await fixture.cleanup();
    },
  };
}

it('arms only the captured source before Play and scopes debug controls to the current stop', async () => {
  const { service, graph, workers, diagramId, point, pause, cleanup } = await studioDebugFixture();
  try {
    const requested = [
      { ...point, source: point.source + ' ' },
      { ...point, sourceId: 'other' },
      { ...point, line: 0 },
      { ...point, line: 2.5 },
      { ...point, line: 5 },
      { ...point },
      { ...point },
    ];
    service.setStudioBreakpoints(diagramId, requested);
    requested.at(-2)!.line = 2;
    const { id } = await service.startStudio(graph);
    const [worker] = workers;
    const control = (
      kind: 'studio-play' | 'studio-replay' | 'studio-reset' | 'studio-stop' | 'studio-pause',
    ) => service.controlStudio(diagramId, id, { kind });
    await control('studio-play');
    expect(worker.commands).toEqual([
      expect.objectContaining({ kind: 'studio-start' }),
      { kind: 'studio-debug-config', breakpoints: [point] },
      expect.objectContaining({ kind: 'studio-play-command' }),
    ]);
    worker.run!.pause();
    const stop = {
      kind: 'studio-state',
      state: worker.run!.state(),
      resetRevision: 0,
      debugPause: pause,
    } as const;
    worker.emit(stop);
    const paused = service.studioView(diagramId)!;
    expect(paused.debugPause).toEqual(pause);
    expect(paused.state).not.toHaveProperty('debugPause');
    await control('studio-pause');
    for (const kind of ['studio-play', 'studio-replay'] as const)
      await expect(control(kind)).rejects.toMatchObject({ status: 409 });
    await expect(
      service.startStudioFromReady(
        graph,
        {},
        {
          runId: id,
          snapshotId: paused.snapshotId,
          resetRevision: 0,
        },
      ),
    ).rejects.toMatchObject({ status: 409 });
    service.studioDebugControl(diagramId, 'other', 1, 'continue');
    service.studioDebugControl(diagramId, id, 2, 'over');
    service.setStudioDebugWatches(diagramId, id, 2, 0, ['x']);
    service.setStudioDebugWatches(diagramId, id, 1, 1, ['x']);
    expect(worker.commands).toHaveLength(3);
    service.setStudioDebugWatches(diagramId, id, 1, 0, ['x + 1', 'x'.repeat(257)]);
    expect(worker.commands.at(-1)).toEqual({
      kind: 'studio-debug-watches',
      pauseId: 1,
      frameIndex: 0,
      expressions: ['x + 1'],
    });
    const watches = Array.from({ length: 17 }, (_, index) => 'x + ' + index);
    service.setStudioDebugWatches(diagramId, id, 1, 0, watches);
    expect(worker.commands.at(-1)).toMatchObject({ expressions: watches.slice(0, 16) });
    service.setStudioBreakpoints(diagramId, []);
    expect(worker.commands.at(-1)).toEqual({ kind: 'studio-debug-config', breakpoints: [] });
    service.studioDebugControl(diagramId, id, 1, 'into');
    expect(worker.commands.at(-1)).toEqual({
      kind: 'studio-debug-control',
      pauseId: 1,
      action: 'into',
    });
    worker.ack();
    expect(service.studioView(diagramId)?.debugPause).toBeUndefined();
    worker.emit({ ...stop, debugPause: { ...pause, pauseId: 2, reason: 'step' } });
    await control('studio-reset');
    worker.emit(stop);
    expect(service.studioView(diagramId)?.debugPause).toBeUndefined();
    expect(service.studioView(diagramId)?.resetRevision).toBe(1);
    worker.emit({ ...stop, resetRevision: 1, debugPause: { ...pause, pauseId: 3 } });
    await control('studio-stop');
    expect(worker.commands.at(-1)?.kind).toBe('studio-reset');
    expect(worker.terminated).toBe(true);
    expect(service.studioView(diagramId)).toBeUndefined();
  } finally {
    await cleanup();
  }
});

it('allows a debugger stop during Explain startup before the first Score frame commits', async () => {
  const { service, graph, workers, diagramId, point, pause, cleanup } = await studioDebugFixture();
  try {
    service.setStudioBreakpoints(diagramId, [point]);
    const opening = service.startStudioForExplain(
      graph,
      {},
      {
        signal: new AbortController().signal,
        pauseAtStart: true,
      },
    );
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    const [worker] = workers;
    worker.ack();
    await vi.waitFor(() => expect(worker.commands.at(-1)?.kind).toBe('studio-explain-marker'));
    expect(worker.commands[1]).toEqual({ kind: 'studio-debug-config', breakpoints: [point] });
    worker.emit({
      kind: 'studio-state',
      state: worker.run!.state(),
      resetRevision: 0,
      debugPause: pause,
    });
    const run = await opening;
    expect(run.debugPause).toEqual(pause);
    expect(run.state?.score.started).toBe(false);
    service.studioDebugControl(diagramId, run.id, pause.pauseId, 'cancel');
    expect(worker.commands.at(-1)).toEqual({
      kind: 'studio-debug-control',
      pauseId: 1,
      action: 'cancel',
    });
  } finally {
    await cleanup();
  }
});

it('keeps debugger data out of bridge reads and breakpoints out of API-owned runs', async () => {
  const { db, service, graph, workers, diagramId, point, pause, cleanup } =
    await studioDebugFixture();
  const { simulationService } = await import('../src/simulation/service');
  const { studioCommand } = await import('../src/storage/studio-commands');
  const { Repository } = await import('../src/storage/repository');
  try {
    await db.settings.put({ key: 'mcp-access', value: 'write' });
    service.setStudioBreakpoints(diagramId, [point]);
    const { id } = await service.startStudio(graph);
    pause.frames[0].locals[0].value = 'visible only while debugging';
    pause.watches = { frameIndex: 0, values: [{ name: 'x + 1', type: 'number', value: '4' }] };
    const [worker] = workers;
    worker.emit({
      kind: 'studio-state',
      state: worker.run!.state(),
      resetRevision: 0,
      debugPause: pause,
    });
    vi.spyOn(simulationService, 'studioView').mockImplementation((key) => service.studioView(key));
    const snapshot = await studioCommand(
      new Repository(db),
      diagramId,
      new URL(`http://browser.local/diagrams/${diagramId}/studio/runs/${id}`),
      'GET',
      undefined,
      {},
      { inspect: vi.fn(), mutate: vi.fn(), transact: vi.fn() },
    );
    expect(snapshot).toMatchObject({ id, status: 'paused' });
    expect(snapshot).not.toHaveProperty('debugPause');
    expect(JSON.stringify(snapshot)).not.toContain('visible only while debugging');
    expect(JSON.stringify(snapshot)).not.toContain('x + 1');
    service.stopStudio(diagramId, id);
    await service.startStudio(graph, { origin: 'api' });
    service.setStudioBreakpoints(diagramId, [{ ...point, line: 2 }]);
    expect(workers[1].commands.map(({ kind }) => kind)).toEqual(['studio-start']);
  } finally {
    await cleanup();
  }
});

it('ends Stop cleanly if a breakpoint arrives while waiting for the worker to pause', async () => {
  const { service, graph, workers, diagramId, point, pause, cleanup } = await studioDebugFixture();
  try {
    service.setStudioBreakpoints(diagramId, [point]);
    const { id } = await service.startStudio(graph);
    const [worker] = workers;
    await service.controlStudio(diagramId, id, { kind: 'studio-play' });
    const post = worker.postMessage.bind(worker);
    vi.spyOn(worker, 'postMessage').mockImplementation((command) => {
      if (command.kind !== 'studio-projection-command') return post(command);
      worker.run!.pause();
      worker.emit({
        kind: 'studio-state',
        state: worker.run!.state(),
        resetRevision: 0,
        debugPause: pause,
      });
      worker.emit({ kind: 'studio-projection-result', requestId: command.requestId });
    });
    const finalize = vi.spyOn(worker.run!, 'finalize');
    await service.controlStudio(diagramId, id, { kind: 'studio-stop' });
    expect(finalize).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
    expect(service.studioView(diagramId)).toBeUndefined();
  } finally {
    await cleanup();
  }
});

it('starts without trusting muted frame code, preserves the saved attachment and requires review again when enabled', async () => {
  const { db, graph, diagramId, service, workers, cleanup, projectOf } =
    await studioPreviewFixture();
  const { resetBehaviorTrust } = await import('../src/behaviors/trust');
  try {
    const project = projectOf(graph)!;
    const definition = {
      id: crypto.randomUUID(),
      name: 'Frame hold',
      version: 4,
      source: 'on frameEntered\n  hold score\nend',
    };
    graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
    project.frameBehaviors = [
      {
        id: crypto.randomUUID(),
        definitionId: definition.id,
        sceneId: project.scenes[0].id,
        frame: 0,
        enabled: true,
        parameters: {},
      },
    ];
    project.disabledScoreEffects = ['frameCode'];
    await db.diagrams.put(graph.diagram);
    resetBehaviorTrust(diagramId);
    const view = await service.startStudio(graph);
    expect(view.project).toEqual(project);
    expect(view.behaviorSources).toBeUndefined();
    workers[0].run!.play();
    workers[0].run!.advance(100);
    expect(workers[0].run!.state().score.position.frame).toBe(1);
    service.stopStudio(diagramId, view.id);
    delete project.disabledScoreEffects;
    await db.diagrams.put(graph.diagram);
    await expect(service.startStudio(graph)).rejects.toMatchObject({
      status: 403,
      code: 'SIMULATION_BEHAVIOR_NOT_APPROVED',
    });
    expect(workers).toHaveLength(1);
  } finally {
    resetBehaviorTrust(diagramId);
    await cleanup();
  }
});

it('rejects a Stage label capture when its linked Chart node moves to another diagram', async () => {
  const { db, graph, diagramId, service, workers, cleanup, projectOf, saveDiagram } =
    await studioPreviewFixture();
  const { newNode } = await import('../src/model/types');
  try {
    const node = newNode(diagramId, { title: 'Linked Chart label' });
    const project = projectOf(graph)!;
    const castId = crypto.randomUUID();
    project.cast = [{ id: castId, name: 'Chart label', content: { kind: 'chartNode' } }];
    project.sprites = [
      {
        id: crypto.randomUUID(),
        castId,
        nodeId: node.id,
        name: 'Chart sprite',
        opacity: 1,
        transform: { xPx: 20, yPx: 20, widthPx: 160, heightPx: 50, rotationRad: 0 },
      },
    ];
    graph.nodes = [node];
    graph.diagram.settings.studio = project;
    await db.diagrams.put(graph.diagram);
    await db.nodes.put(node);

    const run = await service.startStudio(graph);
    expect(run.stageChart.nodeTitles.get(node.id)).toBe(node.title);
    service.stopStudio(diagramId, run.id);
    const other = await saveDiagram('Another Chart');
    await db.nodes.put({ ...node, diagramId: other.diagram.id });

    await expect(service.startStudio(graph)).rejects.toMatchObject({
      status: 409,
      message: 'The saved Studio project changed. Resume from its current revision.',
    });
    expect(workers).toHaveLength(1);
    expect(service.studioView(diagramId)).toBeUndefined();
  } finally {
    await cleanup();
  }
});

it.each(['start timer "blink" every 200 ms', 'set timeout to 100 ms'])(
  'finalizes a sprite-only clock on deliberate Studio Stop (%s)',
  async (action) => {
    const { db, graph, diagramId, service, workers, cleanup, projectOf } =
      await studioPreviewFixture();
    const { approveBehaviorSource, resetBehaviorTrust } = await import('../src/behaviors/trust');
    try {
      const project = projectOf(graph)!;
      const castId = crypto.randomUUID();
      const spriteId = crypto.randomUUID();
      const definition = {
        id: crypto.randomUUID(),
        name: 'Sprite clock',
        version: 4,
        source: `on spriteStep\n  ${action}\nend`,
      };
      graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
      project.cast = [{ id: castId, name: 'Button', content: { kind: 'button', text: 'Start' } }];
      project.sprites = [
        {
          id: spriteId,
          castId,
          name: 'Start',
          opacity: 1,
          transform: { xPx: 20, yPx: 20, widthPx: 160, heightPx: 50, rotationRad: 0 },
        },
      ];
      project.behaviorInstances = [
        {
          id: crypto.randomUUID(),
          spriteId,
          definitionId: definition.id,
          enabled: true,
          parameters: {},
        },
      ];
      await db.diagrams.put(graph.diagram);
      resetBehaviorTrust(diagramId);
      approveBehaviorSource(diagramId, definition);
      const { id } = await service.startStudio(graph);
      const [worker] = workers;
      worker.run!.play();
      worker.run!.advance(0);
      worker.run!.pause();
      worker.ack();
      const before = service.studioView(diagramId)!.state!.behaviors!;
      expect(before.timers?.length || before.inactivity).toBeTruthy();
      const finalize = vi.spyOn(worker.run!, 'finalize');
      await service.controlStudio(diagramId, id, { kind: 'studio-stop' });
      expect(finalize).toHaveBeenCalledOnce();
      expect(worker.terminated).toBe(true);
      expect(service.studioView(diagramId)).toBeUndefined();
    } finally {
      resetBehaviorTrust();
      await cleanup();
    }
  },
);

it('lets authorized Pause and preview supersede automatic Play without ending the input scope', async () => {
  const { graph, diagramId, position, service, workers, cleanup } = await studioPreviewFixture();
  const { StorageError } = await import('../src/model/errors');
  try {
    const run = await service.startStudio(graph, {});
    workers[0].ack();
    const sent = vi.spyOn(workers[0], 'postMessage');
    const inputScope = service.studioControlSignal(diagramId, run.id);
    const automaticPlay = service.studioAutomaticPlaySignal(diagramId, run.id);
    const denied = new StorageError(403, 'Pause access denied.');
    await expect(
      service.controlStudio(diagramId, run.id, { kind: 'studio-pause' }, async () => {
        throw denied;
      }),
    ).rejects.toBe(denied);
    expect(automaticPlay.aborted).toBe(false);
    expect(sent).not.toHaveBeenCalled();

    await service.controlStudio(diagramId, run.id, { kind: 'studio-pause' });
    expect(automaticPlay.aborted).toBe(true);
    await expect(
      service.controlStudio(diagramId, run.id, { kind: 'studio-play' }, undefined, automaticPlay),
    ).rejects.toBe(automaticPlay.reason);
    expect(inputScope.aborted).toBe(false);
    expect(sent.mock.calls).toEqual([
      [
        {
          kind: 'studio-projection-command',
          control: { kind: 'studio-pause' },
          requestId: expect.any(String),
        },
      ],
    ]);

    const afterPause = service.studioAutomaticPlaySignal(diagramId, run.id);
    expect(afterPause.aborted).toBe(false);
    await service.controlStudio(diagramId, run.id, { kind: 'studio-preview', position });
    expect(afterPause.aborted).toBe(true);
    expect(inputScope.aborted).toBe(false);
    expect(service.studioView(diagramId)?.state?.preview?.position).toEqual(position);
  } finally {
    await cleanup();
  }
});

it('keeps the original Score preview through worker failure and transfers its lease after a confirmed start', async () => {
  const {
    db,
    service,
    workers,
    graph,
    diagramId,
    position,
    pausedPreview,
    cleanup,
    requests,
    held,
    projectOf,
  } = await studioPreviewFixture();
  try {
    const project = projectOf(graph)!;
    project.physics = { id: crypto.randomUUID(), gravityMps2: 0, pixelsPerMetre: 100 };
    project.bodies = [];
    await db.diagrams.put(graph.diagram);
    const old = await pausedPreview();
    const previousWorker = workers[0];
    expect(old.state?.preview?.position).toEqual(position);
    expect(requests).toHaveLength(2); // The run lock and its paused marker.
    const originalLocks = [...held];
    const saved = structuredClone(graph);
    saved.diagram.version++;
    // Viewport and new scenario choices leave the captured Stage and Score preview equivalent.
    saved.diagram.settings.viewport = { x: 90, y: 120, zoom: 2 };
    const physicsScenario = { id: crypto.randomUUID(), name: 'Empty world', initialBodyIds: [] };
    projectOf(saved)!.physicsScenarios = [physicsScenario];
    await db.diagrams.put(saved.diagram);
    const request = { runId: old.id, snapshotId: old.snapshotId };
    const options = {
      baseVersion: saved.diagram.version,
      start: position,
      physicsScenarioId: physicsScenario.id,
    };
    const first = service.startStudioFromPreview(saved, options, request);
    const failed = expect(first).rejects.toMatchObject({ status: 500, message: 'Worker failed.' });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    expect(service.studioView(diagramId)).toBe(old);
    workers[1].emit({ kind: 'error', message: 'Worker failed.' });
    await failed;
    expect(workers[1].terminated).toBe(true);
    expect(previousWorker.terminated).toBe(false);
    expect(service.studioView(diagramId)).toBe(old);
    expect([...held]).toEqual(originalLocks);

    const observed: string[] = [];
    const unsubscribe = service.subscribe(() =>
      observed.push(service.studioView(diagramId)?.id ?? 'none'),
    );
    const second = service.startStudioFromPreview(saved, options, request);
    await vi.waitFor(() => expect(workers).toHaveLength(3));
    expect(observed).toEqual([]);
    expect(service.studioView(diagramId)).toBe(old);
    workers[2].ack();
    const replacement = await second;
    unsubscribe();
    expect(replacement.id).not.toBe(old.id);
    expect(replacement.diagramVersion).toBe(saved.diagram.version);
    expect(replacement.physicsScenarioId).toBe(physicsScenario.id);
    expect(replacement.state).toMatchObject({
      status: 'paused',
      tick: 0,
      score: { position, started: false },
      physics: { tick: 0, bodies: [] },
    });
    expect(replacement.state?.preview).toBeUndefined();
    expect(observed).toEqual([replacement.id]);
    expect(previousWorker.terminated).toBe(true);
    expect(workers[2].terminated).toBe(false);
    expect(requests).toHaveLength(2);
    expect([...held]).toEqual(originalLocks);
    expect(await db.graph(diagramId)).toEqual(saved);
  } finally {
    await cleanup();
  }
});

it('never publishes an idle preview candidate that is cancelled before worker confirmation', async () => {
  const { service, workers, graph, diagramId, position, cleanup, held } =
    await studioPreviewFixture();
  try {
    const abort = new AbortController();
    const options = { baseVersion: graph.diagram.version, start: position };
    const start = service.startStudioFromPreview(graph, options, { signal: abort.signal });
    const cancelled = expect(start).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    expect(service.studioView(diagramId)).toBeUndefined();
    await expect(service.settleBeforeAppUpdate()).rejects.toThrow();
    abort.abort();
    await cancelled;
    workers[0].ack();
    expect(workers[0].terminated).toBe(true);
    expect(service.studioView(diagramId)).toBeUndefined();
    await vi.waitFor(() => expect(held.size).toBe(0));
    await expect(service.settleBeforeAppUpdate()).resolves.toBeUndefined();

    const retry = service.startStudioFromPreview(graph, options, {});
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    expect(service.studioView(diagramId)).toBeUndefined();
    workers[1].ack();
    await expect(retry).resolves.toMatchObject({
      state: { status: 'paused', score: { position } },
    });
  } finally {
    await cleanup();
  }
});

it('does not restart an obsolete completed Score boundary or editor request', async () => {
  const { graph, diagramId, service, workers, cleanup } = await studioPreviewFixture();
  const { StudioAutomaticPlayInterrupted } = await import('../src/simulation/service');
  try {
    await service.startStudio(graph, { durationSeconds: 0.1 });
    const [worker] = workers;
    worker.run!.play();
    worker.run!.advance(worker.run!.horizonTick);
    worker.ack();
    const completed = service.studioView(diagramId)!;
    expect(completed.state?.status).toBe('completed');

    const token = { snapshotId: completed.snapshotId, resetRevision: completed.resetRevision };
    await expect(
      service.restartCompletedStudio(diagramId, completed.id, { ...token, isCurrent: () => false }),
    ).rejects.toBeInstanceOf(StudioAutomaticPlayInterrupted);
    expect(service.studioView(diagramId)).toBe(completed);

    await service.controlStudio(diagramId, completed.id, { kind: 'studio-reset' });
    const reset = service.studioView(diagramId)!;
    expect(reset).toMatchObject({ resetRevision: 1, state: { status: 'paused', tick: 0 } });
    await expect(
      service.restartCompletedStudio(diagramId, completed.id, { ...token, isCurrent: () => true }),
    ).rejects.toBeInstanceOf(StudioAutomaticPlayInterrupted);
    expect(service.studioView(diagramId)).toBe(reset);
    expect(workers).toHaveLength(1);
  } finally {
    await cleanup();
  }
});

it('guards Score inputs until Reset is published and rejects an old observed generation', async () => {
  const { graph, diagramId, service, workers, cleanup } = await studioPreviewFixture();
  try {
    await service.startStudio(graph);
    const [worker] = workers;
    const original = service.studioView(diagramId)!;
    let heldReset: StudioWorkerCommand | undefined;
    const post = vi.spyOn(worker, 'postMessage').mockImplementationOnce((command) => {
      heldReset = command;
    });
    await service.controlStudio(diagramId, original.id, { kind: 'studio-reset' });
    expect(heldReset).toMatchObject({ kind: 'studio-reset', resetRevision: 1 });
    expect(service.studioView(diagramId)).toBe(original);
    const input = {
      kind: 'studio-input',
      intent: { kind: 'signal', signal: 'continue', arrivalOrdinal: 1 },
    } as const;
    const next = { kind: 'studio-input', intent: { kind: 'next' } } as const;
    const observed = { scoreResetRevision: original.resetRevision };
    const signal = () =>
      service.controlStudio(diagramId, original.id, input, undefined, undefined, observed);
    await expect(signal()).rejects.toMatchObject({ status: 409 });
    await expect(service.controlStudio(diagramId, original.id, next)).rejects.toMatchObject({
      status: 409,
    });
    expect(post).toHaveBeenCalledTimes(1);

    worker.postMessage(heldReset!);
    expect(service.studioView(diagramId)?.resetRevision).toBe(1);
    await expect(signal()).rejects.toMatchObject({ status: 409 });
    await expect(
      service.controlStudio(diagramId, original.id, next, undefined, undefined, observed),
    ).rejects.toMatchObject({ status: 409 });
    expect(post).toHaveBeenCalledTimes(2);
    await service.controlStudio(diagramId, original.id, input, undefined, undefined, {
      scoreResetRevision: 1,
    });
    expect(post).toHaveBeenLastCalledWith({
      kind: 'studio-score-command',
      requestId: expect.any(String),
      intent: input.intent,
    });
    expect(service.studioView(diagramId)?.state?.pendingInputs).toBe(1);
  } finally {
    await cleanup();
  }
});

it('validates a Score marker against the live capture before dispatching Go to marker', async () => {
  const { db, graph, diagramId, position, service, workers, cleanup, projectOf } =
    await studioPreviewFixture();
  try {
    const marker = { id: crypto.randomUUID(), name: 'Captured', ...position };
    projectOf(graph)!.markers = [marker];
    await db.diagrams.put(graph.diagram);
    await service.startStudio(graph);
    const [worker] = workers;
    const original = service.studioView(diagramId)!;
    const post = vi.spyOn(worker, 'postMessage');
    await expect(
      service.controlStudio(diagramId, original.id, {
        kind: 'studio-input',
        intent: { kind: 'goto', markerId: crypto.randomUUID() },
      }),
    ).rejects.toMatchObject({
      status: 422,
      message: 'Choose a marker captured by this Studio run.',
    });
    expect(post).not.toHaveBeenCalled();
    expect(service.studioView(diagramId)).toBe(original);
    const intent = { kind: 'goto', markerId: marker.id } as const;
    await service.controlStudio(diagramId, original.id, { kind: 'studio-input', intent });
    expect(post).toHaveBeenCalledWith({
      kind: 'studio-score-command',
      requestId: expect.any(String),
      intent,
    });
    expect(service.studioView(diagramId)?.state?.pendingInputs).toBe(1);
  } finally {
    await cleanup();
  }
});

it('keeps the Ready Score run and its lease when Reset supersedes a new start', async () => {
  const { db, graph, diagramId, position, service, workers, cleanup, requests, held, projectOf } =
    await studioPreviewFixture();
  try {
    const markerId = crypto.randomUUID();
    projectOf(graph)!.markers = [{ id: markerId, name: 'Later', ...position }];
    await db.diagrams.put(graph.diagram);
    await service.startStudio(graph);
    workers[0].ack();
    const original = service.studioView(diagramId)!;
    const ownership = [...held];
    const input = { start: { markerId } };
    const ready = {
      runId: original.id,
      snapshotId: original.snapshotId,
      resetRevision: original.resetRevision,
      isCurrent: () => true,
    };
    const start = service.startStudioFromReady(graph, input, ready);
    const cancelled = expect(start).rejects.toMatchObject({ status: 409 });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    expect(service.studioView(diagramId)).toBe(original);
    await service.controlStudio(diagramId, original.id, { kind: 'studio-reset' });
    await cancelled;
    workers[1].ack();
    const reset = service.studioView(diagramId)!;
    expect(reset).toMatchObject({
      id: original.id,
      resetRevision: original.resetRevision + 1,
      state: { tick: 0, score: { started: false, position: { frame: 0 } } },
    });
    expect(workers.map(({ terminated }) => terminated)).toEqual([false, true]);
    expect(requests).toEqual(ownership);
    expect([...held]).toEqual(ownership);

    await expect(
      service.startStudioFromReady(graph, input, { ...ready, snapshotId: reset.snapshotId }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('Ready Score run changed'),
    });
    await service.controlStudio(diagramId, original.id, {
      kind: 'studio-input',
      intent: { kind: 'signal', signal: 'queued at Ready' },
    });
    const queued = service.studioView(diagramId)!;
    await expect(
      service.startStudioFromReady(graph, input, {
        ...ready,
        snapshotId: queued.snapshotId,
        resetRevision: queued.resetRevision,
      }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('queued input') });
    expect(service.studioView(diagramId)).toBe(queued);
    expect(queued.state?.pendingInputs).toBe(1);
    expect(workers).toHaveLength(2);
  } finally {
    await cleanup();
  }
});

it.each(['play', 'reset', 'preview', 'signal'] as const)(
  'keeps the Ready run when an earlier %s is still inside the worker transport',
  async (kind) => {
    const { graph, diagramId, position, service, workers, cleanup } = await studioPreviewFixture();
    try {
      await service.startStudio(graph);
      const [worker] = workers;
      worker.ack();
      const old = service.studioView(diagramId)!;
      const token = { runId: old.id, snapshotId: old.snapshotId, resetRevision: old.resetRevision };
      let held: StudioWorkerCommand | undefined;
      vi.spyOn(worker, 'postMessage').mockImplementationOnce((command) => {
        held = command;
      });
      const caller = new AbortController();
      const command = {
        play: { kind: 'studio-play' },
        reset: { kind: 'studio-reset' },
        preview: { kind: 'studio-preview', position },
        signal: { kind: 'studio-input', intent: { kind: 'signal', signal: 'still queued' } },
      } as const;
      const control = service.controlStudio(
        diagramId,
        old.id,
        command[kind],
        undefined,
        caller.signal,
      );
      await vi.waitFor(() => expect(held).toBeDefined());
      if (kind === 'signal') {
        // Canceling the caller's wait cannot take back the command already sent to the worker.
        const stoppedWaiting = expect(control).rejects.toMatchObject({ name: 'AbortError' });
        caller.abort();
        await stoppedWaiting;
      }
      await expect(
        service.startStudioFromReady(graph, { start: position }, token),
      ).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining('pending Studio control'),
      });
      expect(service.studioView(diagramId)).toBe(old);
      expect(workers).toHaveLength(1);
      worker.postMessage(held!);
      if (kind !== 'signal') await control;
      const current = service.studioView(diagramId)!;
      expect(current.id).toBe(old.id);
      if (kind === 'play') expect(current.state?.status).toBe('running');
      if (kind === 'reset') expect(current.resetRevision).toBe(old.resetRevision + 1);
      if (kind === 'preview') expect(current.state?.preview?.position).toEqual(position);
      if (kind === 'signal') expect(current.state?.pendingInputs).toBe(1);
    } finally {
      await cleanup();
    }
  },
);

it('rejects stale captured sources and rechecks the saved revision after candidate acknowledgement', async () => {
  const { db, service, workers, graph, diagramId, position, pausedPreview, cleanup } =
    await studioPreviewFixture();
  try {
    const old = await pausedPreview();
    const request = { runId: old.id, snapshotId: old.snapshotId };
    const renamed = structuredClone(graph);
    renamed.diagram.name = 'Different Stage title';
    renamed.diagram.version++;
    await db.diagrams.put(renamed.diagram);
    await expect(
      service.startStudioFromPreview(
        renamed,
        { baseVersion: renamed.diagram.version, start: position },
        request,
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('Studio or Stage content changed'),
    });
    expect(workers).toHaveLength(1);

    const saved = structuredClone(graph);
    saved.diagram.version = renamed.diagram.version + 1;
    await db.diagrams.put(saved.diagram);
    const authorize = vi.fn(async () => {});
    const start = service.startStudioFromPreview(
      saved,
      { baseVersion: saved.diagram.version, start: position, beforeWrite: authorize },
      request,
    );
    const stale = expect(start).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('saved Studio revision changed'),
    });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    const latest = structuredClone(saved);
    latest.diagram.version++;
    latest.diagram.settings.viewport = { x: 45, y: 120, zoom: 2 };
    await db.diagrams.put(latest.diagram);
    workers[1].ack();
    await stale;
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(service.studioView(diagramId)).toBe(old);
    expect(workers[0].terminated).toBe(false);
    expect(workers[1].terminated).toBe(true);

    let current = true;
    const superseded = service.startStudioFromPreview(
      latest,
      { baseVersion: latest.diagram.version, start: position },
      { ...request, isCurrent: () => current },
    );
    const cancelled = expect(superseded).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('cancelled'),
    });
    await vi.waitFor(() => expect(workers).toHaveLength(3));
    workers[2].ack();
    current = false;
    await cancelled;
    expect(service.studioView(diagramId)).toBe(old);
    expect(workers[2].terminated).toBe(true);
  } finally {
    await cleanup();
  }
});

it.each([
  { revoked: 'authorization callback', expectedChecks: 2, message: 'Original request revoked.' },
  { revoked: 'originating signal', expectedChecks: 2, message: 'Original request revoked.' },
  { revoked: 'saved write access', expectedChecks: 1, message: 'requires Read + write' },
] as const)(
  'keeps the UI preview when an API replacement loses $revoked',
  async ({ revoked, expectedChecks, message }) => {
    const {
      db,
      service,
      workers,
      graph,
      diagramId,
      position,
      pausedPreview,
      cleanup,
      requests,
      held,
    } = await studioPreviewFixture();
    const { StorageError } = await import('../src/model/errors');
    try {
      await db.settings.put({ key: 'mcp-access', value: 'write' });
      const ordinaryCheck = vi.fn(async () => {});
      const old = await pausedPreview(ordinaryCheck);
      expect(ordinaryCheck).toHaveBeenCalledTimes(1);
      const originalLocks = [...held];
      const original = new AbortController();
      const denial = new StorageError(403, 'Original request revoked.');
      const authorize = vi.fn(async () => {
        if (authorize.mock.calls.length !== 2) return;
        if (revoked === 'authorization callback') throw denial;
        if (revoked === 'originating signal') original.abort(denial);
      });
      const start = service.startStudioFromPreview(
        graph,
        {
          baseVersion: graph.diagram.version,
          start: position,
          origin: 'api',
          beforeWrite: authorize,
        },
        { runId: old.id, snapshotId: old.snapshotId, signal: original.signal },
      );
      const rejected = expect(start).rejects.toMatchObject({
        status: 403,
        message: expect.stringContaining(message),
      });
      await vi.waitFor(() => expect(workers).toHaveLength(2));
      expect(authorize).toHaveBeenCalledTimes(1);
      if (revoked === 'saved write access')
        await db.settings.put({ key: 'mcp-access', value: 'read' });
      workers[1].ack();
      await rejected;
      expect(authorize).toHaveBeenCalledTimes(expectedChecks);
      expect(service.studioView(diagramId)).toBe(old);
      expect(workers.map(({ terminated }) => terminated)).toEqual([false, true]);
      expect(requests).toEqual(originalLocks);
      expect([...held]).toEqual(originalLocks);
    } finally {
      await cleanup();
    }
  },
);

it('disposes a worker missing its startup acknowledgement and keeps the old preview', async () => {
  const { service, workers, graph, diagramId, position, pausedPreview, cleanup } =
    await studioPreviewFixture();
  try {
    const old = await pausedPreview();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const start = service.startStudioFromPreview(
      graph,
      { baseVersion: graph.diagram.version, start: position },
      { runId: old.id, snapshotId: old.snapshotId },
    );
    const timedOut = expect(start).rejects.toMatchObject({ status: 504 });
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(10_000);
    await timedOut;
    workers[1].ack();
    expect(workers[1].terminated).toBe(true);
    expect(workers[0].terminated).toBe(false);
    expect(service.studioView(diagramId)).toBe(old);
  } finally {
    vi.useRealTimers();
    await cleanup();
  }
});

it('ends an unresponsive Studio replay, rejects overlap and ignores a late result after Reset', async () => {
  const { graph, service, workers, diagramId, cleanup } = await studioPreviewFixture();
  try {
    const { id } = await service.startStudio(graph);
    const [worker] = workers;
    worker.run!.play();
    worker.run!.advance(100);
    worker.run!.pause();
    worker.ack();
    const before = service.studioView(diagramId);
    const commands = vi.spyOn(worker, 'postMessage');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const replay = () => service.controlStudio(diagramId, id, { kind: 'studio-replay' });

    const timedOut = expect(replay()).rejects.toMatchObject({ status: 504 });
    await vi.waitFor(() =>
      expect(commands).toHaveBeenCalledWith({
        kind: 'studio-replay',
        requestId: '1',
        reportProgress: true,
      }),
    );
    await expect(replay()).rejects.toMatchObject({ status: 409 });
    await vi.advanceTimersByTimeAsync(29_000);
    worker.emit({ kind: 'studio-replay-progress', requestId: '1' });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(commands).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    await timedOut;
    expect(commands).toHaveBeenLastCalledWith({ kind: 'studio-replay-cancel', requestId: '1' });
    expect(service.studioView(diagramId)).toBe(before);

    const interrupted = expect(replay()).rejects.toMatchObject({ status: 409 });
    await vi.waitFor(() =>
      expect(commands).toHaveBeenLastCalledWith({
        kind: 'studio-replay',
        requestId: '2',
        reportProgress: true,
      }),
    );
    await service.controlStudio(diagramId, id, { kind: 'studio-reset' });
    await interrupted;
    expect(commands.mock.calls.map(([command]) => command.kind).slice(-2)).toEqual([
      'studio-replay-cancel',
      'studio-reset',
    ]);
    worker.emit({
      kind: 'studio-replay-result',
      requestId: '2',
      verification: { version: 1, tick: 100, commandCount: 2, inputCount: 0 },
    });
    expect(service.studioView(diagramId)).toMatchObject({ id, state: { tick: 0 } });
    expect(service.studioView(diagramId)?.lastReplay).toBeUndefined();
    expect(worker.terminated).toBe(false);
  } finally {
    vi.useRealTimers();
    await cleanup();
  }
});

it('counts a hidden preview startup against the worker limit and cancels it when the old preview is changed', async () => {
  const { service, workers, graph, diagramId, position, pausedPreview, cleanup, saveDiagram } =
    await studioPreviewFixture();
  try {
    const old = await pausedPreview();
    await service.startStudio(await saveDiagram('Second'));
    await service.startStudio(await saveDiagram('Third'));
    const fourth = await saveDiagram('Fourth');
    const options = { baseVersion: graph.diagram.version, start: position };
    const start = service.startStudioFromPreview(graph, options, {
      runId: old.id,
      snapshotId: old.snapshotId,
    });
    const cancelled = expect(start).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('cancelled'),
    });
    await vi.waitFor(() => expect(workers).toHaveLength(4));
    await expect(service.startStudio(fourth)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('At most 4'),
    });
    await expect(
      service.controlStudio(diagramId, old.id, {
        kind: 'studio-input',
        intent: { kind: 'next' },
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Leave the Score preview before sending live Score commands.',
    });
    expect(workers[3].terminated).toBe(false);
    expect(service.studioView(diagramId)).toEqual(old);
    await service.controlStudio(diagramId, old.id, { kind: 'studio-leave-preview' });
    await cancelled;
    expect(service.studioView(diagramId)?.id).toBe(old.id);
    expect(service.studioView(diagramId)?.state?.preview).toBeUndefined();
    expect(workers[0].terminated).toBe(false);
    expect(workers[3].terminated).toBe(true);
    await expect(service.startStudio(fourth)).resolves.toMatchObject({
      diagramId: fourth.diagram.id,
    });
  } finally {
    await cleanup();
  }
});

it('omits Message history from run snapshots and returns only the requested trial output', async () => {
  const { db, graph, diagramId, service, workers, cleanup, projectOf } =
    await studioPreviewFixture();
  const { approveBehaviorSource, resetBehaviorTrust } = await import('../src/behaviors/trust');
  const { simulationService } = await import('../src/simulation/service');
  const { studioCommand } = await import('../src/storage/studio-commands');
  const { Repository } = await import('../src/storage/repository');
  try {
    await db.settings.put({ key: 'mcp-access', value: 'read' });
    const definition = {
      id: crypto.randomUUID(),
      name: 'Frame log',
      version: 4,
      source: 'on startMovie\n  put "Hej"\nend\non moviePrepared\n  put "earlier"\nend',
    };
    graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
    projectOf(graph)!.movieBehaviors = [
      { id: crypto.randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
    ];
    await db.diagrams.put(graph.diagram);
    resetBehaviorTrust(diagramId);
    approveBehaviorSource(diagramId, definition);
    await service.startStudio(graph);
    workers[0].run!.play();
    workers[0].run!.advance(0);
    workers[0].run!.pause();
    workers[0].ack();
    const run = service.studioView(diagramId)!;
    const live = run.state!.behaviors!;
    expect(live.output?.map(({ text }) => text)).toEqual(['earlier', 'Hej']);
    vi.spyOn(simulationService, 'studioView').mockReturnValue(run);
    const request = (path: string, data?: unknown) =>
      studioCommand(
        new Repository(db),
        diagramId,
        new URL(`http://browser.local/diagrams/${diagramId}/studio/${path}`),
        data ? 'POST' : 'GET',
        data,
        {},
        { inspect: vi.fn(), mutate: vi.fn(), transact: vi.fn() },
      );
    const snapshot = await request(`runs/${run.id}`);
    expect(snapshot).not.toHaveProperty('state.behaviors.output');
    expect(snapshot).toMatchObject({ state: { behaviors: { trace: live.trace } } });
    const traceIndex = live.trace.findIndex(({ event }) => event.kind === 'movieStarted');
    const source = { kind: 'captured', runId: run.id, snapshotId: run.snapshotId, traceIndex };
    const trial = await request('behavior-trials', { source });
    expect(trial).toMatchObject({
      result: { ok: true, effects: [], output: [{ line: 2, column: 3, text: 'Hej' }] },
    });
    expect(trial).not.toHaveProperty('result.outputTruncated');
    expect(live.output?.map(({ text }) => text)).toEqual(['earlier', 'Hej']);
  } finally {
    resetBehaviorTrust();
    await cleanup();
  }
});

it('omits local trail history from bridge run snapshots without changing the Stage state', async () => {
  const { db, service, workers, cleanup, projectOf } = await studioPreviewFixture();
  const { createStudioOrbitLightsExample } = await import('../src/studio/orbit-lights-example');
  const { stageFrameExportAt } = await import('../src/studio/stage-projection');
  const { applyStudioBridgeCommands } = await import('../src/studio/bridge-commands');
  const { simulationService } = await import('../src/simulation/service');
  const { studioCommand } = await import('../src/storage/studio-commands');
  const { Repository } = await import('../src/storage/repository');
  try {
    await db.settings.put({ key: 'mcp-access', value: 'write' });
    const source = createStudioOrbitLightsExample('Trails');
    const spriteId = projectOf(source)!.sprites.find(({ name }) => name === 'Cobalt')!.id;
    const { graph } = applyStudioBridgeCommands(source, {
      baseVersion: source.diagram.version,
      actions: [{ type: 'sprite.update', spriteId, changes: { trails: true } }],
    });
    const diagramId = graph.diagram.id;
    await db.diagrams.put(graph.diagram);
    await service.startStudio(graph);
    workers[0].run!.play();
    workers[0].run!.advance(200);
    workers[0].run!.pause();
    workers[0].ack();
    const run = service.studioView(diagramId)!;
    const { trails, ...state } = run.state!;
    expect(trails).toMatchObject([{ spriteId }]);
    vi.spyOn(simulationService, 'studioView').mockReturnValue(run);
    const result = await studioCommand(
      new Repository(db),
      diagramId,
      new URL(`http://browser.local/diagrams/${diagramId}/studio/runs/${run.id}`),
      'GET',
      undefined,
      {},
      { inspect: vi.fn(), mutate: vi.fn(), transact: vi.fn() },
    );
    expect(result).toMatchObject({ snapshotId: run.snapshotId, state });
    expect(result).not.toHaveProperty('state.trails');
    const snapshot = { kind: 'run', run } as const;
    expect(stageFrameExportAt(graph, snapshot).trails).toEqual(trails);
    expect(stageFrameExportAt(graph, snapshot, false).trails).toBeUndefined();
    expect(
      stageFrameExportAt(graph, { kind: 'saved', position: state.score.position }).trails,
    ).toBeUndefined();
    expect(run.state!.trails).toBe(trails);
  } finally {
    await cleanup();
  }
});

it('scopes a bridge signal to the published wait occurrence and keeps unscoped signals compatible', async () => {
  const { db, service, workers, graph, diagramId, position, cleanup, projectOf } =
    await studioPreviewFixture();
  const { simulationService } = await import('../src/simulation/service');
  const { studioCommand } = await import('../src/storage/studio-commands');
  const { Repository } = await import('../src/storage/repository');
  const { sceneId } = position;
  const markerId = crypto.randomUUID();
  const cueId = crypto.randomUUID();
  try {
    const project = projectOf(graph)!;
    graph.diagram.settings.studio = {
      ...project,
      markers: [{ id: markerId, sceneId, frame: 0, name: 'Return to wait' }],
      cues: [{ id: cueId, sceneId, frame: 0, action: { kind: 'wait', signal: 'continue' } }],
    };
    await db.diagrams.put(graph.diagram);
    await db.settings.put({ key: 'mcp-access', value: 'write' });
    const { id } = await service.startStudio(graph);
    vi.spyOn(simulationService, 'studioView').mockImplementation(service.studioView.bind(service));
    vi.spyOn(simulationService, 'controlStudio').mockImplementation(
      service.controlStudio.bind(service),
    );
    const repo = new Repository(db);
    const transactions = { inspect: vi.fn(), mutate: vi.fn(), transact: vi.fn() };
    const base = `http://browser.local/diagrams/${diagramId}/studio/runs/${id}`;
    const send = (payload: unknown) =>
      studioCommand(
        repo,
        diagramId,
        new URL(`${base}/controls`),
        'POST',
        payload,
        {},
        transactions,
      );
    const worker = workers[0];
    const step = (tick: number) => {
      worker.run!.play();
      worker.run!.advance(tick);
      worker.run!.pause();
      worker.ack();
      return worker.run!.state();
    };
    const [first] = step(0).score.waits;
    expect(first).toMatchObject({ cueId, arrivalOrdinal: 1 });
    await send({ kind: 'goto', markerId });
    const [second] = step(1).score.waits;
    expect(second).toEqual({ ...first, arrivalOrdinal: 2 });
    for (const arrivalOrdinal of [0, -1, 1.5, '2', null, Number.MAX_SAFE_INTEGER + 1])
      await expect(
        send({ kind: 'signal', signal: 'continue', arrivalOrdinal }),
      ).rejects.toMatchObject({ status: 422 });
    expect(worker.run!.state().pendingInputs).toBe(0);

    await send({ kind: 'signal', signal: 'continue', arrivalOrdinal: first.arrivalOrdinal });
    const ignored = step(2);
    expect(ignored.score.waits).toEqual([second]);
    expect(ignored.trace.at(-1)).toMatchObject({
      kind: 'signal',
      outcome: 'ignored',
      arrivalOrdinal: 2,
    });
    expect(ignored.inputs.at(-1)?.intent).toEqual({
      kind: 'signal',
      signal: 'continue',
      arrivalOrdinal: 1,
    });

    await send({ kind: 'signal', signal: 'continue', arrivalOrdinal: second.arrivalOrdinal });
    const matched = step(3);
    expect(matched.score.waits).toEqual([]);
    expect(matched.trace.at(-1)).toMatchObject({ kind: 'signal', outcome: 'matched', cueId });

    await send({ kind: 'goto', markerId });
    expect(step(4).score.waits).toEqual([{ ...first, arrivalOrdinal: 3 }]);
    await send({ kind: 'signal', signal: 'continue' });
    const unscoped = step(5);
    expect(unscoped.score.waits).toEqual([]);
    expect(unscoped.trace.at(-1)).toMatchObject({ kind: 'signal', outcome: 'matched', cueId });
    expect(unscoped.inputs.at(-1)?.intent).toEqual({ kind: 'signal', signal: 'continue' });
    expect(transactions.mutate).not.toHaveBeenCalled();
  } finally {
    await cleanup();
  }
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
