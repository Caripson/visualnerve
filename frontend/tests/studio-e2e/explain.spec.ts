import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { setBehaviorLibrary } from '../../src/behaviors/document';
import { withStudioProject } from '../../src/studio/authoring';
import {
  getStudioProject,
  type StudioEnvelope,
  type StudioExploreControl,
  type StudioExplainStep,
} from '../../src/studio/document';
import { createStudioExploreExample } from '../../src/studio/explore-examples';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
  whiteboard,
} from './fixtures';
import { button, openExport, preview, review } from './player-preview-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const countdown = fileURLToPath(
  new URL('../../src/studio/template-fixtures/countdown.json', import.meta.url),
);
const panelName = 'Explain';

type Step = {
  title: string;
  instruction: string;
  marker?: string;
  node?: string;
  scenario?: string;
  physicsScenario?: string | null;
  reset?: boolean;
  controls?: string[];
};

async function addStep(panel: Locator, step: Step) {
  await panel.getByRole('button', { name: 'Add step', exact: true }).click();
  const form = panel.getByRole('form', { name: 'Explain step settings', exact: true });
  await form.getByLabel('Step title').fill(step.title);
  await form.getByLabel('Instructions').fill(step.instruction);
  if (step.marker)
    await form
      .getByRole('combobox', { name: 'Score marker', exact: true })
      .selectOption({ label: step.marker });
  if (step.reset || step.scenario || step.physicsScenario !== undefined)
    await form
      .getByRole('combobox', { name: 'Score transition', exact: true })
      .selectOption('reset');
  if (step.scenario)
    await form
      .getByRole('combobox', { name: 'Simulation scenario', exact: true })
      .selectOption({ label: step.scenario });
  if (step.physicsScenario !== undefined)
    await form
      .getByRole('combobox', { name: 'Physics scenario', exact: true })
      .selectOption({ label: step.physicsScenario ?? 'All bodies' });
  await form.getByRole('checkbox', { name: 'Pause for experiment', exact: true }).check();
  for (const label of step.controls ?? []) {
    const control = form.getByRole('checkbox', { name: label, exact: true });
    if (!(await control.isVisible())) await form.getByText(/^Experiment controls ·/).click();
    await control.check();
  }
  if (step.node) {
    const node = form.getByRole('checkbox', { name: step.node, exact: true });
    if (!(await node.isVisible())) await form.getByText(/^Chart objects ·/).click();
    await node.check();
  }
  await form.getByRole('button', { name: 'Save step', exact: true }).click();
  await expect(
    panel.getByRole('button', { name: 'Preview saved step', exact: true }),
  ).toBeVisible();
}

async function openExplain(page: Page) {
  await page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name: 'Explain', exact: true })
    .click();
  const panel = page
    .getByRole('region', { name: 'Inspector panel', exact: true })
    .getByRole('region', { name: panelName, exact: true });
  await expect(panel.getByRole('button', { name: 'Add step', exact: true })).toBeVisible();
  return panel;
}

async function scoreSeconds(score: Locator) {
  const tick = await score.getByText(/^Simulation [\d.]+ s$/).textContent();
  return Number(tick?.match(/[\d.]+/)?.[0]);
}

test('preserves the current Score run when an Explain reset cannot enter its marker', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    let explainCommands = 0;
    window.Worker = class extends NativeWorker {
      override postMessage(
        message: { kind?: string; requestId?: string },
        transfer?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (
          (message.kind === 'studio-explain-command' || message.kind === 'studio-explain-marker') &&
          ++explainCommands === 2
        ) {
          const failure = 'Test: the replacement marker was rejected.';
          queueMicrotask(() =>
            this.dispatchEvent(
              new MessageEvent('message', {
                data: message.requestId
                  ? {
                      kind: 'studio-explain-result',
                      requestId: message.requestId,
                      error: { status: 409, message: failure },
                    }
                  : { kind: 'error', message: failure },
              }),
            ),
          );
          return;
        }
        if (Array.isArray(transfer)) super.postMessage(message, transfer);
        else super.postMessage(message, transfer);
      }
    };
  });
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const explain = await openExplain(page);
  await addStep(explain, { title: 'Review rush', instruction: '', marker: 'Rush', reset: true });
  await addStep(explain, {
    title: 'Restore normal day',
    instruction: '',
    marker: 'Normalday',
    reset: true,
  });
  await explain
    .getByRole('combobox', { name: 'Explain step' })
    .selectOption({ label: 'Review rush' });
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();

  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
  const frozen = await scoreSeconds(score);

  await player.getByRole('button', { name: 'Next Explain step', exact: true }).click();
  await expect(player.getByText('Test: the replacement marker was rejected.')).toBeVisible();
  await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(score.getByText('Paused', { exact: true })).toBeVisible();
  expect(await scoreSeconds(score)).toBe(frozen);
  await player.getByRole('button', { name: 'Close diagram player', exact: true }).click();
  await score.getByRole('button', { name: 'Verify replay', exact: true }).press('Enter');
  await expect(score.getByText(/^Replay verified at /)).toBeVisible();
});

