import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { blankGraph, newNode, type Graph } from '../../src/model/types';
import type {
  StudioReplayVerification,
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../../src/simulation/protocol';
import { createEmptySimulationModel } from '../../src/simulation/starter';
import type { StudioBridgeProjection } from '../../src/studio/bridge-commands';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { openWorkspace } from './fixtures';
import {
  actor,
  approveScriptedStageSource,
  openScriptedStage,
  scriptedStageFixture,
} from './scripted-stage';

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
  const secure = bridge.protocol === 'https:';
  if (secure && page.context().browser()?.browserType().name() === 'chromium')
    await page.context().grantPermissions(['local-network-access'], {
      origin: new URL(page.url()).origin,
    });
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByText('Local connection details', { exact: true }).click();
  await page
    .getByLabel('Local bridge address', { exact: true })
    .fill(`${secure ? 'wss:' : 'ws:'}//${bridge.host}/bridge`);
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

async function countStudioStarts(page: Page) {
  const starts = await page.evaluateHandle(() => {
    const postMessage = Worker.prototype.postMessage;
    let dispatched = 0;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      Reflect.apply(postMessage, this, args);
      const command = args[0] as Partial<StudioWorkerCommand> | undefined;
      if (command?.kind === 'studio-start') dispatched++;
    };
    return () => dispatched;
  });
  return () => starts.evaluate((count) => count());
}

test('MCP Reset supersedes a pending Stage activation from the editor or REST', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  const gate = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let armed = false;
    let held: { tick: number; deliver: () => void } | undefined;
    const commands: string[] = [];
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const result = message.data;
          if (!armed || result.kind !== 'studio-activation-result' || !('tick' in result)) return;
          armed = false;
          message.stopImmediatePropagation();
          held = { tick: result.tick, deliver: () => this.onmessage?.call(this, message) };
        });
      }

      postMessage(
        message: { kind: string },
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (message.kind.startsWith('studio-')) commands.push(message.kind);
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
    return {
      arm: () => {
        armed = true;
        held = undefined;
      },
      tick: () => held?.tick,
      commands: () => commands,
      release: async () => {
        held?.deliver();
        held = undefined;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      },
    };
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await connectBridge(page, request, bridge);
    const diagram = `/diagrams/${fixture.envelope.graph.diagram.id}`;
    const studio = `${diagram}/studio`;
    const saved = await rest<Graph>(diagram);
    const stage = page.locator('.studio-dock-stage');
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const activate = stage.getByRole('button', { name: `Activate ${actor}`, exact: true });
    await stage.getByRole('button', { name: 'Preview Stage', exact: true }).click();

    await gate.evaluate((control) => control.arm());
    await activate.press('Enter');
    await expect.poll(() => gate.evaluate((control) => control.tick())).toBe(0);
    const { activeRunId } = (await rest<{ activeRunId?: string }>(studio)).body;
    expect(activeRunId).toBeTruthy();
    const run = `${studio}/runs/${activeRunId}`;
    const controls = `${run}/controls`;
    type Run = { id: string; status: string; state: StudioRunState };
    const read = () => rest<Run>(run);
    const initial = { tick: 0, pendingInputs: 0, inputs: [] };
    const reset = async () => {
      expect(await read()).toMatchObject({
        status: 200,
        body: { id: activeRunId, status: 'paused', state: { tick: 0, pendingInputs: 1 } },
      });
      expect((await mcp(controls, 'POST', { kind: 'reset' })).status).toBe(200);
      await expect.poll(read).toMatchObject({
        status: 200,
        body: { id: activeRunId, status: 'paused', state: initial },
      });
    };
    await reset();
    await gate.evaluate((control) => control.release());
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
    await expect(score.getByRole('alert')).toHaveCount(0);

    const operationId = await reserve(rest);
    const input = { kind: 'sprite-activate', spriteId: fixture.spriteId };
    await gate.evaluate((control) => control.arm());
    const pending = rest(controls, 'POST', input, operationId);
    try {
      await expect.poll(() => gate.evaluate((control) => control.tick())).toBe(0);
      await reset();
      const interrupted = await pending;
      expect(interrupted).toEqual({
        status: 409,
        body: {
          error:
            'The Studio run was reset before this command completed. It may have affected the prior playback state.',
        },
      });
      expect(await mcp(controls, 'POST', input, operationId)).toEqual(interrupted);
      expect((await mcp(`/operations/${operationId}`)).body).toMatchObject({
        state: 'failed',
        status: 409,
      });
    } finally {
      await gate.evaluate((control) => control.release());
      await pending;
    }

    // Let the browser service receive the genuine acknowledgement, then hold
    // its successful return before the editor can use it to start playback.
    const confirmed = await page.evaluateHandle(async () => {
      const path = '/src/simulation/service.ts';
      const loaded = performance
        .getEntriesByType('resource')
        .map(({ name }) => new URL(name))
        .find(({ pathname }) => pathname === path)?.href;
      const { simulationService } = (await import(
        loaded ?? path
      )) as typeof import('../../src/simulation/service');
      const original = simulationService.controlStudio;
      let acceptedTick: number | undefined;
      let release!: () => void;
      const parked = new Promise<void>((resolve) => {
        release = resolve;
      });
      simulationService.controlStudio = async (...args) => {
        const tick = await original.apply(simulationService, args);
        const command = args[2];
        if (
          command.kind === 'studio-input' &&
          command.intent.kind === 'sprite-activate' &&
          command.intent.input === 'keyboard' &&
          typeof tick === 'number'
        ) {
          acceptedTick = tick;
          await parked;
        }
        return tick;
      };
      return {
        tick: () => acceptedTick,
        release: async () => {
          simulationService.controlStudio = original;
          release();
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        },
      };
    });
    try {
      await activate.press('Enter');
      await expect.poll(() => confirmed.evaluate((control) => control.tick())).toBe(0);
      await reset();
    } finally {
      await confirmed.evaluate((control) => control.release());
      await confirmed.dispose();
    }
    expect(await mcp(run)).toMatchObject({
      status: 200,
      body: { id: activeRunId, status: 'paused', state: initial },
    });
    expect(await gate.evaluate((control) => control.commands())).toEqual([
      'studio-start',
      'studio-activation-command',
      'studio-reset',
      'studio-activation-command',
      'studio-reset',
      'studio-activation-command',
      'studio-reset',
    ]);

    await activate.press('Enter');
    await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(stage.locator(`[data-sprite-id="${fixture.spriteId}"]`)).toHaveCSS(
      'opacity',
      '0.81',
    );
    expect(await mcp<Graph>(diagram)).toEqual(saved);
  } finally {
    await gate.dispose();
    await request.dispose();
  }
});

