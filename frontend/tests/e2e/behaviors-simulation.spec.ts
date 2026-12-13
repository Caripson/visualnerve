import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { acknowledge } from './fixtures';
import type { BehaviorLibrary } from '../../src/behaviors/document';
import type { Graph } from '../../src/model/types';
import type { SimulationRunInfo } from '../../src/simulation/service';
import type {
  SimulationBehaviorTrace,
  SimulationComparison,
  SimulationResult,
  SimulationState,
} from '../../src/simulation/types';

test.skip(
  process.env.VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW !== '1',
  'Requires the Behavior preview build',
);

async function openDemo(page: Page, demo: string) {
  await page.goto(`/app/?behaviors=1&demo=${demo}`);
  await acknowledge(page);
  await expect(page.getByRole('region', { name: 'Process Simulator', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Behavior library' })).toBeVisible();
}

async function reviewCheckoutSources(page: Page) {
  await page.getByRole('button', { name: 'Behavior library' }).click();
  for (const name of ['Kötröskel', 'Öppna reservkassa']) {
    await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
    await page.getByText('Saved source', { exact: true }).click();
    await page.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  }
  await page.keyboard.press('Escape');
}

async function run(page: Page, speed: '100' | 'max', runs: number) {
  await page.getByLabel('Simulation speed').selectOption(speed);
  await page.getByRole('button', { name: 'Play simulation', exact: true }).click();
  await expect(page.locator('.simulation-run-status')).toHaveText('completed');
  await expect(page.getByLabel('Replay run').locator('option')).toHaveCount(runs + 1);
}

async function outcome(page: Page, completed: number) {
  // Completed is the third metric column in the selected saved run table.
  const runId = await page.getByLabel('Replay run').inputValue();
  const row = page.locator('.simulation-results tbody tr').filter({
    has: page.getByRole('checkbox', { name: `Compare run ${runId}`, exact: true }),
  });
  await expect(row.locator('td').nth(2)).toHaveText(String(completed));
}

function bridgeCall(request: APIRequestContext, transport: 'rest' | 'mcp') {
  return async <T>(path: string, method = 'GET', data?: unknown, status = 200): Promise<T> => {
    const operation = `${transport.toUpperCase()} ${method} ${path}`;
    if (transport === 'rest') {
      const response = await request.fetch(`/api/v1${path}`, { method, data });
      const body = await response.json();
      expect(
        response.status(),
        response.ok() ? operation : `${operation} ${JSON.stringify(body)}`,
      ).toBe(status);
      return body as T;
    }
    const response = await request.post('/mcp', {
      data: {
        jsonrpc: '2.0',
        id: crypto.randomUUID(),
        method: 'tools/call',
        params: { name: 'visual_nerve_request', arguments: { path, method, data } },
      },
    });
    expect(response.ok()).toBe(true);
    const envelope = await response.json();
    expect(envelope.error).toBeUndefined();
    const result = envelope.result.structuredContent;
    expect(
      result.status,
      result.status < 400 ? operation : `${operation} ${JSON.stringify(result.body)}`,
    ).toBe(status);
    expect(envelope.result.isError).toBe(status >= 400);
    return result.body as T;
  };
}

async function setBridgeAccess(page: Page, request: APIRequestContext, grant: 'read' | 'write') {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByLabel('MCP access', { exact: true }).selectOption(grant);
  await expect(page.getByText('MCP connection: Connected', { exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const response = await request.get('/api/v1/settings/mcp-access');
      return response.ok() ? response.json() : response.status();
    })
    .toBe(grant);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

test('concurrent REST and MCP starts run and replay the same reviewed scenario in the browser Worker', async ({
  page,
  request,
}) => {
  const workerURLs: string[] = [];
  page.on('worker', (worker) => workerURLs.push(worker.url()));
  await openDemo(page, 'behaviors-cashier');
  await setBridgeAccess(page, request, 'write');
  const rest = bridgeCall(request, 'rest');
  const mcp = bridgeCall(request, 'mcp');
  expect(await rest('/simulation/capabilities')).toMatchObject({
    behaviors: { enabled: true, runOption: 'behaviorsEnabled', traceStream: 'behavior' },
  });
  const [diagram] = await rest<Graph['diagram'][]>('/diagrams?type=process-simulator');
  expect(diagram.name).toMatch(/Behavior demo: Checkout/);
  await expect(page.locator('.document-actions .save-status')).toHaveText('Saved');
  const document = await rest<BehaviorLibrary & { baseVersion: number }>(
    `/diagrams/${diagram.id}/behaviors`,
  );
  const [watch] = document.bindings;
  const simulation = `/diagrams/${diagram.id}/simulation`;
  const runs = `${simulation}/runs`;
  const scenarioId = 'assisted-checkout';
  const { simulation: savedModel } = await rest<Graph>(
    `${simulation}/scenarios`,
    'POST',
    {
      baseVersion: document.baseVersion,
      value: {
        id: scenarioId,
        name: 'Assisted checkout',
        overrides: { behaviors: { [watch.id]: { parameters: { threshold: 14 } } } },
      },
    },
    201,
  );
  expect(await mcp(`${simulation}/scenarios/${scenarioId}`)).toMatchObject({
    overrides: { behaviors: { [watch.id]: { parameters: { threshold: 14 } } } },
  });
  const options = { seed: 42, durationSeconds: 75, animated: false, scenarioId };
  const optedIn = { ...options, behaviorsEnabled: true };
  const approvalDenied = await rest(runs, 'POST', optedIn, 403);
  expect(approvalDenied).toMatchObject({ code: 'SIMULATION_BEHAVIOR_NOT_APPROVED' });
  expect(await mcp(runs, 'POST', optedIn, 403)).toEqual(approvalDenied);
  expect(await rest(runs)).toEqual([]);

  await reviewCheckoutSources(page);
  const [restRun, mcpRun] = await Promise.all([
    rest<SimulationRunInfo>(runs, 'POST', optedIn, 201),
    mcp<SimulationRunInfo>(runs, 'POST', optedIn, 201),
  ]);
  expect(restRun.id).not.toBe(mcpRun.id);
  const plainRun = await mcp<SimulationRunInfo>(
    runs,
    'POST',
    { ...options, behaviorsEnabled: false },
    201,
  );
  const started = [restRun, mcpRun, plainRun];
  expect(new Set(started.map(({ id }) => id)).size).toBe(3);
  expect(restRun.options).toMatchObject({
    ...optedIn,
    behaviors: {
      definitions: document.definitions,
      bindings: [{ id: watch.id, parameters: { threshold: 14 } }, { id: document.bindings[1].id }],
    },
  });
  expect(restRun.model).toEqual(savedModel);
  expect(mcpRun.model).toEqual(restRun.model);
  expect(mcpRun.options.behaviors).toEqual(restRun.options.behaviors);
  expect(plainRun.options.behaviors).toBeUndefined();

  await expect
    .poll(async () =>
      Promise.all(
        started.map(async ({ id }) => {
          const run = await rest<SimulationRunInfo>(`${runs}/${id}`);
          return run.status;
        }),
      ),
    )
    .toEqual(['completed', 'completed', 'completed']);
  const automatic = await mcp<SimulationResult>(`${runs}/${restRun.id}/result`);
  const second = await rest<SimulationResult>(`${runs}/${mcpRun.id}/result`);
  const plain = await rest<SimulationResult>(`${runs}/${plainRun.id}/result`);
  expect(automatic.metrics.completed).toBe(2);
  expect(second.metrics).toEqual(automatic.metrics);
  expect(second.behaviorTrace).toEqual(automatic.behaviorTrace);
  expect(plain.metrics.completed).toBe(1);
  expect(plain.behaviorTrace).toBeUndefined();

  const tracePath = `${runs}/${restRun.id}/events?stream=behavior&limit=100`;
  const firstTrace = await rest<{ events: SimulationBehaviorTrace[]; dropped: number }>(tracePath);
  expect(await mcp(tracePath)).toEqual(firstTrace);
  expect(firstTrace.events).toEqual(automatic.behaviorTrace);
  expect(firstTrace.dropped).toBe(0);
  const decisions = firstTrace.events.filter(({ kind }) =>
    ['send', 'message', 'reserve'].includes(kind),
  );
  expect(decisions.map(({ kind }) => kind)).toEqual(['send', 'message', 'reserve']);
  expect(decisions[0]).toMatchObject({ message: 'öppna', targetNodeId: watch.nodeId });
  expect(decisions[2]).toMatchObject({
    nodeId: watch.nodeId,
    resourceId: 'staff',
    decision: 'opened-and-allocated',
  });
  const seek = `${runs}/${restRun.id}/seek`;
  const replay = await mcp<SimulationState>(seek, 'POST', { timeSeconds: 75 });
  expect(replay.metrics).toEqual(automatic.metrics);
  expect(replay.behaviorTrace).toEqual(automatic.behaviorTrace);
  expect(
    workerURLs.filter((url) => new URL(url).pathname.includes('/editor/assets/worker-')).length,
  ).toBeGreaterThanOrEqual(4);

  await page.getByText(/Replay and compare runs/).click();
  const replayRun = page.getByLabel('Replay run');
  await replayRun.selectOption(restRun.id);
  await expect(replayRun).toHaveValue(restRun.id);
  await outcome(page, 2);
  await setBridgeAccess(page, request, 'read');
  expect(await rest(`${runs}/${restRun.id}/metrics`)).toEqual(automatic.metrics);
  expect(await mcp(`${runs}/${restRun.id}/metrics`)).toEqual(automatic.metrics);
  const comparison = await mcp<{ comparisons: SimulationComparison[] }>(
    `${simulation}/compare`,
    'POST',
    {
      runIds: [plainRun.id, restRun.id],
    },
  );
  expect(comparison.comparisons).toMatchObject([{ delta: { completed: 1 } }]);
  expect(await mcp(runs, 'POST', optedIn, 403)).toEqual(await rest(runs, 'POST', optedIn, 403));
  expect(await rest(seek, 'POST', { timeSeconds: 75 }, 403)).toEqual(
    await mcp(seek, 'POST', { timeSeconds: 75 }, 403),
  );
});

test('a concurrent camera save keeps a Behavior run valid while a model edit rejects the capture', async ({
  page,
  request,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await setBridgeAccess(page, request, 'write');
  await reviewCheckoutSources(page);
  const rest = bridgeCall(request, 'rest');
  const mcp = bridgeCall(request, 'mcp');
  const [{ id }] = await rest<Graph['diagram'][]>('/diagrams?type=process-simulator');
  const diagram = `/diagrams/${id}`;
  const simulation = `${diagram}/simulation`;
  const runs = `${simulation}/runs`;
  const options = { seed: 42, durationSeconds: 75, animated: false, behaviorsEnabled: true };
  const workers: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));

  async function duringAdmission<T>(start: () => Promise<T>, edit: () => Promise<void>) {
    // Let the real ownership request proceed after committing the other transport's edit.
    const gate = await page.evaluateHandle(() => {
      const locks = navigator.locks;
      const request = locks.request.bind(locks);
      let held = false;
      let release!: () => void;
      const wait = new Promise<void>((done) => {
        release = done;
      });
      Object.defineProperty(locks, 'request', {
        configurable: true,
        value: <T>(name: string, options: LockOptions, callback: LockGrantedCallback<T>) => {
          if (held || !/^visualnerve-simulation-run:[\da-f-]{36}$/i.test(name))
            return request(name, options, callback);
          held = true;
          return wait.then(() => request(name, options, callback));
        },
      });
      return {
        held: () => held,
        release: () => {
          Reflect.deleteProperty(locks, 'request');
          release();
        },
      };
    });
    const pending = start();
    try {
      await expect.poll(() => gate.evaluate((control) => control.held())).toBe(true);
      await edit();
    } finally {
      await gate.evaluate((control) => control.release());
      await gate.dispose();
    }
    return pending;
  }

  const current = await rest<Graph>(diagram);
  const started = await duringAdmission(
    () => rest<SimulationRunInfo>(runs, 'POST', options, 201),
    async () => {
      await page.getByRole('button', { name: 'Zoom In', exact: true }).click();
      await expect
        .poll(async () => (await mcp<Graph>(diagram)).diagram.settings.viewport?.zoom)
        .not.toBe(current.diagram.settings.viewport?.zoom);
      const zoomed = await mcp<Graph>(diagram);
      expect(zoomed.diagram.version).toBeGreaterThan(current.diagram.version);
      expect(zoomed.simulation).toEqual(current.simulation);
    },
  );
  await expect
    .poll(async () => (await rest<SimulationRunInfo>(`${runs}/${started.id}`)).status)
    .toBe('completed');
  const result = await mcp<SimulationResult>(`${runs}/${started.id}/result`);
  expect(result.metrics.completed).toBe(2);
  expect(result.behaviorTrace).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: 'reserve' })]),
  );
  expect(workers).toHaveLength(1);

  const rejected = await duringAdmission(
    () => mcp<{ code: string }>(runs, 'POST', options, 409),
    async () => {
      // Automatic camera saves can advance the document version while the run is held.
      await expect
        .poll(async () => {
          const revised = await mcp<Graph>(diagram);
          const model = revised.simulation!;
          const changed = { ...model, defaults: { ...model.defaults, seed: 43 } };
          const response = await request.put(`/api/v1${simulation}`, {
            data: { baseVersion: revised.diagram.version, model: changed },
          });
          if (response.status() === 409) return false;
          expect(response.status(), await response.text()).toBe(200);
          expect(await response.json()).toMatchObject({ simulation: changed });
          return true;
        })
        .toBe(true);
    },
  );
  expect(rejected.code).toBe('VERSION_CONFLICT');
  expect(await rest<SimulationRunInfo[]>(runs)).toMatchObject([{ id: started.id }]);
  expect(workers).toHaveLength(1);
});