test('authors Explain resets for named, inherited and all-body physics starts', async ({
  page,
}) => {
  const example = createStudioPhysicsExample('impulse');
  const project = getStudioProject(example)!;
  const lightId = project.sprites.find(({ name }) => name === 'Light ball')!.bodyId!;
  const heavyId = project.sprites.find(({ name }) => name === 'Heavy ball')!.bodyId!;
  const marker = {
    id: crypto.randomUUID(),
    name: 'Preview point',
    sceneId: project.scenes[0].id,
    frame: 0,
  };
  const physicsScenarios = [
    { id: crypto.randomUUID(), name: 'Light ball only', initialBodyIds: [lightId] },
    { id: crypto.randomUUID(), name: 'Heavy ball only', initialBodyIds: [heavyId] },
  ];
  const graph = withStudioProject(setBehaviorLibrary(example, { definitions: [], bindings: [] }), {
    ...project,
    behaviorInstances: [],
    markers: [marker],
    physicsScenarios,
  });
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-physics.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const playback = score.getByRole('combobox', { name: 'Physics scenario', exact: true });
  await playback.selectOption({ label: 'Heavy ball only' });
  const explain = await openExplain(page);
  await addStep(explain, {
    title: 'Light only',
    instruction: '',
    marker: marker.name,
    physicsScenario: 'Light ball only',
  });
  await addStep(explain, {
    title: 'Playback selection',
    instruction: '',
    marker: marker.name,
    reset: true,
  });
  await addStep(explain, {
    title: 'Both balls',
    instruction: '',
    marker: marker.name,
    physicsScenario: null,
  });
  const saved = authored(await exportStudio(page));
  const savedMarkerId = saved.markers![0].id;
  const light = saved.physicsScenarios![0].initialBodyIds[0];
  const heavy = saved.physicsScenarios![1].initialBodyIds[0];
  const reset = { markerId: savedMarkerId, mode: 'reset' };
  expect(saved.explainSteps?.map(({ score }) => score)).toEqual([
    { ...reset, physicsScenarioId: saved.physicsScenarios![0].id },
    reset,
    { ...reset, physicsScenarioId: null },
  ]);

  await explain
    .getByRole('combobox', { name: 'Explain step' })
    .selectOption({ label: 'Light only' });
  await explain.getByRole('button', { name: 'Preview saved step' }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const current = player.locator('.presentation-current');
  const next = player.getByRole('button', { name: 'Next Explain step', exact: true });
  const lightBody = page.locator(`.studio-stage [data-body-id="${light}"]`);
  const heavyBody = page.locator(`.studio-stage [data-body-id="${heavy}"]`);
  await expect(current).toHaveText('Light only');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(lightBody).toBeVisible();
  await expect(heavyBody).toHaveCount(0);

  await next.click();
  await expect(current).toHaveText('Playback selection');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(heavyBody).toBeVisible();
  await expect(lightBody).toHaveCount(0);

  await next.click();
  await expect(current).toHaveText('Both balls');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(lightBody).toBeVisible();
  await expect(heavyBody).toBeVisible();
});

test('confirms an Explain Continue marker while later physics commands stay queued', async ({
  context,
  page,
}) => {
  const graph = createStudioPhysicsExample('impulse');
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  const marker = (name: string, frame: number) => ({
    id: crypto.randomUUID(),
    name,
    sceneId,
    frame,
  });
  const start = marker('Queue impulses', 0);
  const next = marker('Inspect pending impulses', 15);
  const fixture: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: withStudioProject(graph, {
      ...project,
      markers: [start, next],
      explainSteps: [start, next].map(({ id, name }, index) => ({
        id: crypto.randomUUID(),
        title: name,
        instruction: '',
        nodeIds: [],
        edgeIds: [],
        pauseForExperiment: true,
        score: { markerId: id, mode: index === 0 ? 'reset' : 'continue' },
      })),
    }),
  };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'explain-pending-impulses.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  await page.getByRole('combobox', { name: 'Stage sprite' }).selectOption({ label: 'Light ball' });
  const behaviors = page.getByRole('region', {
    name: 'Sprite Behaviors for Light ball',
    exact: true,
  });
  await behaviors
    .getByRole('combobox', { name: 'Saved Behavior' })
    .selectOption({ label: 'Same impulse' });
  await behaviors.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await behaviors.getByRole('button', { name: 'Allow saved source', exact: true }).click();

  const explain = await openExplain(page);
  await explain.getByRole('combobox', { name: 'Explain step' }).selectOption({ label: start.name });
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-dock-stage').getByRole('region', { name: 'Physics values' });
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(stage.getByText('Speed 0.00 m/s', { exact: false })).toHaveCount(2);

  await player.getByRole('button', { name: 'Next Explain step', exact: true }).click();
  await expect(score.getByText('Live frame 15', { exact: true })).toBeVisible();
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible({
    timeout: 3500,
  });
  await button(score, 'Verify replay').press('Enter', { timeout: 3500 });
  await expect(score.getByText(/^Replay verified at /)).toBeVisible();
  await expect(stage.getByText('Speed 0.00 m/s', { exact: false })).toHaveCount(2);
  await button(player, 'Play presentation').click();
  await expect(stage.getByText('Speed 4.00 m/s', { exact: false })).toBeVisible();
  await expect(stage.getByText('Speed 1.00 m/s', { exact: false })).toBeVisible();

  const dialog = await openExport(page);
  await dialog.getByRole('checkbox', { name: start.name, exact: true }).check();
  await dialog.getByRole('checkbox', { name: next.name, exact: true }).check();
  await review(dialog);
  const { player: audience, tab } = await preview(context, dialog, graph.diagram.name);
  try {
    await audience.getByText(/^Same impulse · v/).click();
    await button(audience, 'Allow Same impulse').click();
    await button(audience, 'Explain').click();
    const step = audience.getByRole('region', { name: 'Current Explain step', exact: true });
    const physics = audience.getByRole('region', { name: 'Physics values', exact: true });
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible();
    await button(audience, 'Next step').click();
    await expect(step.getByRole('heading', { name: next.name, exact: true })).toBeVisible();
    await expect(audience.getByText('Live frame 15', { exact: true })).toBeVisible();
    await expect(step.getByText('Experiment paused', { exact: true })).toBeVisible({
      timeout: 3500,
    });
    await button(audience, 'Verify replay').click();
    await expect(audience.getByText(/^Replay verified at /)).toBeVisible();
    await expect(physics.getByText('Speed 0.00 m/s', { exact: false })).toHaveCount(2);
    await button(audience, 'Play').click();
    await expect(physics.getByText('Speed 4.00 m/s', { exact: false })).toBeVisible();
    await expect(physics.getByText('Speed 1.00 m/s', { exact: false })).toBeVisible();
  } finally {
    await tab.close();
  }
});