test('marker-only Stage buttons share the browser and bridge activation boundary', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = blankGraph('Marker-only Stage activation parity');
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const spriteId = randomUUID();
  const castId = randomUUID();
  const exit = { id: randomUUID(), sceneId, frame: 15, name: 'Leave the button span' };
  const target = { id: randomUUID(), sceneId, frame: 30, name: 'Button destination' };
  project.scenes = [{ id: sceneId, name: 'Button eligibility', frameCount: 900 }];
  project.channels = [{ id: channelId, sceneId, name: 'Stage button' }];
  project.cast = [
    {
      id: castId,
      name: 'Continue',
      content: { kind: 'button', text: 'Continue', action: { kind: 'goto', markerId: target.id } },
    },
  ];
  project.sprites = [
    {
      id: spriteId,
      castId,
      name: 'Continue',
      transform: { xPx: 10, yPx: 10, widthPx: 90, heightPx: 30, rotationRad: 0 },
      opacity: 1,
    },
  ];
  project.spans = [{ id: randomUUID(), spriteId, channelId, firstFrame: 0, endFrame: 10 }];
  project.markers = [exit, target];
  project.cues = [0, exit.frame, target.frame].map((frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: `continue-${frame}` },
  }));
  project.stageFrame = { widthPx: 300, heightPx: 170, background: '#ffffff' };
  graph.diagram.settings.studio = project;
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'marker-button-parity.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await connectBridge(page, request, bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const diagram = `/diagrams/${graph.diagram.id}`;
    const saved = await rest<Graph>(diagram);
    const stage = page.locator('.studio-dock-stage');
    await stage.getByRole('button', { name: 'Preview Stage', exact: true }).click();
    const activate = stage.getByRole('button', { name: 'Continue', exact: true });
    await activate.press('Enter');
    const readStudio = () => rest<{ activeRunId?: string }>(`${diagram}/studio`);
    await expect.poll(async () => (await readStudio()).body.activeRunId).toBeTruthy();
    const { activeRunId } = (await readStudio()).body;
    const run = `${diagram}/studio/runs/${activeRunId}`;
    const controls = `${run}/controls`;
    type Run = { id: string; state: StudioRunState; acceptedActivationTick?: number };
    const read = async () => (await rest<Run>(run)).body;
    const reset = async () => {
      expect((await mcp(controls, 'POST', { kind: 'reset' })).status).toBe(200);
      await expect.poll(read).toMatchObject({
        id: activeRunId,
        state: { tick: 0, status: 'paused', pendingInputs: 0, inputs: [] },
      });
    };
    const queueExit = async () => {
      expect((await rest(controls, 'POST', { kind: 'goto', markerId: exit.id })).status).toBe(200);
      await expect.poll(read).toMatchObject({ state: { status: 'paused', pendingInputs: 1 } });
    };
    const observation = async (
      frame: number,
      outcome: 'handled' | 'inactive',
      input: 'keyboard' | 'api',
    ) => {
      await expect
        .poll(async () => (await read()).state)
        .toMatchObject({
          score: { position: { sceneId, frame } },
          trace: expect.arrayContaining([
            expect.objectContaining({
              kind: 'spriteActivation',
              spriteId,
              input,
              outcome,
              tick: 0,
            }),
          ]),
        });
      const { state } = await read();
      expect(state.inputs.at(-1)).toMatchObject({
        tick: 0,
        intent: { kind: 'sprite-activate', spriteId, input },
      });
      return {
        position: state.score.position,
        inputs: state.inputs.map((entry) => {
          if (entry.intent.kind !== 'sprite-activate') return entry;
          const { input: _input, ...intent } = entry.intent;
          return { ...entry, intent };
        }),
        trace: state.trace.map((row) => {
          if (row.kind !== 'spriteActivation') return row;
          const { input: _input, ...event } = row;
          return event;
        }),
      };
    };
    const editor = await observation(target.frame, 'handled', 'keyboard');
    await reset();
    const input = { kind: 'sprite-activate', spriteId };
    const accepted = await rest<Run>(controls, 'POST', input);
    expect(accepted).toMatchObject({ status: 200, body: { acceptedActivationTick: 0 } });
    expect((await mcp(controls, 'POST', { kind: 'play' })).status).toBe(200);
    expect(await observation(target.frame, 'handled', 'api')).toEqual(editor);

    await reset();
    await queueExit();
    await activate.press('Enter');
    const inactiveEditor = await observation(exit.frame, 'inactive', 'keyboard');
    await reset();
    await queueExit();
    expect(await mcp<Run>(controls, 'POST', input)).toMatchObject({
      status: 200,
      body: { acceptedActivationTick: 0 },
    });
    expect((await rest(controls, 'POST', { kind: 'play' })).status).toBe(200);
    expect(await observation(exit.frame, 'inactive', 'api')).toEqual(inactiveEditor);
    expect(await mcp<Graph>(diagram)).toEqual(saved);
  } finally {
    await request.dispose();
  }
});

