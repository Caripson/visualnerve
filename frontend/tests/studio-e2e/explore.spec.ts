import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import type { StudioRunState, StudioWorkerUpdate } from '../../src/simulation/protocol';
import { getStudioProject, type StudioExploreControl } from '../../src/studio/document';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import type { StudioPlayerContent } from '../../src/studio/player/document';
import { studioScoreTicksPerSecond } from '../../src/studio/score-runtime';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import {
  actor,
  approveScriptedStageSource,
  openScriptedStage,
  scriptedStageFixture,
  title as scriptedStageTitle,
} from './scripted-stage';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const sourceProject = fileURLToPath(
  new URL('../fixtures/studio/queue-score.json', import.meta.url),
);

function studioMode(page: Page) {
  return page.getByRole('group', { name: 'Studio mode', exact: true });
}

function inspector(page: Page) {
  return page.getByRole('region', { name: 'Inspector panel', exact: true });
}

function exploreControls(page: Page) {
  return inspector(page).getByRole('region', { name: 'Explore controls', exact: true });
}

function readout(page: Page, surface: 'Charts' | 'Stage' = 'Charts') {
  return page.getByRole('region', { name: `${surface} Explore readout`, exact: true });
}

async function openExample(page: Page, example: 'Redundancy' | 'Queue', touch = false) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(sourceProject);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  await studioMode(page).getByRole('button', { name: 'Explore', exact: true }).press('Enter');
  const open = inspector(page).getByRole('button', {
    name: `Open ${example.toLowerCase()} example`,
    exact: true,
  });
  if (touch) await open.tap();
  else await open.click();
  await expect(page.getByRole('heading', { name: `${example} example`, level: 1 })).toBeVisible();
  await expect(exploreControls(page)).toBeVisible();
}

async function openExploreRecovery(page: Page) {
  const password = await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explore-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.locator('.document-title h1');
  await expect(title).toHaveText(graph.diagram.name);
  const original = await exportStudio(page);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  await studioMode(page).getByRole('button', { name: 'Explore', exact: true }).click();
  await expect(exploreControls(page)).toBeVisible();
  return {
    title,
    original,
    password,
    async restore() {
      const sibling = await page.context().newPage();
      try {
        await sibling.goto(page.url());
        await unlockStudioWorkspace(sibling, password);
        await replaceEncryptedWorkspaceBackup(sibling, backup, password);
        await expect(title).toHaveText(graph.diagram.name);
      } finally {
        await sibling.close();
      }
    },
  };
}

async function openExploreAuthoring(page: Page) {
  const authoring = inspector(page).getByRole('region', { name: 'Explore authoring', exact: true });
  if (!(await authoring.isVisible()))
    await inspector(page).getByText('Edit Explore controls', { exact: true }).click();
  await expect(authoring).toBeVisible();
  return authoring;
}

async function renameExploreRecovery(page: Page, title: Locator) {
  await title.getByRole('button').click();
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Working Explore project');
  await name.press('Enter');
  await expect(title).toHaveText('Working Explore project');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
}

function runAction(page: Page, action: 'Play' | 'Pause' | 'Reset' | 'Stop') {
  return inspector(page).getByRole('button', { name: `${action} Explore`, exact: true });
}

async function expectBothReadouts(page: Page, text: string | RegExp) {
  for (const surface of ['Charts', 'Stage'] as const) {
    await expect(readout(page, surface).getByText(text, { exact: true })).toBeVisible();
  }
}

async function metric(surface: Locator, label: string) {
  const text = await surface
    .getByText(new RegExp(`^${label}: [\\d,]+$`))
    .textContent({ timeout: 2000 });
  return Number(
    text
      ?.slice(label.length + 1)
      .replaceAll(',', '')
      .trim(),
  );
}

async function holdExploreConfirmation(page: Page) {
  const gate = await page.evaluateHandle(() => {
    const NativeWorker = window.Worker;
    let armed = false;
    let held: { tick: number; deliver: () => void } | undefined;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (message: MessageEvent<StudioWorkerUpdate>) => {
          const reply = message.data;
          if (!armed || reply.kind !== 'studio-explore-result' || !('tick' in reply)) return;
          armed = false;
          message.stopImmediatePropagation();
          held = { tick: reply.tick, deliver: () => this.onmessage?.call(this, message) };
        });
      }
    };
    return {
      arm: () => {
        armed = true;
      },
      heldTick: () => held?.tick,
      release: async () => {
        held?.deliver();
        held = undefined;
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      },
    };
  });
  return {
    arm: () => gate.evaluate((probe) => probe.arm()),
    expectHeld: () =>
      expect.poll(() => gate.evaluate((probe) => probe.heldTick())).toBeGreaterThan(0),
    release: () => gate.evaluate((probe) => probe.release()),
  };
}

