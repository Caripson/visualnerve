import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { withStudioProject } from '../../src/studio/authoring';
import {
  getStudioProject,
  type StudioEnvelope,
  type StudioScoreCue,
} from '../../src/studio/document';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import type { StudioScorePosition } from '../../src/studio/score-runtime';
import { authored, exportStudio, openWorkspace } from './fixtures';
import {
  approveScriptedStageSource,
  openScriptedStage,
  scriptedStageFixture,
} from './scripted-stage';
import { tempoScoreFixture } from './tempo-score-fixture';

const startTitle = 'Start from preview';

function waitCue(sceneId: string, frame: number, signal: string): StudioScoreCue {
  return { id: randomUUID(), sceneId, frame, action: { kind: 'wait', signal } };
}

function scoreControls(page: Page) {
  return page.getByRole('region', { name: 'Score controls', exact: true });
}

function action(score: Locator, name: string) {
  return score.getByRole('button', { name, exact: true });
}

async function previewScore(score: Locator, frame: number, scene: string, chooseScene = false) {
  if (chooseScene)
    await score.getByLabel('Preview scene', { exact: true }).selectOption({ label: scene });
  await score.getByLabel('Preview frame', { exact: true }).fill(String(frame));
  await action(score, 'Preview').click();
  await expect(
    score.getByText(`Previewing ${scene}, frame ${frame}`, { exact: true }),
  ).toBeVisible();
}

async function readRun(page: Page, diagramId: string) {
  return page.evaluate(async (id) => {
    const url = performance
      .getEntriesByType('resource')
      .map(({ name }) => new URL(name))
      .filter(({ pathname }) => pathname === '/src/simulation/service.ts')
      .at(-1);
    if (!url) throw new Error('The active Studio simulation service was not loaded.');
    const { simulationService } = (await import(
      url.href
    )) as typeof import('../../src/simulation/service');
    const view = simulationService.studioView(id);
    if (!view) return;
    return {
      id: view.id,
      scenarioId: view.options.scenarioId,
      physicsScenarioId: view.physicsScenarioId,
      state: view.state,
      lastReplay: view.lastReplay,
    };
  }, diagramId);
}

async function expectExactEntry(read: () => ReturnType<typeof readRun>, cue: StudioScoreCue) {
  const position = { sceneId: cue.sceneId, frame: cue.frame };
  await expect
    .poll(async () => {
      const state = (await read())?.state;
      return (
        state && {
          score: state.score,
          entries: state.trace.filter(({ kind }) => kind === 'arrival' || kind === 'cue'),
        }
      );
    })
    .toMatchObject({
      score: { started: true, position, waits: [expect.objectContaining({ cueId: cue.id })] },
      entries: [
        { kind: 'arrival', via: 'start', tick: 0, position },
        { kind: 'cue', cueId: cue.id, tick: 0, position },
      ],
    });
}

test('starts an idle Score preview after source review and replaces a completed run', async ({
  page,
}) => {
  const fixture = scriptedStageFixture();
  const { graph } = fixture.envelope;
  const project = getStudioProject(graph)!;
  const scene = project.scenes[0];
  scene.frameCount = 96;
  const earlierCue = waitCue(scene.id, 5, 'before-preview');
  const targetCue = waitCue(scene.id, 17, 'starting-at-preview');
  project.cues = [earlierCue, targetCue];
  await openScriptedStage(page, fixture);
  const score = scoreControls(page);
  const read = () => readRun(page, graph.diagram.id);
  const dialog = page.getByRole('dialog', { name: startTitle, exact: true });
  await expect(action(score, startTitle)).toHaveCount(0);
  await previewScore(score, targetCue.frame, scene.name);
  await expect(action(score, 'Play')).toBeDisabled();
  await action(score, startTitle).click();
  await expect(dialog.getByText(`Start at ${scene.name}, frame ${targetCue.frame}.`)).toBeVisible();
  await action(dialog, 'Start new run').click();
  await expect(dialog.getByText(/Review and allow the saved Behavior source/)).toBeVisible();
  expect(await read()).toBeUndefined();
  await action(dialog, 'Cancel').click();
  await expect(dialog).toBeHidden();
  await expect(score.getByText(`Previewing ${scene.name}, frame ${targetCue.frame}`)).toBeVisible();

  await approveScriptedStageSource(page, fixture);
  await action(score, startTitle).click();
  await action(dialog, 'Start new run').click();
  await expect(dialog).toBeHidden();
  await expectExactEntry(read, targetCue);
  await expect(score.getByText(`Live frame ${targetCue.frame}`, { exact: true })).toBeVisible();
  await expect(action(score, 'Return to live Score')).toHaveCount(0);

  await expect.poll(read).toMatchObject({ state: { status: 'completed' } });
  const completed = (await read())!;
  await previewScore(score, earlierCue.frame, scene.name);
  await expect.poll(read).toMatchObject({
    id: completed.id,
    state: {
      status: 'completed',
      preview: { position: { sceneId: scene.id, frame: earlierCue.frame } },
    },
  });
  await action(score, startTitle).click();
  await action(dialog, 'Start new run').click();
  await expect(dialog).toBeHidden();
  await expectExactEntry(read, earlierCue);
  expect((await read())!.id).not.toBe(completed.id);
});