test('checkout crosses the threshold with a single reserve allocation across Play, MAX, and deterministic replay', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await expect(page.getByLabel('Simulation random seed')).toHaveValue('42');
  await expect(page.getByLabel('Finish all generated work')).not.toBeChecked();
  await page.getByText(/Replay and compare runs/).click();

  const reviewNotice = page.getByText(/Simulation skips saved Behavior sources/);
  await expect(reviewNotice).toBeVisible();
  await run(page, 'max', 1);
  await outcome(page, 1);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(trace).toHaveCount(0);

  await reviewCheckoutSources(page);
  await expect(reviewNotice).toBeHidden();
  await run(page, '100', 2);
  await outcome(page, 2);
  await expect(trace).toContainText('queueChanged 14 → 15');
  await expect(trace).toContainText('queueChanged 15 → 16');
  await expect(trace.getByText(/Send “öppna” to Kassor/)).toHaveCount(1);
  await expect(trace.getByText(/Reserve slot opened and staff allocated/)).toHaveCount(1);
  const timed = await trace.getByRole('listitem').allTextContents();
  const previousRun = await page.getByLabel('Replay run').inputValue();

  await run(page, 'max', 3);
  await outcome(page, 2);
  await expect(trace.getByRole('listitem').first()).toBeVisible();
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(timed);

  await page.getByRole('button', { name: 'Behavior library' }).click();
  await page.getByRole('button', { name: 'Edit Kötröskel' }).click();
  const source = page.getByRole('textbox', { name: 'Behavior source', exact: true });
  const original = await source.inputValue();
  await source.fill(original.replace('= 15', '= 25'));
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  await page.keyboard.press('Escape');

  await page.getByLabel('Replay run').selectOption(previousRun);
  const replay = page.getByRole('slider', { name: 'Replay simulated time' });
  await replay.focus();
  await replay.press('End');
  await page.getByRole('button', { name: 'Inspect this moment' }).click();
  await expect(trace.getByRole('listitem')).toHaveCount(timed.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(timed);
  await page.getByText('Captured Behavior source', { exact: true }).click();
  await expect(page.getByRole('region', { name: 'Kötröskel' })).toContainText('= 15');

  await page.reload();
  await page.getByText(/Replay and compare runs/).click();
  await page.getByLabel('Replay run').selectOption(previousRun);
  await expect(page.getByLabel('Replay run')).toHaveValue(previousRun);
  const inspect = page.getByRole('button', { name: 'Inspect this moment' });
  const denial = page
    .getByRole('alert')
    .filter({ hasText: /Review and allow the saved Behavior source/ });
  await inspect.click();
  await expect(denial).toBeVisible();
  await page.getByText('Captured Behavior source', { exact: true }).click();
  await expect(page.getByRole('region', { name: 'Kötröskel' })).toContainText('= 15');
  await page.getByRole('button', { name: 'Allow replay of captured source' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: /Replay approved for this saved run/ }),
  ).toBeVisible();
  const atStart = timed.filter((row) => row.startsWith('0 s'));
  expect(atStart.length).toBeLessThan(timed.length);
  await inspect.click();
  await expect(trace.getByRole('listitem')).toHaveCount(atStart.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(atStart);
  await replay.focus();
  await replay.press('End');
  await inspect.click();
  await expect(trace.getByRole('listitem')).toHaveCount(timed.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(timed);
  await page.getByRole('button', { name: 'Revoke captured replay approval' }).click();
  await inspect.click();
  await expect(denial).toBeVisible();
});

test('checkout with one busy staff member keeps one capacity and explains denied reserve', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier-busy');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await run(page, 'max', 1);
  await outcome(page, 1);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(trace).toContainText('queueChanged 15 → 16');
  await expect(trace).toContainText('Staff busy');
  await expect(trace).not.toContainText('Reserve slot opened');
});