test('applies a reviewed fractional Explore rate in Studio and an offline Player ZIP', async ({
  browser,
  page,
}) => {
  const stage = scriptedStageFixture();
  const project = authored(stage.envelope);
  const graph = createStudioExploreExample('queue');
  const initialRate = 1800.25;
  const updatedRate = 1800.5;
  const control: StudioExploreControl = {
    ...getStudioProject(graph)!.exploreControls![0],
    input: { kind: 'number', initial: initialRate, min: 0, max: 3600, step: 0.25 },
  };
  const definition = {
    ...stage.definition,
    name: 'Set fractional offered load',
    source: `parameter target as text
parameter rate as decimal = 1800.75
on spriteActivated
  if event.input == "pointer" then
    local offStep as decimal = 1800.125
    set control target to offStep
  else
    set control target to rate
  end if
end`,
  };
  const binding = {
    ...stage.binding,
    parameters: { target: control.id, rate: updatedRate },
  };
  const model = graph.simulation!;
  graph.simulation = {
    ...model,
    nodes: model.nodes.map((node) =>
      node.type === 'source'
        ? { ...node, source: { ...node.source, ratePerHour: initialRate } }
        : node,
    ),
  };
  graph.diagram.name = scriptedStageTitle;
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  project.behaviorInstances = [
    { ...binding, parameters: { ...binding.parameters, rate: initialRate } },
  ];
  project.exploreControls = [control];
  graph.diagram.settings.studio = project;

  await openScriptedStage(page, { envelope: { ...stage.envelope, graph } });
  await approveScriptedStageSource(page, { spriteId: stage.spriteId, definition });
  const rate = inspector(page).getByRole('spinbutton', { name: 'rate', exact: true });
  await expect(rate).toHaveValue(String(initialRate));
  await rate.fill(String(updatedRate));
  await rate.press('Enter');
  await expect(rate).toBeEnabled();
  await button(studioMode(page), 'Explore').click();
  const activationName = `Activate ${actor}`;
  const activation = page.getByRole('button', { name: activationName, exact: true });
  const controlValue = (container: Locator, rate: number) =>
    container.getByText(`${rate} items/hour`, { exact: true });
  const updatedReadout = `${control.label}: ${updatedRate} items/hour`;
  const diagnostic = 'Choose increments of 0.25 from 0.';
  await expect(controlValue(exploreControls(page), initialRate)).toBeVisible();
  await runAction(page, 'Play').click();
  await expect(runAction(page, 'Pause')).toBeEnabled();
  await activation.press('Enter');
  await expect(controlValue(exploreControls(page), updatedRate)).toBeVisible();
  await expectBothReadouts(page, updatedReadout);
  await page.getByText('Recent Explore changes', { exact: true }).click();
  await expect(page.getByText(/Offered load: 1800\.5 items\/hour.*Behavior/)).toBeVisible();
  await activation.click();
  const fault = page.getByRole('region', { name: 'Behavior fault', exact: true });
  await expect(fault.getByRole('alert')).toContainText(diagnostic);
  await expect(controlValue(exploreControls(page), updatedRate)).toBeVisible();
  await button(fault, 'Inspect fault source').press('Enter');
  const inspected = page.getByRole('dialog', { name: 'Captured Behavior fault', exact: true });
  await expect(inspected.getByText(/Saved revision \d+/)).toBeVisible();
  await expect(inspected.getByText('Line 6, column 5', { exact: true })).toBeVisible();
  const code = inspected.getByLabel(`${definition.name} source`, { exact: true });
  await expect(code).toHaveText(definition.source);
  await expect(code.locator('[aria-current="location"]')).toHaveText(
    'set control target to offStep',
  );
  const help = inspected.getByRole('link', { name: 'Recovery help', exact: true });
  const openingHelp = page.waitForEvent('popup');
  await help.press('Enter');
  const recovery = await openingHelp;
  await recovery.setViewportSize({ width: 390, height: 844 });
  await expect(
    recovery.getByRole('heading', { name: 'Studio diagnostics and recovery' }),
  ).toBeVisible();
  await expect(recovery).toHaveURL(/#studio-diagnostics-and-recovery$/);
  await recovery.close();
  await button(inspected, 'Open target').press('Enter');
  await expect(inspected).toBeHidden();
  const openedBinding = inspector(page).locator(`[data-behavior-binding-id="${binding.id}"]`);
  await expect(openedBinding).toBeFocused();
  await button(inspector(page), 'Explore controls').click();
  await button(fault, 'Reset faulted run').click();
  await expect(fault).toBeHidden();
  await expect(controlValue(exploreControls(page), initialRate)).toBeVisible();
  const saved = await exportStudio(page);
  expect(authored(saved).exploreControls).toEqual([control]);
  expect(authored(saved).behaviorInstances).toEqual([binding]);

  const dialog = await openExport(page);
  await dialog.getByRole('checkbox', { name: control.label, exact: true }).check();
  const included = await review(dialog);
  await expect(included.getByText('Viewer controls · Offered load', { exact: true })).toBeVisible();
  const downloading = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const download = await downloading;
  const bytes = await readFile((await download.path())!);
  const files = unzipSync(bytes);
  const published = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  expect(getStudioProject(published.graph)?.exploreControls).toEqual([control]);
  expect(getStudioProject(published.graph)?.behaviorInstances).toEqual([binding]);
  await page.close();

  const hosting = await servePackage(files, false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const input = standalone.getByLabel('Open Player package', { exact: true });
    await expect(input).toBeEnabled();
    const network: string[] = [];
    // Keep File and Blob APIs available while making HTTP inaccessible in both engines.
    await viewer.route(/^https?:\/\//i, (route) => {
      network.push(route.request().url());
      return route.abort();
    });
    await input.setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    const playerControls = player.getByRole('region', { name: 'Explore controls', exact: true });
    const playerActivation = button(player, activationName);
    await expect(controlValue(playerControls, initialRate)).toBeVisible();
    await expect(playerActivation).toBeDisabled();
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
    await expect(sources.getByLabel(`Source for ${definition.name}`)).toHaveText(definition.source);
    await button(sources, `Allow ${definition.name}`).click();
    await expect(playerActivation).toBeEnabled();
    await playerActivation.press('Enter');
    await expect(controlValue(playerControls, updatedRate)).toBeVisible();
    await expectBothReadouts(standalone, updatedReadout);
    await playerActivation.click();
    await expect(player.getByRole('alert')).toContainText(diagnostic);
    await expect(player.getByLabel('Playback status', { exact: true })).toHaveText(
      'Paused on Behavior fault',
    );
    await expect(controlValue(playerControls, updatedRate)).toBeVisible();
    await button(player, 'Reset').click();
    await expect(controlValue(playerControls, initialRate)).toBeVisible();
    expect(network).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('switches real deliveries to reserve, measures an outage, then recovers, verifies replay and resets', async ({
  page,
}) => {
  type PublishedRun = { worker: number; state: StudioRunState };
  await page.addInitScript(() => {
    const observed = window as Window & { exploreRun?: PublishedRun };
    let workers = 0;
    window.Worker = class extends window.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const worker = ++workers;
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') observed.exploreRun = { worker, state: data.state };
        });
      }
    };
  });
  await openExample(page, 'Redundancy');
  const saved = await exportStudio(page);
  expect(authored(saved).scenes).toEqual([]);
  const readLive = () =>
    page.evaluate(() => (window as Window & { exploreRun?: PublishedRun }).exploreRun);
  const controls = exploreControls(page);
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
  const primaryEdge = saved.graph.edges.find(({ externalId }) => externalId === 'primary-route')!;
  const primaryChartLink = page.getByTestId(`rf__edge-${primaryEdge.id}`);
  const offeredLoad = controls.getByRole('article', { name: 'Offered load', exact: true });
  const slider = offeredLoad.getByRole('slider', { name: 'Offered load slider', exact: true });
  const proposal = offeredLoad.getByRole('spinbutton', { name: 'Offered load value', exact: true });
  const apply = offeredLoad.getByRole('button', { name: 'Apply Offered load', exact: true });
  const playback = inspector(page).getByRole('group', { name: 'Explore playback', exact: true });
  const verify = playback.getByRole('button', { name: 'Verify replay', exact: true });
  const replayResult = inspector(page).getByText(/^Replay verified at /);
  const assumptions = page.getByText('Model assumptions', { exact: true });
  await assumptions.press('Enter');
  await expect(page.getByText(/abstract items arriving at a regular rate/)).toBeVisible();
  await assumptions.press('Enter');
  await expect(primary).toBeChecked();
  await expect(reserve).toBeChecked();
  await expect(verify).toBeDisabled();
  await runAction(page, 'Play').press('Enter');
  await expectBothReadouts(page, 'Last route: Primary route');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  await expect(verify).toBeDisabled();

  await slider.press('End');
  await expect(proposal).toHaveValue('7200');
  await expect(offeredLoad.getByText('3600 items/hour', { exact: true })).toBeVisible();
  await apply.press('Enter');
  await expect(offeredLoad.getByText('7200 items/hour', { exact: true })).toBeVisible();
  await expectBothReadouts(page, /^Offered load: 7[,]?200 items\/hour$/);

  await primary.press('Space');
  await expect(primary).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: Reserve route');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  await reserve.click();
  await expect(reserve).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: No open route');
  await expect
    .poll(() => metric(readout(page), 'Failed deliveries'), { timeout: 12_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(() => metric(readout(page, 'Stage'), 'Failed deliveries'), { timeout: 12_000 })
    .toBeGreaterThan(0);
  const delivered = await metric(readout(page), 'Delivered');

  await reserve.press('Space');
  await expect(reserve).toBeChecked();
  await expect(primary).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: Reserve route');
  const failures = await metric(readout(page), 'Failed deliveries');
  await expect
    .poll(() => metric(readout(page), 'Delivered'), { timeout: 12_000 })
    .toBeGreaterThan(delivered);
  await runAction(page, 'Pause').click();
  await expect(runAction(page, 'Play')).toBeEnabled();
  await expectBothReadouts(page, `Failed deliveries: ${failures}`);
  await expect(primaryChartLink.getByText('Closed', { exact: true })).toBeVisible();

  const paused = await readLive();
  if (!paused?.state) throw new Error('The Redundancy run did not publish its paused state.');
  expect(paused.state.status).toBe('paused');
  expect(paused.state.tick).toBeGreaterThan(0);
  const frozenDeliveries = paused.state.model.metrics.completed;
  await expect(verify).toBeEnabled();
  await verify.click();
  const time = (paused.state.tick / studioScoreTicksPerSecond).toFixed(3);
  await expect(replayResult).toHaveText(`Replay verified at ${time} s`);
  expect(await readLive()).toEqual(paused);
  await expect(primary).not.toBeChecked();
  await expect(reserve).toBeChecked();
  await expect(offeredLoad.getByText('7200 items/hour', { exact: true })).toBeVisible();
  await expect(primaryChartLink.getByText('Closed', { exact: true })).toBeVisible();
  await expectBothReadouts(page, 'Last route: Reserve route');
  await expectBothReadouts(page, `Delivered: ${frozenDeliveries}`);
  await expectBothReadouts(page, `Failed deliveries: ${failures}`);

  await runAction(page, 'Play').click();
  await expect
    .poll(() => metric(readout(page), 'Delivered'), { timeout: 12_000 })
    .toBeGreaterThan(frozenDeliveries);
  expect(await readLive()).toMatchObject({ worker: paused.worker, state: { status: 'running' } });

  await runAction(page, 'Reset').click();
  await expect(primary).toBeChecked();
  await expect(reserve).toBeChecked();
  await expect(offeredLoad.getByText('3600 items/hour', { exact: true })).toBeVisible();
  await expectBothReadouts(page, 'Last route: Waiting for traffic');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  await expect(replayResult).toHaveCount(0);
  await expect(verify).toBeDisabled();
  expect(await readLive()).toMatchObject({
    worker: paused.worker,
    state: { status: 'paused', tick: 0, pendingInputs: 0, inputs: [], explore: { changes: [] } },
  });
  await runAction(page, 'Play').click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await expectBothReadouts(page, 'Failed deliveries: 0');
  expect((await exportStudio(page)).graph).toEqual(saved.graph);
});

test('pauses, resets and stops Explore while its Worker confirmation is held', async ({ page }) => {
  await openExample(page, 'Redundancy');
  const confirmation = await holdExploreConfirmation(page);
  const controls = exploreControls(page);
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
  const warning = controls.getByRole('alert');
  const play = runAction(page, 'Play');
  const pause = runAction(page, 'Pause');
  const reset = runAction(page, 'Reset');
  const stop = runAction(page, 'Stop');
  const runtimeWorkers = () =>
    page
      .workers()
      .filter((worker) => new URL(worker.url()).pathname.endsWith('/simulation/worker.ts'));

  await play.click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await confirmation.arm();
  await primary.press('Space');
  await confirmation.expectHeld();
  await expect(reserve).toBeDisabled();
  await expectBothReadouts(page, 'Last route: Reserve route');

  await pause.click();
  await expect(play).toBeEnabled({ timeout: 3000 });
  await expect(pause).toBeDisabled();
  await expect(primary).not.toBeChecked();
  await expect(reserve).toBeEnabled();
  await reset.click();
  await expect(primary).toBeChecked({ timeout: 3000 });
  await expectBothReadouts(page, 'Last route: Waiting for traffic');
  await expect(warning).toHaveCount(0);
  await confirmation.release();
  await expect(primary).toBeChecked();
  await expect(warning).toHaveCount(0);

  await play.click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await confirmation.arm();
  await reserve.press('Space');
  await confirmation.expectHeld();
  await expect(reserve).not.toBeChecked();
  await expect(primary).toBeDisabled();
  expect(runtimeWorkers()).toHaveLength(1);

  await stop.click();
  await expect.poll(() => runtimeWorkers().length, { timeout: 3000 }).toBe(0);
  await expect(stop).toBeDisabled();
  await expect(reserve).toBeChecked();
  await confirmation.release();
  await expect(warning).toHaveCount(0);

  await play.click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await primary.press('Space');
  await expectBothReadouts(page, 'Last route: Reserve route');
  await expect(reserve).toBeEnabled();
  await expect(warning).toHaveCount(0);
});

test('clears Explore proposals and control edits when restoring the same project', async ({
  page,
}) => {
  const { original, title, restore } = await openExploreRecovery(page);
  const controls = exploreControls(page);
  const rate = controls.getByRole('spinbutton', { name: 'Offered load value', exact: true });
  const apply = controls.getByRole('button', { name: 'Apply Offered load', exact: true });
  await rate.fill('5400');
  await expect(apply).toBeEnabled();
  await inspector(page).getByText('Edit Explore controls', { exact: true }).click();
  const authoring = inspector(page).getByRole('region', { name: 'Explore authoring', exact: true });
  const label = authoring.getByRole('textbox', { name: 'Control label', exact: true });
  const save = authoring.getByRole('button', { name: 'Save control', exact: true });
  const confirm = authoring.getByRole('button', { name: 'Confirm control removal', exact: true });
  await label.fill('Unsaved load label');
  await renameExploreRecovery(page, title);
  await expect(label).toHaveValue('Unsaved load label');
  await expect(rate).toHaveValue('5400');
  await authoring.getByRole('button', { name: 'Remove control', exact: true }).click();
  await expect(confirm).toBeEnabled();

  await restore();
  await expect
    .poll(async () => ({ rate: await rate.inputValue(), label: await label.inputValue() }))
    .toEqual({ rate: '3600', label: 'Offered load' });
  await expect(apply).toBeDisabled();
  await expect(save).toBeDisabled();
  await expect(confirm).toBeHidden();
  const restored = await exportStudio(page);
  expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
  expect(authored(restored)).toEqual(authored(original));

  await label.fill('Arrival rate');
  await save.click();
  const edited = await exportStudio(page);
  expect(authored(edited).exploreControls?.[0]).toEqual({
    ...authored(original).exploreControls![0],
    label: 'Arrival rate',
  });
  await controls.getByRole('spinbutton', { name: 'Arrival rate value', exact: true }).fill('5400');
  await controls.getByRole('button', { name: 'Apply Arrival rate', exact: true }).click();
  await expect(controls.getByText('Live value 5400 items/hour')).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(edited));
});

