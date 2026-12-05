import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { createSimulationGraph } from '../../src/simulation/document';
import { createBasicModel } from '../../src/simulation/examples';
import type { StudioRunState, StudioWorkerUpdate } from '../../src/simulation/protocol';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioEnvelope,
} from '../../src/studio/document';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { approveScriptedStageSource } from './scripted-stage';

const originalName = 'Studio · Original literal targets';
const copiedName = 'Studio · Copied literal targets';
const sourceName = 'Remove the floor and open capacity';

async function uploadProject(page: Page, file: StudioEnvelope) {
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'studio-literal-references.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  });
}

async function importProject(page: Page, file: StudioEnvelope) {
  await uploadProject(page, file);
  await expect(
    page.getByRole('heading', { name: file.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
}

async function observeStudioWorker(page: Page) {
  await page.addInitScript(() => {
    const observed = window as Window & { latestStudioState?: StudioRunState };
    window.Worker = class extends window.Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', ({ data }: MessageEvent<StudioWorkerUpdate>) => {
          if (data.kind === 'studio-state') observed.latestStudioState = data.state;
        });
      }
    };
  });
  return () =>
    page.evaluate(
      () => (window as Window & { latestStudioState?: StudioRunState }).latestStudioState,
    );
}

async function approveFrameSource(page: Page, source: string, name = sourceName) {
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
    await cast.getByText('Behaviors (1)', { exact: true }).click();
  await cast.getByRole('button', { name: `Open in Code · ${name}`, exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await code.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const review = code.getByRole('group', { name: `Review ${name}`, exact: true });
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

test('rejects a mixed target on copy and preserves a separate Score signal in the copied Worker', async ({
  page,
}) => {
  const graph = createSimulationGraph('Studio · Shared signal parameter', createBasicModel());
  const sceneId = randomUUID();
  const controlId = randomUUID();
  const definitionId = randomUUID();
  const name = 'Open work and signal Score';
  const sharedSource = [
    'parameter target as text',
    'on frameEntered',
    '  set control target to 3',
    '  signal score target',
    'end',
  ].join('\n');
  graph.diagram.settings.studio = {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Wait for capacity', frameCount: 60 }],
    cues: [{ id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: controlId } }],
    exploreControls: [
      {
        id: controlId,
        label: 'Work capacity',
        help: '',
        unit: 'slots',
        target: {
          kind: 'work-capacity',
          nodeId: graph.simulation!.nodes.find(({ type }) => type === 'work')!.id,
        },
        input: { kind: 'number', initial: 1, min: 1, max: 3, step: 1 },
      },
    ],
    frameBehaviors: [
      {
        id: randomUUID(),
        sceneId,
        frame: 0,
        definitionId,
        enabled: true,
        parameters: { target: controlId },
      },
    ],
  };
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, name, version: 4, source: sharedSource }],
    bindings: [],
  };

  const workerState = await observeStudioWorker(page);
  await openWorkspace(page);
  await importProject(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const original = await exportStudio(page);
  const candidate = structuredClone(original);
  candidate.graph.diagram.name = 'Studio · Copied signal parameter';
  await uploadProject(page, candidate);
  await expect(page.getByText(/separate .*parameter/i)).toContainText(name);
  await expect(page.getByRole('heading', { name: graph.diagram.name, exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: candidate.graph.diagram.name, exact: true }),
  ).toHaveCount(0);

  const correctedSource = `parameter cue as text\n${sharedSource.replace('signal score target', 'signal score cue')}`;
  candidate.graph.diagram.settings.behaviors!.definitions[0].source = correctedSource;
  authored(candidate).frameBehaviors![0].parameters.cue = controlId;
  await importProject(page, candidate);
  const copy = await exportStudio(page);
  const saved = authored(copy);
  const copyControl = saved.exploreControls![0].id;
  expect(copyControl).not.toBe(controlId);
  expect(saved.frameBehaviors![0].parameters).toEqual({ target: copyControl, cue: controlId });
  expect(saved.cues![0].action).toEqual({ kind: 'wait', signal: controlId });
  expect(copy.graph.diagram.settings.behaviors!.definitions[0].source).toBe(correctedSource);

  await approveFrameSource(page, correctedSource, name);
  const mode = page.getByRole('group', { name: 'Studio mode', exact: true });
  await mode.getByRole('button', { name: 'Explore', exact: true }).click();
  await page.getByRole('button', { name: 'Play Explore', exact: true }).click();
  await expect.poll(workerState).toMatchObject({
    explore: { values: { [copyControl]: 3 } },
    trace: expect.arrayContaining([
      expect.objectContaining({ kind: 'signal', signal: controlId, outcome: 'matched' }),
    ]),
  });
  await page.getByRole('button', { name: 'Stop Explore', exact: true }).click();

  await page.getByRole('button', { name: original.graph.diagram.name, exact: true }).click();
  const reopened = await exportStudio(page);
  expect(reopened.graph.diagram.id).toBe(original.graph.diagram.id);
  expect(reopened.graph.diagram.settings.behaviors).toEqual(
    original.graph.diagram.settings.behaviors,
  );
  expect(authored(reopened)).toEqual(authored(original));
});