test('checkout with threshold Behavior disabled has no directed signal or extra completed customer', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier-off');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await run(page, 'max', 1);
  await outcome(page, 1);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(page.getByText('No Behavior events at this time.')).toBeVisible();
  await expect(trace.getByRole('listitem')).toHaveCount(0);
});

test('a saved scenario can disable a reviewed Behavior while Baseline keeps its seeded effect', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await expect(page.getByLabel('Simulation random seed')).toHaveValue('42');
  await run(page, 'max', 1);
  await outcome(page, 2);
  const baselineId = await page.getByLabel('Replay run').inputValue();

  const name = 'Single checkout scenario';
  page.once('dialog', (dialog) => dialog.accept(name));
  await page.getByRole('button', { name: 'New scenario', exact: true }).click();
  await page.getByText(`Scenario assumptions: ${name}`, { exact: true }).click();
  const execution = page
    .getByRole('group', { name: 'Kötröskel · Kassor', exact: true })
    .getByRole('combobox', { name: 'Execution', exact: true });
  await execution.selectOption('false');
  await expect(page.getByLabel('Simulation random seed')).toHaveValue('42');
  await run(page, 'max', 2);
  await outcome(page, 1);
  await expect(
    page.getByRole('list', { name: 'Simulated Behavior events' }).getByRole('listitem'),
  ).toHaveCount(0);
  const scenarioRunId = await page.getByLabel('Replay run').inputValue();
  expect(scenarioRunId).not.toBe(baselineId);

  await page.reload();
  await page.getByLabel('Simulation scenario').selectOption({ label: name });
  await page.getByText(`Scenario assumptions: ${name}`, { exact: true }).click();
  await expect(execution).toHaveValue('false');
  await page.getByText(/Replay and compare runs/).click();
  await expect(page.getByLabel('Replay run').locator('option')).toHaveCount(3);
  await page.getByLabel('Replay run').selectOption(baselineId);
  await expect(page.getByLabel('Replay run')).toHaveValue(baselineId);
  await outcome(page, 2);
  await page.getByLabel('Replay run').selectOption(scenarioRunId);
  await expect(page.getByLabel('Replay run')).toHaveValue(scenarioRunId);
  await outcome(page, 1);
});