test('retries creation and removal of an Explore control after encrypted writes fail', async ({
  page,
}) => {
  const { original } = await openExploreRecovery(page);
  const authoring = await openExploreAuthoring(page);
  await authoring.getByRole('button', { name: 'Add control', exact: true }).click();
  const label = authoring.getByRole('textbox', { name: 'Control label', exact: true });
  const name = 'Allow checkout';
  await label.fill(name);
  const modelTarget = authoring.getByRole('combobox', { name: 'Model target', exact: true });
  const connection = await modelTarget
    .locator('optgroup[label="Connections"] option')
    .first()
    .getAttribute('value');
  await modelTarget.selectOption(connection!);
  await authoring.getByRole('combobox', { name: 'Initial value', exact: true }).selectOption('off');
  const save = authoring.getByRole('button', { name: 'Save control', exact: true });

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(authoring.getByRole('alert')).toBeFocused();
  await expect(label).toHaveValue(name);
  await expect(modelTarget).toHaveValue(connection!);
  await expect(exploreControls(page).getByRole('article', { name, exact: true })).toHaveCount(0);
  expect(await exportStudio(page)).toEqual(original);

  await save.press('Enter');
  await expect(exploreControls(page).getByRole('article', { name, exact: true })).toBeVisible();
  const created = await exportStudio(page);
  expect(created.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  const newControl = authored(created).exploreControls?.find((control) => control.label === name);
  expect(newControl).toMatchObject({
    target: { kind: 'edge-enabled', edgeId: connection!.slice('edge-enabled:'.length) },
    input: { kind: 'boolean', initial: false },
  });

  const remove = authoring.getByRole('button', { name: 'Remove control', exact: true });
  const confirmation = authoring.getByRole('group', {
    name: 'Confirm control removal',
    exact: true,
  });
  const confirm = confirmation.getByRole('button', {
    name: 'Confirm control removal',
    exact: true,
  });
  await remove.click();
  await expect(confirmation).toContainText(`Remove ${name} from Explore?`);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await confirm.press('Enter');
  await expect(authoring.getByRole('alert')).toBeFocused();
  await expect(confirmation).toBeVisible();
  expect(await exportStudio(page)).toEqual(created);

  await confirm.press('Enter');
  await expect(confirmation).toBeHidden();
  await expect(exploreControls(page).getByRole('article', { name, exact: true })).toHaveCount(0);
  const removed = await exportStudio(page);
  expect(removed.graph.diagram.version).toBe(created.graph.diagram.version + 1);
  expect(authored(removed)).toEqual(authored(original));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(created));
});

