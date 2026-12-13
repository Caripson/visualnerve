import { expect, test, type Page } from '@playwright/test';
import { setBehaviorLibrary } from '../../src/behaviors/document';
import { withStudioProject } from '../../src/studio/authoring';
import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

async function openPhysicsScenarioProject(page: Page) {
  const example = createStudioPhysicsExample('impulse');
  const { behaviorInstances: _behaviorInstances, ...project } = getStudioProject(example)!;
  const graph = withStudioProject(
    setBehaviorLibrary(example, { definitions: [], bindings: [] }),
    project,
  );
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'model-free-mass-and-impulse.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await inspector.getByRole('button', { name: 'Physics world', exact: true }).click();
  const author = inspector.getByRole('region', { name: 'Physics scenarios', exact: true });
  return { graph, password, author };
}

test('keeps a Physics scenario draft until the encrypted save commits', async ({ page }) => {
  const { author } = await openPhysicsScenarioProject(page);
  const initial = await exportStudio(page);
  const lightId = authored(initial).sprites.find(({ name }) => name === 'Light ball')!.bodyId!;
  const heavyId = authored(initial).sprites.find(({ name }) => name === 'Heavy ball')!.bodyId!;
  const name = author.getByRole('textbox', { name: 'Scenario name', exact: true });
  const save = author.getByRole('button', { name: 'Save physics scenario', exact: true });
  const savedChoice = author.getByRole('combobox', { name: 'Saved physics scenario' });
  const scoreChoice = page.getByRole('combobox', { name: 'Physics scenario', exact: true });
  const heavy = author.getByRole('checkbox', { name: /Heavy ball/ });
  const light = author.getByRole('checkbox', { name: /Light ball/ });
  const alert = author.getByRole('alert');

  const add = author.getByRole('button', { name: 'Add physics scenario', exact: true });
  await expect(add.locator('svg[aria-hidden="true"]')).toBeVisible();
  await add.press('Enter');
  await expect(name).toBeFocused();
  await name.fill('Light starts');
  await heavy.uncheck();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect(alert).toContainText('Encrypted workspace transaction aborted.');
  await expect(alert).toBeFocused();
  await expect(name).toHaveValue('Light starts');
  await expect(heavy).not.toBeChecked();
  await expect(savedChoice).toHaveCount(0);
  await expect(scoreChoice.getByRole('option', { name: 'Light starts', exact: true })).toHaveCount(
    0,
  );
  expect((await exportStudio(page)).graph).toEqual(initial.graph);

  await save.press('Enter');
  await expect(savedChoice).toBeFocused();
  const created = await exportStudio(page);
  const [scenario] = authored(created).physicsScenarios!;
  expect(scenario).toEqual({
    id: await savedChoice.inputValue(),
    name: 'Light starts',
    initialBodyIds: [lightId],
  });
  expect(created.graph.diagram.version).toBe(initial.graph.diagram.version + 1);
  await scoreChoice.selectOption(scenario.id);

  await author.getByRole('button', { name: 'Edit physics scenario', exact: true }).click();
  await name.fill('Heavy starts');
  await light.uncheck();
  await heavy.check();
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await save.click();
  await expect(alert).toContainText('Injected Studio write quota failure.');
  await expect(name).toHaveValue('Heavy starts');
  await expect(light).not.toBeChecked();
  await expect(heavy).toBeChecked();
  await expect(scoreChoice).toHaveValue(scenario.id);
  await expect(scoreChoice.getByRole('option', { name: 'Light starts', exact: true })).toHaveCount(
    1,
  );
  expect((await exportStudio(page)).graph).toEqual(created.graph);

  await save.click();
  await expect(savedChoice).toBeFocused();
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.version).toBe(created.graph.diagram.version + 1);
  expect(authored(saved).physicsScenarios).toEqual([
    { ...scenario, name: 'Heavy starts', initialBodyIds: [heavyId] },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page)).physicsScenarios).toEqual([scenario]);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(authored(await exportStudio(page)).physicsScenarios).toEqual(
    authored(saved).physicsScenarios,
  );
});

