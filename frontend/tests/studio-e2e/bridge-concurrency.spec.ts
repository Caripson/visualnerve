import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { blankGraph, type Graph } from '../../src/model/types';
import type {
  StudioReplayVerification,
  StudioRunState,
  StudioWorkerUpdate,
} from '../../src/simulation/protocol';
import { createEmptySimulationModel } from '../../src/simulation/starter';
import type { StudioBridgeProjection } from '../../src/studio/bridge-commands';
import { openWorkspace } from './fixtures';

const bridgeOrigin = process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL;
const operationHeader = 'x-visual-nerve-operation-id';

test.skip(
  !bridgeOrigin,
  'Set VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL to a disposable Go loopback bridge.',
);

function client(request: APIRequestContext, transport: 'rest' | 'mcp') {
  return async <T>(path: string, method = 'GET', data?: unknown, operationId?: string) => {
    if (transport === 'rest') {
      const response = await request.fetch(`/api/v1${path}`, {
        method,
        data,
        ...(operationId ? { headers: { [operationHeader]: operationId } } : {}),
      });
      return { status: response.status(), body: (await response.json()) as T };
    }
    const response = await request.post('/mcp', {
      data: {
        jsonrpc: '2.0',
        id: randomUUID(),
        method: 'tools/call',
        params: { name: 'visual_nerve_request', arguments: { path, method, data, operationId } },
      },
    });
    expect(response.ok()).toBe(true);
    const envelope = await response.json();
    expect(envelope.error).toBeUndefined();
    const { status, body } = envelope.result.structuredContent;
    expect(envelope.result.isError).toBe(status >= 400);
    return { status, body: body as T };
  };
}

async function connectBridge(page: Page, request: APIRequestContext, bridge: URL) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByText('Local connection details', { exact: true }).click();
  await page.getByLabel('Local bridge address', { exact: true }).fill(`ws://${bridge.host}/bridge`);
  await page.getByRole('button', { name: 'Save connection', exact: true }).click();
  await expect(
    page.getByText(/Connection saved with MCP Off|Local connection updated/),
  ).toBeVisible();
  await page.getByLabel('MCP access', { exact: true }).selectOption('write');
  await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await request.get('/api/v1/settings/mcp-access')).json())
    .toBe('write');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

async function reserve(request: ReturnType<typeof client>) {
  const result = await request<{ operationId: string }>('/operations', 'POST', {});
  expect(result.status).toBe(201);
  return result.body.operationId;
}

// Delay the first lock request after the browser has reserved a startup and
// captured the saved project. The real browser acquires both ownership locks.
async function holdStudioStart(page: Page, diagramId: string) {
  const lockName = `visualnerve-simulation-run:studio:${diagramId}`;
  const gate = await page.evaluateHandle((name) => {
    const locks = navigator.locks;
    const request = locks.request.bind(locks);
    let intercepted = false;
    let release!: () => void;
    const barrier = new Promise<void>((done) => {
      release = done;
    });
    Object.defineProperty(locks, 'request', {
      configurable: true,
      value: <T>(key: string, options: LockOptions, callback: LockGrantedCallback<T>) => {
        if (key !== name || intercepted) return request(key, options, callback);
        intercepted = true;
        return barrier.then(() => request(key, options, callback));
      },
    });
    return {
      intercepted: () => intercepted,
      release: () => {
        Reflect.deleteProperty(locks, 'request');
        release();
      },
    };
  }, lockName);
  return {
    wait: () => expect.poll(() => gate.evaluate((control) => control.intercepted())).toBe(true),
    async release() {
      await gate.evaluate((control) => control.release());
      await gate.dispose();
    },
    held: () =>
      page.evaluate(async (name) => {
        const { held } = await navigator.locks.query();
        return held?.filter((lock) => lock.name === name).length;
      }, lockName),
  };
}

type ActiveRun = {
  id: string;
  baseVersion: number;
  seed: number;
  status: string;
  state?: { tick: number };
};

