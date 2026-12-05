import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { getBehaviorLibrary, type BehaviorDefinition } from '../../src/behaviors/document';
import { blankGraph } from '../../src/model/types';
import {
  emptyStudioProject,
  getStudioProject,
  type CastMember,
  type StudioEnvelope,
} from '../../src/studio/document';
import { enableStudioSpritePhysics } from '../../src/studio/physics-authoring';
import { authored, exportStudio, openWorkspace, whiteboard } from './fixtures';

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
  await picker
    .getByRole('combobox', { name: `Destination marker for ${buttonName}`, exact: true })
    .selectOption(destinationMarkerId);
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
  expect(target.markers).toEqual(previous.markers);
  expect(target.behaviorInstances ?? []).toEqual([]);
  expect(library.definitions).toEqual([
    previousLibrary.definitions[0],
    { ...behavior, name: `${behavior.name} (2)`, id: copiedBehavior.id },
  ]);
  expect(copiedBehavior.id).not.toBe(behavior.id);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await exportStudio(page);
  expect(authored(undone)).toEqual(previous);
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
