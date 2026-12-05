import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { createSimulationGraph } from '../../src/simulation/document';
import { createBasicModel } from '../../src/simulation/examples';
import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { authored, exportStudio, openWorkspace } from './fixtures';

const originalName = 'Studio · Original literal targets';
const copiedName = 'Studio · Copied literal targets';
const sourceName = 'Remove the floor and open capacity';

async function importProject(page: Page, file: StudioEnvelope) {
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'studio-literal-references.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(
    page.getByRole('heading', { name: file.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
}

async function approveFrameSource(page: Page, source: string) {
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
    await cast.getByText('Behaviors (1)', { exact: true }).click();
  await cast.getByRole('button', { name: `Open in Code · ${sourceName}`, exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await code.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const review = code.getByRole('group', { name: `Review ${sourceName}`, exact: true });
  expect(await review.locator('code').textContent()).toBe(source);
  await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    code.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
  await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();
}

test('a colliding Studio import retargets body and Explore literals and requires its own review', async ({
  page,
}) => {
  const graph = createSimulationGraph(originalName, createBasicModel({ capacity: 1 }));
  const project = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const floor = project.bodies!.find(({ type }) => type === 'static')!;
  const floorSprite = project.sprites.find(({ bodyId }) => bodyId === floor.id)!;
  const controlId = randomUUID();
  const definitionId = randomUUID();
  const workId = graph.simulation!.nodes.find(({ type }) => type === 'work')!.id;
  const sourceFor = (bodyId: string, exploreId: string) =>
    `# Original example IDs "${floor.id}" and "${controlId}"
on frameEntered
  remove body "${bodyId}"
  set control "${exploreId}" to 3
end`;
  const source = sourceFor(floor.id, controlId);
  project.behaviorInstances = [];
  project.frameBehaviors = [
    {
      id: randomUUID(),
      sceneId: project.scenes[0].id,
      frame: 0,
      definitionId,
      enabled: true,
      parameters: {},
    },
  ];
  project.exploreControls = [
    {
      id: controlId,
      label: 'Work capacity',
      help: 'Choose active slots on the work node.',
      unit: 'slots',
      target: { kind: 'work-capacity', nodeId: workId },
      input: { kind: 'number', initial: 1, min: 1, max: 3, step: 1 },
    },
  ];
  graph.diagram.settings.studio = project;
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, name: sourceName, version: 4, source }],
    bindings: [],
  };

  await openWorkspace(page);
  await importProject(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const stageSprite = (id: string) => page.locator(`.studio-stage [data-sprite-id="${id}"]`);
  await expect(stageSprite(floorSprite.id)).toBeVisible();
  await approveFrameSource(page, source);
  const original = await exportStudio(page);

  const collision = structuredClone(original);
  collision.graph.diagram.name = copiedName;
  await importProject(page, collision);
  const copy = await exportStudio(page);
  const copiedProject = authored(copy);
  expect(copy.graph.diagram.id).not.toBe(original.graph.diagram.id);
  const copiedFloor = copiedProject.bodies!.find(({ type }) => type === 'static')!;
  const copiedSprite = copiedProject.sprites.find(({ bodyId }) => bodyId === copiedFloor.id)!;
  const [copiedControl] = copiedProject.exploreControls!;
  const newWorkId = copy.graph.simulation!.nodes.find(({ type }) => type === 'work')!.id;
  expect(copiedFloor.id).not.toBe(floor.id);
  expect(copiedSprite.id).not.toBe(floorSprite.id);
  expect(copiedControl.id).not.toBe(controlId);
  expect(newWorkId).not.toBe(workId);
  expect(copiedControl.target).toEqual({ kind: 'work-capacity', nodeId: newWorkId });
  const copiedSource = sourceFor(copiedFloor.id, copiedControl.id);
  expect(copy.graph.diagram.settings.behaviors?.definitions[0].source).toBe(copiedSource);

  const mode = page.getByRole('group', { name: 'Studio mode', exact: true });
  const explore = mode.getByRole('button', { name: 'Explore', exact: true });
  const controls = page.getByRole('region', { name: 'Explore controls', exact: true });
  const play = page.getByRole('button', { name: 'Play Explore', exact: true });
  await explore.click();
  await expect(controls.getByText('1 slots', { exact: true })).toBeVisible();
  await expect(stageSprite(copiedSprite.id)).toBeVisible();
  await play.click();
  await expect(controls.getByRole('alert')).toHaveText(
    'Review and allow the saved Behavior source before running this simulation.',
  );
  await expect(stageSprite(copiedSprite.id)).toBeVisible();
  await approveFrameSource(page, copiedSource);
  if ((await explore.getAttribute('aria-pressed')) !== 'true') await explore.click();

  await play.click();
  await expect(stageSprite(copiedSprite.id)).toHaveCount(0);
  await expect(controls.getByText('3 slots', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Charts Explore readout', exact: true })
      .getByText('Work capacity: 3 slots', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Behavior fault', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Stop Explore', exact: true }).click();
  await expect(stageSprite(copiedSprite.id)).toBeVisible();

  await page.getByRole('button', { name: originalName, exact: true }).click();
  await expect(stageSprite(floorSprite.id)).toBeVisible();
  const reopened = await exportStudio(page);
  expect(reopened.graph.diagram.id).toBe(original.graph.diagram.id);
  expect(reopened.graph.diagram.settings.behaviors).toEqual(
    original.graph.diagram.settings.behaviors,
  );
  expect(reopened.graph.simulation).toEqual(original.graph.simulation);
  expect(authored(reopened)).toEqual(authored(original));
});