test('keeps the Explain camera moving when an encrypted view save is acknowledged', async ({
  page,
}) => {
  await openWorkspace(page);
  const fixture = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  project.explainSteps = [
    {
      id: crypto.randomUUID(),
      title: 'Follow arrivals',
      instruction: '',
      nodeIds: [fixture.graph.nodes.find(({ title }) => title === 'Arrivals')!.id],
      edgeIds: [],
      score: {
        markerId: project.markers!.find(({ name }) => name === 'Normalday')!.id,
        mode: 'continue',
      },
      pauseForExperiment: false,
    },
  ];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'queue-with-explain.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const explain = await openExplain(page);
  const audit = await page.evaluateHandle(
    async ({ editorPath, repositoryPath, workspacePath }) => {
      // Reuse Vite's loaded module instances, including their reload query strings.
      const sources = performance.getEntriesByType('resource').map(({ name }) => new URL(name));
      const loaded = (path: string) =>
        sources.filter(({ pathname }) => pathname === path).at(-1)?.href ?? path;
      const { useEditor } = (await import(
        loaded(editorPath)
      )) as typeof import('../../src/state/editor');
      const { Repository } = (await import(
        loaded(repositoryPath)
      )) as typeof import('../../src/storage/repository');
      const { workspace } = (await import(
        loaded(workspacePath)
      )) as typeof import('../../src/storage/workspace');
      await workspace.settled();

      const result = {
        focused: false,
        savedDuringMove: false,
        arrived: undefined as { error?: string } | undefined,
        interrupted: [] as string[],
      };
      window.addEventListener(
        'visualnerve:presentation-arrived',
        (event) => {
          result.arrived = (event as CustomEvent<{ error?: string }>).detail;
        },
        { once: true },
      );
      window.addEventListener('visualnerve:presentation-interrupted', (event) => {
        result.interrupted.push((event as CustomEvent<{ reason: string }>).detail.reason);
      });

      const deferred = () => {
        let resolve!: () => void;
        const promise = new Promise<void>((complete) => {
          resolve = complete;
        });
        return { promise, resolve };
      };
      // Let the encrypted write commit but deliver its ordinary workspace acknowledgement mid-move.
      const committed = deferred();
      const releaseAcknowledgement = deferred();
      const saveCanvasViewport = Repository.prototype.saveCanvasViewport;
      Repository.prototype.saveCanvasViewport = async function (
        this: InstanceType<typeof Repository>,
        ...args
      ) {
        Repository.prototype.saveCanvasViewport = saveCanvasViewport;
        const saved = await saveCanvasViewport.apply(this, args);
        committed.resolve();
        await releaseAcknowledgement.promise;
        return saved;
      };
      const { graph, editRevision } = useEditor.getState();
      if (!graph) throw new Error('Open the queue project before saving its view.');
      const { settings } = graph.diagram;
      const viewport = settings.viewport ?? { x: 0, y: 0, zoom: 1 };
      const unsubscribe = useEditor.subscribe((state) => {
        if (state.status !== 'saved' || state.graph?.diagram.version === graph.diagram.version)
          return;
        result.savedDuringMove = result.focused && !result.arrived;
        unsubscribe();
      });
      window.addEventListener(
        'visualnerve:presentation-focus',
        () => {
          result.focused = true;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => releaseAcknowledgement.resolve()),
          );
        },
        { once: true },
      );
      useEditor.setState({
        graph: {
          ...graph,
          diagram: {
            ...graph.diagram,
            settings: { ...settings, viewport: { ...viewport, x: viewport.x + 7 } },
          },
        },
        editRevision: editRevision + 1,
      });
      await committed.promise;
      return result;
    },
    {
      editorPath: '/src/state/editor.ts',
      repositoryPath: '/src/storage/repository.ts',
      workspacePath: '/src/storage/workspace.ts',
    },
  );

  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  await expect.poll(() => audit.evaluate((state) => state.arrived ?? null)).not.toBeNull();
  expect(await audit.evaluate((state) => state.arrived?.error ?? null)).toBeNull();
  expect(await audit.evaluate((state) => state)).toMatchObject({
    savedDuringMove: true,
    interrupted: [],
  });
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  await expect(player).toHaveAttribute('data-status', 'playing');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThan(0.1);

  await page
    .locator('.studio-dock-charts')
    .getByRole('button', { name: /^zoom in$/i })
    .click();
  await expect(player.getByText('Camera taken over. Press Play to continue.')).toBeVisible();
  await expect(player).toHaveAttribute('data-status', 'paused');
  expect(await audit.evaluate(({ interrupted }) => interrupted)).toEqual([
    'Camera movement interrupted.',
  ]);
});

