import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type PlaywrightWorkerArgs,
} from '@playwright/test';
import { blankGraph, type Graph } from '../../src/model/types';
import type {
  StudioRunState,
  StudioWorkerCommand,
  StudioWorkerUpdate,
} from '../../src/simulation/protocol';
import type { StudioBridgeProjection } from '../../src/studio/bridge-commands';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioEnvelope,
} from '../../src/studio/document';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import type { StudioPlayerPackageSummary } from '../../src/studio/player/preparations';
import type { StageFrameExportJobStatus } from '../../src/studio/stage-frame-export-jobs';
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

type Command = {
  path: string;
  method?: 'GET' | 'POST' | 'DELETE';
  data?: unknown;
  operationId?: string;
};

type StudioDocument = StudioBridgeProjection & {
  activeRunId?: string;
  preparedPlayerPackage?: StudioPlayerPackageSummary;
};

function bridgeClient(request: APIRequestContext, transport: 'rest' | 'mcp') {
  return async <T>({ path, method = 'GET', data, operationId }: Command) => {
    if (transport === 'rest') {
      const response = await request.fetch(`/api/v1${path}`, {
        method,
        data,
        headers: operationId ? { [operationHeader]: operationId } : undefined,
      });
      return {
        status: response.status(),
        body: (await response.json()) as T,
        operationId: response.headers()[operationHeader],
      };
    }
    const response = await request.post('/mcp', {
      data: {
        jsonrpc: '2.0',
        id: randomUUID(),
        method: 'tools/call',
        params: {
          name: 'visual_nerve_request',
          arguments: { path, method, data, operationId },
        },
      },
    });
    expect(response.ok(), `MCP ${method} ${path}`).toBe(true);
    const envelope = await response.json();
    expect(envelope.error, `MCP ${method} ${path}`).toBeUndefined();
    const result = envelope.result.structuredContent;
    expect(envelope.result.isError).toBe(result.status >= 400);
    return {
      status: result.status as number,
      body: result.body as T,
      operationId: result.operationId as string | undefined,
    };
  };
}

async function openBridgeSettings(page: Page, bridge: URL) {
  const secure = bridge.protocol === 'https:';
  const engine = page.context().browser()?.browserType().name();
  if (secure && (engine === 'chromium' || engine === 'firefox'))
    await page.context().grantPermissions(['local-network-access'], {
      origin: new URL(page.url()).origin,
    });
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByText('Local connection details', { exact: true }).click();
  const scheme = secure ? 'wss' : 'ws';
  await page
    .getByLabel('Local bridge address', { exact: true })
    .fill(`${scheme}://${bridge.host}/bridge`);
  await page.getByRole('button', { name: 'Save connection', exact: true }).click();
  await expect(
    page.getByText(/Connection saved with MCP Off|Local connection updated/),
  ).toBeVisible();
}

function delayActivationAcknowledgement(page: Page) {
  return page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let armed = false;
    let requestId: string | undefined;
    let deliver: (() => void) | undefined;
    let acceptedTick: number | undefined;
    let playCommands = 0;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const result = message.data;
          if (
            !requestId ||
            result.kind !== 'studio-activation-result' ||
            result.requestId !== requestId
          )
            return;
          requestId = undefined;
          acceptedTick = 'tick' in result ? result.tick : undefined;
          message.stopImmediatePropagation();
          deliver = () => this.onmessage?.call(this, message);
        });
      }

      postMessage(
        message: StudioWorkerCommand,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (message.kind === 'studio-play' || message.kind === 'studio-play-command')
          playCommands++;
        if (armed && message.kind === 'studio-activation-command') {
          armed = false;
          requestId = message.requestId;
        }
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
    return {
      arm: () => {
        armed = true;
      },
      acceptedTick: () => acceptedTick,
      playCommands: () => playCommands,
      release: async () => {
        const held = deliver;
        deliver = undefined;
        held?.();
        await new Promise<void>((ready) =>
          requestAnimationFrame(() => requestAnimationFrame(() => ready())),
        );
      },
    };
  });
}