test('preserves a newer Physics scenario when another tab submits an old draft', async ({
  page,
  context,
}) => {
  const { password, author } = await openPhysicsScenarioProject(page);
  const name = author.getByRole('textbox', { name: 'Scenario name', exact: true });
  const save = author.getByRole('button', { name: 'Save physics scenario', exact: true });
  const edit = author.getByRole('button', { name: 'Edit physics scenario', exact: true });
  const heavy = author.getByRole('checkbox', { name: /Heavy ball/ });
  const light = author.getByRole('checkbox', { name: /Light ball/ });
  await author.getByRole('button', { name: 'Add physics scenario', exact: true }).click();
  await name.fill('Both start');
  await save.click();
  const [original] = authored(await exportStudio(page)).physicsScenarios!;
  await edit.click();
  await name.fill('Earlier draft');
  await heavy.uncheck();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.getByRole('button', { name: 'Physics world', exact: true }).click();
    const siblingAuthor = sibling.getByRole('region', { name: 'Physics scenarios', exact: true });
    await siblingAuthor.getByRole('button', { name: 'Edit physics scenario', exact: true }).click();
    await siblingAuthor
      .getByRole('textbox', { name: 'Scenario name', exact: true })
      .fill('Heavy from another tab');
    await siblingAuthor.getByRole('checkbox', { name: /Light ball/ }).uncheck();
    await siblingAuthor.getByRole('button', { name: 'Save physics scenario', exact: true }).click();
    const newer = await exportStudio(sibling);

    await expect(
      author.getByRole('option', { name: 'Heavy from another tab', exact: true }),
    ).toHaveCount(1);
    await save.click();
    await expect(author.getByRole('alert')).toContainText('The saved physics scenario changed.');
    await expect(name).toHaveValue('Earlier draft');
    await expect(heavy).not.toBeChecked();
    expect((await exportStudio(page)).graph).toEqual(newer.graph);

    await name.press('Escape');
    await expect(edit).toBeFocused();
    await edit.press('Enter');
    await expect(name).toHaveValue('Heavy from another tab');
    await expect(light).not.toBeChecked();
    await expect(heavy).toBeChecked();
    await name.fill('Reviewed heavy start');
    await save.press('Enter');
    const reviewed = await exportStudio(page);
    expect(authored(reviewed).physicsScenarios).toEqual([
      { ...authored(newer).physicsScenarios![0], id: original.id, name: 'Reviewed heavy start' },
    ]);
  } finally {
    await sibling.close();
  }
});

test('requires a choice when a starting body disappears from a new Physics scenario draft', async ({
  page,
  context,
}) => {
  const { graph, password, author } = await openPhysicsScenarioProject(page);
  const project = getStudioProject(graph)!;
  const heavyId = project.sprites.find(({ name }) => name === 'Heavy ball')!.bodyId!;
  const lightId = project.sprites.find(({ name }) => name === 'Light ball')!.bodyId!;
  const name = author.getByRole('textbox', { name: 'Scenario name', exact: true });
  const save = author.getByRole('button', { name: 'Save physics scenario', exact: true });
  await author.getByRole('button', { name: 'Add physics scenario', exact: true }).click();
  await name.fill('Reviewed lineup');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.getByRole('button', { name: 'Physics world', exact: true }).click();
    await sibling
      .getByRole('combobox', { name: 'Physics body', exact: true })
      .selectOption(heavyId);
    await sibling.getByRole('button', { name: 'Remove saved body', exact: true }).click();
    await sibling.getByRole('button', { name: 'Confirm saved body removal', exact: true }).click();
    const removed = await exportStudio(sibling);

    await expect(author.getByRole('checkbox', { name: /Heavy ball/ })).toHaveCount(0);
    await save.click();
    await expect(author.getByRole('alert')).toContainText('A selected starting body was removed.');
    await expect(name).toHaveValue('Reviewed lineup');
    const missing = author.getByRole('checkbox', {
      name: `Removed body · ${heavyId.slice(-8)}`,
      exact: true,
    });
    await expect(missing).toBeChecked();
    expect((await exportStudio(page)).graph).toEqual(removed.graph);
    await missing.click();
    await expect(missing).toHaveCount(0);
    await expect(save).toBeFocused();
    await expect(author.getByRole('alert')).toHaveCount(0);
    await save.press('Enter');
    const reviewed = await exportStudio(page);
    expect(authored(reviewed).physicsScenarios).toMatchObject([
      { name: 'Reviewed lineup', initialBodyIds: [lightId] },
    ]);
  } finally {
    await sibling.close();
  }
});

test('requires reopening a Physics scenario after restoring the same project', async ({
  page,
  context,
}) => {
  const { graph, password, author } = await openPhysicsScenarioProject(page);
  const scenarioName = author.getByRole('textbox', { name: 'Scenario name', exact: true });
  const save = author.getByRole('button', { name: 'Save physics scenario', exact: true });
  const edit = author.getByRole('button', { name: 'Edit physics scenario', exact: true });
  await author.getByRole('button', { name: 'Add physics scenario', exact: true }).click();
  await scenarioName.fill('Both balls present');
  await save.click();
  await expect(author.getByText('2 starting bodies', { exact: true })).toBeVisible();
  const original = authored(await exportStudio(page));
  const backup = await downloadEncryptedWorkspaceBackup(page);

  await edit.click();
  await scenarioName.fill('Unsubmitted scenario');
  const heavyBall = author.getByRole('checkbox', { name: /Heavy ball/ });
  await heavyBall.uncheck();
  const title = page.locator('.document-title h1');
  await title.getByRole('button').click();
  const rename = page.getByRole('textbox', { name: 'Project name', exact: true });
  await rename.fill('Physics before restore');
  await rename.press('Enter');
  await expect(title).toHaveText('Physics before restore');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await expect(scenarioName).toHaveValue('Unsubmitted scenario');
  await expect(heavyBall).not.toBeChecked();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(title).toHaveText(graph.diagram.name);
    if (await save.isVisible()) await save.click();
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(graph.diagram.id);
    expect(authored(restored)).toEqual(original);
    await expect(save).toBeHidden();
    await expect(author.getByText('2 starting bodies', { exact: true })).toBeVisible();

    await edit.click();
    await expect(scenarioName).toBeFocused();
    await expect(scenarioName).toHaveValue('Both balls present');
    await expect(heavyBall).toBeChecked();
    await scenarioName.fill('Only the light ball');
    await heavyBall.uncheck();
    await save.click();
    const lightId = original.sprites.find(({ name }) => name === 'Light ball')!.bodyId;
    expect(authored(await exportStudio(page)).physicsScenarios).toEqual([
      {
        id: original.physicsScenarios![0].id,
        name: 'Only the light ball',
        initialBodyIds: [lightId],
      },
    ]);
  } finally {
    await sibling.close();
  }
});