test('discards an Explain draft and removal confirmation after restoring the same project', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const heading = page.locator('.document-title h1');
  await expect(heading).toHaveText('Studio · Normalday and Rush');
  const panel = await openExplain(page);
  await addStep(panel, { title: 'Saved walkthrough', instruction: 'Saved instructions.' });
  const original = await exportStudio(page);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const instructions = panel.getByRole('textbox', { name: 'Instructions', exact: true });
  const save = panel.getByRole('button', { name: 'Save step', exact: true });
  const remove = panel.getByRole('button', { name: 'Remove step', exact: true });
  const confirm = panel.getByRole('button', { name: 'Confirm step removal', exact: true });
  await instructions.fill('Unsaved instructions from before restore.');

  await heading.getByRole('button').click();
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Working Explain project');
  await name.press('Enter');
  await expect(heading).toHaveText('Working Explain project');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  await expect(instructions).toHaveValue('Unsaved instructions from before restore.');
  await expect(save).toBeEnabled();
  await remove.click();
  await expect(confirm).toBeEnabled();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(heading).toHaveText('Studio · Normalday and Rush');
    await expect(instructions).toHaveValue('Saved instructions.');
    await expect(save).toBeDisabled();
    await expect(confirm).toBeHidden();
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
    expect(authored(restored)).toEqual(authored(original));

    await instructions.fill('Edited after restore.');
    await save.click();
    expect(authored(await exportStudio(page)).explainSteps).toEqual([
      { ...authored(original).explainSteps![0], instruction: 'Edited after restore.' },
    ]);
  } finally {
    await sibling.close();
  }
});

test('retries creating, moving and removing Explain steps after encrypted writes fail', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  await expect(page.locator('.document-title h1')).toHaveText('Studio · Normalday and Rush');
  const panel = await openExplain(page);
  await addStep(panel, { title: 'Opening', instruction: 'Begin.' });
  await addStep(panel, { title: 'Detail', instruction: 'Inspect the queue.' });
  const original = await exportStudio(page);
  const [opening, detail] = authored(original).explainSteps!;
  const picker = panel.getByRole('combobox', { name: 'Explain step', exact: true });
  const instructions = panel.getByRole('textbox', { name: 'Instructions', exact: true });
  const save = panel.getByRole('button', { name: 'Save step', exact: true });
  const alert = panel.getByRole('alert');
  const previewStep = panel.getByRole('button', { name: 'Preview saved step', exact: true });

  await panel.getByRole('button', { name: 'Add step', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Step title', exact: true }).fill('Wrap-up');
  await instructions.fill('Summarize what changed.');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(alert).toBeFocused();
  await expect(picker.locator('option:checked')).toHaveText('New step');
  await expect(instructions).toHaveValue('Summarize what changed.');
  expect(await exportStudio(page)).toEqual(original);

  await save.press('Enter');
  await expect(previewStep).toBeEnabled();
  await expect(picker.locator('option:checked')).toHaveText('Wrap-up');
  const created = await exportStudio(page);
  expect(created.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  const wrapUp = authored(created).explainSteps![2];
  expect(wrapUp).toMatchObject({ title: 'Wrap-up', instruction: 'Summarize what changed.' });

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await panel.getByRole('button', { name: 'Move step earlier', exact: true }).press('Enter');
  const retry = panel.getByRole('button', { name: 'Retry step move', exact: true });
  await expect(retry).toBeVisible();
  await expect(alert).toBeFocused();
  expect(await exportStudio(page)).toEqual(created);
  await retry.press('Enter');
  await expect(picker.getByRole('option')).toHaveText(['Opening', 'Wrap-up', 'Detail']);
  const reordered = await exportStudio(page);
  expect(reordered.graph.diagram.version).toBe(created.graph.diagram.version + 1);
  expect(authored(reordered).explainSteps).toEqual([opening, wrapUp, detail]);

  await panel.getByRole('button', { name: 'Remove step', exact: true }).press('Enter');
  const confirmation = panel.getByRole('group', { name: 'Remove Explain step', exact: true });
  const confirm = confirmation.getByRole('button', { name: 'Confirm step removal', exact: true });
  await expect(confirmation).toContainText('Remove “Wrap-up”?');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await confirm.press('Enter');
  await expect(alert).toBeFocused();
  await expect(confirmation).toBeVisible();
  expect(await exportStudio(page)).toEqual(reordered);

  await confirm.press('Enter');
  await expect(confirmation).toBeHidden();
  await expect(picker.getByRole('option')).toHaveText(['Opening', 'Detail']);
  const removed = await exportStudio(page);
  expect(removed.graph.diagram.version).toBe(reordered.graph.diagram.version + 1);
  expect(authored(removed)).toEqual(authored(original));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(reordered));
});

test('requires a fresh Explain move and removal review after another tab changes them', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  await expect(page.locator('.document-title h1')).toHaveText('Studio · Normalday and Rush');
  const panel = await openExplain(page);
  for (const title of ['Opening', 'Detail', 'Review', 'Closing'])
    await addStep(panel, { title, instruction: `Explain ${title}.` });
  const picker = panel.getByRole('combobox', { name: 'Explain step', exact: true });
  await picker.selectOption({ label: 'Review' });
  const original = await exportStudio(page);
  const review = authored(original).explainSteps![2];

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await panel.getByRole('button', { name: 'Move step earlier', exact: true }).press('Enter');
  const retry = panel.getByRole('button', { name: 'Retry step move', exact: true });
  await expect(retry).toBeVisible();
  expect(await exportStudio(page)).toEqual(original);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const siblingPanel = await openExplain(sibling);
    const siblingPicker = siblingPanel.getByRole('combobox', { name: 'Explain step', exact: true });
    await siblingPicker.selectOption({ label: 'Detail' });
    await siblingPanel.getByRole('button', { name: 'Move step earlier', exact: true }).click();
    await expect(picker.getByRole('option')).toHaveText(['Detail', 'Opening', 'Review', 'Closing']);
    const reordered = await exportStudio(sibling);

    await retry.press('Enter');
    await expect(panel.getByRole('alert')).toContainText('The Explain step order changed.');
    expect(await exportStudio(page)).toEqual(reordered);
    await panel.getByRole('button', { name: 'Discard step move', exact: true }).press('Enter');
    await expect(picker).toBeFocused();

    const remove = panel.getByRole('button', { name: 'Remove step', exact: true });
    await remove.press('Enter');
    const confirmation = panel.getByRole('group', { name: 'Remove Explain step', exact: true });
    const confirm = confirmation.getByRole('button', { name: 'Confirm step removal', exact: true });
    const cancel = confirmation.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeFocused();
    await siblingPicker.selectOption({ label: 'Review' });
    await siblingPanel
      .getByRole('textbox', { name: 'Step title', exact: true })
      .fill('Latest review');
    await siblingPanel.getByRole('button', { name: 'Save step', exact: true }).press('Enter');
    await expect(picker.locator('option:checked')).toHaveText('Latest review');
    await expect(confirmation.getByRole('alert')).toContainText('The saved Explain step changed.');
    await expect(confirm).toBeDisabled();
    const latest = await exportStudio(sibling);
    expect(await exportStudio(page)).toEqual(latest);

    await cancel.press('Enter');
    await expect(remove).toBeFocused();
    await remove.press('Enter');
    await expect(confirmation).toContainText('Remove “Latest review”?');
    await confirm.press('Enter');
    await expect(confirmation).toBeHidden();
    const removed = await exportStudio(page);
    expect(removed.graph.diagram.version).toBe(latest.graph.diagram.version + 1);
    expect(authored(removed).explainSteps).toEqual(
      authored(latest).explainSteps?.filter(({ id }) => id !== review.id),
    );
  } finally {
    await sibling.close();
  }
});