test('one distinct Studio start wins and an in-flight stale capture never starts a Worker', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await connectBridge(page, request, bridge);
    const blank = blankGraph('Concurrent Studio starts');
    const simulation = createEmptySimulationModel();
    const imported = await rest<Graph>('/import', 'POST', {
      format: 'json',
      data: { ...blank, diagram: { ...blank.diagram, type: 'process-simulator' }, simulation },
    });
    expect(imported.status).toBe(201);
    const { id, version } = imported.body.diagram;
    const diagram = `/diagrams/${id}`;
    const studio = `${diagram}/studio`;
    const commands = `${studio}/commands`;
    const runs = `${studio}/runs`;
    const scene = { id: randomUUID(), name: 'Captured scene', frameCount: 90 };
    const created = await rest<{ baseVersion: number }>(commands, 'POST', {
      baseVersion: version,
      actions: [{ type: 'scene.upsert', scene }],
    });
    expect(created.status).toBe(200);
    const { baseVersion } = created.body;
    const readStudio = () => mcp<{ baseVersion: number; activeRunId?: string }>(studio);
    let workersStarted = 0;
    page.on('worker', (worker) => {
      if (new URL(worker.url()).pathname === '/src/simulation/worker.ts') workersStarted++;
    });

    await test.step('admit REST and contend from MCP during ownership acquisition', async () => {
      const [restOperation, mcpOperation] = await Promise.all([reserve(rest), reserve(mcp)]);
      expect(restOperation).not.toBe(mcpOperation);
      const gate = await holdStudioStart(page, id);
      const pending = rest<ActiveRun>(runs, 'POST', { baseVersion, seed: 33 }, restOperation);
      try {
        await gate.wait();
        const conflict = await mcp(runs, 'POST', { baseVersion, seed: 44 }, mcpOperation);
        expect(conflict).toMatchObject({
          status: 409,
          body: { error: 'This Studio project already has a live runtime.' },
        });
        const held = await readStudio();
        expect(held).toMatchObject({ status: 200, body: { baseVersion } });
        expect(held.body.activeRunId).toBeUndefined();
        expect(workersStarted).toBe(0);
      } finally {
        await gate.release();
      }
      const started = await pending;
      expect(started).toMatchObject({
        status: 201,
        body: { baseVersion, seed: 33, status: 'paused' },
      });
      const run = `${runs}/${started.body.id}`;
      expect((await readStudio()).body.activeRunId).toBe(started.body.id);
      await expect
        .poll(() => mcp<ActiveRun>(run))
        .toMatchObject({
          status: 200,
          body: { state: { tick: 0 } },
        });
      expect(workersStarted).toBe(1);
      expect(await gate.held()).toBe(1);
      expect((await mcp(`${run}/controls`, 'POST', { kind: 'stop' })).status).toBe(200);
      await expect.poll(gate.held).toBe(0);
      expect((await readStudio()).body.activeRunId).toBeUndefined();
    });

    await test.step('a saved viewport change keeps the captured runtime valid', async () => {
      const current = await rest<Graph>(diagram);
      expect(current.status).toBe(200);
      const version = current.body.diagram.version;
      const viewport = { x: 40, y: 70, zoom: 0.75 };
      const graph = {
        ...current.body,
        diagram: {
          ...current.body.diagram,
          settings: { ...current.body.diagram.settings, viewport },
        },
      };
      const gate = await holdStudioStart(page, id);
      const pending = rest<ActiveRun>(runs, 'POST', { baseVersion: version, seed: 77 });
      try {
        await gate.wait();
        const updated = await mcp<Graph>(`${diagram}/graph`, 'PUT', {
          baseVersion: version,
          graph,
        });
        expect(updated).toMatchObject({
          status: 200,
          body: { diagram: { version: version + 1, settings: { viewport } } },
        });
        expect(updated.body.diagram.settings.studio).toEqual(current.body.diagram.settings.studio);
        expect(updated.body.simulation).toEqual(current.body.simulation);
      } finally {
        await gate.release();
      }
      const started = await pending;
      expect(started).toMatchObject({
        status: 201,
        body: { baseVersion: version, seed: 77, status: 'paused' },
      });
      await expect.poll(() => workersStarted).toBe(2);
      expect(await readStudio()).toMatchObject({
        status: 200,
        body: { baseVersion: version + 1, activeRunId: started.body.id },
      });
      expect(
        (await mcp(`${runs}/${started.body.id}/controls`, 'POST', { kind: 'stop' })).status,
      ).toBe(200);
      await expect.poll(gate.held).toBe(0);
      expect(await mcp(runs, 'POST', { baseVersion: version, seed: 78 })).toMatchObject({
        status: 409,
        body: { error: 'The saved Studio revision changed. Read the current project again.' },
      });
      expect((await readStudio()).body.activeRunId).toBeUndefined();
      expect(workersStarted).toBe(2);
    });

    await test.step('commit a new native model revision while MCP is starting', async () => {
      const { baseVersion } = (await readStudio()).body;
      const gate = await holdStudioStart(page, id);
      const operation = await reserve(mcp);
      const pending = mcp(runs, 'POST', { baseVersion, seed: 55 }, operation);
      const defaults = { ...simulation.defaults, durationSeconds: 100 };
      let nextVersion!: number;
      try {
        await gate.wait();
        const edit = await rest<Graph>(`${diagram}/simulation`, 'PUT', {
          baseVersion,
          model: { ...simulation, defaults },
        });
        expect(edit).toMatchObject({
          status: 200,
          body: { diagram: { version: baseVersion + 1 }, simulation: { defaults } },
        });
        nextVersion = edit.body.diagram.version;
        expect((await readStudio()).body.activeRunId).toBeUndefined();
      } finally {
        await gate.release();
      }
      expect(await pending).toMatchObject({
        status: 409,
        body: { error: 'The saved Studio project changed. Resume from its current revision.' },
      });
      expect(workersStarted).toBe(2);
      await expect.poll(gate.held).toBe(0);
      const after = await readStudio();
      expect(after).toMatchObject({ status: 200, body: { baseVersion: nextVersion } });
      expect(after.body.activeRunId).toBeUndefined();
      expect(await rest(runs, 'POST', { baseVersion, seed: 56 })).toMatchObject({
        status: 409,
        body: { error: 'The saved Studio revision changed. Read the current project again.' },
      });
      const recovered = await rest<ActiveRun>(runs, 'POST', { baseVersion: nextVersion, seed: 66 });
      expect(recovered).toMatchObject({
        status: 201,
        body: { baseVersion: nextVersion, seed: 66, status: 'paused' },
      });
      const run = `${runs}/${recovered.body.id}`;
      await expect
        .poll(() => mcp<ActiveRun>(run))
        .toMatchObject({
          status: 200,
          body: { state: { tick: 0 } },
        });
      expect(workersStarted).toBe(3);
      expect((await readStudio()).body.activeRunId).toBe(recovered.body.id);
      expect((await rest(`${run}/controls`, 'POST', { kind: 'stop' })).status).toBe(200);
      await expect.poll(gate.held).toBe(0);
      expect((await readStudio()).body.activeRunId).toBeUndefined();
    });
  } finally {
    await request.dispose();
  }
});