test('preserves a failed Explore draft and requires a fresh removal review after a newer edit', async ({
  page,
  context,
}) => {
  const { original, password } = await openExploreRecovery(page);
  const authoring = await openExploreAuthoring(page);
  const label = authoring.getByRole('textbox', { name: 'Control label', exact: true });
  const save = authoring.getByRole('button', { name: 'Save control', exact: true });
  const picker = authoring.getByRole('combobox', { name: 'Explore control', exact: true });
  const control = authored(original).exploreControls![0];

  await label.fill('Local demand');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect(authoring.getByRole('alert')).toBeFocused();
  await expect(label).toHaveValue('Local demand');
  expect(await exportStudio(page)).toEqual(original);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await studioMode(sibling).getByRole('button', { name: 'Explore', exact: true }).click();
    const siblingEditor = await openExploreAuthoring(sibling);
    const siblingLabel = siblingEditor.getByRole('textbox', { name: 'Control label', exact: true });
    const siblingSave = siblingEditor.getByRole('button', { name: 'Save control', exact: true });
    const rename = async (name: string) => {
      await siblingLabel.fill(name);
      await siblingSave.press('Enter');
      await expect(
        exploreControls(sibling).getByRole('article', { name, exact: true }),
      ).toBeVisible();
    };

    await rename('Saved demand');
    await expect(picker.locator('option:checked')).toHaveText('Saved demand');
    await expect(save).toBeDisabled();
    await expect(label).toHaveValue('Local demand');
    await authoring.getByRole('button', { name: 'Cancel edits', exact: true }).click();
    await expect(label).toHaveValue('Saved demand');

    const remove = authoring.getByRole('button', { name: 'Remove control', exact: true });
    const confirmation = authoring.getByRole('group', {
      name: 'Confirm control removal',
      exact: true,
    });
    const confirm = confirmation.getByRole('button', {
      name: 'Confirm control removal',
      exact: true,
    });
    const keep = confirmation.getByRole('button', { name: 'Keep control', exact: true });
    await remove.click();
    await expect(keep).toBeFocused();
    await rename('Latest demand');
    await expect(picker.locator('option:checked')).toHaveText('Latest demand');
    await expect(confirmation.getByRole('alert')).toContainText(
      'The saved Explore control changed',
    );
    await expect(confirm).toBeDisabled();
    const newer = await exportStudio(sibling);
    expect(await exportStudio(page)).toEqual(newer);

    await keep.press('Enter');
    await expect(remove).toBeFocused();
    await remove.press('Enter');
    await expect(confirmation).toContainText('Remove Latest demand from Explore?');
    await confirm.press('Enter');
    await expect(confirmation).toBeHidden();
    const removed = await exportStudio(page);
    expect(removed.graph.diagram.version).toBe(newer.graph.diagram.version + 1);
    expect(authored(removed).exploreControls).toEqual(
      authored(newer).exploreControls?.filter(({ id }) => id !== control.id),
    );
  } finally {
    await sibling.close();
  }
});