test('copies a mixed contact filter and preserves its Score signal on the actual copied floor contact', async ({
  page,
}) => {
  const graph = createStudioPhysicsExample('bounce');
  graph.diagram.name = 'Studio · Original branching contact';
  const project = getStudioProject(graph)!;
  const floor = project.bodies!.find(({ type }) => type === 'static')!;
  const colliderId = floor.collider.id;
  const definition = graph.diagram.settings.behaviors!.definitions[0];
  const cue = project.cues![0];
  if (cue.action.kind !== 'wait') throw new Error('Expected the floor contact to release a wait.');
  cue.action.signal = colliderId;
  const sourceFor = (target: string, lateText: string) => `on spriteContactBegin
  local contact as text = event.otherColliderId
  if event.tick > 3000 then
    set contact to ${JSON.stringify(lateText)}
    signal score contact
  end if
  if contact == "${target}" then
    set color of sprite to "#e05d32"
    signal score "${colliderId}"
  end if
end`;
  definition.source = sourceFor(colliderId, 'late contact');

  const workerState = await observeStudioWorker(page);
  await openWorkspace(page);
  await importProject(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const original = await exportStudio(page);
  const candidate = structuredClone(original);
  candidate.graph.diagram.name = 'Studio · Copied branching contact';
  await importProject(page, candidate);

  const copy = await exportStudio(page);
  const copyProject = authored(copy);
  const copiedFloor = copyProject.bodies!.find(({ type }) => type === 'static')!;
  const copiedBall = copyProject.sprites.find(({ name }) => name === 'Ball')!;
  const copiedDefinition = copy.graph.diagram.settings.behaviors!.definitions[0];
  const copiedSource = sourceFor(copiedFloor.collider.id, 'late contact');
  expect(copiedFloor.collider.id).not.toBe(colliderId);
  expect(copiedDefinition.source).toBe(copiedSource);
  expect(copyProject.cues![0].action).toMatchObject({ kind: 'wait', signal: colliderId });

  await approveScriptedStageSource(
    page,
    { spriteId: copiedBall.id, definition: copiedDefinition },
    'Ball',
  );
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(workerState).toMatchObject({
    trace: expect.arrayContaining([
      expect.objectContaining({ kind: 'signal', signal: colliderId, outcome: 'matched' }),
    ]),
    physics: {
      contacts: expect.arrayContaining([
        expect.objectContaining({ kind: 'begin', tick: expect.any(Number) }),
      ]),
    },
  });
  await expect(
    page.locator(`.studio-stage [data-sprite-id="${copiedBall.id}"] .studio-stage-shape`),
  ).toHaveCSS('background-color', 'rgb(224, 93, 50)');

  const ambiguous = structuredClone(original);
  ambiguous.graph.diagram.name = 'Studio · Ambiguous branching contact';
  ambiguous.graph.diagram.settings.behaviors!.definitions[0].draftSource = sourceFor(
    colliderId,
    colliderId,
  );
  await uploadProject(page, ambiguous);
  await expect(page.getByText(/comparison can also match ordinary text/i)).toContainText(
    `“${definition.name}” draft`,
  );
  await expect(
    page.getByRole('heading', { name: candidate.graph.diagram.name, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: ambiguous.graph.diagram.name, exact: true }),
  ).toHaveCount(0);

  await page.getByRole('button', { name: graph.diagram.name, exact: true }).click();
  const reopened = await exportStudio(page);
  expect(reopened.graph.diagram.id).toBe(original.graph.diagram.id);
  expect(reopened.graph.diagram.settings.behaviors).toEqual(
    original.graph.diagram.settings.behaviors,
  );
  expect(authored(reopened)).toEqual(authored(original));
});