test('a later confirmed bridge Pause keeps a queued Stage activation paused after its delayed reply', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const gate = await delayActivationAcknowledgement(page);
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = bridgeClient(request, 'rest');
    const mcp = bridgeClient(request, 'mcp');
    await openBridgeSettings(page, bridge);
    await page.getByLabel('MCP access', { exact: true }).selectOption('write');
    await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    type Run = { id: string; status: StudioRunState['status']; state: StudioRunState };
    const diagram = `/diagrams/${fixture.envelope.graph.diagram.id}`;
    const studio = `${diagram}/studio`;
    const savedGraph = await rest<Graph>({ path: diagram });
    expect(savedGraph.status).toBe(200);
    const saved = await rest<StudioDocument>({ path: studio });
    expect(saved.status).toBe(200);
    const started = await rest<Run>({
      path: `${studio}/runs`,
      method: 'POST',
      data: { baseVersion: saved.body.baseVersion, start: { sceneId: fixture.sceneId, frame: 0 } },
    });
    expect(started).toMatchObject({ status: 201, body: { status: 'paused' } });
    const path = `${studio}/runs/${started.body.id}`;
    const read = () => rest<Run>({ path });
    const control = { path: `${path}/controls`, method: 'POST' as const };
    await expect.poll(read).toMatchObject({
      status: 200,
      body: { state: { status: 'paused', tick: 0, pendingInputs: 0 } },
    });
    await page.getByRole('button', { name: 'Preview Stage', exact: true }).click();
    const stage = page.locator('.studio-stage-viewport');
    const sprite = stage.locator(`[data-sprite-id="${fixture.spriteId}"]`);
    const activation = stage.getByRole('button', { name: `Activate ${actor}`, exact: true });
    await gate.evaluate((hold) => hold.arm());
    await activation.click();
    await expect.poll(() => gate.evaluate((hold) => hold.acceptedTick())).toBe(0);
    const pending = { status: 'paused', tick: 0, pendingInputs: 1, inputs: [] };
    await expect.poll(read).toMatchObject({ status: 200, body: { state: pending } });

    const paused = await mcp<Run>({ ...control, data: { kind: 'pause' } });
    expect(paused).toMatchObject({ status: 200, body: { id: started.body.id, state: pending } });
    await gate.evaluate((hold) => hold.release());
    expect(
      await gate.evaluate((hold) => hold.playCommands()),
      'Play sent by the older Stage input',
    ).toBe(0);
    expect((await read()).body.state).toEqual(paused.body.state);
    await expect(sprite).toHaveCSS('opacity', '1');

    const play = await rest<Run>({ ...control, data: { kind: 'play' } });
    expect(play).toMatchObject({ status: 200, body: { id: started.body.id, status: 'running' } });
    await expect(sprite).toHaveCSS('opacity', '0.31');
    const played = await read();
    expect(played.body.state).toMatchObject({
      pendingInputs: 0,
      inputs: [
        {
          tick: 0,
          sequence: 1,
          intent: { kind: 'sprite-activate', spriteId: fixture.spriteId, input: 'pointer' },
        },
      ],
      behaviors: {
        instanceProperties: expect.arrayContaining([
          expect.objectContaining({ instanceId: fixture.binding.id, values: { calls: 1 } }),
        ]),
      },
    });
    expect(await gate.evaluate((hold) => hold.playCommands())).toBe(1);
    expect(await rest<Graph>({ path: diagram })).toEqual(savedGraph);
  } finally {
    await request.dispose();
  }
});

async function checkStageActivationAfterInterruption(
  page: Page,
  requests: PlaywrightWorkerArgs['playwright']['request'],
  interruption: 'reset' | 'stop',
  transport: 'rest' | 'mcp' = 'mcp',
) {
  const bridge = new URL(bridgeOrigin!);
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const opening = { id: randomUUID(), sceneId: fixture.sceneId, frame: 0, name: 'Opening' };
  project.markers!.push(opening);
  project.explainSteps = [
    {
      id: randomUUID(),
      title: 'Try the Stage interaction',
      instruction: '',
      nodeIds: [],
      edgeIds: [],
      score: { markerId: opening.id, mode: 'reset' },
      pauseForExperiment: false,
    },
  ];
  await openScriptedStage(page, fixture);
  await approveScriptedStageSource(page, fixture);
  const gate = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    const paused: (() => void)[] = [];
    const rebuilt: (() => void)[] = [];
    let armed = false;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const update = message.data;
          if (!armed || update.kind !== 'studio-state' || update.state.status !== 'paused') return;
          if (update.resetRevision === 0 && update.state.score.started)
            paused.push(() => this.onmessage?.call(this, message));
          else if (update.resetRevision === 1)
            rebuilt.push(() => this.onmessage?.call(this, message));
          else return;
          message.stopImmediatePropagation();
        });
      }
    };
    return {
      arm: () => (armed = true),
      pauseHeld: () => paused.length > 0,
      resetHeld: () => rebuilt.length > 0,
      release: () => {
        armed = false;
        for (const deliver of [...rebuilt.splice(0), ...paused.splice(0)]) deliver();
      },
    };
  });
  const request = await requests.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = bridgeClient(request, 'rest');
    const mcp = bridgeClient(request, 'mcp');
    await openBridgeSettings(page, bridge);
    await page.getByLabel('MCP access', { exact: true }).selectOption('write');
    await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    type Run = { id: string; resetRevision: number; state: StudioRunState };
    const studio = `/diagrams/${graph.diagram.id}/studio`;
    expect(
      await rest({ path: '/presentation/open', method: 'POST', data: { source: 'explain' } }),
    ).toMatchObject({ status: 200, body: { status: 'playing' } });
    const { activeRunId } = (await rest<StudioDocument>({ path: studio })).body;
    expect(activeRunId).toBeDefined();
    const path = `${studio}/runs/${activeRunId}`;
    const read = () => rest<Run>({ path });
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    const activation = page.getByRole('button', { name: `Activate ${actor}`, exact: true });

    await gate.evaluate((hold) => hold.arm());
    await player.getByRole('button', { name: 'Pause presentation', exact: true }).press('Enter');
    await expect.poll(() => gate.evaluate((hold) => hold.pauseHeld())).toBe(true);
    expect((await read()).body.state).toMatchObject({
      status: 'running',
      pendingInputs: 0,
      score: { started: true },
    });
    await activation.press('Enter');
    const interrupting = (transport === 'rest' ? rest : mcp)<Run>({
      path: `${path}/controls`,
      method: 'POST',
      data: { kind: interruption },
    });
    if (interruption === 'reset') {
      await expect.poll(() => gate.evaluate((hold) => hold.resetHeld())).toBe(true);
      await activation.press('Enter');
      await gate.evaluate((hold) => hold.release());
      expect(await interrupting).toMatchObject({
        status: 200,
        body: { id: activeRunId, resetRevision: 1, state: { status: 'paused', tick: 0 } },
      });
    } else {
      expect(await interrupting).toMatchObject({
        status: 200,
        body: { id: activeRunId, status: 'stopped' },
      });
      await gate.evaluate((hold) => hold.release());
      expect((await read()).status).toBe(404);
    }

    // A fresh click serializes behind any older activation left in the editor's queue.
    await activation.click();
    const sprite = page.locator(`.studio-stage-viewport [data-sprite-id="${fixture.spriteId}"]`);
    await expect(sprite).toHaveCSS('opacity', '0.31');
    const active = (await rest<StudioDocument>({ path: studio })).body.activeRunId;
    expect(active).toBeDefined();
    if (interruption === 'stop') expect(active).not.toBe(activeRunId);
    else expect(active).toBe(activeRunId);
    const result = await rest<Run>({ path: `${studio}/runs/${active}` });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      resetRevision: interruption === 'reset' ? 1 : 0,
      state: {
        pendingInputs: 0,
        inputs: [
          {
            tick: 0,
            sequence: 1,
            intent: { kind: 'sprite-activate', spriteId: fixture.spriteId, input: 'pointer' },
          },
        ],
      },
    });
  } finally {
    await request.dispose();
    await gate.dispose();
  }
}