test('captures an Explore control saved immediately before Play', async ({ page }) => {
  const { original } = await openExploreRecovery(page);
  const authoring = await openExploreAuthoring(page);
  const label = authoring.getByRole('textbox', { name: 'Control label', exact: true });
  const initial = authoring.getByRole('spinbutton', { name: 'Initial value', exact: true });
  const save = authoring.getByRole('button', { name: 'Save control', exact: true });
  const play = runAction(page, 'Play');
  await label.fill('New opening rate');
  await initial.fill('5400');
  await expect(play).toBeEnabled();
  const playButton = await play.elementHandle();
  await save.evaluate((saveButton, playback) => {
    (saveButton as HTMLButtonElement).click();
    (playback as HTMLButtonElement).click();
  }, playButton!);
  const card = exploreControls(page).getByRole('article', {
    name: 'New opening rate',
    exact: true,
  });
  await expect(card.getByText('Live value 5400 items/hour')).toBeVisible();
  await expect(runAction(page, 'Pause')).toBeEnabled();
  await runAction(page, 'Stop').click();
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(authored(saved).exploreControls?.[0]).toMatchObject({
    id: authored(original).exploreControls?.[0].id,
    label: 'New opening rate',
    input: { initial: 5400 },
  });
});

test('discards queued Explore Play when another tab restores the same project', async ({
  page,
}) => {
  const { original, title, restore } = await openExploreRecovery(page);
  await renameExploreRecovery(page, title);
  const confirmation = await holdExploreConfirmation(page);
  const controls = exploreControls(page);
  const status = controls.locator('p[role="status"]');
  const play = runAction(page, 'Play');
  const pause = runAction(page, 'Pause');
  const stop = runAction(page, 'Stop');
  await play.click();
  await expect(status).toHaveText('Playing');
  await pause.click();
  await expect(status).toHaveText('Paused');

  await confirmation.arm();
  await controls.getByRole('spinbutton', { name: 'Offered load value', exact: true }).fill('5400');
  await controls.getByRole('button', { name: 'Apply Offered load', exact: true }).click();
  await confirmation.expectHeld();
  await play.press('Enter');
  await expect(status).toHaveText('Paused');

  await restore();
  await confirmation.release();
  const restored = await exportStudio(page);
  expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
  expect(authored(restored)).toEqual(authored(original));
  await expect(status).toHaveText('Ready to explore');
  await expect(stop).toBeDisabled();
  await expect(controls.getByRole('alert')).toHaveCount(0);

  await play.click();
  await expect(status).toHaveText('Playing');
  await expect(controls.getByText('Live value 3600 items/hour')).toBeVisible();
});

