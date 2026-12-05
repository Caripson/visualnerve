import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveBehaviorSource,
  retainBehaviorTrust,
  resetBehaviorTrust,
  revokeBehaviorSource,
} from '../src/behaviors/trust';
import { collaborationPermissions } from '../src/collaboration/access';
import { WorkspaceDatabase } from '../src/storage/database';
import { blankGraph, type Graph } from '../src/model/types';
import {
  SimulationService,
  simulationRuntimeLimits,
  type SimulationRunInfo,
} from '../src/simulation/service';
import { SimulationRunStore } from '../src/simulation/run-store';
import { createBasicModel } from '../src/simulation/examples';
import { SimulationEngine } from '../src/simulation/engine';
import { createSimulationGraph } from '../src/simulation/document';
import { captureSimulationBehaviors } from '../src/simulation/behaviors';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { createBehaviorDemo } from '../src/behaviors/demo';
import { Repository } from '../src/storage/repository';
import { simulationCommand } from '../src/storage/simulation-commands';
import { assertMcpAccess } from '../src/integration/access';
import { bridgeError } from '../src/integration/bridge';
import type { WorkspaceStorage } from '../src/storage/contracts';
import type { WorkerCommand, WorkerUpdate } from '../src/simulation/protocol';
import type {
  SimulationBehaviorSnapshot,
  SimulationModel,
  SimulationState,
} from '../src/simulation/types';