test('discards Stage activations queued before and during Reset', async ({ page, playwright }) => {
  await checkStageActivationAfterInterruption(page, playwright.request, 'reset');
});

for (const transport of ['rest', 'mcp'] as const) {
  test(`keeps a stopped run closed when a Stage activation was queued (${transport.toUpperCase()} Stop)`, async ({
    page,
    playwright,
  }) => {
    await checkStageActivationAfterInterruption(page, playwright.request, 'stop', transport);
  });
}

test('keeps paused Explore live while an admitted Explain marker waits for Play', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const staffing = project.exploreControls!.find(({ label }) => label === 'Staffing')!;
  const scene = { id: randomUUID(), name: 'Checkout', frameCount: 60 };
  const opening = { id: randomUUID(), name: 'Opening', sceneId: scene.id, frame: 0 };
  const marker = { ...opening, id: randomUUID(), name: 'Waiting desk', frame: 17 };
  const first = {
    id: randomUUID(),
    title: 'Opening experiment',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: opening.id, mode: 'reset' as const },
    pauseForExperiment: true,
    exploreControlIds: [staffing.id],
  };
  const second = {
    ...first,
    id: randomUUID(),
    title: 'Waiting desk experiment',
    score: { markerId: marker.id, mode: 'continue' as const },
  };
  project.scenes = [scene];
  project.markers = [opening, marker];
  project.explainSteps = [first, second];
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'paused-explore-with-pending-explain.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = bridgeClient(request, 'rest');
    const mcp = bridgeClient(request, 'mcp');
    await openBridgeSettings(page, bridge);
    await page.getByLabel('MCP access', { exact: true }).selectOption('write');
    await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    type Run = {
      status: StudioRunState['status'];
      state: StudioRunState;
      acceptedExploreTick?: number;
    };
    const diagramId = graph.diagram.id;
    const studio = `/diagrams/${diagramId}/studio`;
    const beforeOpening = new Set(page.workers());
    expect(
      await rest({
        path: '/presentation/open',
        method: 'POST',
        data: { diagramId, source: 'explain', stepId: first.id },
      }),
    ).toMatchObject({ status: 200, body: { explainStepId: first.id, status: 'paused' } });
    const { activeRunId } = (await rest<StudioDocument>({ path: studio })).body;
    expect(activeRunId).toBeDefined();
    const path = `${studio}/runs/${activeRunId}`;
    const control = { path: `${path}/controls`, method: 'POST' as const };
    const read = () => rest<Run>({ path });
    const initial = (await read()).body.state;
    const position = { sceneId: scene.id, frame: 0 };
    expect(initial).toMatchObject({ status: 'paused', pendingInputs: 0, score: { position } });

    const goto = { kind: 'goto', markerId: marker.id };
    const ordinary = await rest<Run>({ ...control, data: goto });
    expect(ordinary).toMatchObject({ status: 200, body: { state: { pendingInputs: 1 } } });
    const workers = page.workers().filter((worker) => !beforeOpening.has(worker));
    const worker = workers.find((worker) => /\/worker[-.]/.test(new URL(worker.url()).pathname));
    if (!worker) throw new Error('Opening Explain did not create its simulation Worker.');
    // Keep real-time pacing at the current boundary until the bridge has sent global Pause.
    const releaseClock = await worker.evaluateHandle(() => {
      const current = performance.now();
      const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
      Object.defineProperty(performance, 'now', { configurable: true, value: () => current });
      return () => {
        if (descriptor) Object.defineProperty(performance, 'now', descriptor);
        else Reflect.deleteProperty(performance, 'now');
      };
    });
    let seekFinished = false;
    const seeking = rest({
      path: '/presentation/seek',
      method: 'POST',
      data: { stepId: second.id },
    })
      .catch((error: unknown) => ({ error: String(error) }))
      .finally(() => {
        seekFinished = true;
      });
    const pending = { tick: initial.tick, pendingInputs: 2, inputs: [], score: { position } };
    await expect
      .poll(read)
      .toMatchObject({ status: 200, body: { state: { ...pending, status: 'running' } } });
    const paused = await mcp<Run>({ ...control, data: { kind: 'pause' } });
    expect(paused).toMatchObject({
      status: 200,
      body: { state: { ...pending, status: 'paused' } },
    });
    await releaseClock.evaluate((release) => release());
    await releaseClock.dispose();

    const edits = [3, 5].map((value) => ({ kind: 'explore-set', controlId: staffing.id, value }));
    const ticks: number[] = [];
    for (const [index, send] of [rest, mcp].entries()) {
      const intent = edits[index];
      const edit = await send<Run>({ ...control, data: intent });
      expect(edit.status).toBe(200);
      const tick = edit.body.acceptedExploreTick!;
      expect(tick).toBeGreaterThan(ticks.at(-1) ?? initial.tick);
      ticks.push(tick);
      await expect.poll(read).toMatchObject({
        status: 200,
        body: {
          state: {
            status: 'paused',
            tick,
            pendingInputs: 2,
            score: { position },
            trace: initial.trace,
            explore: { values: { [staffing.id]: intent.value }, pendingValues: {} },
            inputs: ticks.map((at, offset) => ({
              tick: at,
              sequence: offset + 1,
              intent: edits[offset],
            })),
          },
        },
      });
    }
    const beforePlay = (await read()).body.state;
    expect(await mcp<Run>({ ...control, data: { kind: 'replay' } })).toMatchObject({
      status: 200,
      body: { state: beforePlay },
    });
    expect(seekFinished).toBe(false);

    expect((await rest({ ...control, data: { kind: 'play' } })).status).toBe(200);
    expect(await seeking).toMatchObject({
      status: 200,
      body: { explainStepId: second.id, status: 'paused' },
    });
    const resumed = (await read()).body.state;
    const jumpedAt = ticks.at(-1)! + 1;
    expect(resumed).toMatchObject({
      status: 'paused',
      tick: jumpedAt,
      pendingInputs: 0,
      score: { position: { sceneId: scene.id, frame: marker.frame } },
      explore: { values: { [staffing.id]: 5 } },
    });
    expect(resumed.inputs.slice(2)).toEqual([
      { tick: jumpedAt, sequence: 3, intent: goto },
      { tick: jumpedAt, sequence: 4, intent: goto, explainMarkerOrdinal: 1 },
    ]);
    expect(await mcp<Run>({ ...control, data: { kind: 'replay' } })).toMatchObject({
      status: 200,
      body: { state: resumed },
    });

    expect(await mcp({ ...control, data: { kind: 'stop' } })).toMatchObject({ status: 200 });
    expect(await read()).toMatchObject({ status: 404 });
    expect(await rest({ path: '/presentation' })).toMatchObject({
      status: 200,
      body: { explainStepId: second.id, status: 'paused' },
    });
    expect(await rest({ path: '/presentation/play', method: 'POST', data: {} })).toMatchObject({
      status: 200,
      body: { explainStepId: second.id, status: 'playing' },
    });
    const restarted = (await rest<StudioDocument>({ path: studio })).body.activeRunId;
    expect(restarted).toBeTruthy();
    expect(restarted).not.toBe(activeRunId);
    expect(await mcp<Run>({ path: `${studio}/runs/${restarted}` })).toMatchObject({
      status: 200,
      body: {
        state: {
          status: 'running',
          pendingInputs: 0,
          inputs: [],
          explore: { values: { [staffing.id]: staffing.input.initial } },
          trace: expect.arrayContaining([
            expect.objectContaining({
              kind: 'arrival',
              via: 'start',
              markerId: marker.id,
              tick: 0,
            }),
          ]),
        },
      },
    });
  } finally {
    await request.dispose();
  }
});