test('authors a physics scenario and keeps its starting bodies captured through reset and replay', async ({
  page,
}) => {
  const { author } = await openPhysicsScenarioProject(page);
  await author.getByRole('button', { name: 'Add physics scenario', exact: true }).click();
  const name = author.getByRole('textbox', { name: 'Scenario name', exact: true });
  await expect(name).toBeFocused();
  await name.fill('Starting lineup');
  await author.getByRole('button', { name: 'Save physics scenario', exact: true }).click();
  const savedChoice = author.getByRole('combobox', { name: 'Saved physics scenario' });
  await expect(savedChoice).toBeFocused();
  const scenarioId = await savedChoice.inputValue();
  await expect(author.getByText('2 starting bodies', { exact: true })).toBeVisible();

  await author.getByRole('button', { name: 'Edit physics scenario', exact: true }).click();
  await expect(name).toHaveValue('Starting lineup');
  await name.fill('Light ball only');
  await author.getByRole('checkbox', { name: /Heavy ball/ }).uncheck();
  await author.getByRole('button', { name: 'Save physics scenario', exact: true }).click();
  await expect(savedChoice).toBeFocused();
  await expect(author.getByText('1 starting body', { exact: true })).toBeVisible();
  const saved = await exportStudio(page);
  expect(saved.graph.simulation).toBeUndefined();
  expect(authored(saved).physicsScenarios).toHaveLength(1);
  const stored = authored(saved);
  const lightId = stored.sprites.find(({ name }) => name === 'Light ball')!.bodyId!;
  const heavyId = stored.sprites.find(({ name }) => name === 'Heavy ball')!.bodyId!;
  const [scenario] = stored.physicsScenarios!;
  expect(scenario).toEqual({ id: scenarioId, name: 'Light ball only', initialBodyIds: [lightId] });

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const picker = controls.getByRole('combobox', { name: 'Physics scenario', exact: true });
  const stage = page.locator('.studio-stage');
  const light = stage.locator(`[data-body-id="${lightId}"]`);
  const heavy = stage.locator(`[data-body-id="${heavyId}"]`);
  const action = (name: string) => controls.getByRole('button', { name, exact: true });
  await expect(picker).toHaveValue('');
  await expect(picker.getByRole('option', { name: 'All bodies', exact: true })).toBeAttached();
  await expect(controls.getByRole('combobox', { name: 'Score scenario' })).toHaveCount(0);
  await picker.selectOption(scenario.id);
  await action('Play').click();
  await expect(action('Pause')).toBeEnabled();
  await action('Pause').click();
  await expect(picker).toBeDisabled();
  await expect(picker).toHaveValue(scenario.id);
  await expect(light).toBeVisible();
  await expect(heavy).toHaveCount(0);

  expect(authored(await exportStudio(page))).toEqual(stored);
  await author.getByRole('button', { name: 'Remove physics scenario', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Remove physics scenario', exact: true });
  const confirm = confirmation.getByRole('button', {
    name: 'Confirm physics scenario removal',
    exact: true,
  });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await confirm.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(confirmation.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(picker).toHaveValue(scenario.id);
  await expect(savedChoice.getByRole('option', { name: scenario.name, exact: true })).toHaveCount(
    1,
  );
  await confirm.press('Enter');
  await expect(confirmation).toBeHidden();
  const afterRemoval = authored(await exportStudio(page));
  expect(afterRemoval.physicsScenarios).toBeUndefined();
  expect(afterRemoval.bodies).toEqual(authored(saved).bodies);
  await expect(picker).toHaveValue(scenario.id);
  await action('Verify replay').click();
  await expect(
    controls.getByRole('status').filter({ hasText: /^Replay verified at/ }),
  ).toBeVisible();
  await action('Reset').click();
  await expect(controls.getByText('Simulation 0.000 s', { exact: true })).toBeVisible();
  await expect(light).toBeVisible();
  await expect(heavy).toHaveCount(0);

  await action('Stop run').click();
  await expect(picker).toHaveCount(0);
  await action('Play').click();
  await expect(action('Pause')).toBeEnabled();
  await expect(light).toBeVisible();
  await expect(heavy).toBeVisible();
});
