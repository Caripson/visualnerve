import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const queue = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));

async function studioOnlyQueue(name: string): Promise<StudioEnvelope> {
  const input = JSON.parse(await readFile(queue, 'utf8')) as StudioEnvelope;
  const graph = blankGraph(name);
  graph.diagram.settings.studio = authored(input);
  graph.diagram.settings.behaviors = {
    definitions: input.graph.diagram.settings.behaviors!.definitions.filter(
      ({ version }) => version === 4,
    ),
    bindings: [],
  };
  return { ...input, graph };
}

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
  const frameScript = cast.getByRole('listitem').filter({ hasText: 'Present the rush' });
  await frameScript.getByText('1 use', { exact: true }).click();
  const openFrame = frameScript
    .getByRole('list', { name: 'Uses of Present the rush', exact: true })
    .getByRole('button', { name: /^Open .+ · Present the rush$/ });
  await expect(openFrame).toHaveAttribute('title', /^Open .+/);
  await expect(openFrame).toHaveText('');
  await expect(openFrame.locator('svg[aria-hidden="true"]')).toBeVisible();
  await openFrame.press('Enter');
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

  // Model scripts live in one Score. A foreground timeline tab must not hide their source.
  const windowMenu = page.getByRole('button', { name: 'Window', exact: true });
  await windowMenu.press('Enter');
  await page.getByRole('button', { name: 'New Score Window', exact: true }).press('Enter');
  await windowMenu.press('Enter');
  await page.getByText('Arrange panels', { exact: true }).press('Enter');
  await page.getByRole('combobox', { name: 'Panel to arrange' }).selectOption({ label: 'Score 2' });
  await page.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Score' });
  await windowMenu.press('Escape');
  const second = page.getByRole('region', { name: 'Score 2 panel', exact: true });
  await second.getByRole('slider', { name: 'Score playhead', exact: true }).focus();
  await cast
    .getByRole('button', { name: 'Review in Score · Watch checkout queue', exact: true })
    .click();
  await expect(second).toBeHidden();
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
  await expect(remove).toHaveAttribute('title', 'Delete Behavior definition');
  await expect(remove).toHaveText('');
  await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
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