test('distinguishes another tab’s Studio run from a stale revision through REST and MCP', async ({
  context,
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  // Only the second tab serves bridge commands. The first tab owns the live UI run.
  await page.routeWebSocket('**/bridge', (socket) => socket.close());
  const password = await openWorkspace(page);
  const graph = blankGraph('Shared Studio run ownership');
  const project = emptyStudioProject();
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 1200 };
  project.scenes.push(scene);
  graph.diagram.settings.studio = project;
  const file: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'shared-run.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Playing', { exact: true })).toBeVisible();
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();

  const sibling = await context.newPage();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    await sibling.goto(page.url());
    await sibling.getByLabel('Workspace password', { exact: true }).fill(password);
    await sibling.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(
      sibling.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
    ).toBeVisible();
    await connectBridge(sibling, request, bridge);
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const runs = `${studio}/runs`;
    const readStudio = () => rest<StudioBridgeProjection & { activeRunId?: string }>(studio);
    const original = await readStudio();
    expect(original.status).toBe(200);
    const { baseVersion } = original.body;
    const countSiblingStarts = await countStudioStarts(sibling);
    const opening = { baseVersion, seed: 33 };
    const refusedOperation = await reserve(rest);
    const refused = await rest(runs, 'POST', opening, refusedOperation);
    expect(refused).toMatchObject({ status: 409, body: { code: 'STUDIO_RUN_ACTIVE' } });
    expect(await mcp(runs, 'POST', opening)).toEqual(refused);
    expect(await countSiblingStarts()).toBe(0);
    expect((await readStudio()).body.activeRunId).toBeUndefined();

    const marker = { id: randomUUID(), name: 'New saved start', sceneId: scene.id, frame: 9 };
    const changed = await mcp<{ baseVersion: number }>(`${studio}/commands`, 'POST', {
      baseVersion,
      actions: [{ type: 'marker.upsert', marker }],
    });
    expect(changed).toMatchObject({ status: 200, body: { baseVersion: baseVersion + 1 } });
    for (const send of [rest, mcp]) {
      expect(await send(runs, 'POST', opening)).toMatchObject({
        status: 409,
        body: { code: 'VERSION_CONFLICT' },
      });
    }
    expect(await countSiblingStarts()).toBe(0);
    await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
    await controls.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(async (id) => {
          const locks = await navigator.locks.query();
          return locks.held?.some(({ name }) => name === `visualnerve-simulation-run:studio:${id}`);
        }, graph.diagram.id),
      )
      .toBe(false);
    expect(await mcp(runs, 'POST', opening, refusedOperation)).toEqual(refused);
    expect(await countSiblingStarts()).toBe(0);

    const started = await mcp<ActiveRun>(runs, 'POST', {
      baseVersion: changed.body.baseVersion,
      seed: 33,
      start: { markerId: marker.id },
    });
    expect(started).toMatchObject({
      status: 201,
      body: { baseVersion: changed.body.baseVersion, seed: 33, status: 'paused' },
    });
    const run = `${runs}/${started.body.id}`;
    await expect
      .poll(() => rest(run))
      .toMatchObject({
        status: 200,
        body: {
          state: { tick: 0, score: { position: { sceneId: scene.id, frame: marker.frame } } },
        },
      });
    expect(await countSiblingStarts()).toBe(1);
    expect((await rest(`${run}/controls`, 'POST', { kind: 'stop' })).status).toBe(200);
  } finally {
    await sibling.close();
    await request.dispose();
  }
});