async function previewReplacementFixture() {
  const { envelope, scenarioId, scenarioName } = await tempoScoreFixture();
  const graph = envelope.graph;
  graph.diagram.name = 'Studio · Preview and restart';
  graph.simulation!.defaults.durationSeconds = 30;
  const project = getStudioProject(createStudioPhysicsExample('impulse'))!;
  delete project.behaviorInstances;
  project.scenes[0].name = 'Original scene';
  const previewScene = { id: randomUUID(), name: 'Replacement scene', frameCount: 60 };
  project.scenes.push(previewScene);
  const hold = waitCue(project.scenes[0].id, 6, 'original-hold');
  const targetCue = waitCue(previewScene.id, 13, 'replacement-hold');
  project.cues = [hold, waitCue(previewScene.id, 3, 'before-replacement'), targetCue];
  const light = project.sprites.find(({ name }) => name === 'Light ball')!;
  const heavy = project.sprites.find(({ name }) => name === 'Heavy ball')!;
  for (const sprite of [light, heavy]) {
    const channelId = randomUUID();
    project.channels.push({ id: channelId, sceneId: previewScene.id, name: sprite.name });
    project.spans.push({
      id: randomUUID(),
      spriteId: sprite.id,
      channelId,
      firstFrame: 0,
      endFrame: previewScene.frameCount,
    });
  }
  const physicsScenario = {
    id: randomUUID(),
    name: 'Light ball only',
    initialBodyIds: [light.bodyId!],
  };
  project.physicsScenarios = [physicsScenario];
  const stage = { light: light.id, heavy: heavy.id };
  const fixture: StudioEnvelope = { ...envelope, graph: withStudioProject(graph, project) };
  return {
    fixture,
    scenarioId,
    scenarioName,
    previewScene,
    physicsScenario,
    hold,
    targetCue,
    stage,
  };
}