test('clears Explore drafts on confirmed same-run resets from Score, REST and MCP', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  project.scenes.push({ id: randomUUID(), name: 'Draft reset test', frameCount: 300 });
  const offeredLoad = project.exploreControls!.find(({ label }) => label === 'Offered load')!;
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-draft-reset.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = bridgeClient(request, 'rest');
    const mcp = bridgeClient(request, 'mcp');
    await openBridgeSettings(page, bridge);
    await page.getByLabel('MCP access', { exact: true }).selectOption('write');
    await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await rest({ path: '/settings/mcp-access' })).body)
      .toBe('write');
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    const gate = await page.evaluateHandle(() => {
      const NativeWorker = window.Worker;
      let armed = false;
      let waiting = false;
      let held: (() => void) | undefined;
      window.Worker = class extends NativeWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
            const result = message.data;
            if (!waiting || result.kind !== 'studio-state' || result.state.tick !== 0) return;
            waiting = false;
            message.stopImmediatePropagation();
            held = () => this.onmessage?.call(this, message);
          });
        }

        postMessage(
          message: { kind: string },
          options?: Transferable[] | StructuredSerializeOptions,
        ) {
          if (armed && message.kind === 'studio-reset') {
            armed = false;
            waiting = true;
          }
          if (Array.isArray(options)) super.postMessage(message, options);
          else super.postMessage(message, options);
        }
      };
      return {
        arm: () => {
          armed = true;
        },
        held: () => !!held,
        release: async () => {
          held?.();
          held = undefined;
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        },
      };
    });

    await page
      .getByRole('group', { name: 'Studio mode', exact: true })
      .getByRole('button', { name: 'Explore', exact: true })
      .click();
    const panel = page.getByRole('region', { name: 'Inspector panel', exact: true });
    const playback = panel.getByRole('group', { name: 'Explore playback', exact: true });
    const offered = panel.getByRole('article', { name: offeredLoad.label, exact: true });
    const draft = offered.getByRole('spinbutton', { name: 'Offered load value', exact: true });
    const apply = offered.getByRole('button', { name: 'Apply Offered load', exact: true });
    const value = offered.locator('output');
    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    await playback.getByRole('button', { name: 'Play Explore', exact: true }).click();
    const pause = playback.getByRole('button', { name: 'Pause Explore', exact: true });
    await expect(pause).toBeEnabled();
    const studioPath = `/diagrams/${graph.diagram.id}/studio`;
    const { activeRunId } = (await rest<StudioDocument>({ path: studioPath })).body;
    expect(activeRunId).toBeTruthy();
    const runPath = `${studioPath}/runs/${activeRunId}`;
    type Run = { id: string; state: StudioRunState };
    const read = () => rest<Run>({ path: runPath });
    const control = { path: `${runPath}/controls`, method: 'POST' as const };
    await draft.fill('5400');
    await apply.click();
    await expect(value).toHaveText('5400 items/hour');

    await draft.fill('7200');
    const tick = (await read()).body.state.tick;
    await expect.poll(async () => (await read()).body.state.tick).toBeGreaterThan(tick);
    await expect(draft).toHaveValue('7200');
    await pause.click();
    await expect(pause).toBeDisabled();
    const update = await rest({
      ...control,
      data: { kind: 'explore-set', controlId: offeredLoad.id, value: 1800 },
    });
    expect(update.status).toBe(200);
    await expect(value).toHaveText('1800 items/hour');
    await expect(draft).toHaveValue('7200');

    const assertReset = async () => {
      await expect.poll(read).toMatchObject({
        status: 200,
        body: { id: activeRunId, state: { tick: 0, status: 'paused', inputs: [] } },
      });
      await expect(value).toHaveText('3600 items/hour');
      await expect(draft).toHaveValue('3600');
      await expect(apply).toBeDisabled();
    };
    await test.step('Score Reset clears the draft on the current run', async () => {
      await score.getByRole('button', { name: 'Reset', exact: true }).click();
      await assertReset();
    });
    await test.step('REST Reset clears a focused draft even at the initial boundary', async () => {
      await draft.fill('7200');
      await draft.focus();
      expect(await rest<Run>({ ...control, data: { kind: 'reset' } })).toMatchObject({
        status: 200,
        body: { id: activeRunId, state: { tick: 0, status: 'paused', inputs: [] } },
      });
      await assertReset();
      await expect(draft).toBeFocused();
    });
    await test.step('the next Worker publication can confirm MCP Reset when its first reply is delayed', async () => {
      expect((await rest({ ...control, data: { kind: 'play' } })).status).toBe(200);
      await expect.poll(async () => (await read()).body.state.tick).toBeGreaterThan(0);
      await pause.click();
      await expect(pause).toBeDisabled();
      await draft.fill('7200');
      await draft.focus();
      const reserved = await rest<{ operationId: string }>({
        path: '/operations',
        method: 'POST',
        data: {},
      });
      expect(reserved.status).toBe(201);
      const { operationId } = reserved.body;
      const resetCommand = { ...control, operationId, data: { kind: 'reset' } };
      await gate.evaluate((probe) => probe.arm());
      const reset = mcp<Run>(resetCommand);
      try {
        await expect.poll(() => gate.evaluate((probe) => probe.held())).toBe(true);
        await expect(draft).toHaveValue('7200');
        await expect(apply).toBeDisabled();
        expect((await read()).body.state.tick).toBeGreaterThan(0);
        expect((await rest({ path: `/operations/${operationId}` })).body).toMatchObject({
          state: 'running',
        });
        expect((await rest({ ...control, data: { kind: 'pause' } })).status).toBe(200);
        const confirmed = await reset;
        expect(confirmed).toMatchObject({
          status: 200,
          body: { id: activeRunId, state: { tick: 0, status: 'paused', inputs: [] } },
        });
        expect(await rest<Run>(resetCommand)).toEqual(confirmed);
        await assertReset();
        await expect(draft).toBeFocused();
        await draft.fill('5400');
      } finally {
        await gate.evaluate((probe) => probe.release());
        await reset;
      }
      await expect(draft).toHaveValue('5400');
      await expect(draft).toBeFocused();
    });
    await test.step('Stop cancels a Reset whose Worker state has not published', async () => {
      await gate.evaluate((probe) => probe.arm());
      const reset = rest<Run>({ ...control, data: { kind: 'reset' } });
      try {
        await expect.poll(() => gate.evaluate((probe) => probe.held())).toBe(true);
        expect(await mcp({ ...control, data: { kind: 'stop' } })).toMatchObject({
          status: 200,
          body: { id: activeRunId, status: 'stopped' },
        });
        expect(await reset).toMatchObject({
          status: 409,
          body: { error: 'The Studio runtime ended. Play the current project again.' },
        });
      } finally {
        await gate.evaluate((probe) => probe.release());
        await reset;
      }
      expect((await read()).status).toBe(404);
    });
  } finally {
    await request.dispose();
  }
});

