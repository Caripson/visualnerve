import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { getBehaviorLibrary, type BehaviorDefinition } from '../../src/behaviors/document';
import { blankGraph } from '../../src/model/types';
import { createSimulationGraph } from '../../src/simulation/document';
import { createBasicModel } from '../../src/simulation/examples';
import {
  emptyStudioProject,
  getStudioProject,
  type CastMember,
  type StudioEnvelope,
} from '../../src/studio/document';
import { enableStudioSpritePhysics } from '../../src/studio/physics-authoring';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import {
  authored,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
  whiteboard,
} from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const sourceTitle = 'Cast collection source';
const destinationTitle = 'Cast collection destination';
const collectionName = 'Workshop components';
const shapeName = 'Workshop card';
const imageName = 'Workshop sketch.png';
const textName = 'Source-only heading';
const buttonName = 'Continue workshop';
const unboundButtonName = 'Future workshop control';
const unboundButtonText = 'Open workshop map';
const sourceMarkerName = 'Source detail';
const destinationMarkerName = 'Destination detail';
const sourceActorName = 'Source card';
const destinationActorName = 'Destination card';

function projects() {
  const shapeId = randomUUID();
  const sourceMarkerId = randomUUID();
  const destinationMarkerId = randomUUID();
  const sourceActorId = randomUUID();
  const destinationActorId = randomUUID();
  const navigation: BehaviorDefinition = {
    id: randomUUID(),
    name: 'Source-only navigation',
    version: 4,
    source: 'parameter destination as text\non spriteActivated\n  go to marker destination\nend',
  };

  function makeProject(
    title: string,
    markerId: string,
    markerName: string,
    actorId: string,
    actorName: string,
    fill: string,
  ) {
    const graph = blankGraph(title);
    const project = emptyStudioProject();
    const sceneId = randomUUID();
    project.cast.push({
      id: shapeId,
      name: shapeName,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id: actorId,
      castId: shapeId,
      name: actorName,
      transform: { xPx: 32, yPx: 35, widthPx: 100, heightPx: 70, rotationRad: 0 },
      opacity: 1,
    });
    project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 48 });
    project.markers = [{ id: markerId, name: markerName, sceneId, frame: 16 }];
    graph.diagram.settings.studio = project;
    const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
    return { envelope, project };
  }

  const source = makeProject(
    sourceTitle,
    sourceMarkerId,
    sourceMarkerName,
    sourceActorId,
    sourceActorName,
    '#247078',
  );
  source.envelope.graph = enableStudioSpritePhysics(source.envelope.graph, sourceActorId);
  source.project = getStudioProject(source.envelope.graph)!;
  const sourceColliderId = source.project.bodies![0].collider.id;
  const behavior: BehaviorDefinition = {
    id: randomUUID(),
    name: 'Workshop emphasis',
    version: 4,
    source: `on spriteEntered
  set opacity of sprite to 63
end
on spriteContactBegin
  if event.colliderId == "${sourceColliderId}" then
    signal score "workshop contact"
  end if
end`,
    draftSource: 'on spriteEntered\n  set opacity of sprite to 87\nend',
  };
  source.project.cast.push(
    {
      id: randomUUID(),
      name: textName,
      content: { kind: 'text', text: 'Keep this source-only heading' },
    },
    {
      id: randomUUID(),
      name: buttonName,
      content: {
        kind: 'button',
        text: 'Continue',
        action: { kind: 'goto', markerId: sourceMarkerId },
      },
    },
    {
      id: randomUUID(),
      name: unboundButtonName,
      content: { kind: 'button', text: unboundButtonText },
    },
  );
  source.project.behaviorInstances = [
    {
      id: randomUUID(),
      definitionId: behavior.id,
      spriteId: sourceActorId,
      enabled: false,
      parameters: {},
    },
  ];
  source.envelope.graph.diagram.settings.behaviors = {
    definitions: [behavior, navigation],
    bindings: [],
  };
  const destination = makeProject(
    destinationTitle,
    destinationMarkerId,
    destinationMarkerName,
    destinationActorId,
    destinationActorName,
    '#90644f',
  );
  destination.envelope.graph.diagram.settings.behaviors = {
    definitions: [
      {
        id: behavior.id,
        name: behavior.name,
        version: 4,
        source: 'on spriteEntered\n  set opacity of sprite to 21\nend',
      },
    ],
    bindings: [],
  };

  return { source, destination, destinationMarkerId, sourceColliderId, behavior, navigation };
}