test('cancels a paused preview, replaces it with chosen model and physics scenarios, and resets there', async ({
  page,
}) => {
  const {
    fixture,
    scenarioId,
    scenarioName,
    previewScene,
    physicsScenario,
    hold,
    targetCue,
    stage,
  } = await previewReplacementFixture();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'start-from-preview.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: fixture.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const saved = await exportStudio(page);
  const read = () => readRun(page, saved.graph.diagram.id);
  const score = scoreControls(page);
  const dialog = page.getByRole('dialog', { name: startTitle, exact: true });
  const light = page.locator(`.studio-stage [data-sprite-id="${stage.light}"]`);
  const heavy = page.locator(`.studio-stage [data-sprite-id="${stage.heavy}"]`);
  const target: StudioScorePosition = { sceneId: previewScene.id, frame: targetCue.frame };

  await action(score, 'Play').click();
  await expect(score.getByText(`Live frame ${hold.frame}`, { exact: true })).toBeVisible();
  await action(score, 'Pause').click();
  await expect.poll(read).toMatchObject({ state: { status: 'paused', score: { started: true } } });
  const old = (await read())!;
  expect(old.state?.tick).toBeGreaterThan(0);
  expect(old.scenarioId).toBeUndefined();
  expect(old.physicsScenarioId).toBeUndefined();
  expect(old.state?.physics?.bodies).toHaveLength(2);

  await previewScore(score, target.frame, previewScene.name, true);
  await expect.poll(read).toMatchObject({ id: old.id, state: { preview: { position: target } } });
  const oldPreview = await read();
  const modelChoice = dialog.getByRole('combobox', { name: 'Model scenario', exact: true });
  const physicsChoice = dialog.getByRole('combobox', { name: 'Physics scenario', exact: true });
  const chooseScenarios = async () => {
    await expect(modelChoice).toHaveValue('');
    await expect(physicsChoice).toHaveValue('');
    await modelChoice.selectOption({ label: scenarioName });
    await physicsChoice.selectOption({ label: physicsScenario.name });
  };
  const startFromPreview = action(score, startTitle);
  await startFromPreview.focus();
  await startFromPreview.press('Enter');
  await chooseScenarios();
  await action(dialog, 'Cancel').click();
  await expect(dialog).toBeHidden();
  await expect(startFromPreview).toBeFocused();
  expect(await read()).toEqual(oldPreview);
  await action(score, 'Return to live Score').click();
  await expect.poll(read).toEqual(old);

  const scorePanel = page.getByRole('region', { name: 'Score panel', exact: true });
  const editingScene = scorePanel.getByRole('combobox', { name: 'Scene to edit', exact: true });
  const settings = scorePanel.getByText('Scene settings', { exact: true });
  const updatedName = 'Updated saved replacement scene';
  await editingScene.selectOption(previewScene.id);
  await settings.click();
  await scorePanel.getByLabel('Scene name', { exact: true }).fill(updatedName);
  await action(scorePanel, 'Save scene').click();
  await settings.click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await previewScore(score, target.frame, updatedName, true);
  await action(score, startTitle).click();
  await chooseScenarios();
  await action(dialog, 'Start new run').click();
  await expect(dialog.getByRole('alert')).toContainText(
    'The saved Studio or Stage content changed.',
  );
  expect(await read()).toEqual(oldPreview);
  await action(dialog, 'Cancel').click();
  await action(score, 'Return to live Score').click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await editingScene.selectOption('');
  const restored = await exportStudio(page);
  expect(authored(restored)).toEqual(authored(saved));

  await previewScore(score, target.frame, previewScene.name, true);
  await action(score, startTitle).click();
  await chooseScenarios();
  await action(dialog, 'Start new run').click();
  await expect(dialog).toBeHidden();
  await expectExactEntry(read, targetCue);
  await expect(page.getByRole('region', { name: 'Score editing', exact: true })).toBeFocused();
  const replacement = (await read())!;
  expect(replacement.id).not.toBe(old.id);
  expect(replacement).toMatchObject({
    scenarioId,
    physicsScenarioId: physicsScenario.id,
  });
  expect(replacement.state?.physics?.bodies.map(({ id }) => id)).toEqual(
    physicsScenario.initialBodyIds,
  );
  expect(replacement.state?.preview).toBeUndefined();
  await expect(light).toBeVisible();
  await expect(heavy).toHaveCount(0);

  await action(score, 'Pause').click();
  await expect.poll(read).toMatchObject({ state: { status: 'paused' } });
  const paused = (await read())!;
  await action(score, 'Verify replay').click();
  await expect
    .poll(read)
    .toMatchObject({ id: replacement.id, lastReplay: { tick: paused.state!.tick } });
  expect((await read())?.state).toEqual(paused.state);
  await action(score, 'Reset').click();
  await expect.poll(read).toMatchObject({
    id: replacement.id,
    scenarioId,
    physicsScenarioId: physicsScenario.id,
    state: { tick: 0, score: { started: false, position: target }, trace: [] },
  });
  await expect(light).toBeVisible();
  await expect(heavy).toHaveCount(0);
  await action(score, 'Play').click();
  await expectExactEntry(read, targetCue);
  const after = await exportStudio(page);
  expect(authored(after)).toEqual(authored(saved));
  expect(after.graph.simulation).toEqual(saved.graph.simulation);
});