test('rejects Play and live Score commands during preview while preserving the original run', async ({
  page,
  playwright,
}) => {
  const bridge = new URL(bridgeOrigin!);
  await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  const sceneId = randomUUID();
  const alternateSceneId = randomUUID();
  const markerId = randomUUID();
  const project = getStudioProject(graph)!;
  project.scenes.push(
    { id: sceneId, name: 'Preview check', frameCount: 90 },
    { id: alternateSceneId, name: 'Alternate scene', frameCount: 90 },
  );
  project.markers = [
    ...(project.markers ?? []),
    { id: markerId, name: 'Alternate start', sceneId: alternateSceneId, frame: 4 },
  ];
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'play-preview-conflict.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
  });
  try {
    const rest = bridgeClient(request, 'rest');
    const mcp = bridgeClient(request, 'mcp');
    await openBridgeSettings(page, bridge);
    await page.getByLabel('MCP access', { exact: true }).selectOption('write');
    await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();

    const studio = `/diagrams/${graph.diagram.id}/studio`;
    const saved = await rest<StudioDocument>({ path: studio });
    type Run = { id: string; status: string; state: StudioRunState; snapshotId: number };
    const started = await rest<Run>({
      path: `${studio}/runs`,
      method: 'POST',
      data: {
        baseVersion: saved.body.baseVersion,
        durationSeconds: 10,
        start: { sceneId, frame: 0 },
      },
    });
    expect(started.status).toBe(201);
    const path = `${studio}/runs/${started.body.id}`;
    const read = () => rest<Run>({ path });
    const control = { path: `${path}/controls`, method: 'POST' as const };
    const queuedIntent = { kind: 'signal', signal: 'queued before preview' };
    const queued = await mcp<Run>({ ...control, data: queuedIntent });
    expect(queued).toMatchObject({ status: 200, body: { state: { pendingInputs: 1 } } });
    const position = { sceneId, frame: 15 };
    const previewOperation = await rest<{ operationId: string }>({
      path: '/operations',
      method: 'POST',
      data: {},
    });
    const previewRequest = {
      ...control,
      operationId: previewOperation.body.operationId,
      data: { kind: 'preview', position },
    };
    const preview = await rest<Run>(previewRequest);
    expect(preview).toMatchObject({
      status: 200,
      body: { status: 'paused', snapshotId: expect.any(Number), state: { preview: { position } } },
    });
    expect(await mcp(previewRequest)).toEqual(preview);
    expect(await read()).toMatchObject({ status: 200, body: preview.body });
    const reserved = await rest<{ operationId: string }>({
      path: '/operations',
      method: 'POST',
      data: {},
    });
    expect(reserved.status).toBe(201);
    const rejectedPlay = {
      ...control,
      operationId: reserved.body.operationId,
      data: { kind: 'play' },
    };
    const rejected = await rest(rejectedPlay);
    expect(rejected.status).toBe(409);
    expect(rejected.body).toEqual({ error: 'Leave Studio preview before playing.' });
    expect(await mcp(rejectedPlay)).toEqual(rejected);
    expect(await read()).toMatchObject({ status: 200, body: preview.body });

    const goto = { ...control, data: { kind: 'goto', markerId } };
    for (const invoke of [rest, mcp]) {
      const rejectedGoto = await invoke(goto);
      expect(rejectedGoto.status).toBe(409);
      expect(rejectedGoto.body).toEqual({
        error: 'Leave the Score preview before sending live Score commands.',
      });
      expect(await read()).toMatchObject({ status: 200, body: preview.body });
    }

    const live = await mcp<Run>({ ...control, data: { kind: 'leave-preview' } });
    expect(live.status).toBe(200);
    expect(live.body.state).toEqual(queued.body.state);
    expect(await read()).toMatchObject({ status: 200, body: live.body });
    const playOperation = await rest<{ operationId: string }>({
      path: '/operations',
      method: 'POST',
      data: {},
    });
    expect(playOperation.status).toBe(201);
    const play = { ...rejectedPlay, operationId: playOperation.body.operationId };
    const played = await rest<Run>(play);
    expect(played).toMatchObject({
      status: 200,
      body: { id: started.body.id, status: 'running', state: { status: 'running' } },
    });
    expect(played.body.state.preview).toBeUndefined();
    expect(await mcp(play)).toEqual(played);
    await expect
      .poll(async () => (await read()).body.state.inputs)
      .toEqual([{ tick: 0, sequence: 1, intent: queuedIntent }]);

    const pauseOperation = await rest<{ operationId: string }>({
      path: '/operations',
      method: 'POST',
      data: {},
    });
    expect(pauseOperation.status).toBe(201);
    const pause = {
      ...control,
      operationId: pauseOperation.body.operationId,
      data: { kind: 'pause' },
    };
    const frozen = await mcp<Run>(pause);
    expect(frozen).toMatchObject({
      status: 200,
      body: {
        id: started.body.id,
        status: 'paused',
        state: {
          status: 'paused',
          pendingInputs: 0,
          score: { position: { sceneId } },
          inputs: [{ tick: 0, sequence: 1, intent: queuedIntent }],
        },
      },
    });
    expect(frozen.body.snapshotId).toBeGreaterThan(played.body.snapshotId);
    expect(await rest(pause)).toEqual(frozen);
    expect(await read()).toMatchObject({ status: 200, body: frozen.body });
  } finally {
    await request.dispose();
  }
});