test('reports uncertain Explore confirmation and accepts new input after the deadline', async ({
  page,
}) => {
  await openExample(page, 'Redundancy');
  const confirmation = await holdExploreConfirmation(page);
  const controls = exploreControls(page);
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
  const warning = controls.getByRole('alert');
  await runAction(page, 'Play').click();
  await expectBothReadouts(page, 'Last route: Primary route');

  await confirmation.arm();
  await primary.press('Space');
  await confirmation.expectHeld();
  await expect(reserve).toBeDisabled();
  await expectBothReadouts(page, 'Last route: Reserve route');
  await expect(warning).toHaveText(
    'The Explore change could not be confirmed. It may have been applied.',
    {
      timeout: 12_000,
    },
  );
  await expect(primary).not.toBeChecked();
  await expect(primary).toBeEnabled();

  await primary.press('Space');
  await expect(primary).toBeChecked();
  await expectBothReadouts(page, 'Last route: Primary route');
  await expect(reserve).toBeEnabled();
  await confirmation.release();
  await expect(warning).toHaveCount(0);
});

test('shows actual reserve deliveries when only the primary route has an Explore control', async ({
  page,
}) => {
  await openExample(page, 'Redundancy');
  const editing = inspector(page).getByText('Edit Explore controls', { exact: true });
  await editing.click();
  const editor = inspector(page).getByRole('region', { name: 'Explore authoring', exact: true });
  await editor.getByRole('combobox', { name: 'Explore control', exact: true }).selectOption({
    label: 'Reserve route',
  });
  await editor.getByRole('button', { name: 'Remove control', exact: true }).click();
  await editor.getByRole('button', { name: 'Confirm control removal', exact: true }).click();

  const controls = exploreControls(page);
  const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
  await expect(controls.getByRole('checkbox', { name: 'Reserve route', exact: true })).toHaveCount(
    0,
  );
  await editing.click();
  await runAction(page, 'Play').click();
  await expectBothReadouts(page, 'Last route: Primary route');
  await primary.click();
  await expect(primary).not.toBeChecked();
  await expectBothReadouts(page, 'Last route: Route arrivals → Reserve path');
  const delivered = await metric(readout(page), 'Delivered');
  await expect.poll(() => metric(readout(page), 'Delivered')).toBeGreaterThan(delivered);
  await expectBothReadouts(page, 'Failed deliveries: 0');
});

