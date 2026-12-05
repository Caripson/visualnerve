import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const queue = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));

function expectDefinitionDeleted(before: StudioEnvelope, next: StudioEnvelope, name: string) {
  const library = before.graph.diagram.settings.behaviors!;
  const target = library.definitions.find((definition) => definition.name === name)!;
  expect(next.graph.diagram.settings.behaviors).toEqual({
    definitions: library.definitions.filter(({ id }) => id !== target.id),
    bindings: library.bindings.filter(({ definitionId }) => definitionId !== target.id),
  });
  const project = authored(before);
  const { behaviorInstances = [], frameBehaviors = [], ...remaining } = authored(next);
  expect({ ...remaining, behaviorInstances, frameBehaviors }).toEqual({
    ...project,
    behaviorInstances: (project.behaviorInstances ?? []).filter(
      ({ definitionId }) => definitionId !== target.id,
    ),
    frameBehaviors: (project.frameBehaviors ?? []).filter(
      ({ definitionId }) => definitionId !== target.id,
    ),
  });
  expect(next.graph.simulation).toEqual(before.graph.simulation);
}

for (const compact of [false, true]) {
  test(`opens a native Behavior from Cast in the ${compact ? 'compact' : 'regular'} toolbar`, async ({
    page,
  }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
    await expect(
      page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
    ).toBeVisible();
    const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
    if (compact) {
      await page.setViewportSize({ width: 650, height: 850 });
      await page.getByRole('button', { name: 'Window', exact: true }).click();
      await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
    }

    await expect(page.getByRole('button', { name: 'Behavior library', exact: true })).toBeHidden();
    await cast.getByText('Behaviors (1)', { exact: true }).click();
    const open = cast.getByRole('button', {
      name: 'Open in Behavior library · Label intake review',
      exact: true,
    });
    const dialog = page.getByRole('dialog', { name: 'Behavior library menu', exact: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      await open.click();
      await expect(dialog.getByLabel('Behavior name', { exact: true })).toHaveValue(
        'Label intake review',
      );
      await expect(dialog.getByLabel('Behavior source', { exact: true })).toHaveValue(
        /on connectionAdded/,
      );
      await expect(dialog.getByLabel('Behavior name', { exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}

test('Cast opens the exact saved Studio sprite, frame and model source', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (4)', { exact: true }).click();
  await cast.getByRole('button', { name: 'Open in Code · Present the rush', exact: true }).click();
  const frame = page.getByRole('region', { name: 'Frame Behaviors for Checkout · Frame 60' });
  await expect(
    frame.getByRole('combobox', { name: 'Saved Behavior' }).locator('option:checked'),
  ).toHaveText('Present the rush');
  await expect(
    frame.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toBeVisible();

  await cast
    .getByRole('button', { name: 'Open in Inspector · Checkout staff opacity', exact: true })
    .click();
  const sprite = page.getByRole('region', { name: /^Sprite Behaviors for Checkout staff/ });
  await expect(
    sprite.getByRole('combobox', { name: 'Saved Behavior' }).locator('option:checked'),
  ).toHaveText('Checkout staff opacity');

  await cast
    .getByRole('button', { name: 'Review in Score · Watch checkout queue', exact: true })
    .click();
  await expect(page.getByLabel('Saved source for Watch checkout queue')).toContainText(
    'queue.length',
  );
  await expect(
    page.getByRole('button', { name: 'Allow Watch checkout queue', exact: true }),
  ).toBeVisible();
});

test('deleting a Studio definition from the native Behavior library removes its frame attachment', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (4)', { exact: true }).click();
  const before = await exportStudio(page);

  await cast.getByRole('button', { name: 'Open Behavior library', exact: true }).click();
  const library = page.getByRole('dialog', { name: 'Behavior library menu', exact: true });
  const name = 'Present the rush';
  await library.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await library.getByRole('button', { name: 'Delete definition', exact: true }).click();
  await expect(library.getByRole('list', { name: 'Behavior attachments to remove' })).toHaveText(
    'Score frames (1)',
  );
  await library.getByRole('button', { name: 'Confirm deletion', exact: true }).click();
  await expect(library.getByRole('article', { name, exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(library).toBeHidden();

  expectDefinitionDeleted(before, await exportStudio(page), name);
});

test('Cast deletes a reusable source with sprite and span attachments in one undoable edit', async ({
  page,
}) => {
  const input = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const project = authored(input);
  const [spriteBinding] = project.behaviorInstances!;
  project.behaviorInstances!.push({
    ...spriteBinding,
    id: randomUUID(),
    spanId: project.spans.find(({ spriteId }) => spriteId === spriteBinding.spriteId)!.id,
    enabled: false,
    parameters: { opacity: 60 },
  });
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'studio-definition-deletion.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(input)),
  });
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (4)', { exact: true }).click();
  const before = await exportStudio(page);

  const name = 'Checkout staff opacity';
  const remove = cast.getByRole('button', {
    name: `Delete Behavior definition · ${name}`,
    exact: true,
  });
  const dialog = page.getByRole('dialog', { name: 'Delete Behavior definition', exact: true });
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  await remove.press('Enter');
  await expect(dialog.getByText(name, { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole('list', { name: 'Behavior attachments to remove' }).getByRole('listitem'),
  ).toHaveText(['Stage sprites (2)', 'Score spans (1)']);
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(remove).toBeFocused();

  const kept = await exportStudio(page);
  expect(kept.graph.diagram.settings.behaviors).toEqual(before.graph.diagram.settings.behaviors);
  expect(authored(kept)).toEqual(authored(before));

  await remove.press('Enter');
  await dialog.getByRole('button', { name: 'Delete definition', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(cast.getByText('Behaviors (3)', { exact: true })).toBeVisible();
  expectDefinitionDeleted(before, await exportStudio(page), name);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(remove).toBeVisible();
  const restored = await exportStudio(page);
  expect(restored.graph.diagram.settings.behaviors).toEqual(
    before.graph.diagram.settings.behaviors,
  );
  expect(authored(restored)).toEqual(authored(before));

  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(cast.getByText('Behaviors (3)', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cast.getByText('Behaviors (3)', { exact: true })).toBeVisible();
  expectDefinitionDeleted(before, await exportStudio(page), name);
});

test('Cast creates and edits reusable Studio source with no scene or sprite', async ({ page }) => {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Studio with scripts only');
  await page
    .getByRole('region', { name: 'General diagrams', exact: true })
    .getByRole('button', { name: /^Blank\b/ })
    .click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (0)', { exact: true }).click();
  await cast.getByRole('button', { name: 'New Cast script', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'New Cast script', exact: true });
  await expect(create.getByLabel('Name', { exact: true })).toBeFocused();
  await create.getByLabel('Script scope').selectOption({ label: 'Score frame' });
  await expect(create.getByLabel(/Visual Nerve Script/)).toHaveValue('on frameEntered\nend');
  await create.getByLabel('Name', { exact: true }).fill('Reusable frame source');
  await expect(create.getByRole('button', { name: 'Save and attach' })).toHaveCount(0);
  await create.getByRole('button', { name: 'Save source', exact: true }).click();
  await expect(create).toBeHidden();

  const reusable = cast.getByRole('button', { name: 'Edit source · Reusable frame source' });
  await expect(cast.getByText('Unused', { exact: true })).toBeVisible();
  await reusable.click();
  const edit = page.getByRole('dialog', { name: 'Edit Cast script', exact: true });
  await expect(edit.getByLabel('Script scope')).toHaveValue('frame');
  await expect(edit.getByLabel(/Visual Nerve Script/)).toHaveValue('on frameEntered\nend');
  await edit.getByLabel('Name', { exact: true }).fill('Renamed frame source');
  await edit.getByRole('button', { name: 'Save source', exact: true }).click();
  await expect(
    cast.getByRole('button', { name: 'Edit source · Renamed frame source' }),
  ).toBeVisible();
  await expect(reusable).toHaveCount(0);

  const result = await exportStudio(page);
  expect(authored(result).scenes).toEqual([]);
  expect(authored(result).sprites).toEqual([]);
  expect(authored(result).frameBehaviors ?? []).toEqual([]);
  expect(authored(result).behaviorInstances ?? []).toEqual([]);
  expect(result.graph.diagram.settings.behaviors).toMatchObject({
    definitions: [{ name: 'Renamed frame source', version: 4, source: 'on frameEntered\nend' }],
    bindings: [],
  });
});

test('Stage Script opens Inspector and creates a disabled binding only for that sprite', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const sprite = page.getByRole('button', { name: 'Select sprite Intake detail', exact: true });
  await sprite.click();
  await inspector.getByRole('checkbox', { name: 'Lock geometry', exact: true }).check();
  await inspector.getByRole('button', { name: 'Close Inspector panel', exact: true }).click();
  const stageSprite = page.locator('.studio-stage-sprite').filter({ has: sprite });
  await expect(stageSprite).toHaveAttribute('data-locked', 'true');
  const bounds = (await sprite.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2 + 10);
  await page.mouse.up();
  await expect.poll(() => sprite.boundingBox()).toEqual(bounds);
  const menu = page.getByRole('menu', { name: 'Sprite actions', exact: true });
  const script = menu.getByRole('menuitem', { name: 'Script', exact: true });
  await sprite.click({ button: 'right' });
  await expect(script).toBeFocused();
  await page
    .locator('.studio-stage-viewport .react-flow__pane')
    .click({ position: { x: 8, y: 8 } });
  await expect(menu).toBeHidden();
  await sprite.click({ button: 'right' });
  await expect(script).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(sprite).toBeFocused();
  await sprite.press('Shift+F10');
  await script.click();
  const behaviors = inspector.getByRole('region', { name: 'Sprite Behaviors for Intake detail' });
  await expect(behaviors.getByRole('combobox', { name: 'Saved Behavior' })).toBeFocused();
  await behaviors.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await behaviors.getByLabel('Name', { exact: true }).fill('Detail source');
  await behaviors.getByRole('button', { name: 'Save and attach', exact: true }).click();
  await expect(
    behaviors.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toBeVisible();
  await expect(behaviors.getByRole('checkbox', { name: 'Enabled', exact: true })).not.toBeChecked();

  const result = await exportStudio(page);
  const project = authored(result);
  const definition = result.graph.diagram.settings.behaviors?.definitions.find(
    ({ name }) => name === 'Detail source',
  );
  expect(definition).toBeDefined();
  expect(
    project.behaviorInstances?.filter(({ definitionId }) => definitionId === definition?.id),
  ).toMatchObject([
    { spriteId: project.sprites.find(({ name }) => name === 'Intake detail')?.id, enabled: false },
  ]);
  expect(project.frameBehaviors ?? []).toEqual([]);
});