test('Studio Behavior deletion removes all its attachments in one validated REST and MCP edit', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await connectBridge(page, request, bridge);
    const fixture = new URL('../fixtures/studio/queue-behaviors.json', import.meta.url);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(fileURLToPath(fixture));
    const title = 'Studio · Checkout Behaviors';
    await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
    const listed = await rest<Graph['diagram'][]>('/diagrams');
    const diagram = `/diagrams/${listed.body.find(({ name }) => name === title)!.id}`;
    const studio = `${diagram}/studio`;
    const initial = await rest<StudioBridgeProjection>(studio);
    expect(initial.body.capabilities.authoringActions).toContain('behavior.definition.remove');
    const project = initial.body.project!;
    const spriteDefinition = initial.body.definitions.find(
      ({ name }) => name === 'Checkout staff opacity',
    )!;
    const frameDefinition = initial.body.definitions.find(
      ({ name }) => name === 'Present the rush',
    )!;
    const spriteUse = project.behaviorInstances!.find(
      ({ definitionId }) => definitionId === spriteDefinition.id,
    )!;
    const span = project.spans.find(({ spriteId }) => spriteId === spriteUse.spriteId)!;
    const attach = await rest<{ baseVersion: number }>(`${studio}/commands`, 'POST', {
      baseVersion: initial.body.baseVersion,
      actions: [
        {
          type: 'behavior.binding.upsert',
          target: { spanId: span.id },
          binding: {
            id: randomUUID(),
            definitionId: spriteDefinition.id,
            enabled: false,
            parameters: {},
          },
        },
      ],
    });
    expect(attach.status).toBe(200);
    const before = await rest<Graph>(diagram);
    const baseline = (await rest<StudioBridgeProjection>(studio)).body;
    const library = before.body.diagram.settings.behaviors!;
    const native = library.definitions.find(({ version }) => version !== 4)!;
    const ids = new Set([spriteDefinition.id, frameDefinition.id]);
    const actions = [...ids].map((definitionId) => ({
      type: 'behavior.definition.remove',
      definitionId,
    }));
    const batch = { baseVersion: baseline.baseVersion, actions };

    const genericPath = `${diagram}/behaviors/actions`;
    const genericDelete = {
      baseVersion: batch.baseVersion,
      action: { type: 'definition.remove', definitionId: spriteDefinition.id },
    };
    const genericRejected = await rest(genericPath, 'POST', genericDelete);
    expect(genericRejected).toMatchObject({
      status: 422,
      body: { code: 'BEHAVIOR_STUDIO_DEFINITION' },
    });
    expect(await mcp(genericPath, 'POST', genericDelete)).toEqual(genericRejected);

    const invalidBatch = {
      ...batch,
      actions: [...actions, { type: 'behavior.definition.remove', definitionId: native.id }],
    };
    const rejected = await mcp(`${studio}/commands`, 'POST', invalidBatch);
    expect(rejected).toMatchObject({ status: 422, body: { code: 'STUDIO_INVALID_ACTION' } });
    expect(await rest<Graph>(diagram)).toEqual(before);

    const preflight = await rest(`${studio}/commands/validate`, 'POST', batch);
    expect(preflight).toMatchObject({
      status: 200,
      body: { baseVersion: batch.baseVersion, actionCount: 2 },
    });
    expect(await mcp(`${studio}/commands/validate`, 'POST', batch)).toEqual(preflight);
    expect(await rest<Graph>(diagram)).toEqual(before);

    const receipt = await reserve(mcp);
    const deleted = await mcp<{ baseVersion: number; results: object[] }>(
      `${studio}/commands`,
      'POST',
      batch,
      receipt,
    );
    expect(deleted).toMatchObject({
      status: 200,
      body: { results: [...ids].map((id) => ({ type: 'behavior.definition.remove', id })) },
    });
    expect(deleted.body.baseVersion).toBeGreaterThan(batch.baseVersion);
    expect(await rest(`${studio}/commands`, 'POST', batch, receipt)).toEqual(deleted);
    const after = await mcp<StudioBridgeProjection>(studio);
    expect(await rest(studio)).toEqual(after);
    expect(after.body.definitions).toEqual(baseline.definitions.filter(({ id }) => !ids.has(id)));
    expect(after.body.project).toEqual({
      ...baseline.project,
      behaviorInstances: baseline.project!.behaviorInstances!.filter(
        ({ definitionId }) => !ids.has(definitionId),
      ),
      frameBehaviors: baseline.project!.frameBehaviors!.filter(
        ({ definitionId }) => !ids.has(definitionId),
      ),
    });
    const saved = await rest<Graph>(diagram);
    expect(saved.body.diagram.settings.behaviors).toEqual({
      ...library,
      definitions: library.definitions.filter(({ id }) => !ids.has(id)),
    });
    const repeat = await rest(`${studio}/commands`, 'POST', {
      ...batch,
      baseVersion: deleted.body.baseVersion,
    });
    expect(repeat).toEqual(deleted);
    expect(await rest<Graph>(diagram)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('Explore admission reports the Worker tick once through REST and MCP and rejects a stale preview', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await connectBridge(page, request, bridge);
    const created = await mcp<Graph['diagram']>('/diagrams', 'POST', {
      template: 'studio-redundancy',
      name: 'Explore admission and receipts',
    });
    expect(created.status).toBe(201);
    const diagram = `/diagrams/${created.body.id}`;
    const studio = `${diagram}/studio`;
    const project = await rest<StudioBridgeProjection>(studio);
    expect(project.body.capabilities.exploreAdmission).toBe(true);
    expect(project.body.capabilities.decimalExploreValues).toBe(true);
    const primary = project.body.project!.exploreControls!.find(
      ({ label }) => label === 'Primary route',
    )!;
    const offered = project.body.project!.exploreControls!.find(
      ({ label }) => label === 'Offered load',
    )!;
    if (offered.input.kind !== 'number') throw new Error('Expected the offered load slider.');
    const rate = { ...offered, input: { ...offered.input, step: 0.25 } };
    const scene = { id: randomUUID(), name: 'Score preview', frameCount: 30 };
    const definition = {
      id: randomUUID(),
      name: 'Set offered load',
      version: 4,
      source:
        'parameter target as text\nparameter rate as decimal\non frameEntered\n  set control target to rate\nend',
    };
    const binding = {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: false,
      parameters: { target: rate.id, rate: 1800.5 },
    };
    const target = { sceneId: scene.id, frame: 0 };
    const batch = {
      baseVersion: project.body.baseVersion,
      actions: [
        { type: 'scene.upsert', scene },
        { type: 'exploreControl.upsert', control: rate },
        { type: 'behavior.definition.upsert', scope: 'frame', definition },
        { type: 'behavior.binding.upsert', target, binding },
      ],
    };
    const validation = await rest(`${studio}/commands/validate`, 'POST', batch);
    expect(validation.status).toBe(200);
    expect(await mcp(`${studio}/commands/validate`, 'POST', batch)).toEqual(validation);
    const authored = await mcp<{ baseVersion: number }>(`${studio}/commands`, 'POST', batch);
    expect(authored.status).toBe(200);
    const authoredProjection = await rest<StudioBridgeProjection>(studio);
    expect(authoredProjection.body.project?.frameBehaviors).toContainEqual({
      ...target,
      ...binding,
    });
    expect(await mcp<StudioBridgeProjection>(studio)).toEqual(authoredProjection);
    const saved = await rest<Graph>(diagram);

    // Hide the preview publication and delay an explicitly selected replay acknowledgement.
    // Both operations still execute in the real Worker.
    const gate = await page.evaluateHandle(() => {
      const NativeWorker = window.Worker;
      let held = false;
      let delayReplay = false;
      let replay: { result: StudioReplayVerification; deliver: () => void } | undefined;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          if (new URL(url, location.href).pathname !== '/src/simulation/worker.ts') return;
          this.addEventListener('message', (event: MessageEvent<StudioWorkerUpdate>) => {
            const result = event.data;
            if (result.kind === 'studio-state' && result.state.preview) {
              held = true;
              event.stopImmediatePropagation();
            }
            if (delayReplay && result.kind === 'studio-replay-result' && 'verification' in result) {
              delayReplay = false;
              event.stopImmediatePropagation();
              replay = {
                result: result.verification,
                deliver: () => this.onmessage?.call(this, event),
              };
            }
          });
        }
      };
      return {
        held: () => held,
        delayReplay: () => {
          delayReplay = true;
        },
        replay: () => replay?.result,
        releaseReplay: async () => {
          const delayed = replay;
          replay = undefined;
          delayed?.deliver();
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        },
        restore: () => {
          window.Worker = NativeWorker;
        },
      };
    });
    type Run = {
      id: string;
      status: StudioRunState['status'];
      state: StudioRunState;
      acceptedExploreTick?: number;
      lastReplay?: StudioReplayVerification;
    };
    try {
      const started = await rest<Run>(`${studio}/runs`, 'POST', {
        baseVersion: authored.body.baseVersion,
        durationSeconds: 30,
        seed: 42,
      });
      expect(started.status).toBe(201);
      const run = `${studio}/runs/${started.body.id}`;
      const controls = `${run}/controls`;
      const original = (await rest<Run>(run)).body.state;
      const close = { kind: 'explore-set', controlId: primary.id, value: false };
      const malformed = await rest(controls, 'POST', { ...close, value: 1 });
      expect(malformed.status).toBe(422);
      expect(await mcp(controls, 'POST', { ...close, value: 1 })).toEqual(malformed);
      const offStep = { kind: 'explore-set', controlId: rate.id, value: 1800.125 };
      const rejectedFraction = await rest(controls, 'POST', offStep);
      expect(rejectedFraction.status).toBe(422);
      expect(await mcp(controls, 'POST', offStep)).toEqual(rejectedFraction);
      const preview = { kind: 'preview', position: { sceneId: scene.id, frame: 5 } };
      expect((await rest(controls, 'POST', preview)).status).toBe(200);
      await expect.poll(() => gate.evaluate((control) => control.held())).toBe(true);
      expect((await mcp<Run>(run)).body.state).toEqual(original);

      for (const [send, retry] of [
        [rest, mcp],
        [mcp, rest],
      ] as const) {
        const operationId = await reserve(send);
        const failure = await send(controls, 'POST', close, operationId);
        expect(failure).toMatchObject({
          status: 409,
          body: { error: 'Leave the Score preview before changing Explore controls.' },
        });
        expect(await retry(controls, 'POST', close, operationId)).toEqual(failure);
        expect((await retry(`/operations/${operationId}`)).body).toMatchObject({
          state: 'failed',
          status: 409,
        });
      }
      expect((await mcp(controls, 'POST', { kind: 'leave-preview' })).status).toBe(200);
      await expect.poll(async () => (await rest<Run>(run)).body.state).toEqual(original);
      const operationId = await reserve(rest);
      const [accepted, retry] = await Promise.all([
        rest<Run>(controls, 'POST', close, operationId),
        mcp<Run>(controls, 'POST', close, operationId),
      ]);
      expect(accepted).toMatchObject({ status: 200, body: { acceptedExploreTick: 0 } });
      expect(retry).toEqual(accepted);
      expect((await mcp(`/operations/${operationId}`)).body).toMatchObject({
        state: 'succeeded',
        status: 200,
        result: accepted.body,
      });
      const changed = (await rest<Run>(run)).body;
      expect(changed).toMatchObject({
        status: 'paused',
        state: {
          inputs: [{ tick: 0, sequence: 1, intent: close }],
          explore: {
            values: { [primary.id]: false },
            pendingValues: {},
            changes: [
              { tick: 0, sequence: 1, controlId: primary.id, value: false, source: 'user' },
            ],
          },
        },
      });
      expect(changed).not.toHaveProperty('acceptedExploreTick');
      for (const send of [rest, mcp]) {
        const replay = await send<Run>(controls, 'POST', { kind: 'replay' });
        expect(replay.status).toBe(200);
        expect(replay.body.lastReplay).toMatchObject({ tick: 0, inputCount: 1 });
        expect(replay.body.state).toEqual(changed.state);
      }

      await test.step('MCP Reset interrupts a reserved REST replay before its late result', async () => {
        expect((await mcp(controls, 'POST', { kind: 'play' })).status).toBe(200);
        const read = () => rest<Run>(run);
        await expect.poll(async () => (await read()).body.state.tick).toBeGreaterThan(0);
        expect((await rest(controls, 'POST', { kind: 'pause' })).status).toBe(200);
        await expect.poll(async () => (await read()).body.status).toBe('paused');
        const pausedTick = (await read()).body.state.tick;
        const operationId = await reserve(rest);

        await gate.evaluate((control) => control.delayReplay());
        const pending = rest(controls, 'POST', { kind: 'replay' }, operationId);
        try {
          await expect
            .poll(() => gate.evaluate((control) => control.replay()))
            .toMatchObject({
              tick: pausedTick,
              inputCount: 1,
            });
          expect((await mcp(controls, 'POST', { kind: 'reset' })).status).toBe(200);
          const canceled = await pending;
          expect(canceled).toMatchObject({
            status: 409,
            body: { error: 'The Studio run changed while replay was being verified.' },
          });
          expect(await mcp(controls, 'POST', { kind: 'replay' }, operationId)).toEqual(canceled);
          expect((await mcp(`/operations/${operationId}`)).body).toMatchObject({
            state: 'failed',
            status: 409,
          });
        } finally {
          await gate.evaluate((control) => control.releaseReplay());
          await pending;
        }

        await expect.poll(async () => (await read()).body.state).toEqual(original);
        const reset = await read();
        expect(reset.body).toMatchObject({ id: started.body.id, status: 'paused' });
        expect(reset.body).not.toHaveProperty('lastReplay');
        expect(await mcp(run)).toEqual(reset);
      });
      expect(await mcp<Graph>(diagram)).toEqual(saved);
      expect((await rest(controls, 'POST', { kind: 'stop' })).status).toBe(200);
    } finally {
      await gate.evaluate((control) => control.restore());
      await gate.dispose();
    }
  } finally {
    await request.dispose();
  }
});