test('authors three steps for the same queue and distinguishes continue, reset and restart', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const fixture = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const model = fixture.graph.simulation!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const source = model.nodes.find((node) => node.type === 'source');
  if (!source) throw new Error('Queue fixture needs an arrivals source.');
  source.source.startSeconds = 1;
  model.scenarios.push({
    id: 'slower-checkout',
    name: 'Slower checkout',
    overrides: { nodes: { [work.id]: { work: { processingSeconds: 0.6 } } } },
  });
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'queue-with-scenario.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const title = page.getByRole('heading', { name: fixture.graph.diagram.name, level: 1 });
  await expect(title).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const sketch = await whiteboard(page, 'Checkout sketch.png', '#214c6d');
  await cast.getByLabel('Import image to Cast').setInputFiles(sketch);
  await expect(
    cast.getByRole('button', { name: 'Checkout sketch.png', exact: true }),
  ).toBeVisible();
  await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();

  const explain = await openExplain(page);
  await addStep(explain, {
    title: 'Follow arrivals',
    instruction: 'Start at the left of the sketch.',
    marker: 'Normalday',
    node: 'Arrivals',
  });
  await addStep(explain, {
    title: 'Inspect the queue',
    instruction: 'Observe the same work station.',
    marker: 'Rush',
    node: 'Work',
  });
  await addStep(explain, {
    title: 'Compare slower checkout',
    instruction: 'Restart with a slower station.',
    marker: 'Normalday',
    node: 'Work',
    scenario: 'Slower checkout',
  });
  const choose = explain.getByRole('combobox', { name: 'Explain step', exact: true });
  const earlier = explain.getByRole('button', { name: 'Move step earlier', exact: true });
  const later = explain.getByRole('button', { name: 'Move step later', exact: true });
  for (const [button, label] of [
    [earlier, 'Move step earlier'],
    [later, 'Move step later'],
  ] as const) {
    await expect(button).toHaveAttribute('title', label);
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(button).toHaveText('');
  }
  await expect(later).toBeDisabled();
  await earlier.press('Enter');
  await expect(choose.getByRole('option').nth(1)).toHaveText('Compare slower checkout');
  await expect(choose).toBeFocused();
  await later.press('Space');
  await expect(choose.getByRole('option').nth(2)).toHaveText('Compare slower checkout');
  await addStep(explain, {
    title: 'Temporary draft',
    instruction: 'Remove this step.',
    marker: 'Normalday',
  });
  await explain.getByRole('button', { name: 'Remove step', exact: true }).click();
  await explain.getByRole('button', { name: 'Confirm step removal', exact: true }).click();
  await expect(choose.getByRole('option')).toHaveCount(3);

  const charts = page.locator('.studio-dock-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await charts.locator(`.react-flow__node[data-id="${work.id}"]`).click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await inspector.getByRole('button', { name: 'Diagram', exact: true }).click();
  await inspector.getByRole('textbox', { name: 'Node title', exact: true }).fill('Cashier station');
  const saved = authored(await exportStudio(page));
  expect(saved.explainSteps?.map(({ title: name }) => name)).toEqual([
    'Follow arrivals',
    'Inspect the queue',
    'Compare slower checkout',
  ]);
  expect(saved.explainSteps?.[1].nodeIds).toEqual([work.id]);
  expect(saved.explainSteps?.[2].score).toMatchObject({
    mode: 'reset',
    scenarioId: 'slower-checkout',
  });

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(title).toBeVisible();
  await openExplain(page);
  await choose.selectOption({ label: 'Follow arrivals' });
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const current = player.locator('.presentation-current');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await expect(current).toHaveText('Follow arrivals');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBe(0);

  await player.getByRole('button', { name: /Play/ }).first().click();
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThan(0.1);
  await player.getByRole('button', { name: /Pause/ }).first().click();
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  const elapsed = await scoreSeconds(score);
  await player.getByRole('button', { name: /Next/ }).press('Enter');
  await expect(current).toHaveText('Inspect the queue');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(player.getByText('Cashier station', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThanOrEqual(elapsed);
  await player.getByRole('button', { name: /Previous/ }).click();
  await expect(current).toHaveText('Follow arrivals');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBeGreaterThanOrEqual(elapsed);

  await player
    .getByRole('combobox', { name: 'Jump to Explain step', exact: true })
    .selectOption({ label: 'Compare slower checkout' });
  await expect(current).toHaveText('Compare slower checkout');
  const liveValues = player.locator('[aria-label="Live Studio values"]');
  await expect(liveValues.getByText('Slower checkout', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBe(0);
  await player.getByRole('button', { name: /Begin again|Restart/ }).click();
  await expect(current).toHaveText('Follow arrivals');
  await expect(liveValues.getByText('Base scenario', { exact: true })).toBeVisible();
  await expect.poll(() => scoreSeconds(score)).toBe(0);
});

test('authors controls per step and adjusts the same paused run without editing the project', async ({
  page,
}) => {
  await openWorkspace(page);
  const fixture = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const model = fixture.graph.simulation!;
  const source = model.nodes.find(({ type }) => type === 'source')!;
  const work = model.nodes.find(({ type }) => type === 'work')!;
  const route = model.edges.find(({ sourceNodeId }) => sourceNodeId === source.id)!;
  const controls: StudioExploreControl[] = [
    {
      id: crypto.randomUUID(),
      label: 'Open route',
      help: '',
      unit: '',
      target: { kind: 'edge-enabled', edgeId: route.id },
      input: { kind: 'boolean', initial: true },
    },
    {
      id: crypto.randomUUID(),
      label: 'Checkout staffing',
      help: '',
      unit: 'workers',
      target: { kind: 'work-capacity', nodeId: work.id },
      input: { kind: 'number', initial: 1, min: 1, max: 4, step: 1 },
    },
  ];
  (fixture.graph.diagram.settings.studio as ReturnType<typeof authored>).exploreControls = controls;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'queue-with-experiments.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const explain = await openExplain(page);
  await addStep(explain, {
    title: 'Choose staffing',
    instruction: 'Change the number of people at the checkout.',
    node: 'Arrivals',
    controls: ['Checkout staffing'],
  });
  await addStep(explain, { title: 'Read the results', instruction: 'Observe the same model.' });
  await addStep(explain, {
    title: 'Compare the route',
    instruction: 'Compare routing and staffing.',
    marker: 'Normalday',
    controls: ['Checkout staffing', 'Open route'],
  });
  const before = authored(await exportStudio(page));
  expect(before.explainSteps?.map(({ exploreControlIds }) => exploreControlIds)).toEqual([
    [controls[1].id],
    [],
    [controls[1].id, controls[0].id],
  ]);
  await explain.getByRole('combobox', { name: 'Explain step', exact: true }).selectOption({
    label: 'Choose staffing',
  });
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const current = player.locator('.presentation-current');
  const experiment = player.getByRole('region', { name: 'Explore controls', exact: true });
  const value = experiment.getByRole('spinbutton', { name: 'Checkout staffing value' });
  await expect(current).toHaveText('Choose staffing');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(value).toBeEnabled();
  await expect(experiment.getByRole('checkbox', { name: 'Open route' })).toHaveCount(0);
  await value.fill('3');
  await experiment.getByRole('button', { name: 'Apply Checkout staffing' }).click();
  await expect(experiment.getByText('3 workers', { exact: true })).toBeVisible();
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(current).toHaveText('Choose staffing');

  const next = player.getByRole('button', { name: 'Next Explain step', exact: true });
  await next.click();
  await expect(current).toHaveText('Read the results');
  await expect(experiment).toHaveCount(0);
  await next.click();
  await expect(current).toHaveText('Compare the route');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(experiment.getByRole('heading', { level: 3 })).toHaveText([
    'Checkout staffing',
    'Open route',
  ]);
  await expect(value).toHaveValue('3');
  const routeSwitch = experiment.getByRole('checkbox', { name: 'Open route', exact: true });
  await routeSwitch.press('Space');
  await expect(routeSwitch).not.toBeChecked();
  await expect(page.getByTestId(`rf__edge-${route.id}`).getByText(/(^| · )Closed$/)).toBeVisible();
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();

  await player.getByRole('button', { name: 'Restart Explain', exact: true }).click();
  await expect(current).toHaveText('Choose staffing');
  await expect(value).toHaveValue('1');
  await player.getByRole('button', { name: 'Close diagram player', exact: true }).click();
  const after = authored(await exportStudio(page));
  expect(after.explainSteps).toEqual(before.explainSteps);
  expect(after.exploreControls).toEqual(before.exploreControls);
});

test('runs a markerless controlled Explain step and resumes after an experiment or Restart', async ({
  page,
}) => {
  await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  expect(project.scenes).toEqual([]);
  const active = {
    id: crypto.randomUUID(),
    title: 'Watch the markerless queue',
    instruction: 'Observe the model.',
    nodeIds: [],
    edgeIds: [],
    exploreControlIds: [load.id],
    pauseForExperiment: false,
  } satisfies StudioExplainStep;
  const experiment = {
    ...active,
    id: crypto.randomUUID(),
    title: 'Set offered load',
    pauseForExperiment: true,
  };
  project.explainSteps = [active, experiment];
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'markerless-explain-playback.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const explain = await openExplain(page);
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const current = player.locator('.presentation-current');
  const time = player
    .locator('.presentation-explain-values > div')
    .filter({ hasText: /^Simulation time/ })
    .locator('dd');
  const elapsed = async () => Number.parseFloat((await time.textContent())!);
  await expect(current).toHaveText(active.title);
  await expect(player).toHaveAttribute('data-status', 'playing');
  await expect.poll(elapsed).toBeGreaterThan(0.15);

  await player.getByRole('button', { name: 'Next Explain step', exact: true }).click();
  await expect(current).toHaveText(experiment.title);
  await expect(player).toHaveAttribute('data-status', 'paused');
  const value = player.getByRole('spinbutton', { name: 'Offered load value' });
  await value.fill('5400');
  await player.getByRole('button', { name: 'Apply Offered load' }).click();
  await expect(player.getByText('5400 items/hour', { exact: true })).toBeVisible();
  await expect(player).toHaveAttribute('data-status', 'paused');
  const pausedTime = await elapsed();

  await player.getByRole('button', { name: 'Previous Explain step', exact: true }).click();
  await expect(current).toHaveText(active.title);
  await expect.poll(elapsed).toBeGreaterThan(pausedTime + 0.15);
  await expect(value).toHaveValue('5400');

  await player.getByRole('button', { name: 'Restart Explain', exact: true }).click();
  await expect(value).toHaveValue('3600');
  await expect(player).toHaveAttribute('data-status', 'playing');
  await expect.poll(elapsed).toBeGreaterThan(0.15);
});

test('restarts markerless Studio Explain at the opening scenario after a later Score reset', async ({
  page,
}) => {
  await openWorkspace(page);
  const graph = createStudioExploreExample('queue');
  const project = getStudioProject(graph)!;
  const [load] = project.exploreControls!;
  const openingSceneId = crypto.randomUUID();
  const laterSceneId = crypto.randomUUID();
  const laterMarkerId = crypto.randomUUID();
  graph.simulation!.scenarios = [
    { id: 'opening', name: 'Opening scenario', overrides: {} },
    { id: 'later', name: 'Later scenario', overrides: {} },
  ];
  project.scenes = [
    { id: openingSceneId, name: 'Opening timeline', frameCount: 60 },
    { id: laterSceneId, name: 'Later timeline', frameCount: 60 },
  ];
  project.markers = [{ id: laterMarkerId, sceneId: laterSceneId, name: 'Later start', frame: 30 }];
  const opening = {
    id: crypto.randomUUID(),
    title: 'Opening experiment',
    instruction: '',
    nodeIds: [],
    edgeIds: [],
    exploreControlIds: [load.id],
    pauseForExperiment: true,
  } satisfies StudioExplainStep;
  project.explainSteps = [
    opening,
    {
      ...opening,
      id: crypto.randomUUID(),
      title: 'Later experiment',
      score: { markerId: laterMarkerId, mode: 'reset', scenarioId: 'later' },
    },
  ];
  const fixture: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'markerless-explain-restart.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score
    .getByRole('combobox', { name: 'Score scenario', exact: true })
    .selectOption('opening');
  const explain = await openExplain(page);
  await explain.getByRole('button', { name: 'Preview saved step', exact: true }).click();
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const current = player.locator('.presentation-current');
  const scenario = player.locator('[aria-label="Live Studio values"]');
  const value = player.getByRole('spinbutton', { name: 'Offered load value' });
  await expect(current).toHaveText(opening.title);
  await expect(scenario.getByText('Opening scenario', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect(value).toHaveValue('3600');

  await player.getByRole('button', { name: 'Next Explain step', exact: true }).click();
  await expect(current).toHaveText('Later experiment');
  await expect(scenario.getByText('Later scenario', { exact: true })).toBeVisible();
  await expect(score.getByText(/^Live frame 30/)).toBeVisible();
  await value.fill('5400');
  await player.getByRole('button', { name: 'Apply Offered load' }).click();
  await expect(player.getByText('5400 items/hour', { exact: true })).toBeVisible();
  await player.getByRole('button', { name: 'Previous Explain step', exact: true }).click();
  await expect(current).toHaveText(opening.title);
  await expect(scenario.getByText('Later scenario', { exact: true })).toBeVisible();
  await expect(score.getByText(/^Live frame 30/)).toBeVisible();
  await expect(value).toHaveValue('5400');

  await player.getByRole('button', { name: 'Restart Explain', exact: true }).click();
  await expect(current).toHaveText(opening.title);
  await expect(player).toHaveAttribute('data-status', 'paused');
  await expect(scenario.getByText('Opening scenario', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect(value).toHaveValue('3600');
});

test('opening Explain clears preview modes and restores the workspace from Stage fullscreen', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const explain = await openExplain(page);
  await addStep(explain, {
    title: 'Follow arrivals',
    instruction: 'Watch the selected Chart node.',
    marker: 'Normalday',
    node: 'Arrivals',
  });

  const chartPreview = page.getByRole('button', { name: 'Preview interactions', exact: true });
  const stagePreview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await chartPreview.click();
  await stagePreview.click();
  await expect(chartPreview).toHaveAttribute('aria-pressed', 'true');
  await expect(stagePreview).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Diagram player', exact: true }).click();
  const player = page.getByRole('region', {
    name: 'Diagram player',
    exact: true,
    includeHidden: true,
  });
  const explainSource = player.getByRole('button', {
    name: 'Explain',
    exact: true,
    includeHidden: true,
  });
  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await expect(studio).toHaveAttribute('data-studio-fullscreen', 'stage');
  await expect(player).toBeHidden();
  // The bridge can open Explain while Stage fullscreen covers the player controls.
  await explainSource.evaluate((button: HTMLButtonElement) => button.click());

  await expect(studio).not.toHaveAttribute('data-studio-fullscreen');
  await expect(player).toBeVisible();
  await expect(player.locator('.presentation-current')).toHaveText('Follow arrivals');
  await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
  await expect(chartPreview).toHaveAttribute('aria-pressed', 'false');
  await expect(stagePreview).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.studio-dock-charts')).toBeVisible();
});

test('reveals closed Charts for a focused Explain step and restores the saved workspace afterward', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const fixture = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  const arrivals = fixture.graph.nodes.find(({ title }) => title === 'Arrivals')!;
  const marker = project.markers!.find(({ name }) => name === 'Normalday')!;
  const step = {
    edgeIds: [],
    score: { markerId: marker.id, mode: 'continue' as const },
    pauseForExperiment: true,
  };
  project.explainSteps = [
    {
      ...step,
      id: crypto.randomUUID(),
      title: 'Watch Stage',
      instruction: 'Watch the scene before inspecting Charts.',
      nodeIds: [],
    },
    {
      ...step,
      id: crypto.randomUUID(),
      title: 'Inspect arrivals',
      instruction: 'Look at the arrivals node.',
      nodeIds: [arrivals.id],
    },
  ];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'queue-with-explain-surfaces.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: fixture.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const explain = await openExplain(page);
  const picker = explain.getByRole('combobox', { name: 'Explain step', exact: true });
  const preview = explain.getByRole('button', { name: 'Preview saved step', exact: true });
  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const focusedNode = charts.locator(`.react-flow__node[data-id="${arrivals.id}"]`);
  const player = page.getByRole('region', { name: 'Diagram player', exact: true });
  const closePlayer = player.getByRole('button', { name: 'Close diagram player', exact: true });
  const paused = player.getByText('Experiment paused', { exact: true });
  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.click();
  await page.getByRole('button', { name: 'Close Charts', exact: true }).click();
  await expect(charts).toBeHidden();

  await picker.selectOption({ label: 'Inspect arrivals' });
  await preview.click();
  await expect(player.locator('.presentation-current')).toHaveText('Inspect arrivals');
  await expect(paused).toBeVisible();
  await expect(charts).toBeVisible();
  await expect(focusedNode).toHaveClass(/\bselected\b/);
  await expect(focusedNode).toBeInViewport();
  await closePlayer.click();
  await expect(charts).toBeHidden();

  await picker.selectOption({ label: 'Watch Stage' });
  await preview.click();
  await expect(player.locator('.presentation-current')).toHaveText('Watch Stage');
  await expect(paused).toBeVisible();
  await expect(stage).toBeVisible();
  await expect(charts).toBeHidden();
  await player.getByRole('button', { name: 'Next Explain step', exact: true }).click();
  await expect(player.locator('.presentation-current')).toHaveText('Inspect arrivals');
  await expect(paused).toBeVisible();
  await expect(charts).toBeVisible();
  await expect(focusedNode).toHaveClass(/\bselected\b/);
  await expect(focusedNode).toBeInViewport();
  await closePlayer.click();
  await expect(charts).toBeHidden();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(stage).toBeVisible();
  await expect(charts).toBeHidden();
});

test.describe('Explain on touch', () => {
  test.use({ hasTouch: true });

  test('presents a Stage-only countdown in a compact workspace with Stage saved closed', async ({
    page,
  }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(countdown);
    await expect(page.getByRole('heading', { name: 'Studio · Countdown', level: 1 })).toBeVisible();
    const explain = await openExplain(page);
    await addStep(explain, {
      title: 'The countdown begins',
      instruction: 'Watch the card on Stage.',
      marker: 'Start',
    });
    const stage = page.locator('.studio-dock-stage');
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Close Stage', exact: true }).click();
    await expect(stage).toBeHidden();
    await page.setViewportSize({ width: 414, height: 900 });
    await openExplain(page);
    await explain.getByRole('button', { name: 'Preview saved step', exact: true }).tap();
    const player = page.getByRole('region', { name: 'Diagram player', exact: true });
    await expect(player.locator('.presentation-current')).toHaveText('The countdown begins');
    await expect(page.locator('.studio-stage [data-sprite-id]').first()).toBeVisible();
    await expect(player.getByText('Watch the card on Stage.', { exact: true })).toBeVisible();
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
    await player.getByRole('button', { name: /Play/ }).first().tap();
    await expect(player).toHaveAttribute('data-status', 'playing');
    await player.getByRole('button', { name: /Pause/ }).first().tap();
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
    await player.getByRole('button', { name: 'Restart Explain', exact: true }).tap();
    await expect(player.getByText('Experiment paused', { exact: true })).toBeVisible();
    await player.getByRole('button', { name: 'Close diagram player', exact: true }).tap();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(stage).toBeHidden();
  });
});