vi.mock('../src/behaviors/feature', () => ({ behaviorsEnabled: true }));

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage?: (event: MessageEvent<WorkerUpdate>) => void;
  onerror?: (event: ErrorEvent) => void;
  commands: WorkerCommand[] = [];
  terminated = false;
  engine?: SimulationEngine;
  constructor() {
    MockWorker.instances.push(this);
  }
  postMessage(command: WorkerCommand) {
    this.commands.push(structuredClone(command));
    if (command.kind === 'start')
      this.engine = new SimulationEngine(command.model, command.options);
    else if (command.kind === 'closeReserve') {
      queueMicrotask(() => {
        const closed = this.engine!.closeReserveSlot(command.nodeId);
        this.emit({
          kind: 'state',
          state: this.engine!.state(),
          reserveClose: { requestId: command.requestId, command: closed },
        });
      });
    } else if (command.kind === 'seek' && command.reserveCloses) {
      const start = this.commands[0];
      if (start.kind === 'start')
        this.engine = new SimulationEngine(start.model, start.options, command.reserveCloses);
    } else if (['pause', 'resume', 'stop'].includes(command.kind)) {
      queueMicrotask(() => {
        const state = this.engine!.state();
        state.status =
          command.kind === 'pause' ? 'paused' : command.kind === 'resume' ? 'running' : 'stopped';
        this.emit({
          kind: 'state',
          state,
          ...(command.kind === 'stop'
            ? { result: { ...this.engine!.result(), status: 'stopped' } }
            : {}),
        });
      });
    }
  }
  emit(update: WorkerUpdate) {
    if (!this.terminated)
      this.onmessage?.({ data: structuredClone(update) } as MessageEvent<WorkerUpdate>);
  }
  terminate() {
    this.terminated = true;
  }
  finish() {
    this.engine!.advance(this.engine!.options.durationSeconds);
    this.emit({ kind: 'state', state: this.engine!.state(), result: this.engine!.result() });
  }
}
let db: WorkspaceDatabase, service: SimulationService, diagramId: string, model: SimulationModel;
beforeEach(async () => {
  MockWorker.instances = [];
  vi.stubGlobal('Worker', MockWorker);
  db = new WorkspaceDatabase(`simulation-runtime-${crypto.randomUUID()}`);
  await db.open();
  await db.settings.bulkPut([
    { key: 'storage-consent', value: true },
    { key: 'mcp-access', value: 'write' },
  ]);
  const graph = blankGraph('Simulation', 'process-simulator');
  await db.diagrams.put(graph.diagram);
  diagramId = graph.diagram.id;
  model = createBasicModel({ particles: 1 });
  service = new SimulationService(db);
});
afterEach(async () => {
  service.dispose();
  resetBehaviorTrust();
  await db.delete();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const latest = () => MockWorker.instances[MockWorker.instances.length - 1];

function behaviorFixture(): SimulationBehaviorSnapshot {
  const nodeId = model.nodes.find((node) => node.type === 'work')!.id;
  return {
    definitions: [
      {
        id: 'notice',
        name: 'Queue notice',
        version: 1,
        source:
          'parameter receiver as node\non queueChanged\n  send "notice" to node receiver\nend',
      },
    ],
    bindings: [{ id: 'watch', definitionId: 'notice', nodeId, parameters: { receiver: nodeId } }],
  };
}

function externalCommands(repo: Repository, graphId: string) {
  return async <T>(
    suffix: string,
    method = 'GET',
    data?: unknown,
    beforeWrite?: (scope: WorkspaceStorage) => Promise<void>,
  ) => {
    const path = `/diagrams/${graphId}/simulation${suffix}`;
    const access = (await db.settings.get('mcp-access'))?.value as 'off' | 'read' | 'write';
    assertMcpAccess(access, path, method);
    const url = new URL(path, 'http://local');
    return simulationCommand(
      repo,
      graphId,
      url.pathname.split('/').filter(Boolean),
      url,
      method,
      data,
      async (scope) => {
        await beforeWrite?.(scope);
        const access = (await scope.settings.get('mcp-access'))?.value as 'off' | 'read' | 'write';
        assertMcpAccess(access, path, method);
      },
      service,
    ) as Promise<T>;
  };
}

describe('Process Simulator shared runtime', () => {
  it('uses the same saved scenario, seed, metrics and ordered decisions through the API and UI', async () => {
    const repo = new Repository(db);
    const imported = await repo.importGraph(createBehaviorDemo('behaviors-cashier'));
    const id = imported.diagram.id;
    const { definitions, bindings } = getBehaviorLibrary(imported);
    const request = externalCommands(repo, id);
    const [watch] = bindings;
    const graph = await request<Graph>('/scenarios', 'POST', {
      baseVersion: imported.diagram.version,
      value: {
        id: 'on',
        name: 'Assisted',
        overrides: { behaviors: { [watch.id]: { parameters: { threshold: 14 } } } },
      },
    });
    expect(await request('/scenarios/on')).toMatchObject({
      overrides: { behaviors: { [watch.id]: { parameters: { threshold: 14 } } } },
    });
    const options = { seed: 42, durationSeconds: 75, animated: false, scenarioId: 'on' };
    await expect(
      request('/runs', 'POST', { ...options, behaviors: { definitions, bindings } }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      request('/runs', 'POST', { ...options, behaviorsEnabled: 'true' }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      request('/runs', 'POST', { ...options, behaviorsEnabled: true }),
    ).rejects.toMatchObject({ status: 403, code: 'SIMULATION_BEHAVIOR_NOT_APPROVED' });
    expect(MockWorker.instances).toHaveLength(0);

    resetBehaviorTrust(id);
    for (const definition of definitions) approveBehaviorSource(id, definition);
    const enabled = await request<SimulationRunInfo>('/runs', 'POST', {
      ...options,
      behaviorsEnabled: true,
    });
    latest().finish();
    const enabledRecord = await request<SimulationRunInfo>(`/runs/${enabled.id}`);
    expect(enabledRecord).toMatchObject({
      model: graph.simulation,
      options: {
        ...options,
        behaviorsEnabled: true,
        behaviors: {
          definitions,
          bindings: [
            { id: watch.id, parameters: { ...watch.parameters, threshold: 14 } },
            { id: bindings[1].id },
          ],
        },
      },
      result: { metrics: { completed: 2 } },
    });
    const enabledTrace = enabledRecord.result!.behaviorTrace!;
    expect(enabledTrace).toContainEqual(
      expect.objectContaining({ kind: 'reserve', decision: 'opened-and-allocated' }),
    );

    const disabled = await request<SimulationRunInfo>('/runs', 'POST', {
      ...options,
      behaviorsEnabled: false,
    });
    latest().finish();
    const disabledRecord = await request<SimulationRunInfo>(`/runs/${disabled.id}`);
    expect(disabledRecord.options.behaviors).toBeUndefined();
    expect(disabledRecord.result?.metrics.completed).toBe(1);

    const fromUI = await service.start(id, graph.simulation!, {
      ...options,
      behaviors: captureSimulationBehaviors(graph, undefined, 'on'),
    });
    latest().finish();
    const uiRecord = await request<SimulationRunInfo>(`/runs/${fromUI.id}`);
    expect(uiRecord.result?.behaviorTrace).toEqual(enabledTrace);
    expect(uiRecord.result?.metrics).toEqual(enabledRecord.result?.metrics);
    expect(uiRecord.options.behaviors).toEqual(enabledRecord.options.behaviors);

    await db.settings.put({ key: 'mcp-access', value: 'read' });
    expect(await request(`/runs/${enabled.id}/metrics`)).toEqual(enabledRecord.result?.metrics);
    expect(await request(`/runs/${enabled.id}/events?stream=behavior&limit=2&offset=1`)).toEqual({
      events: enabledTrace.slice(1, 3),
      offset: 1,
      limit: 2,
      retained: enabledTrace.length,
      dropped: 0,
    });
    expect(await request(`/runs/${enabled.id}/events?limit=1`)).toMatchObject({
      events: [enabledRecord.result!.events[0]],
    });
    expect(await request(`/runs/${disabled.id}/events?stream=behavior`)).toMatchObject({
      events: [],
      retained: 0,
    });
    expect(await request('/compare', 'POST', { runIds: [disabled.id, enabled.id] })).toMatchObject({
      comparisons: [
        { baselineRunId: disabled.id, scenarioRunId: enabled.id, delta: { completed: 1 } },
      ],
    });
    await expect(
      request(`/runs/${enabled.id}/seek`, 'POST', { timeSeconds: 75 }),
    ).rejects.toMatchObject({ status: 403 });
    await db.settings.put({ key: 'mcp-access', value: 'off' });
    await expect(request(`/runs/${enabled.id}`)).rejects.toMatchObject({ status: 403 });
  });

  it('replays an older exact API capture, then requires authority again after revocation or reopening', async () => {
    const repo = new Repository(db);
    const graph = await repo.importGraph(createBehaviorDemo('behaviors-cashier'));
    const id = graph.diagram.id;
    const library = getBehaviorLibrary(graph);
    const [definition] = library.definitions;
    const request = externalCommands(repo, id);
    resetBehaviorTrust(id);
    for (const item of library.definitions) approveBehaviorSource(id, item);
    const run = await request<SimulationRunInfo>('/runs', 'POST', {
      seed: 42,
      durationSeconds: 75,
      behaviorsEnabled: true,
    });
    latest().finish();
    const saved = await service.result(run.id);
    const revised = { ...definition, version: 2, source: `${definition.source}\n` };
    const newer = await repo.saveGraph(
      setBehaviorLibrary(graph, {
        ...library,
        definitions: [revised, ...library.definitions.slice(1)],
      }),
      graph.diagram.version,
    );
    retainBehaviorTrust(graph, newer);
    approveBehaviorSource(id, revised);

    const replay = request<SimulationState>(`/runs/${run.id}/seek`, 'POST', { timeSeconds: 75 });
    await expect.poll(() => MockWorker.instances.length).toBe(2);
    const worker = latest();
    expect(worker.commands[0]).toMatchObject({
      kind: 'start',
      options: {
        behaviors: {
          definitions: [
            { id: definition.id, version: 1, source: definition.source },
            library.definitions[1],
          ],
        },
      },
    });
    worker.emit({ kind: 'state', state: worker.engine!.state() });
    worker.finish();
    await expect(replay).resolves.toMatchObject({
      behaviorTrace: saved.behaviorTrace,
      metrics: saved.metrics,
    });

    const reset = await request<SimulationRunInfo>(`/runs/${run.id}/reset`, 'POST', {});
    expect(reset).toMatchObject({
      status: 'paused',
      options: { behaviors: run.options.behaviors },
    });
    await request(`/runs/${reset.id}/resume`, 'POST', {});
    const running = latest();
    await db.settings.put({ key: 'mcp-access', value: 'read' });
    await expect.poll(() => running.terminated).toBe(true);
    await db.settings.put({ key: 'mcp-access', value: 'write' });
    revokeBehaviorSource(id, revised.id);
    await expect(
      request(`/runs/${run.id}/seek`, 'POST', { timeSeconds: 75 }),
    ).rejects.toMatchObject({ status: 403, code: 'SIMULATION_BEHAVIOR_NOT_APPROVED' });

    service.dispose();
    service = new SimulationService(db);
    const reopened = await request<SimulationRunInfo>(`/runs/${run.id}`);
    expect(reopened.result).toEqual(saved);
    expect(reopened.options.behaviors).toEqual(run.options.behaviors);
    await service.allowReviewedArchiveReplay(run.id, reopened.options.behaviors!);
    await expect(
      request(`/runs/${run.id}/seek`, 'POST', { timeSeconds: 75 }),
    ).rejects.toMatchObject({ status: 403, code: 'SIMULATION_BEHAVIOR_NOT_APPROVED' });
    expect(service.hasReviewedArchiveReplay(run.id)).toBe(true);
  });

  it('rejects invalid scenario references, shared diagrams and a stale model before writing a run', async () => {
    const repo = new Repository(db);
    const imported = await repo.importGraph(createBehaviorDemo('behaviors-cashier'));
    const id = imported.diagram.id;
    const { definitions, bindings } = getBehaviorLibrary(imported);
    const request = externalCommands(repo, id);
    const graph = await request<Graph>('/scenarios', 'POST', {
      baseVersion: imported.diagram.version,
      value: {
        id: 'invalid',
        name: 'Missing receiver',
        overrides: {
          behaviors: { [bindings[0].id]: { parameters: { receiver: 'missing-work-node' } } },
        },
      },
    });
    const options = { seed: 42, durationSeconds: 75, behaviorsEnabled: true };
    resetBehaviorTrust(id);
    for (const definition of definitions) approveBehaviorSource(id, definition);
    const referenceError = await request('/runs', 'POST', {
      ...options,
      scenarioId: 'invalid',
    }).catch((error: unknown) => error);
    expect(bridgeError(referenceError)).toMatchObject({
      code: 'SIMULATION_BEHAVIOR_INVALID',
      issues: [
        {
          code: 'SIMULATION_BEHAVIOR_INVALID',
          message: expect.stringContaining('Missing receiver'),
          line: expect.any(Number),
          column: expect.any(Number),
        },
      ],
    });
    await expect(
      request('/runs', 'POST', options, async (scope) => {
        const saved = (await scope.simulationModels.get(id))!;
        await scope.simulationModels.put({
          ...saved,
          diagramVersion: saved.diagramVersion + 1,
          model: { ...saved.model, defaults: { ...saved.model.defaults, seed: 56 } },
        });
        await scope.diagrams.put({ ...graph.diagram, version: graph.diagram.version + 1 });
      }),
    ).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect((await repo.getGraph(id)).diagram.version).toBe(graph.diagram.version);
    expect((await repo.getGraph(id)).simulation).toEqual(graph.simulation);

    await expect(
      request('/runs', 'POST', options, async (scope) => {
        const library = getBehaviorLibrary(graph);
        const bindings = library.bindings.map((binding, index) =>
          index === 0 ? { ...binding, enabled: false } : binding,
        );
        await scope.diagrams.put({
          ...graph.diagram,
          version: graph.diagram.version + 1,
          settings: { ...graph.diagram.settings, behaviors: { ...library, bindings } },
        });
      }),
    ).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect(getBehaviorLibrary(await repo.getGraph(id))).toEqual(getBehaviorLibrary(graph));

    const leave = collaborationPermissions.bind(id, {
      role: 'editor',
      check() {},
      hasSharedChanges: () => true,
    });
    try {
      await expect(request('/runs', 'POST', options)).rejects.toMatchObject({
        status: 409,
        code: 'SIMULATION_BEHAVIOR_SHARED_UNSUPPORTED',
      });
    } finally {
      leave();
    }
    expect(await db.simulationRuns.count()).toBe(0);
    expect(MockWorker.instances).toHaveLength(0);
  });

  it('keeps the captured Behavior run when only the viewport is saved before admission', async () => {
    const repo = new Repository(db);
    const graph = await repo.importGraph(createBehaviorDemo('behaviors-cashier'));
    const { id, version } = graph.diagram;
    resetBehaviorTrust(id);
    for (const definition of getBehaviorLibrary(graph).definitions)
      approveBehaviorSource(id, definition);

    const viewport = { x: 40, y: 70, zoom: 0.75 };
    const run = await externalCommands(repo, id)<SimulationRunInfo>(
      '/runs',
      'POST',
      { seed: 42, durationSeconds: 75, animated: false, behaviorsEnabled: true },
      async (scope) => {
        await scope.diagrams.put({
          ...graph.diagram,
          version: version + 1,
          settings: { ...graph.diagram.settings, viewport },
        });
      },
    );
    expect(run.model).toEqual(graph.simulation);
    expect(run.options.behaviors?.definitions).toEqual(getBehaviorLibrary(graph).definitions);
    expect((await repo.getGraph(id)).diagram).toMatchObject({
      version: version + 1,
      settings: { viewport },
    });
    expect(await db.simulationRuns.count()).toBe(1);
    expect(MockWorker.instances).toHaveLength(1);
  });

  it('saves seeded inputs, state, events and comparison for a v2 Behavior scenario and its control', async () => {
    const checkout = createBasicModel({ particles: 17, processingSeconds: 60 });
    checkout.resources = [{ id: 'staff', name: 'Staff', capacity: 2, unit: 'person' }];
    const work = checkout.nodes.find((node) => node.type === 'work')!;
    work.work.resourceRequirements = [{ resourceId: 'staff', units: 1 }];
    const draft = createSimulationGraph('Checkout with delayed staffing', checkout);
    const workId = draft.simulation!.nodes.find((node) => node.type === 'work')!.id;
    draft.simulation!.scenarios = [
      {
        id: 'on',
        name: 'Assisted checkout',
        overrides: { behaviors: { watch: { parameters: { delay: 5 } } } },
      },
      {
        id: 'off',
        name: 'Single checkout',
        overrides: { behaviors: { watch: { enabled: false, parameters: { receiver: workId } } } },
      },
      {
        id: 'invalid',
        name: 'Invalid delay',
        overrides: { behaviors: { watch: { parameters: { delay: 'never' } } } },
      },
    ];
    const definitions = [
      {
        id: 'threshold',
        name: 'Queue notification',
        version: 2,
        source: `parameter receiver as node
parameter delay as number = 3
property seen as number = 0
on queueChanged
  set seen to seen + 1
  if seen == 2 then
    send "reserve" to node receiver after delay
  end if
end`,
      },
      {
        id: 'open',
        name: 'Reserve operator',
        version: 2,
        source:
          'parameter operator as resource\non "reserve"\n  open reserve slot using resource operator\nend',
      },
    ];
    const repo = new Repository(db);
    const graph = await repo.importGraph(
      setBehaviorLibrary(draft, {
        definitions,
        bindings: [
          {
            id: 'watch',
            definitionId: 'threshold',
            nodeId: workId,
            enabled: true,
            parameters: { receiver: workId },
          },
          {
            id: 'reserve',
            definitionId: 'open',
            nodeId: workId,
            enabled: true,
            parameters: { operator: 'staff' },
          },
        ],
      }),
    );
    const activeId = graph.diagram.id;
    const model = graph.simulation!;
    resetBehaviorTrust(activeId);
    for (const definition of definitions) approveBehaviorSource(activeId, definition);
    const compareOptions = { durationSeconds: 75, seed: 42 };
    const baseline = await service.start(activeId, model, {
      ...compareOptions,
      scenarioId: 'on',
      behaviors: captureSimulationBehaviors(graph, undefined, 'on'),
    });
    latest().engine!.advance(10);
    const close = await service.closeReserveSlot(baseline.id, workId);
    expect(close).toMatchObject({
      nodeId: workId,
      timeSeconds: 10,
      decision: 'closing-after-current',
    });
    expect((await new SimulationRunStore(db).get(baseline.id)).reserveCloses).toEqual([close]);
    latest().finish();
    const baselineResult = await service.result(baseline.id);
    const scenario = await service.start(activeId, model, {
      ...compareOptions,
      scenarioId: 'off',
      behaviors: captureSimulationBehaviors(graph, undefined, 'off'),
    });
    latest().finish();
    const scenarioResult = await service.result(scenario.id);
    expect(await service.compare([baseline.id, scenario.id])).toMatchObject({
      comparisons: [
        { baselineRunId: baseline.id, scenarioRunId: scenario.id, delta: { completed: -1 } },
      ],
    });
    const store = new SimulationRunStore(db);
    expect(await store.get(baseline.id)).toMatchObject({
      model,
      options: {
        seed: 42,
        scenarioId: 'on',
        behaviors: {
          definitions,
          bindings: [
            { id: 'watch', parameters: { receiver: workId, delay: 5 } },
            { id: 'reserve', parameters: { operator: 'staff' } },
          ],
          initialState: { watch: { seen: 0 } },
        },
      },
      result: { metrics: { completed: 2 }, events: baselineResult.events },
    });
    expect(await store.get(scenario.id)).toMatchObject({
      model,
      options: { seed: 42, scenarioId: 'off', behaviors: { definitions: [definitions[1]] } },
      result: { metrics: { completed: 1 }, events: scenarioResult.events },
    });
    expect(baselineResult.behaviorTrace).toContainEqual(
      expect.objectContaining({
        kind: 'reserve',
        timeSeconds: 5,
        decision: 'opened-and-allocated',
      }),
    );
    expect(scenarioResult.behaviorTrace).toEqual([]);
    await expect(
      service.start(activeId, model, {
        ...compareOptions,
        scenarioId: 'invalid',
        behaviors: captureSimulationBehaviors(graph, undefined, 'invalid'),
      }),
    ).rejects.toMatchObject({
      status: 422,
      message: expect.stringMatching(/Invalid delay.*Queue notification.*2:11.*delay/i),
    });
    expect(MockWorker.instances).toHaveLength(2);

    const replay = service.seek(baseline.id, baselineResult.timeSeconds);
    await expect.poll(() => MockWorker.instances.length).toBe(3);
    const replayWorker = latest();
    replayWorker.emit({ kind: 'state', state: replayWorker.engine!.state() });
    expect(replayWorker.commands[1]).toEqual({
      kind: 'seek',
      timeSeconds: 75,
      terminal: { status: 'completed', processedEvents: baselineResult.behaviorProcessedEvents },
      reserveCloses: [close],
    });
    replayWorker.finish();
    await expect(replay).resolves.toMatchObject({
      behaviorTrace: baselineResult.behaviorTrace,
      events: baselineResult.events,
      metrics: baselineResult.metrics,
    });

    await db.diagrams.delete(diagramId);
    const backup = JSON.parse(JSON.stringify(await db.backup()));
    const restored = (await repo.restore(backup, 'merge')).find(
      ({ diagram }) => diagram.name === graph.diagram.name,
    )!;
    const restoredWork = restored.simulation!.nodes.find((node) => node.type === 'work')!.id;
    expect(restoredWork).not.toBe(workId);
    const archived = (await store.list(restored.diagram.id)).find(
      ({ options }) => options.scenarioId === 'off',
    )!;
    const assisted = (await store.list(restored.diagram.id)).find(
      ({ options }) => options.scenarioId === 'on',
    )!;
    expect(assisted.reserveCloses).toEqual([{ ...close, nodeId: restoredWork }]);
    const restoredScenario = archived.model.scenarios.find(({ id }) => id === 'off');
    expect(restoredScenario?.overrides.behaviors?.watch.parameters?.receiver).toBe(restoredWork);
    expect(archived.result?.events).toHaveLength(scenarioResult.events.length);
    await expect(service.seek(archived.id, 75)).rejects.toMatchObject({ status: 403 });
  });

  it('requires an exact local source approval before storage or worker startup', async () => {
    const behaviors = behaviorFixture();
    const [definition] = behaviors.definitions;
    resetBehaviorTrust(diagramId);
    await expect(service.start(diagramId, model, { behaviors })).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('Review and allow'),
    });
    approveBehaviorSource(diagramId, { ...definition, source: definition.source + '\n' });
    await expect(service.start(diagramId, model, { behaviors })).rejects.toMatchObject({
      status: 403,
    });
    approveBehaviorSource(diagramId, definition);
    await expect(
      service.start(diagramId, model, { behaviors, origin: 'api' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await db.simulationRuns.count()).toBe(0);
    expect(MockWorker.instances).toHaveLength(0);

    const run = await service.start(diagramId, model, { behaviors, startPaused: true });
    expect(latest().commands[0]).toEqual({ kind: 'start', model, options: run.options });
    expect(run.options.behaviors).toEqual(behaviors);
    expect((await new SimulationRunStore(db).get(run.id)).options).toEqual(run.options);
  });

  it('approves exact captured source for one reopened run without enabling Reset or API replay', async () => {
    const behaviors = behaviorFixture();
    const [definition] = behaviors.definitions;
    definition.version = 2;
    resetBehaviorTrust(diagramId);
    approveBehaviorSource(diagramId, definition);
    const original = await service.start(diagramId, model, { behaviors });
    latest().finish();
    const result = await service.result(original.id);
    resetBehaviorTrust(diagramId);
    service.dispose();
    service = new SimulationService(db);
    const stored = await service.get(original.id);
    const reviewed = stored.options.behaviors!;
    await expect(service.seek(original.id, 0)).rejects.toMatchObject({ status: 403 });
    const mismatched = structuredClone(reviewed);
    mismatched.definitions[0].source += '\n';
    await expect(service.allowReviewedArchiveReplay(original.id, mismatched)).rejects.toMatchObject(
      {
        status: 409,
      },
    );
    await expect(
      service.allowReviewedArchiveReplay(original.id, reviewed, async () => {
        resetBehaviorTrust(diagramId);
      }),
    ).rejects.toMatchObject({ status: 403 });
    await service.allowReviewedArchiveReplay(original.id, reviewed);
    expect(service.hasReviewedArchiveReplay(original.id)).toBe(true);
    await expect(service.control(original.id, 'reset')).rejects.toMatchObject({ status: 403 });
    await expect(service.start(diagramId, model, { behaviors })).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.seek(original.id, 0, { origin: 'api' })).rejects.toMatchObject({
      status: 403,
    });

    const replay = service.seek(original.id, result.timeSeconds);
    await expect.poll(() => MockWorker.instances.length).toBe(2);
    const worker = latest();
    expect(worker.commands[0]).toMatchObject({ kind: 'start', options: { behaviors: reviewed } });
    worker.emit({ kind: 'state', state: worker.engine!.state() });
    worker.finish();
    await expect(replay).resolves.toMatchObject({ behaviorTrace: result.behaviorTrace });
    const pending = service.seek(original.id, 0);
    const cancelled = expect(pending).rejects.toMatchObject({ status: 403 });
    await expect.poll(() => MockWorker.instances.length).toBe(3);
    service.revokeReviewedArchiveReplay(original.id);
    expect(latest().terminated).toBe(true);
    await cancelled;
    expect(service.hasReviewedArchiveReplay(original.id)).toBe(false);
    await expect(service.seek(original.id, 0)).rejects.toMatchObject({ status: 403 });
    expect(await service.result(original.id)).toEqual(result);
  });

  it('rechecks authority after the asynchronous startup guard', async () => {
    const behaviors = behaviorFixture();
    const [definition] = behaviors.definitions;
    resetBehaviorTrust(diagramId);
    approveBehaviorSource(diagramId, definition);
    await expect(
      service.start(diagramId, model, {
        behaviors,
        beforeWrite: async () => {
          revokeBehaviorSource(diagramId, definition.id);
          approveBehaviorSource(diagramId, definition);
        },
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await db.simulationRuns.count()).toBe(0);
    expect(MockWorker.instances).toHaveLength(0);
  });

  it('keeps archive inspection inert and cancels both a captured replay and a live run on revocation', async () => {
    const behaviors = behaviorFixture();
    const [definition] = behaviors.definitions;
    resetBehaviorTrust(diagramId);
    approveBehaviorSource(diagramId, definition);
    const original = await service.start(diagramId, model, { behaviors });
    latest().finish();
    const result = await service.result(original.id);
    const active = await service.start(diagramId, model, { behaviors, startPaused: true });
    const activeWorker = latest();

    // Approving a source edit keeps the previously-authorized immutable run snapshot replayable.
    approveBehaviorSource(diagramId, { ...definition, source: definition.source + '\n' });
    const replay = service.seek(original.id, 0);
    const rejection = expect(replay).rejects.toMatchObject({ status: 403 });
    await expect.poll(() => MockWorker.instances.length).toBe(3);
    const replayWorker = latest();
    expect(replayWorker.commands[0]).toMatchObject({
      kind: 'start',
      options: { behaviors },
    });
    revokeBehaviorSource(diagramId, definition.id);
    expect(activeWorker.terminated).toBe(true);
    expect(replayWorker.terminated).toBe(true);
    await rejection;
    expect((await service.get(active.id)).status).toBe('stopped');
    await expect(service.control(active.id, 'resume')).rejects.toMatchObject({ status: 403 });

    service.dispose();
    service = new SimulationService(db);
    expect(await service.result(original.id)).toEqual(result);
    await expect(service.seek(original.id, 0)).rejects.toMatchObject({ status: 403 });
    await expect(service.control(original.id, 'reset')).rejects.toMatchObject({ status: 403 });
    expect(MockWorker.instances).toHaveLength(3);
  });

  it.each(['owner', 'editor', 'viewer'] as const)(
    'terminates and rejects Behavior execution in a live room for the %s',
    async (role) => {
      const behaviors = behaviorFixture();
      resetBehaviorTrust(diagramId);
      approveBehaviorSource(diagramId, behaviors.definitions[0]);
      const run = await service.start(diagramId, model, { behaviors, startPaused: true });
      const worker = latest();
      const leave = collaborationPermissions.bind(diagramId, {
        role,
        check() {},
        hasSharedChanges: () => true,
      });
      try {
        expect(worker.terminated).toBe(true);
        await expect(service.start(diagramId, model, { behaviors })).rejects.toMatchObject({
          status: 409,
          message: expect.stringContaining('live collaboration'),
        });
        await expect(service.seek(run.id, 0)).rejects.toMatchObject({ status: 409 });
      } finally {
        leave();
      }
      await expect(service.control(run.id, 'reset')).rejects.toMatchObject({ status: 403 });
      expect(MockWorker.instances).toHaveLength(1);
    },
  );

  it('keeps a revoked worker from recreating an archive removed by workspace replacement', async () => {
    const behaviors = behaviorFixture();
    resetBehaviorTrust(diagramId);
    approveBehaviorSource(diagramId, behaviors.definitions[0]);
    const run = await service.start(diagramId, model, { behaviors });
    await new SimulationRunStore(db).delete(run.id);
    resetBehaviorTrust(diagramId);
    expect(latest().terminated).toBe(true);
    await service.settleBeforeAppUpdate();
    expect(await db.simulationRuns.get(run.id)).toBeUndefined();
    expect(service.view(run.id)).toBeUndefined();
  });

  it('requires even a paused in-memory run to stop and archive before an app update', async () => {
    const run = await service.start(diagramId, model);
    latest().engine!.advance(1);
    await expect(service.settleBeforeAppUpdate()).rejects.toMatchObject({ kind: 'waitForRun' });
    await service.control(run.id, 'pause');
    await expect(service.settleBeforeAppUpdate()).rejects.toMatchObject({ kind: 'waitForRun' });
    await service.control(run.id, 'stop');
    await service.settleBeforeAppUpdate();
    const saved = await new SimulationRunStore(db).get(run.id);
    expect(saved.status).toBe('stopped');
    expect(saved.result?.timeSeconds).toBe(1);
    expect(await new SimulationRunStore(db).checkpoints(run.id)).toHaveLength(1);
  });
  it('blocks an update on failed result persistence and retries the intact archive after storage recovers', async () => {
    const run = await service.start(diagramId, model);
    const write = vi
      .spyOn(SimulationRunStore.prototype, 'put')
      .mockRejectedValue(new Error('Disk full.'));
    latest().finish();
    await vi.waitFor(() => expect(service.current(diagramId)?.run.error).toContain('Disk full.'));
    await expect(service.settleBeforeAppUpdate()).rejects.toThrow('Disk full.');
    expect(service.current(diagramId)?.run.result?.metrics.completed).toBe(1);
    write.mockRestore();
    await service.settleBeforeAppUpdate();
    const saved = await new SimulationRunStore(db).get(run.id);
    expect(saved.status).toBe('completed');
    expect(saved.result?.metrics.completed).toBe(1);
    expect(service.current(diagramId)?.run.error).toBeUndefined();
  });
  it('invalid effective scenario/run options are rejected before storing or starting a worker', async () => {
    await expect(service.start(diagramId, model, { scenarioId: 'missing' })).rejects.toMatchObject({
      status: 422,
    });
    await expect(service.start(diagramId, model, { speed: 9 as never })).rejects.toMatchObject({
      status: 422,
    });
    await expect(service.start(diagramId, model, { demandMultiplier: -1 })).rejects.toMatchObject({
      status: 422,
    });
    expect(await db.simulationRuns.count()).toBe(0);
    expect(MockWorker.instances).toHaveLength(0);
  });
  it('pause/resume/stop waits for actual worker state and stop keeps final metrics', async () => {
    const run = await service.start(diagramId, model);
    const worker = latest();
    worker.engine!.advance(1);
    worker.emit({ kind: 'state', state: worker.engine!.state() });
    expect((await service.control(run.id, 'pause')).status).toBe('paused');
    expect((await service.state(run.id)).status).toBe('paused');
    expect((await service.control(run.id, 'resume')).status).toBe('running');
    expect((await service.control(run.id, 'stop')).status).toBe('stopped');
    expect(worker.terminated).toBe(true);
    expect((await service.result(run.id)).status).toBe('stopped');
    expect((await service.result(run.id)).timeSeconds).toBe(1);
  });
  it('reset freezes a new run using the same immutable original assumptions', async () => {
    const run = await service.start(diagramId, model);
    model.particleTypes[0].revenue = 10000;
    const reset = await service.control(run.id, 'reset');
    expect(reset.id).not.toBe(run.id);
    expect(reset.model.particleTypes[0].revenue).toBe(100);
    expect(reset.status).toBe('paused');
    expect(reset.options.startPaused).toBe(true);
    expect(MockWorker.instances[0].terminated).toBe(true);
    expect(service.current(diagramId)?.run.id).toBe(reset.id);
  });
  it.each(['live UI run', 'archived UI run'] as const)(
    'external reset of a %s remains governed by MCP write access',
    async (source) => {
      const original = await service.start(diagramId, model, { origin: 'ui' });
      if (source === 'archived UI run') {
        latest().finish();
        await expect
          .poll(() => db.simulationRuns.get(original.id).then((run) => run?.status))
          .toBe('completed');
        service.dispose();
        service = new SimulationService(db);
      }
      const reset = await service.control(original.id, 'reset', { origin: 'api' });
      const worker = latest();
      expect(reset.status).toBe('paused');
      await db.settings.put({ key: 'mcp-access', value: 'read' });
      await expect.poll(() => worker.terminated).toBe(true);
      expect((await service.get(reset.id)).status).toBe('stopped');
      expect((await service.get(original.id)).status).toBe(
        source === 'archived UI run' ? 'completed' : 'stopped',
      );
      await expect(service.control(original.id, 'reset', { origin: 'api' })).rejects.toMatchObject({
        status: 403,
      });
    },
  );
  it('changing speed updates common runtime options and rejects unsupported speeds', async () => {
    const run = await service.start(diagramId, model);
    await service.setSpeed(run.id, 10);
    expect((await service.get(run.id)).options.speed).toBe(10);
    expect(latest().commands.at(-1)).toEqual({ kind: 'speed', speed: 10 });
    await expect(service.setSpeed(run.id, 3 as never)).rejects.toMatchObject({ status: 422 });
  });
  it('checks whether a UI speed change is still current before sending it to the worker', async () => {
    const run = await service.start(diagramId, model, { speed: 1 });
    const cancelled = new DOMException('Another speed was selected.', 'AbortError');
    await expect(
      service.setSpeed(run.id, 100, undefined, () => {
        throw cancelled;
      }),
    ).rejects.toBe(cancelled);
    expect(latest().commands).toHaveLength(1);
    expect((await service.get(run.id)).options.speed).toBe(1);
  });
  it('keeps the terminal result when a run finishes during a speed change', async () => {
    const run = await service.start(diagramId, model, { speed: 1 });
    const worker = latest();
    const updated = await service.setSpeed(run.id, 100, async () => worker.finish());
    expect(updated).toMatchObject({
      id: run.id,
      status: 'completed',
      result: { status: 'completed' },
    });
    expect(worker.commands).toHaveLength(1);
    expect((await service.get(run.id)).status).toBe('completed');
  });
  it('reading archived runs does not change UI selection and reload reconstructs results', async () => {
    const a = await service.start(diagramId, model);
    latest().finish();
    const b = await service.start(diagramId, model);
    latest().finish();
    await expect.poll(() => db.simulationRuns.get(b.id).then((r) => r?.status)).toBe('completed');
    await service.get(a.id);
    expect(service.current(diagramId)?.run.id).toBe(b.id);
    await service.selectRun(a.id);
    expect(service.current(diagramId)?.run.id).toBe(a.id);
    service.dispose();
    service = new SimulationService(db);
    await service.selectRun(b.id);
    expect(service.current(diagramId)?.state?.metrics.completed).toBe(1);
  });
  it('completed-run cache stays bounded during repeated API stress runs', async () => {
    for (let i = 0; i < simulationRuntimeLimits.cachedRuns + 10; i++) {
      await service.start(diagramId, model, { origin: 'api' });
      latest().finish();
    }
    expect((service as unknown as { runs: Map<string, unknown> }).runs.size).toBeLessThanOrEqual(
      simulationRuntimeLimits.cachedRuns,
    );
    expect(latest().terminated).toBe(true);
    await expect.poll(() => db.simulationRuns.count()).toBeLessThanOrEqual(30);
  });
  it('concurrent execution has an explicit limit and releases slots on stop', async () => {
    const runs = [];
    for (let i = 0; i < simulationRuntimeLimits.activeRuns; i++)
      runs.push(await service.start(diagramId, model));
    await expect(service.start(diagramId, model)).rejects.toMatchObject({ status: 409 });
    await service.control(runs[0].id, 'stop');
    await expect(service.start(diagramId, model)).resolves.toHaveProperty('id');
  });
  it('reserves startup slots before asynchronous work for simultaneous external starts', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => service.start(diagramId, model, { origin: 'api' })),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(4);
    for (const result of results)
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ status: 409 });
    expect(MockWorker.instances).toHaveLength(4);
    expect(await db.simulationRuns.count()).toBe(4);
  });
  it.each([
    'missing document',
    'consent',
    'options',
    'storage failure',
    'worker failure',
    'post failure',
  ] as const)('releases a startup reservation after %s rejection', async (failure) => {
    let attempt: Promise<unknown>;
    if (failure === 'missing document') attempt = service.start(crypto.randomUUID(), model);
    else if (failure === 'consent') {
      await db.settings.put({ key: 'storage-consent', value: false });
      attempt = service.start(diagramId, model);
    } else if (failure === 'options')
      attempt = service.start(diagramId, model, { durationSeconds: -1 });
    else if (failure === 'storage failure') {
      vi.spyOn(SimulationRunStore.prototype, 'put').mockRejectedValueOnce(
        new Error('Storage unavailable.'),
      );
      attempt = service.start(diagramId, model);
    } else if (failure === 'worker failure') {
      vi.stubGlobal(
        'Worker',
        class {
          constructor() {
            throw new Error('Worker unavailable.');
          }
        },
      );
      attempt = service.start(diagramId, model);
    } else {
      vi.stubGlobal(
        'Worker',
        class extends MockWorker {
          postMessage() {
            throw new Error('Worker start message failed.');
          }
        },
      );
      attempt = service.start(diagramId, model);
    }
    await expect(attempt).rejects.toBeDefined();
    await db.settings.put({ key: 'storage-consent', value: true });
    vi.stubGlobal('Worker', MockWorker);
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => service.start(diagramId, model)),
    );
    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
    expect(MockWorker.instances.filter((worker) => !worker.terminated)).toHaveLength(4);
  });
  it('API execution stops when MCP write access is revoked, while local UI execution continues', async () => {
    const api = await service.start(diagramId, model, { origin: 'api' }),
      apiWorker = latest();
    const ui = await service.start(diagramId, model, { origin: 'ui' }),
      uiWorker = latest();
    await db.settings.put({ key: 'mcp-access', value: 'read' });
    await expect.poll(() => apiWorker.terminated).toBe(true);
    expect(uiWorker.terminated).toBe(false);
    expect((await service.get(api.id)).status).toBe('stopped');
    expect((await service.get(ui.id)).status).toBe('running');
    await expect(service.start(diagramId, model, { origin: 'api' })).rejects.toMatchObject({
      status: 403,
    });
  });
  it('replay reconstructs state without mutating the immutable final result', async () => {
    const run = await service.start(diagramId, model);
    latest().finish();
    const original = await service.result(run.id);
    const replay = service.seek(run.id, 30);
    await expect.poll(() => MockWorker.instances.length).toBe(2);
    const worker = latest();
    worker.emit({ kind: 'state', state: worker.engine!.state() });
    expect(worker.commands.at(-1)).toEqual({ kind: 'seek', timeSeconds: 30 });
    worker.engine!.advance(30, 5000, true);
    worker.emit({ kind: 'state', state: { ...worker.engine!.state(), status: 'paused' } });
    const state = await replay;
    expect(state.timeSeconds).toBe(30);
    expect(state.metrics.completed).toBe(0);
    expect(await service.result(run.id)).toEqual(original);
    expect(worker.terminated).toBe(true);
  });
  it('revoking storage consent cancels pending replay even for a completed run', async () => {
    const run = await service.start(diagramId, model);
    latest().finish();
    const replay = service.seek(run.id, 30);
    const rejection = expect(replay).rejects.toMatchObject({ status: 403 });
    await expect.poll(() => MockWorker.instances.length).toBe(2);
    const worker = latest();
    await db.settings.put({ key: 'storage-consent', value: false });
    await rejection;
    expect(worker.terminated).toBe(true);
  });
  it.each(['completed UI run', 'archived UI run'] as const)(
    'API replay of a %s stops on write revocation without changing its final result',
    async (source) => {
      const run = await service.start(diagramId, model, { origin: 'ui' });
      latest().finish();
      const result = await service.result(run.id);
      if (source === 'archived UI run') {
        service.dispose();
        service = new SimulationService(db);
      }
      const replay = service.seek(run.id, 30, { origin: 'api' });
      const rejection = expect(replay).rejects.toMatchObject({ status: 403 });
      await expect.poll(() => MockWorker.instances.length).toBe(2);
      const worker = latest();
      await db.settings.put({ key: 'mcp-access', value: 'read' });
      await rejection;
      expect(worker.terminated).toBe(true);
      expect(await service.result(run.id)).toEqual(result);
      await expect(service.seek(run.id, 30, { origin: 'api' })).rejects.toMatchObject({
        status: 403,
      });
    },
  );
  it('bounds simultaneous archived replays and execution starts with one worker limit', async () => {
    const runs = [];
    for (let index = 0; index < 8; index++) {
      const run = await service.start(diagramId, model);
      latest().finish();
      await service.result(run.id);
      runs.push(run);
    }
    service.dispose();
    service = new SimulationService(db);
    const replays = Promise.allSettled(
      runs.map((run) => service.seek(run.id, 30, { origin: 'api' })),
    );
    await expect
      .poll(() => MockWorker.instances.filter((worker) => !worker.terminated).length)
      .toBe(4);
    await expect(service.start(diagramId, model)).rejects.toMatchObject({ status: 409 });
    for (const worker of MockWorker.instances.filter((value) => !value.terminated)) {
      worker.emit({ kind: 'state', state: worker.engine!.state() });
      worker.engine!.advance(30, 5000, true);
      worker.emit({ kind: 'state', state: { ...worker.engine!.state(), status: 'paused' } });
    }
    const results = await replays;
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(4);
    for (const result of results)
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ status: 409 });
    expect(MockWorker.instances.filter((worker) => !worker.terminated)).toHaveLength(0);
    await expect(service.start(diagramId, model)).resolves.toHaveProperty('id');
  });
  it('converges simultaneous archive reads and replaces replay workers for the same run', async () => {
    const run = await service.start(diagramId, model);
    latest().finish();
    await service.result(run.id);
    service.dispose();
    service = new SimulationService(db);
    const replays = Promise.allSettled(
      Array.from({ length: 8 }, () => service.seek(run.id, 30, { origin: 'api' })),
    );
    await expect.poll(() => MockWorker.instances.length).toBe(5);
    const resident = MockWorker.instances.filter((worker) => !worker.terminated);
    expect(resident).toHaveLength(1);
    resident[0].emit({ kind: 'state', state: resident[0].engine!.state() });
    resident[0].engine!.advance(30, 5000, true);
    resident[0].emit({
      kind: 'state',
      state: { ...resident[0].engine!.state(), status: 'paused' },
    });
    const results = await replays;
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    for (const result of results)
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ status: 409 });
    expect((await service.state(run.id)).timeSeconds).toBe(30);
  });
  it('counts paused resident execution workers against replay capacity', async () => {
    const completed = await service.start(diagramId, model);
    latest().finish();
    await service.result(completed.id);
    for (let index = 0; index < 4; index++)
      await service.start(diagramId, model, { startPaused: true });
    await expect(service.seek(completed.id, 30)).rejects.toMatchObject({ status: 409 });
    expect(MockWorker.instances.filter((worker) => !worker.terminated)).toHaveLength(4);
  });
  it.each(['missing run', 'invalid time', 'worker failure', 'post failure'] as const)(
    'releases replay startup reservations after %s failure',
    async (failure) => {
      const run = await service.start(diagramId, model);
      latest().finish();
      await service.result(run.id);
      if (failure === 'worker failure')
        vi.stubGlobal(
          'Worker',
          class {
            constructor() {
              throw new Error('Worker unavailable.');
            }
          },
        );
      if (failure === 'post failure')
        vi.stubGlobal(
          'Worker',
          class extends MockWorker {
            postMessage() {
              throw new Error('Worker start message failed.');
            }
          },
        );
      await expect(
        service.seek(
          failure === 'missing run' ? crypto.randomUUID() : run.id,
          failure === 'invalid time' ? 999999 : 30,
        ),
      ).rejects.toBeDefined();
      vi.stubGlobal('Worker', MockWorker);
      const starts = await Promise.allSettled(
        Array.from({ length: 4 }, () => service.start(diagramId, model)),
      );
      expect(starts.every((start) => start.status === 'fulfilled')).toBe(true);
      expect(MockWorker.instances.filter((worker) => !worker.terminated)).toHaveLength(4);
    },
  );
  it('final results are durably saved before completion is published or returned', async () => {
    const run = await service.start(diagramId, model);
    const original = SimulationRunStore.prototype.put;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(SimulationRunStore.prototype, 'put').mockImplementationOnce(async function (
      this: SimulationRunStore,
      value,
      beforeWrite,
    ) {
      await gate;
      return original.call(this, value, beforeWrite);
    });
    let published = false;
    service.subscribe(() => {
      if (service.current(diagramId)?.run.status === 'completed') published = true;
    });
    latest().finish();
    let returned = false;
    const result = service.result(run.id).then((value) => {
      returned = true;
      return value;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(returned).toBe(false);
    expect(published).toBe(false);
    release();
    expect((await result).metrics.completed).toBe(1);
    expect(published).toBe(true);
    expect((await db.simulationRuns.get(run.id))?.result?.metrics.completed).toBe(1);
  });
});