for (const surface of ['Cast', 'Behavior library'] as const) {
  test(`keeps ${surface} deletion open and saved Behavior attachments intact after a write failure`, async ({
    page,
    context,
  }) => {
    const fromCast = surface === 'Cast';
    const name = fromCast ? 'Checkout staff opacity' : 'Present the rush';
    const input = await studioOnlyQueue('Studio · Behavior deletion');
    const password = await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'studio-behavior-deletion.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(input)),
    });
    const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
    await cast.getByText('Behaviors (2)', { exact: true }).click();
    const openSprite = cast.getByRole('button', {
      name: 'Open in Inspector · Checkout staff opacity',
      exact: true,
    });
    const openFrame = cast.getByRole('button', {
      name: 'Open in Code · Present the rush',
      exact: true,
    });
    const sprite = page.getByRole('region', { name: /^Sprite Behaviors for Checkout staff/ });
    const frame = page.getByRole('region', { name: 'Frame Behaviors for Checkout · Frame 60' });
    if (fromCast) {
      await openFrame.click();
      await frame.getByRole('button', { name: 'Review saved source', exact: true }).click();
      await frame.getByRole('button', { name: 'Allow saved source', exact: true }).click();
      await openSprite.click();
      await sprite.getByRole('button', { name: 'Review saved source', exact: true }).click();
      await sprite.getByRole('button', { name: 'Allow saved source', exact: true }).click();
      await expect(
        sprite.getByRole('button', { name: 'Review saved source', exact: true }),
      ).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
    }
    const before = await exportStudio(page);
    const dialog = page.getByRole('dialog', {
      name: fromCast ? 'Delete Behavior definition' : 'Behavior library menu',
      exact: true,
    });
    if (fromCast)
      await cast
        .getByRole('button', { name: `Delete Behavior definition · ${name}`, exact: true })
        .click();
    else {
      await cast.getByRole('button', { name: 'Open Behavior library', exact: true }).click();
      await dialog.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
      await dialog.getByRole('button', { name: 'Delete definition', exact: true }).click();
    }
    const confirm = dialog.getByRole('button', {
      name: fromCast ? 'Delete definition' : 'Confirm deletion',
      exact: true,
    });
    const affected = dialog.getByRole('list', { name: 'Behavior attachments to remove' });
    const counts = fromCast ? 'Stage sprites (2)' : 'Score frames (1)';
    await expect(affected).toHaveText(counts);
    for (const [fault, diagnostic] of [
      ['abort', 'Encrypted workspace transaction aborted.'],
      ['quota', 'Injected Studio write quota failure.'],
    ] as const) {
      await injectStudioWriteFault(page, fault, 'diagrams');
      await confirm.press('Enter');
      await expect
        .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
        .toMatchObject({ aborted: true, committed: false, recordSucceeded: fault === 'abort' });
      await expect(affected).toHaveText(counts);
      await expect(dialog.getByRole('alert')).toHaveText(diagnostic);
      await expect(confirm).toBeEnabled();
      await expect(cast.getByText('Behaviors (2)', { exact: true })).toBeVisible();
    }

    const sibling = await context.newPage();
    try {
      await sibling.goto(page.url());
      await unlockStudioWorkspace(sibling, password);
      const saved = await exportStudio(sibling);
      expect(saved).toEqual(before);
    } finally {
      await sibling.close();
    }

    await confirm.press('Enter');
    await expect(confirm).toHaveCount(0);
    if (!fromCast) {
      await expect(dialog.getByRole('button', { name: 'New behavior', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
    }
    await expect(dialog).toBeHidden();
    await expect(cast.getByText('Behaviors (1)', { exact: true })).toBeVisible();
    const after = await exportStudio(page);
    expect(after.graph.diagram.version).toBe(before.graph.diagram.version + 1);
    expectDefinitionDeleted(before, after, name);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(cast.getByText('Behaviors (2)', { exact: true })).toBeVisible();
    const undone = await exportStudio(page);
    expect(undone.graph.diagram.settings.behaviors).toEqual(
      before.graph.diagram.settings.behaviors,
    );
    expect(authored(undone)).toEqual(authored(before));
    if (fromCast) {
      await openSprite.click();
      await expect(
        sprite.getByRole('button', { name: 'Review saved source', exact: true }),
      ).toBeVisible();
      await openFrame.click();
      await expect(
        frame.getByRole('button', { name: 'Revoke execution trust', exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(cast.getByText('Behaviors (1)', { exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await page.reload();
    await unlockStudioWorkspace(page, password);
    await expect(cast.getByText('Behaviors (1)', { exact: true })).toBeVisible();
    expectDefinitionDeleted(before, await exportStudio(page), name);
  });
}

test('Cast binds an unplaced member in Code and reuses the script on a placed member', async ({
  page,
}) => {
  const input = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  authored(input).cast.push({
    id: randomUUID(),
    name: 'Unplaced bell',
    content: { kind: 'text', text: 'Bell' },
  });
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'cast-member-scripts.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(input)),
  });
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByRole('button', { name: 'Unplaced bell', exact: true }).click();
  const open = cast.getByRole('button', { name: 'Open Cast scripts · Unplaced bell', exact: true });
  await expect(open.locator('svg')).toBeVisible();
  await open.press('Enter');
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await expect(code.getByRole('combobox', { name: 'Code scope' })).toHaveValue('cast');
  const member = code.getByRole('combobox', { name: 'Cast member for code' });
  await expect(member.locator('option:checked')).toHaveText('Unplaced bell');
  const editor = code.getByRole('region', {
    name: 'Cast Behaviors for Unplaced bell',
    exact: true,
  });
  await editor.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Bell handler');
  const source = editor.getByRole('textbox', { name: /Visual Nerve Script/ });
  await expect(source).toHaveValue('on castMessage\nend');
  await source.fill('on castMessage\n  signal score event.message\nend');
  await editor.getByRole('button', { name: 'Save and attach', exact: true }).click();
  const enabled = editor.getByRole('checkbox', { name: 'Enabled', exact: true });
  await expect(enabled).toBeDisabled();
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await editor.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await enabled.click();
  await expect(enabled).toBeChecked();
  await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();

  await cast.getByText('Behaviors (2)', { exact: true }).click();
  await cast.getByRole('button', { name: 'Attach Behavior · Bell handler', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Attach Behavior', exact: true });
  await expect(dialog.getByRole('combobox', { name: 'Attach target' })).toHaveValue('cast');
  await dialog
    .getByRole('combobox', { name: 'Cast member for attachment' })
    .selectOption({ label: 'Intake card' });
  await dialog.getByRole('button', { name: 'Attach Behavior', exact: true }).click();
  await expect(member.locator('option:checked')).toHaveText('Intake card');
  const placed = code.getByRole('region', { name: 'Cast Behaviors for Intake card', exact: true });
  await expect(placed.getByRole('checkbox', { name: 'Enabled' })).not.toBeChecked();
  const result = await exportStudio(page);
  const project = authored(result);
  const definitionId = result.graph.diagram.settings.behaviors!.definitions.find(
    ({ name }) => name === 'Bell handler',
  )!.id;
  const unplacedId = project.cast.find(({ name }) => name === 'Unplaced bell')!.id;
  const placedId = project.cast.find(({ name }) => name === 'Intake card')!.id;
  expect(project.sprites.some(({ castId }) => castId === unplacedId)).toBe(false);
  expect(project.behaviorInstances?.some((binding) => binding.definitionId === definitionId)).toBe(
    false,
  );
  expect(project.castBehaviors).toMatchObject([
    { castId: unplacedId, enabled: true, definitionId },
    { castId: placedId, enabled: false, definitionId },
  ]);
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
  const tools = cast.getByRole('group', { name: 'Cast script tools' });
  const newScript = tools.getByRole('button', { name: 'New Cast script', exact: true });
  await expect(newScript.locator('svg')).toBeVisible();
  await expect(newScript).toHaveAttribute('title', 'New Cast script');
  await expect(
    tools.getByRole('button', { name: 'Open Behavior library' }).locator('svg'),
  ).toBeVisible();
  await newScript.press('Enter');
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

test('keeps a Cast script draft and its saved attachments after a failed write', async ({
  page,
  context,
}) => {
  const projectName = 'Studio · Shared Cast scripts';
  const fixture = await studioOnlyQueue(projectName);
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'shared-cast-scripts.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const title = page.getByRole('heading', { name: projectName, exact: true });
  await expect(title).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (2)', { exact: true }).click();
  const originalName = 'Checkout staff opacity';
  const frameName = 'Present the rush';
  const openFrame = cast.getByRole('button', { name: `Open in Code · ${frameName}`, exact: true });
  const frame = page.getByRole('region', { name: 'Frame Behaviors for Checkout · Frame 60' });
  const sprite = page.getByRole('region', { name: /^Sprite Behaviors for Checkout staff/ });
  await openFrame.click();
  await frame.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await frame.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    frame.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
  await cast
    .getByRole('button', { name: `Open in Inspector · ${originalName}`, exact: true })
    .click();
  await sprite.getByRole('button', { name: 'Review saved source', exact: true }).click();
  await sprite.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    sprite.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  const before = await exportStudio(page);
  const library = before.graph.diagram.settings.behaviors!;
  const original = library.definitions.find(({ name }) => name === originalName)!;
  expect(
    authored(before).behaviorInstances?.filter(({ definitionId }) => definitionId === original.id),
  ).toHaveLength(2);
  const revised = {
    ...original,
    name: 'Revised staff opacity',
    source: original.source.replace('visits + 1', 'visits + 2'),
  };
  const editOriginal = cast.getByRole('button', {
    name: `Edit source · ${original.name}`,
    exact: true,
  });
  const editRevised = cast.getByRole('button', {
    name: `Edit source · ${revised.name}`,
    exact: true,
  });
  await editOriginal.click();
  const dialog = page.getByRole('dialog', { name: 'Edit Cast script', exact: true });
  const name = dialog.getByLabel('Name', { exact: true });
  const source = dialog.getByLabel(/Visual Nerve Script/);
  const save = dialog.getByRole('button', { name: 'Save source', exact: true });
  await name.fill(revised.name);
  await source.fill(revised.source);
  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await injectStudioWriteFault(page, fault, 'diagrams');
    await save.click();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false, recordSucceeded: fault === 'abort' });
    await expect(dialog.getByRole('alert')).toHaveText(diagnostic);
    await expect(name).toHaveValue(revised.name);
    await expect(source).toHaveValue(revised.source);
    await expect(save).toBeEnabled();
    await expect(editOriginal).toBeVisible();
    await expect(editRevised).toHaveCount(0);
  }

  const sibling = await context.newPage();
  let saved: StudioEnvelope;
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await expect(sibling.getByRole('heading', { name: projectName, exact: true })).toBeVisible();
    expect(await exportStudio(sibling)).toEqual(before);
    const siblingCast = sibling.getByRole('region', { name: 'Cast panel', exact: true });
    await siblingCast.getByText('Behaviors (2)', { exact: true }).click();
    await siblingCast
      .getByRole('button', { name: `Edit source · ${original.name}`, exact: true })
      .click();
    const stale = sibling.getByRole('dialog', { name: 'Edit Cast script', exact: true });
    await stale.getByLabel('Name', { exact: true }).fill('Older tab draft');

    await save.click();
    await expect(dialog).toBeHidden();
    await expect(editRevised).toBeVisible();
    saved = await exportStudio(page);
    await expect(
      siblingCast.getByRole('button', { name: `Edit source · ${revised.name}`, exact: true }),
    ).toBeVisible();
    await stale.getByRole('button', { name: 'Save source', exact: true }).click();
    await expect(stale.getByRole('alert')).toHaveText(
      'The definition changed. Open the saved source and edit it again.',
    );
    await expect(stale.getByLabel('Name', { exact: true })).toHaveValue('Older tab draft');
    await stale.getByRole('button', { name: 'Cancel editing', exact: true }).click();
    expect(await exportStudio(sibling)).toEqual(saved);
  } finally {
    await sibling.close();
  }

  const updatedLibrary = {
    ...library,
    definitions: library.definitions.map((definition) =>
      definition === original ? revised : definition,
    ),
  };
  expect(saved.graph.diagram.version).toBe(before.graph.diagram.version + 1);
  expect(saved.graph.diagram.settings.behaviors).toEqual(updatedLibrary);
  expect(authored(saved)).toEqual(authored(before));
  await cast
    .getByRole('button', { name: `Open in Inspector · ${revised.name}`, exact: true })
    .click();
  await expect(
    sprite.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toBeVisible();
  await openFrame.click();
  await expect(
    frame.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
  await expect(frame.getByRole('button', { name: 'Review saved source', exact: true })).toHaveCount(
    0,
  );

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await exportStudio(page)).graph.diagram.settings.behaviors).toEqual(library);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect((await exportStudio(page)).graph.diagram.settings.behaviors).toEqual(updatedLibrary);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  const reopened = await exportStudio(page);
  expect(reopened.graph.diagram.settings.behaviors).toEqual(updatedLibrary);
  expect(authored(reopened)).toEqual(authored(before));
});

test('Stage Script opens Inspector and creates a disabled binding only for that sprite', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const sprite = page.getByRole('button', { name: 'Select sprite Intake detail', exact: true });
  await sprite.click();
  await inspector.getByRole('checkbox', { name: 'Lock geometry', exact: true }).click();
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
  const origin = page.getByRole('button', { name: 'Stage ruler origin', exact: true });
  const corner = (await origin.boundingBox())!;
  await page
    .locator('.studio-stage-viewport .react-flow__pane')
    .click({ position: { x: corner.width + 8, y: corner.height + 8 } });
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
  const name = behaviors.getByLabel('Name', { exact: true });
  const save = behaviors.getByRole('button', { name: 'Save and attach', exact: true });
  await name.fill('Detail source');
  const before = await exportStudio(page);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.click();
  await expect(behaviors.getByRole('alert')).toHaveText('Encrypted workspace transaction aborted.');
  await expect(name).toHaveValue('Detail source');
  expect(await exportStudio(page)).toEqual(before);
  await save.click();
  await expect(
    behaviors.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toBeVisible();
  await expect(behaviors.getByRole('checkbox', { name: 'Enabled', exact: true })).not.toBeChecked();

  const result = await exportStudio(page);
  expect(result.graph.diagram.version).toBe(before.graph.diagram.version + 1);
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