test('one distinct Studio start wins and an in-flight stale capture never starts a Worker', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  expect(bridge.origin).toMatch(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/);
  await openWorkspace(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = client(request, 'rest');
    const mcp = client(request, 'mcp');
    await connectBridge(page, request, bridge);
    const blank = blankGraph('Concurrent Studio starts');
    const linked = newNode(blank.diagram.id, { title: 'Captured Chart label', nodeType: 'note' });
    const unlinked = newNode(blank.diagram.id, { title: 'Chart-only note', nodeType: 'note' });
    blank.nodes = [linked, unlinked];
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
    const castId = randomUUID();
    const spriteId = randomUUID();
    const created = await rest<{ baseVersion: number }>(commands, 'POST', {
      baseVersion: version,
      actions: [
        { type: 'scene.upsert', scene },
        {
          type: 'cast.upsert',
          member: { id: castId, name: 'Linked label', content: { kind: 'chartNode' } },
        },
        {
          type: 'sprite.place',
          spriteId,
          castId,
          nodeId: linked.id,
          position: { xPx: 20, yPx: 20, widthPx: 160, heightPx: 50 },
        },
      ],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    const { baseVersion } = created.body;
    const readStudio = () => mcp<{ baseVersion: number; activeRunId?: string }>(studio);
    const workersStarted = await countStudioStarts(page);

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
          body: {
            code: 'STUDIO_RUN_ACTIVE',
            error: 'This Studio project already has a live runtime.',
          },
        });
        const held = await readStudio();
        expect(held).toMatchObject({ status: 200, body: { baseVersion } });
        expect(held.body.activeRunId).toBeUndefined();
        expect(await workersStarted()).toBe(0);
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
      expect(await workersStarted()).toBe(1);
      expect(await gate.held()).toBe(1);
      expect((await mcp(`${run}/controls`, 'POST', { kind: 'stop' })).status).toBe(200);
      await expect.poll(gate.held).toBe(0);
      expect((await readStudio()).body.activeRunId).toBeUndefined();
    });

    await test.step('saved changes outside Stage and the model keep the runtime capture valid', async () => {
      const current = await rest<Graph>(diagram);
      expect(current.status).toBe(200);
      const version = current.body.diagram.version;
      const viewport = { x: 40, y: 70, zoom: 0.75 };
      const graph = {
        ...current.body,
        nodes: current.body.nodes.map((node) =>
          node.id === unlinked.id ? { ...node, title: 'Updated Chart-only note' } : node,
        ),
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
      await expect.poll(workersStarted).toBe(2);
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
        body: {
          code: 'VERSION_CONFLICT',
          error: 'The saved Studio revision changed. Read the current project again.',
        },
      });
      expect((await readStudio()).body.activeRunId).toBeUndefined();
      expect(await workersStarted()).toBe(2);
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
        body: {
          code: 'VERSION_CONFLICT',
          error: 'The saved Studio project changed. Resume from its current revision.',
        },
      });
      expect(await workersStarted()).toBe(2);
      await expect.poll(gate.held).toBe(0);
      const after = await readStudio();
      expect(after).toMatchObject({ status: 200, body: { baseVersion: nextVersion } });
      expect(after.body.activeRunId).toBeUndefined();
      expect(await rest(runs, 'POST', { baseVersion, seed: 56 })).toMatchObject({
        status: 409,
        body: {
          code: 'VERSION_CONFLICT',
          error: 'The saved Studio revision changed. Read the current project again.',
        },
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
      expect(await workersStarted()).toBe(3);
      expect((await readStudio()).body.activeRunId).toBe(recovered.body.id);
      expect((await rest(`${run}/controls`, 'POST', { kind: 'stop' })).status).toBe(200);
      await expect.poll(gate.held).toBe(0);
      expect((await readStudio()).body.activeRunId).toBeUndefined();
    });

    await test.step('a linked Chart label edit prevents the old capture from publishing', async () => {
      const current = (await rest<Graph>(diagram)).body;
      const before = current.diagram.version;
      const startedWorkers = await workersStarted();
      const operation = await reserve(rest);
      const input = { baseVersion: before, seed: 70 };
      const gate = await holdStudioStart(page, id);
      const pending = rest(runs, 'POST', input, operation);
      const label = 'Saved Stage label during startup';
      try {
        await gate.wait();
        const node = current.nodes.find(({ id }) => id === linked.id)!;
        const edit = await mcp(`/nodes/${linked.id}`, 'PATCH', {
          version: node.version,
          title: label,
        });
        expect(edit).toMatchObject({ status: 200, body: { id: linked.id, title: label } });
        expect((await readStudio()).body.activeRunId).toBeUndefined();
      } finally {
        await gate.release();
      }
      const conflict = await pending;
      expect(conflict).toMatchObject({
        status: 409,
        body: {
          code: 'VERSION_CONFLICT',
          error: 'The saved Studio project changed. Resume from its current revision.',
        },
      });
      expect(await mcp(runs, 'POST', input, operation)).toEqual(conflict);
      expect((await readStudio()).body.activeRunId).toBeUndefined();
      expect(await workersStarted()).toBe(startedWorkers);
      await expect.poll(gate.held).toBe(0);

      const after = await mcp<Graph>(diagram);
      expect(after.body.diagram.version).toBe(before + 1);
      expect(after.body.nodes.find(({ id }) => id === linked.id)?.title).toBe(label);
      const recovered = await mcp<ActiveRun>(runs, 'POST', { ...input, baseVersion: before + 1 });
      expect(recovered).toMatchObject({ status: 201, body: { baseVersion: before + 1, seed: 70 } });
      const run = `${runs}/${recovered.body.id}`;
      await expect.poll(() => rest<ActiveRun>(run)).toMatchObject({ body: { state: { tick: 0 } } });
      expect(await workersStarted()).toBe(startedWorkers + 1);
      expect((await rest(`${run}/controls`, 'POST', { kind: 'stop' })).status).toBe(200);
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
    const stageMarker = {
      id: randomUUID(),
      sceneId: scene.id,
      frame: 10,
      name: 'Stage checkpoint',
    };
    const chartMarker = {
      id: randomUUID(),
      sceneId: scene.id,
      frame: 20,
      name: 'Chart checkpoint',
    };
    const castId = randomUUID();
    const spriteId = randomUUID();
    const chartNodeId = (await rest<Graph>(diagram)).body.nodes[0].id;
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
        { type: 'marker.upsert', marker: stageMarker },
        { type: 'marker.upsert', marker: chartMarker },
        {
          type: 'cast.upsert',
          member: {
            id: castId,
            name: 'Stage checkpoint',
            content: {
              kind: 'button',
              text: 'Open Stage checkpoint',
              action: { kind: 'goto', markerId: stageMarker.id },
            },
          },
        },
        {
          type: 'sprite.place',
          spriteId,
          castId,
          position: { xPx: 40, yPx: 40, widthPx: 160, heightPx: 40 },
        },
        { type: 'chartBinding.set', nodeId: chartNodeId, markerId: chartMarker.id },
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
      acceptedActivationTick?: number;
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
      const read = () => rest<Run>(run);
      await expect
        .poll(async () => (await read()).body.state)
        .toMatchObject({
          status: 'paused',
          tick: 0,
          pendingInputs: 0,
        });
      const original = (await read()).body.state;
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
        expect(await send(controls, 'POST', { kind: 'replay' })).toMatchObject({
          status: 409,
          body: { error: 'Verify replay after the Studio run has started successfully.' },
        });
      }

      await test.step('replays the initial Explore edit after Play and interrupts an outstanding replay on Reset', async () => {
        expect((await mcp(controls, 'POST', { kind: 'play' })).status).toBe(200);
        await expect.poll(async () => (await read()).body.state.tick).toBeGreaterThan(0);
        expect((await rest(controls, 'POST', { kind: 'pause' })).status).toBe(200);
        await expect.poll(async () => (await read()).body.status).toBe('paused');
        const paused = (await read()).body.state;
        const pausedTick = paused.tick;
        expect(paused.inputs).toEqual(changed.state.inputs);
        for (const send of [rest, mcp]) {
          const replay = await send<Run>(controls, 'POST', { kind: 'replay' });
          expect(replay.status).toBe(200);
          expect(replay.body.lastReplay).toMatchObject({ tick: pausedTick, inputCount: 1 });
          expect(replay.body.state).toEqual(paused);
        }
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
      await test.step('an Explore edit leaves Stage and Chart activations queued until Play and replay preserves their order', async () => {
        const stage = { kind: 'sprite-activate', spriteId };
        const chart = { kind: 'chart-activate', nodeId: chartNodeId };
        expect(await mcp<Run>(controls, 'POST', stage)).toMatchObject({
          status: 200,
          body: { acceptedActivationTick: 0 },
        });
        expect(await rest<Run>(controls, 'POST', chart)).toMatchObject({
          status: 200,
          body: { acceptedActivationTick: 0 },
        });
        expect(await mcp<Run>(controls, 'POST', close)).toMatchObject({
          status: 200,
          body: { acceptedExploreTick: 0 },
        });
        const edited = await mcp<Run>(run);
        expect(edited.body.state).toMatchObject({
          status: 'paused',
          tick: 0,
          score: { position: { sceneId: scene.id, frame: 0 } },
          pendingInputs: 2,
          inputs: [{ tick: 0, sequence: 1, intent: close }],
        });
        expect(await rest<Run>(run)).toEqual(edited);
        expect((await rest(controls, 'POST', { kind: 'play' })).status).toBe(200);
        await expect
          .poll(async () => (await mcp<Run>(run)).body.state.inputs)
          .toEqual([
            { tick: 0, sequence: 1, intent: close },
            { tick: 1, sequence: 2, intent: { ...stage, input: 'api' } },
            {
              tick: 1,
              sequence: 3,
              intent: chart,
              chartActivation: {
                nodeId: chartNodeId,
                bindingId: authoredProjection.body.project!.chartBindings![0].id,
                markerId: chartMarker.id,
              },
            },
          ]);
        expect((await mcp(controls, 'POST', { kind: 'pause' })).status).toBe(200);
        const resumed = (await read()).body.state;
        expect(resumed.trace.filter(({ tick }) => tick === 1)).toMatchObject([
          { kind: 'arrival', via: 'start', position: { sceneId: scene.id, frame: 0 } },
          { kind: 'spriteActivation', outcome: 'handled', spriteId },
          { kind: 'arrival', markerId: stageMarker.id },
          { kind: 'arrival', markerId: chartMarker.id },
        ]);
        const replay = await rest<Run>(controls, 'POST', { kind: 'replay' });
        expect(replay.status).toBe(200);
        expect(replay.body.lastReplay).toMatchObject({ tick: resumed.tick, inputCount: 3 });
        expect(replay.body.state).toEqual(resumed);
        expect((await mcp(controls, 'POST', { kind: 'reset' })).status).toBe(200);
        await expect.poll(async () => (await read()).body.state).toEqual(original);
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