test.describe('Explore on a touch device', () => {
  test.use({ hasTouch: true });

  test('authors a queue connection and changes staffing during the same run', async ({ page }) => {
    await openExample(page, 'Queue', true);
    const controls = exploreControls(page);
    const editing = inspector(page).getByText('Edit Explore controls', { exact: true });
    await editing.tap();
    const editor = inspector(page).getByRole('region', { name: 'Explore authoring', exact: true });
    await editor.getByRole('button', { name: 'Add control', exact: true }).tap();
    const form = editor.getByRole('form', { name: 'Explore control settings', exact: true });
    await form.getByLabel('Control label', { exact: true }).fill('Desk connection');
    await form
      .getByLabel('Help', { exact: true })
      .fill('Admit arriving items to the service desk.');
    await form
      .getByRole('combobox', { name: 'Model target', exact: true })
      .selectOption({ label: 'Arrivals → Service desk' });
    await form.getByRole('button', { name: 'Save control', exact: true }).tap();
    await expect(
      editor
        .getByRole('combobox', { name: 'Explore control', exact: true })
        .locator('option:checked'),
    ).toHaveText('Desk connection');
    await editing.tap();
    await expect(
      controls.getByRole('checkbox', { name: 'Desk connection', exact: true }),
    ).toBeChecked();

    const staffing = controls.getByRole('combobox', { name: 'Staffing', exact: true });
    await expect(staffing.locator('option:checked')).toHaveText('1 worker');
    await runAction(page, 'Play').tap();
    await expect.poll(() => metric(readout(page), 'Waiting')).toBeGreaterThan(0);
    await expectBothReadouts(page, 'In service: 1');

    await staffing.selectOption({ label: '3 workers' });
    await expect(staffing.locator('option:checked')).toHaveText('3 workers');
    await expect.poll(() => metric(readout(page), 'In service')).toBeGreaterThan(1);
    await expect.poll(() => metric(readout(page, 'Stage'), 'In service')).toBeGreaterThan(1);
    await runAction(page, 'Pause').tap();
    await expect(runAction(page, 'Play')).toBeEnabled();
    const saved = await exportStudio(page);
    const project = authored(saved);
    const model = saved.graph.simulation!;
    const arrivals = model.nodes.find(({ type }) => type === 'source')!;
    const desk = model.nodes.find(({ type }) => type === 'work')!;
    const connection = model.edges.find(
      ({ sourceNodeId, targetNodeId }) => sourceNodeId === arrivals.id && targetNodeId === desk.id,
    )!;
    expect(project.exploreControls?.find(({ label }) => label === 'Desk connection')).toMatchObject(
      {
        target: { kind: 'edge-enabled', edgeId: connection.id },
        input: { kind: 'boolean', initial: true },
      },
    );
    expect(project.exploreControls?.find(({ label }) => label === 'Staffing')?.input).toMatchObject(
      {
        kind: 'choice',
        initial: 1,
      },
    );

    await runAction(page, 'Reset').tap();
    await expect(staffing.locator('option:checked')).toHaveText('1 worker');
  });
});