test('closing a live reserve lets its item finish and the saved run replays both decisions', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await reviewCheckoutSources(page);
  await page.getByText(/Replay and compare runs/).click();
  await page.getByLabel('Simulation speed').selectOption('10');
  await page.getByRole('button', { name: 'Play simulation', exact: true }).click();
  const close = page.getByRole('button', { name: 'Close reserve slot for Kassor', exact: true });
  await expect(close).toBeVisible();
  await page.getByRole('button', { name: 'Pause simulation', exact: true }).click();
  await expect(page.locator('.simulation-run-status')).toHaveText('paused');
  await close.click();
  await expect(
    page.getByText('Closing reserve slot for Kassor after the current item'),
  ).toBeVisible();
  await page.getByLabel('Simulation speed').selectOption('max');
  await page.getByRole('button', { name: 'Resume simulation', exact: true }).click();
  await expect(page.locator('.simulation-run-status')).toHaveText('completed');
  await outcome(page, 2);
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  await expect(trace).toContainText('Closing after the current item');
  await expect(trace).toContainText('Reserve slot closed');
  const recorded = await trace.getByRole('listitem').allTextContents();
  const savedRun = await page.getByLabel('Replay run').inputValue();

  await page.reload();
  await page.getByText(/Replay and compare runs/).click();
  await page.getByLabel('Replay run').selectOption(savedRun);
  await expect(page.getByLabel('Replay run')).toHaveValue(savedRun);
  await page.getByText('Captured Behavior source', { exact: true }).click();
  await page.getByRole('button', { name: 'Allow replay of captured source' }).click();
  await expect(page.getByText('Replay approved for this saved run in this tab.')).toBeVisible();
  const replay = page.getByRole('slider', { name: 'Replay simulated time' });
  const inspect = page.getByRole('button', { name: 'Inspect this moment' });
  await replay.focus();
  await replay.press('Home');
  await inspect.click();
  await expect(trace).not.toContainText('Closing after the current item');
  await replay.focus();
  await replay.press('End');
  await inspect.click();
  await expect(trace.getByRole('listitem')).toHaveCount(recorded.length);
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(recorded);
});