test('revokes Studio browser authority across grants, vault lock, unlock, and tab close', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const bridge = new URL(bridgeOrigin!);
  const password = await openWorkspace(page);
  const graph = blankGraph('Studio grant lifecycle');
  const project = emptyStudioProject();
  const scene = { id: randomUUID(), name: 'Saved authority scene', frameCount: 60 };
  const position = { sceneId: scene.id, frame: 0 };
  const marker = { id: randomUUID(), name: 'Start here', ...position };
  const step = {
    id: randomUUID(),
    title: 'Audience authority step',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    score: { markerId: marker.id, mode: 'reset' as const },
    pauseForExperiment: true,
  };
  const text = 'Saved Stage artwork';
  const castId = randomUUID();
  project.scenes = [scene];
  project.markers = [marker];
  project.explainSteps = [step];
  project.stageFrame = { widthPx: 240, heightPx: 120, background: '#ffffff' };
  project.cast = [{ id: castId, name: text, content: { kind: 'text', text } }];
  project.sprites = [
    {
      id: randomUUID(),
      castId,
      name: text,
      opacity: 1,
      transform: { xPx: 20, yPx: 20, widthPx: 200, heightPx: 80, rotationRad: 0 },
    },
  ];
  graph.diagram.settings.studio = project;
  const trialDefinition = {
    id: randomUUID(),
    name: 'Report the frame at a trial',
    version: 4 as const,
    source: 'on frameEntered\n  signal score "test-only"\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [trialDefinition], bindings: [] };
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'grant-lifecycle.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const heading = page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const request = await playwright.request.newContext({
    baseURL: bridge.origin,
    ignoreHTTPSErrors: bridge.protocol === 'https:',
    extraHTTPHeaders: { Origin: new URL(page.url()).origin },
    timeout: 60_000,
  });
  try {
    const rest = bridgeClient(request, 'rest');
    const mcp = bridgeClient(request, 'mcp');
    const studio = { path: `/diagrams/${graph.diagram.id}/studio` };
    const catalog = { path: `${studio.path}/cast-collections` };
    const trial = (baseVersion: number) => ({
      path: `${studio.path}/behavior-trials`,
      method: 'POST' as const,
      data: {
        source: { kind: 'saved', definitionId: trialDefinition.id, baseVersion, scope: 'frame' },
        event: { kind: 'frameEntered', ...position, tick: 0, arrivalOrdinal: 1 },
      },
    });
    const projectExport = (baseVersion: number) => ({
      path: '/studio/project-exports',
      method: 'POST' as const,
      data: { diagramId: graph.diagram.id, baseVersion },
    });
    const projectImport = {
      path: '/studio/project-imports',
      method: 'POST' as const,
      data: { bytes: 42 },
    };
    const presentation = { path: '/presentation' };
    const readStudio = () => rest<StudioDocument>(studio);
    const settings = () =>
      page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
    const access = page.getByLabel('MCP access', { exact: true });

    async function closeSettingsAfterAccess(value: 'off' | 'read' | 'write') {
      await access.selectOption(value);
      if (value !== 'off') {
        await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
        await expect
          .poll(async () => (await rest({ path: '/settings/mcp-access' })).body)
          .toBe(value);
      }
      await page.getByRole('button', { name: 'Done', exact: true }).click();
    }
    const chooseAccess = async (value: 'off' | 'read' | 'write') => {
      await settings();
      await closeSettingsAfterAccess(value);
    };
    const waitForDisconnect = () =>
      expect
        .poll(async () => (await (await request.get('/api/v1/health')).json()).connected)
        .toBe(0);
    async function denied(commands: Command[], status: number, body: object) {
      for (const command of commands) {
        const [http, rpc] = await Promise.all([rest(command), mcp(command)]);
        const label = `${command.method ?? 'GET'} ${command.path}`;
        expect(http, label).toMatchObject({ status, body });
        expect(rpc.status, label).toBe(http.status);
        expect(rpc.body, label).toEqual(http.body);
      }
    }

    const stage = (baseVersion: number) => ({
      path: `${studio.path}/frame-exports`,
      method: 'POST' as const,
      data: { format: 'svg', source: { kind: 'saved', baseVersion, position } },
    });
    const prepare = (baseVersion: number) => ({
      path: `${studio.path}/player-packages/prepare`,
      method: 'POST' as const,
      data: {
        baseVersion,
        selection: { sceneIds: [scene.id], explainStepIds: [step.id], controlIds: [] },
        options: { seed: 42, durationSeconds: 2 },
      },
    });
    const opening = {
      path: '/presentation/open',
      method: 'POST' as const,
      data: { diagramId: graph.diagram.id, source: 'explain', stepId: step.id },
    };
    const frameResult = (job: StageFrameExportJobStatus) => ({
      path: `${studio.path}/frame-exports/${job.jobId}/result`,
    });
    const unavailable = {
      error: expect.stringMatching(/^No active Visual Nerve browser session\./),
    };
    const locked = {
      error: 'Unlock the workspace in the browser to continue.',
      code: 'WORKSPACE_LOCKED',
    };
    const freshGrant = { error: 'Choose a fresh MCP access grant in browser Settings.' };

    await openBridgeSettings(page, bridge);
    await closeSettingsAfterAccess('read');

    const saved = await readStudio();
    expect(saved).toMatchObject({ status: 200, body: { project: { scenes: [scene] } } });
    expect(await mcp(studio)).toEqual(saved);
    const revision = saved.body.baseVersion;
    const castSelection = { memberIds: [castId], behaviorIds: [] };
    const saveCollection = (baseVersion: number) => ({
      ...catalog,
      method: 'POST' as const,
      data: { baseVersion, ...castSelection, name: 'Stage artwork collection' },
    });
    const editedScene = { ...scene, name: 'Saved before the next vault lock' };
    const author = {
      path: `${studio.path}/commands`,
      method: 'POST' as const,
      data: { baseVersion: revision, actions: [{ type: 'scene.upsert', scene: editedScene }] },
    };
    const start = {
      path: `${studio.path}/runs`,
      method: 'POST' as const,
      data: { baseVersion: revision, seed: 42, durationSeconds: 2 },
    };
    const writes = [
      author,
      start,
      prepare(revision),
      opening,
      saveCollection(revision),
      projectImport,
    ];

    await test.step('Read only permits projection and exact Stage export', async () => {
      expect(await mcp(presentation)).toMatchObject({ status: 200, body: { open: false } });
      expect(await rest(catalog)).toMatchObject({ status: 200, body: { collections: [] } });
      expect(await mcp(trial(revision))).toMatchObject({
        status: 200,
        body: { result: { ok: true, effects: [{ kind: 'signalScore', signal: 'test-only' }] } },
      });
      await denied(writes, 403, {
        error: 'MCP has read-only access. Enable Read + write to change diagrams.',
      });
    });
    const readOnlyJob = await rest<StageFrameExportJobStatus>(stage(revision));
    expect(readOnlyJob).toMatchObject({ status: 201, operationId: expect.any(String) });
    expect(await mcp({ ...stage(revision), operationId: readOnlyJob.operationId })).toEqual(
      readOnlyJob,
    );
    const readOnlyResult = frameResult(readOnlyJob.body);
    await expect.poll(async () => (await rest(readOnlyResult)).status).toBe(200);
    const result = await mcp<{ data: string }>(readOnlyResult);
    expect(result).toMatchObject({
      status: 200,
      body: { mimeType: 'image/svg+xml', complete: true },
    });
    expect(Buffer.from(result.body.data, 'base64').toString('utf8')).toContain(text);
    expect(await readStudio()).toEqual(saved);

    await test.step('explicit Off disconnects all representative routes', async () => {
      await chooseAccess('off');
      await waitForDisconnect();
      await denied(
        [studio, catalog, ...writes, readOnlyResult, projectExport(revision), trial(revision)],
        503,
        unavailable,
      );
    });

    await chooseAccess('write');
    expect(await readStudio()).toEqual(saved);
    expect(await mcp(readOnlyResult)).toMatchObject({ status: 404 });
    const committed = await mcp<{ baseVersion: number }>(author);
    expect(committed).toMatchObject({
      status: 200,
      body: { baseVersion: revision + 1 },
      operationId: expect.any(String),
    });
    const editedRevision = committed.body.baseVersion;
    const collection = await rest<{ id: string }>(saveCollection(editedRevision));
    expect(collection).toMatchObject({ status: 201, body: { id: expect.any(String) } });
    const collectionPath = `${catalog.path}/${collection.body.id}`;
    const destinationSelection = { baseVersion: editedRevision, ...castSelection };
    const download = await mcp<{ id: string }>(projectExport(editedRevision));
    const upload = await rest<{ id: string }>(projectImport);
    expect(download.status).toBe(201);
    expect(upload.status).toBe(201);
    const nativeDownload = { path: `/studio/project-exports/${download.body.id}?limit=32` };
    const nativeUpload = { path: `/studio/project-imports/${upload.body.id}` };
    const opened = await rest(opening);
    expect(opened).toMatchObject({
      status: 200,
      body: { open: true, source: 'explain', explainStepId: step.id, status: 'paused' },
    });
    await expect
      .poll(async () => (await readStudio()).body.activeRunId)
      .toEqual(expect.any(String));
    const run = { path: `${studio.path}/runs/${(await readStudio()).body.activeRunId}` };
    expect(await mcp(run)).toMatchObject({
      status: 200,
      body: { status: 'paused', state: { tick: 0 } },
    });
    const prepared = await mcp<StudioPlayerPackageSummary>(prepare(editedRevision));
    expect(prepared).toMatchObject({ status: 200, body: { baseVersion: editedRevision } });
    const job = await mcp<StageFrameExportJobStatus>(stage(editedRevision));
    expect(job).toMatchObject({ status: 201 });
    const jobResult = frameResult(job.body);
    await expect.poll(async () => (await rest(jobResult)).status).toBe(200);
    const beforeLock = await readStudio();
    expect(beforeLock.body.preparedPlayerPackage).toEqual(prepared.body);

    const liveWrite = {
      path: `${run.path}/controls`,
      method: 'POST' as const,
      data: { kind: 'play' },
    };
    const probes = [
      studio,
      run,
      author,
      liveWrite,
      jobResult,
      prepare(editedRevision),
      opening,
      catalog,
      saveCollection(editedRevision),
      { path: `${collectionPath}/preview`, method: 'POST' as const, data: destinationSelection },
      { path: `${collectionPath}/import`, method: 'POST' as const, data: destinationSelection },
      projectImport,
      nativeUpload,
      nativeDownload,
      trial(editedRevision),
    ];
    await test.step('vault lock leaves control transport but blocks content', async () => {
      expect(await rest({ path: '/workspace/lock', method: 'POST', data: {} })).toMatchObject({
        status: 200,
        body: { state: 'locked', cipher: 'AES-256-GCM' },
      });
      await expect(
        page.getByRole('dialog', { name: 'Unlock your workspace', exact: true }),
      ).toBeVisible();
      await denied(probes, 423, locked);
    });

    await test.step('unlock requires a fresh grant and preserves authored work only', async () => {
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).click();
      await expect(heading).toBeVisible();
      await denied(probes, 403, freshGrant);
      await settings();
      await expect(access).toHaveValue('off');
      await closeSettingsAfterAccess('write');
      const restored = await readStudio();
      expect(restored).toMatchObject({
        status: 200,
        body: { baseVersion: editedRevision, project: beforeLock.body.project },
      });
      expect(await mcp(studio)).toEqual(restored);
      expect(await mcp(catalog)).toMatchObject({
        status: 200,
        body: { collections: [collection.body] },
      });
      expect(restored.body.activeRunId).toBeUndefined();
      expect(restored.body.preparedPlayerPackage).toBeUndefined();
      expect(await rest(run)).toMatchObject({ status: 404 });
      expect(await mcp(jobResult)).toMatchObject({ status: 404 });
      expect(await rest(nativeDownload)).toMatchObject({ status: 404 });
      expect(await mcp(nativeUpload)).toMatchObject({ status: 404 });
      expect(await rest(presentation)).toMatchObject({ status: 200, body: { open: false } });
      await denied([{ ...author, operationId: committed.operationId }], 409, {
        code: 'OPERATION_OUTCOME_UNKNOWN',
      });
    });

    await test.step('closing the workspace tab stops serving all Studio content', async () => {
      await page.close();
      await waitForDisconnect();
      await denied(probes, 503, unavailable);
    });
  } finally {
    await request.dispose();
  }
});