async function importProject(page: Page, envelope: StudioEnvelope) {
  const name = envelope.graph.diagram.name;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: `${name}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

function byName(members: CastMember[], name: string) {
  const member = members.find((candidate) => candidate.name === name);
  expect(member, `Cast member ${name}`).toBeDefined();
  return member!;
}

function castPanel(page: Page) {
  return page.getByRole('region', { name: 'Cast panel', exact: true });
}

async function openCollections(page: Page) {
  await castPanel(page).getByRole('button', { name: 'Cast collections', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cast collections', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('shows missing body and Explore command targets when reusing Cast scripts', async ({
  page,
}) => {
  const graph = createSimulationGraph('Cast reference source', createBasicModel({ capacity: 1 }));
  const project = getStudioProject(createStudioPhysicsExample('bounce'))!;
  const bodyId = project.bodies!.find(({ type }) => type === 'static')!.id;
  const controlId = randomUUID();
  project.behaviorInstances = [];
  project.exploreControls = [
    {
      id: controlId,
      label: 'Work capacity',
      help: 'Choose active slots on the work node.',
      unit: 'slots',
      target: {
        kind: 'work-capacity',
        nodeId: graph.simulation!.nodes.find(({ type }) => type === 'work')!.id,
      },
      input: { kind: 'number', initial: 1, min: 1, max: 3, step: 1 },
    },
  ];
  const definition: BehaviorDefinition = {
    id: randomUUID(),
    name: 'Change floor and capacity',
    version: 4,
    source: `parameter capacity as text = "${controlId}"
on spriteEntered
  remove body "${bodyId}"
  set control capacity to 3
end
on spriteContactBegin
  remove body event.otherBodyId
end`,
    draftSource: `on spriteEntered
  local floor as text = "${bodyId}"
  remove body floor
end`,
  };
  graph.diagram.settings.studio = project;
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  await openWorkspace(page);
  await importProject(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const save = await openCollections(page);
  await save.getByRole('button', { name: 'Save selection', exact: true }).click();
  await save
    .getByRole('textbox', { name: 'Collection name', exact: true })
    .fill('Reusable scripts');
  await save.getByRole('checkbox', { name: `Include ${definition.name}`, exact: true }).check();
  await save.getByRole('button', { name: 'Save collection', exact: true }).click();
  await expect(save.getByRole('status')).toHaveText('Saved Reusable scripts.');
  await save.getByRole('button', { name: 'Import from collection', exact: true }).click();
  const review = save.getByRole('region', { name: 'References to review', exact: true });
  await expect(review.getByText('Missing in destination', { exact: false })).toHaveCount(0);
  await expect(review.locator('code').filter({ hasText: bodyId })).toHaveCount(2);
  await expect(review.locator('code').filter({ hasText: controlId })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(save).toBeHidden();

  const destination = createStudioPhysicsExample('bounce');
  destination.diagram.name = 'Cast reference destination';
  await importProject(page, {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: destination,
  });
  const before = await exportStudio(page);
  expect(authored(before).bodies!.some(({ id }) => id === bodyId)).toBe(false);
  const picker = await openCollections(page);
  await picker.getByRole('button', { name: 'Import from collection', exact: true }).click();
  const rows = picker.getByRole('region', { name: 'References to review' }).getByRole('listitem');
  const missing = rows.filter({ hasText: 'Missing in destination' });
  await expect(missing.filter({ hasText: 'Physics body' }).filter({ hasText: bodyId })).toHaveCount(
    2,
  );
  await expect(missing.filter({ hasText: 'Explore control' })).toContainText(controlId);
  const dynamic = rows.filter({ hasText: 'event.otherBodyId' });
  await expect(dynamic).toBeVisible();
  await expect(dynamic).not.toContainText('Missing in destination');

  await picker.getByRole('button', { name: 'Import selected', exact: true }).click();
  await expect(picker).toBeHidden();
  const copy = await exportStudio(page);
  const imported = getBehaviorLibrary(copy.graph).definitions.find(
    ({ name }) => name === definition.name,
  );
  expect(imported?.id).not.toBe(definition.id);
  expect(imported).toMatchObject({
    source: definition.source,
    draftSource: definition.draftSource,
  });
  expect(authored(copy)).toEqual(authored(before));
});

test('rejects a stale Cast import after another tab replaces the same project from backup', async ({
  page,
  context,
}) => {
  const projectName = 'Restore the same Stage project';
  const memberName = 'Title artwork';
  const restoredText = 'Saved title in the backup';
  const staleText = 'An older catalog must not copy this title';
  const restoredCollection = 'Saved titles';
  const staleCollection = 'Titles added after the backup';
  const graph = blankGraph(projectName);
  const studio = emptyStudioProject();
  const castId = randomUUID();
  const spriteId = randomUUID();
  studio.cast.push({ id: castId, name: memberName, content: { kind: 'text', text: restoredText } });
  studio.sprites.push({
    id: spriteId,
    name: memberName,
    castId,
    opacity: 1,
    transform: { xPx: 20, yPx: 30, widthPx: 240, heightPx: 80, rotationRad: 0 },
  });
  graph.diagram.settings.studio = studio;
  const password = await openWorkspace(page);
  const workspaceUrl = page.url();
  await importProject(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const title = (tab: Page) =>
    tab.locator(`.studio-dock-stage [data-sprite-id="${spriteId}"] .studio-stage-shape`);
  await expect(title(page)).toHaveText(restoredText);

  const saveCollection = async (name: string) => {
    await castPanel(page).getByRole('button', { name: memberName, exact: true }).click();
    const dialog = await openCollections(page);
    await dialog.getByRole('button', { name: 'Save selection', exact: true }).click();
    await dialog.getByRole('textbox', { name: 'Collection name', exact: true }).fill(name);
    await dialog.getByRole('button', { name: 'Save collection', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText(`Saved ${name}.`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  };
  await saveCollection(restoredCollection);
  const settings = (tab: Page) =>
    tab.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await settings(page);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data', exact: true }).click();
  const backup = await readFile((await (await downloaded).path())!);
  await expect(page.getByText(/^Encrypted backup downloaded\./)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  await castPanel(page).getByRole('button', { name: 'Edit content', exact: true }).click();
  const content = page.getByRole('form', { name: 'Cast content', exact: true });
  await content.getByRole('textbox', { name: 'Text', exact: true }).fill(staleText);
  await content.getByRole('button', { name: 'Save content', exact: true }).click();
  await expect(title(page)).toHaveText(staleText);
  await saveCollection(staleCollection);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const stale = await openCollections(page);
  await stale
    .getByRole('combobox', { name: 'Collection', exact: true })
    .selectOption({ label: staleCollection });
  const stalePreview = stale.getByRole('region', { name: 'Collection preview', exact: true });
  await expect(stalePreview.getByText(staleText, { exact: true })).toBeVisible();

  const sibling = await context.newPage();
  try {
    const unlock = async () => {
      await sibling.getByLabel('Workspace password', { exact: true }).fill(password);
      await sibling.getByRole('button', { name: 'Unlock', exact: true }).click();
    };
    await sibling.goto(workspaceUrl);
    await unlock();
    await expect(title(sibling)).toHaveText(staleText);
    await settings(sibling);
    await sibling.getByLabel('Restore backup file').setInputFiles({
      name: 'cast-replacement.json',
      mimeType: 'application/json',
      buffer: backup,
    });
    const backupDialog = sibling.getByRole('dialog', {
      name: 'Unlock encrypted backup',
      exact: true,
    });
    await backupDialog.getByLabel('Backup password', { exact: true }).fill(password);
    await backupDialog.getByRole('button', { name: 'Read backup', exact: true }).click();
    const restore = sibling.getByRole('dialog', {
      name: 'Import Visual Nerve backup',
      exact: true,
    });
    await restore.getByLabel('Replace all local data', { exact: true }).check();
    await restore.getByLabel('Confirm replacement of all local data', { exact: true }).check();
    await restore.getByRole('button', { name: 'Restore backup', exact: true }).click();
    await expect(restore).toBeHidden();
    await expect(title(sibling)).toHaveText(restoredText);
    await expect(title(page)).toHaveText(restoredText);
    await expect(stalePreview.getByText(staleText, { exact: true })).toBeVisible();
    const restored = await exportStudio(sibling);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(authored(restored)).toEqual(studio);

    await stale.getByRole('button', { name: 'Import selected', exact: true }).click();
    const rejection = stale.getByRole('alert');
    await expect
      .poll(async () => (await rejection.isVisible()) || !(await stale.isVisible()))
      .toBe(true);
    if (!(await stale.isVisible()))
      await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    expect(authored(await exportStudio(sibling))).toEqual(studio);
    await expect(rejection).toHaveText(
      'The workspace changed. Reopen Cast collections before importing.',
    );
    await sibling.reload();
    await unlock();
    await expect(title(sibling)).toHaveText(restoredText);
    expect(authored(await exportStudio(sibling))).toEqual(studio);

    await page.keyboard.press('Escape');
    await expect(stale).toBeHidden();
    const fresh = await openCollections(page);
    await expect(
      fresh.getByRole('option', { name: restoredCollection, exact: true }),
    ).toHaveJSProperty('selected', true);
    await expect(fresh.getByRole('option', { name: staleCollection, exact: true })).toHaveCount(0);
    await fresh.getByRole('button', { name: 'Import selected', exact: true }).click();
    await expect(fresh).toBeHidden();
    const imported = authored(await exportStudio(page));
    expect(imported.cast).toHaveLength(2);
    expect(byName(imported.cast, `${memberName} (2)`).content).toEqual(studio.cast[0].content);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(studio);
  } finally {
    await sibling.close();
  }
});

test('requires a new Cast import review when destination names change during submission', async ({
  page,
  context,
}) => {
  const { source, destination } = projects();
  const password = await openWorkspace(page);
  await importProject(page, source.envelope);
  const save = await openCollections(page);
  await save.getByRole('button', { name: 'Save selection', exact: true }).click();
  await save.getByRole('textbox', { name: 'Collection name', exact: true }).fill(collectionName);
  await save.getByRole('checkbox', { name: `Include ${shapeName}`, exact: true }).check();
  await save.getByRole('button', { name: 'Save collection', exact: true }).click();
  await expect(save.getByRole('status')).toHaveText(`Saved ${collectionName}.`);
  await page.keyboard.press('Escape');
  await importProject(page, destination.envelope);
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const siblingCast = castPanel(sibling);
    await expect(sibling.getByRole('heading', { name: destinationTitle, level: 1 })).toBeVisible();
    await siblingCast.getByRole('button', { name: shapeName, exact: true }).click();
    await siblingCast.getByRole('button', { name: 'Rename', exact: true }).click();
    await siblingCast
      .getByRole('textbox', { name: 'Cast member name' })
      .fill('Local workshop card');

    const picker = await openCollections(page);
    const proposedName = picker.getByText(`Imports as ${shapeName} (2)`, { exact: true });
    await expect(proposedName).toBeVisible();
    const importSelected = picker.getByRole('button', { name: 'Import selected', exact: true });
    const commit = await page.evaluateHandle(() => {
      const prototype = IDBObjectStore.prototype;
      const get = prototype.get;
      let held: (() => void) | undefined;
      return {
        arm() {
          prototype.get = function (key) {
            const request = get.call(this, key);
            const transaction = this.transaction;
            if (this.name !== 'metadata' || key !== 'control' || transaction.mode !== 'readonly')
              return request;
            prototype.get = get;
            // Let the lease check finish in IndexedDB and hold its result before the import reads the graph.
            const complete = transaction.oncomplete;
            transaction.oncomplete = (event) => {
              held = () => complete?.call(transaction, event);
            };
            return request;
          };
        },
        held: () => !!held,
        release() {
          prototype.get = get;
          held?.();
          held = undefined;
        },
      };
    });
    try {
      await importSelected.evaluate((button, gate) => {
        gate.arm();
        (button as HTMLButtonElement).click();
      }, commit);
      await expect.poll(() => commit.evaluate((gate) => gate.held())).toBe(true);
      await expect(picker.getByRole('button', { name: 'Importing…', exact: true })).toBeVisible();
      await siblingCast.getByRole('button', { name: 'Save name', exact: true }).press('Enter');
      await expect(siblingCast.getByRole('button', { name: 'Local workshop card' })).toBeVisible();
      await expect(picker).toBeVisible();
      await expect(proposedName).toBeHidden();
    } finally {
      await commit.evaluate((gate) => gate.release());
      await commit.dispose();
    }

    const rejection = picker.getByRole('alert');
    await expect
      .poll(async () => (await rejection.isVisible()) || !(await picker.isVisible()))
      .toBe(true);
    const before = authored(await exportStudio(sibling));
    expect(before.cast.map(({ name }) => name)).toEqual(['Local workshop card']);
    await expect(rejection).toHaveText(
      'The Cast import preview changed. Review the current names and references before importing.',
    );
    await expect(importSelected).toBeEnabled();
    await importSelected.click();
    await expect(picker).toBeHidden();
    expect(authored(await exportStudio(page)).cast).toMatchObject([
      { name: 'Local workshop card' },
      { name: shapeName, content: source.project.cast[0].content },
    ]);
  } finally {
    await sibling.close();
  }
});

test('keeps Cast collection import open after a failed save and retries it once', async ({
  page,
}) => {
  const { source, destination, behavior } = projects();
  const password = await openWorkspace(page);
  const workspaceUrl = page.url();
  await importProject(page, source.envelope);
  const cast = castPanel(page);
  const image = await whiteboard(page, imageName, '#215d68');
  await cast.getByLabel('Import image to Cast', { exact: true }).setInputFiles(image);
  await expect(cast.getByRole('button', { name: imageName, exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  const save = await openCollections(page);
  await save.getByRole('button', { name: 'Save selection', exact: true }).click();
  await save.getByRole('textbox', { name: 'Collection name', exact: true }).fill(collectionName);
  await save.getByRole('checkbox', { name: `Include ${imageName}`, exact: true }).check();
  await save.getByRole('checkbox', { name: `Include ${behavior.name}`, exact: true }).check();
  await save.getByRole('button', { name: 'Save collection', exact: true }).click();
  await expect(save.getByRole('status')).toHaveText(`Saved ${collectionName}.`);
  await page.keyboard.press('Escape');
  await importProject(page, destination.envelope);
  const before = await exportStudio(page);
  const picker = await openCollections(page);
  const importSelected = picker.getByRole('button', { name: 'Import selected', exact: true });
  const importedImage = cast.getByRole('button', { name: imageName, exact: true });
  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await injectStudioWriteFault(page, fault);
    await importSelected.click();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({
        aborted: true,
        committed: false,
        recordSucceeded: fault === 'abort',
      });
    await expect(picker.getByRole('alert')).toHaveText(diagnostic);
    await expect(importSelected).toBeEnabled();
    await expect(importedImage).toHaveCount(0);
  }

  const sibling = await page.context().newPage();
  try {
    await sibling.goto(workspaceUrl);
    await sibling.getByLabel('Workspace password', { exact: true }).fill(password);
    await sibling.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(sibling.getByRole('heading', { name: destinationTitle, level: 1 })).toBeVisible();
    expect(await exportStudio(sibling)).toEqual(before);
  } finally {
    await sibling.close();
  }

  await importSelected.click();
  await expect(picker).toBeHidden();
  await expect(importedImage).toHaveCount(1);
  const after = await exportStudio(page);
  const saved = authored(after);
  expect(saved.cast).toHaveLength(authored(before).cast.length + 1);
  expect(saved.assets).toHaveLength(1);
  expect(saved.assets[0].data).toBe(image.buffer.toString('base64'));
  expect(getBehaviorLibrary(after.graph).definitions.map(({ name }) => name)).toEqual([
    behavior.name,
    `${behavior.name} (2)`,
  ]);
  const documentContent = (envelope: StudioEnvelope) => ({
    cast: authored(envelope),
    behaviors: getBehaviorLibrary(envelope.graph),
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(documentContent(await exportStudio(page))).toEqual(documentContent(before));
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(documentContent(await exportStudio(page))).toEqual(documentContent(after));

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(importedImage).toBeVisible();
  expect(documentContent(await exportStudio(page))).toEqual(documentContent(after));
});

async function approveSource(editor: Locator, definition: BehaviorDefinition) {
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const review = editor.getByRole('group', { name: `Review ${definition.name}`, exact: true });
  await expect(review.locator('code')).toHaveText(definition.source);
  expect(await review.locator('code').textContent()).toBe(definition.source);
  await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
}

test('reuses selected Cast members and exact Behaviors across encrypted projects', async ({
  page,
  context,
}) => {
  const { source, destination, destinationMarkerId, sourceColliderId, behavior, navigation } =
    projects();
  const password = await openWorkspace(page);
  await importProject(page, source.envelope);
  const cast = castPanel(page);
  const image = await whiteboard(page, imageName, '#215d68');
  await cast.getByLabel('Import image to Cast', { exact: true }).setInputFiles(image);
  await expect(cast.getByRole('button', { name: imageName, exact: true })).toBeVisible();

  await cast.getByText('Behaviors (2)', { exact: true }).click();
  await cast
    .getByRole('button', { name: `Open in Inspector · ${behavior.name}`, exact: true })
    .click();
  const sourceEditor = page.getByRole('region', {
    name: `Sprite Behaviors for ${sourceActorName}`,
  });
  await approveSource(sourceEditor, behavior);
  await expect(sourceEditor.getByRole('checkbox', { name: 'Enabled', exact: true })).toBeEnabled();
  const beforeSave = await exportStudio(page);
  const sourceProject = authored(beforeSave);
  const sourceAssets = sourceProject.assets;
  expect(sourceAssets).toHaveLength(1);
  expect(sourceAssets[0].data).toBe(image.buffer.toString('base64'));

  const save = await openCollections(page);
  await save.getByRole('button', { name: 'Save selection', exact: true }).click();
  await save.getByRole('textbox', { name: 'Collection name', exact: true }).fill(collectionName);
  for (const name of [
    shapeName,
    imageName,
    textName,
    buttonName,
    unboundButtonName,
    behavior.name,
    navigation.name,
  ])
    await save.getByRole('checkbox', { name: `Include ${name}`, exact: true }).check();
  const saveCollection = save.getByRole('button', { name: 'Save collection', exact: true });
  await saveCollection.click();
  await expect(save.getByRole('status')).toHaveText(`Saved ${collectionName}.`);
  await save
    .getByRole('textbox', { name: 'Collection name', exact: true })
    .fill(collectionName.toLowerCase());
  await saveCollection.click();
  await expect(save.getByRole('alert')).toHaveText(
    'A Cast collection with this name already exists.',
  );
  await page.keyboard.press('Escape');
  await expect(save).toBeHidden();
  expect(await exportStudio(page)).toEqual(beforeSave);

  await cast.getByRole('button', { name: imageName, exact: true }).click();
  await cast.getByRole('button', { name: 'Replace', exact: true }).click();
  const replacement = await whiteboard(page, 'Source revision.png', '#a04d67');
  await cast.getByLabel('Replacement Cast image', { exact: true }).setInputFiles(replacement);
  await expect(
    cast.getByRole('button', { name: imageName, exact: true }).locator('img'),
  ).toHaveAttribute('src', `data:image/png;base64,${replacement.buffer.toString('base64')}`);

  await importProject(page, destination.envelope);
  const beforeImport = await exportStudio(page);
  const previous = authored(beforeImport);
  const previousLibrary = getBehaviorLibrary(beforeImport.graph);
  expect(byName(previous.cast, shapeName).id).toBe(byName(sourceProject.cast, shapeName).id);
  expect(previousLibrary.definitions[0].id).toBe(behavior.id);

  const picker = await openCollections(page);
  await picker.getByRole('button', { name: 'Import from collection', exact: true }).click();
  await picker.getByRole('combobox', { name: 'Collection', exact: true }).selectOption({
    label: collectionName,
  });
  await expect(picker.getByRole('option', { name: collectionName, exact: true })).toHaveCount(1);
  await expect(picker.getByText(`Imports as ${shapeName} (2)`, { exact: true })).toBeVisible();
  await expect(picker.getByText(`Imports as ${behavior.name} (2)`, { exact: true })).toBeVisible();
  const preview = picker.getByRole('region', { name: 'Collection preview', exact: true });
  await picker.getByRole('button', { name: `Preview ${imageName}`, exact: true }).click();
  await expect(preview.getByRole('img', { name: imageName, exact: true })).toHaveAttribute(
    'src',
    `data:image/png;base64,${sourceAssets[0].data}`,
  );
  await picker.getByRole('button', { name: `Preview ${navigation.name}`, exact: true }).click();
  await expect(preview.getByText('Visual Nerve Script v4', { exact: true })).toBeVisible();
  await expect(preview.locator('pre')).toHaveText(navigation.source);
  const references = picker.getByRole('region', { name: 'References to review', exact: true });
  const missingMarker = references
    .getByRole('listitem')
    .filter({ hasText: 'Score marker · destination' });
  await expect(missingMarker).toBeVisible();
  const collider = references
    .getByRole('listitem')
    .filter({ hasText: 'Physics collider' })
    .filter({ hasText: sourceColliderId });
  await expect(collider).toContainText('Missing in destination');
  await picker.getByRole('button', { name: `Preview ${buttonName}`, exact: true }).click();
  await expect(preview).toContainText(`Source marker ${sourceMarkerName}`);
  await picker.getByRole('button', { name: `Preview ${unboundButtonName}`, exact: true }).click();
  await expect(preview.getByText(unboundButtonText, { exact: true })).toBeVisible();
  await expect(
    picker.getByRole('combobox', {
      name: `Destination marker for ${unboundButtonName}`,
      exact: true,
    }),
  ).toHaveCount(0);
  await picker.getByRole('checkbox', { name: `Include ${navigation.name}`, exact: true }).uncheck();
  await picker.getByRole('checkbox', { name: `Include ${textName}`, exact: true }).uncheck();
  const apply = picker.getByRole('button', { name: 'Import selected', exact: true });
  await expect(apply).toBeDisabled();
  const markerPicker = picker.getByRole('combobox', {
    name: `Destination marker for ${buttonName}`,
    exact: true,
  });
  await markerPicker.selectOption(destinationMarkerId);
  await expect(apply).toBeEnabled();

  const movedMarker = { ...previous.markers![0], frame: 22 };
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await sibling.getByLabel('Workspace password', { exact: true }).fill(password);
    await sibling.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(sibling.getByRole('heading', { name: destinationTitle, level: 1 })).toBeVisible();
    const controls = sibling.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByText('Markers and cues', { exact: true }).click();
    await controls.getByRole('button', { name: `Edit marker ${destinationMarkerName}` }).click();
    const edit = controls.getByRole('form', { name: 'Edit Score marker', exact: true });
    await edit.getByLabel('Marker frame', { exact: true }).fill(String(movedMarker.frame));
    await edit.getByRole('button', { name: 'Save marker', exact: true }).click();
    await expect(markerPicker.getByRole('option', { name: /Frame 22$/ })).toHaveCount(1);
    await expect(markerPicker).toHaveValue('');
    await expect(markerPicker).toHaveAttribute('aria-invalid', 'true');
    await expect(apply).toBeDisabled();
    await expect(
      picker.getByRole('status').filter({ hasText: 'The destination Score marker' }),
    ).toContainText('Choose it again.');
    expect(authored(await exportStudio(sibling)).cast).toEqual(previous.cast);
  } finally {
    await sibling.close();
  }

  await markerPicker.selectOption(destinationMarkerId);
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(picker).toBeHidden();

  const imported = await exportStudio(page);
  const target = authored(imported);
  const library = getBehaviorLibrary(imported.graph);
  const copiedShape = byName(target.cast, `${shapeName} (2)`);
  const copiedButton = byName(target.cast, buttonName);
  const copiedPicture = byName(target.cast, imageName);
  const copiedBehavior = library.definitions.find(({ name }) => name === `${behavior.name} (2)`)!;
  expect(target.cast).toHaveLength(previous.cast.length + 4);
  expect(byName(target.cast, shapeName)).toEqual(byName(previous.cast, shapeName));
  expect(copiedShape.content).toEqual(byName(sourceProject.cast, shapeName).content);
  expect(copiedButton.content).toEqual({
    kind: 'button',
    text: 'Continue',
    action: { kind: 'goto', markerId: destinationMarkerId },
  });
  expect(byName(target.cast, unboundButtonName).content).toEqual({
    kind: 'button',
    text: unboundButtonText,
  });
  for (const copy of [copiedShape, copiedButton, copiedPicture])
    expect(copy.id).not.toBe(byName(sourceProject.cast, copy.name.replace(/ \(2\)$/, '')).id);
  const [copiedAsset] = target.assets;
  expect(target.assets).toEqual([{ ...sourceAssets[0], id: copiedAsset.id }]);
  expect(copiedAsset.id).not.toBe(sourceAssets[0].id);
  expect(copiedPicture.content).toEqual({ kind: 'asset', assetId: copiedAsset.id });
  expect(target.sprites).toEqual(previous.sprites);
  expect(target.markers).toEqual([movedMarker]);
  expect(target.behaviorInstances ?? []).toEqual([]);
  expect(library.definitions).toEqual([
    previousLibrary.definitions[0],
    { ...behavior, name: `${behavior.name} (2)`, id: copiedBehavior.id },
  ]);
  expect(copiedBehavior.id).not.toBe(behavior.id);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await exportStudio(page);
  expect(authored(undone)).toEqual({ ...previous, markers: [movedMarker] });
  expect(getBehaviorLibrary(undone.graph)).toEqual(previousLibrary);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(target);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: destinationTitle, exact: true, level: 1 }),
  ).toBeVisible();
  const reopened = await openCollections(page);
  await reopened.getByRole('button', { name: 'Import from collection', exact: true }).click();
  await expect(reopened.getByRole('combobox', { name: 'Collection', exact: true })).toContainText(
    collectionName,
  );
  await page.keyboard.press('Escape');
  await expect(reopened).toBeHidden();

  const behaviors = cast.getByText('Behaviors (2)', { exact: true });
  if (
    !(await cast
      .getByRole('button', { name: `Attach Behavior · ${copiedBehavior.name}`, exact: true })
      .isVisible())
  )
    await behaviors.click();
  await cast
    .getByRole('button', { name: `Attach Behavior · ${copiedBehavior.name}`, exact: true })
    .click();
  const attach = page.getByRole('dialog', { name: 'Attach Behavior', exact: true });
  await attach.getByRole('combobox', { name: 'Stage sprite', exact: true }).selectOption({
    label: destinationActorName,
  });
  await attach.getByRole('button', { name: 'Attach Behavior', exact: true }).click();
  const editor = page.getByRole('region', { name: `Sprite Behaviors for ${destinationActorName}` });
  const enable = editor.getByRole('checkbox', { name: 'Enabled', exact: true });
  await expect(enable).toBeDisabled();
  await expect(enable).not.toBeChecked();
  await approveSource(editor, copiedBehavior);
  await expect(enable).toBeEnabled();

  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export diagram', exact: true });
  await exportDialog.getByRole('combobox', { name: 'Export format' }).selectOption('json');
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  const downloaded = page.waitForEvent('download');
  await exportDialog.getByRole('button', { name: 'Export', exact: true }).click();
  const offline = JSON.parse(
    await readFile((await (await downloaded).path())!, 'utf8'),
  ) as StudioEnvelope;
  await expect(exportDialog).toBeHidden();
  expect(requests).toEqual([]);
  expect(offline.format).toBe('visual-nerve-studio');
  expect(authored(offline).assets).toEqual(target.assets);
  expect(authored(offline).cast).toEqual(target.cast);
  expect(getBehaviorLibrary(offline.graph)).toEqual(library);
  expect(authored(offline).behaviorInstances).toMatchObject([
    { definitionId: copiedBehavior.id, spriteId: previous.sprites[0].id, enabled: false },
  ]);
});
