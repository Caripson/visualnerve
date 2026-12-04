import { expect, test } from '@playwright/test';
import { setBehaviorLibrary } from '../../src/behaviors/document';
import { withStudioProject } from '../../src/studio/authoring';
import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { createStudioPhysicsExample } from '../../src/studio/physics-examples';
import { authored, exportStudio, openWorkspace } from './fixtures';

test('authors a physics scenario and keeps its starting bodies captured through reset and replay', async ({
  page,
}) => {
  const example = createStudioPhysicsExample('impulse');
  const { behaviorInstances: _behaviorInstances, ...project } = getStudioProject(example)!;
  const graph = withStudioProject(
    setBehaviorLibrary(example, { definitions: [], bindings: [] }),
    project,
  );
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'model-free-mass-and-impulse.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await inspector.getByRole('button', { name: 'Physics world', exact: true }).click();
  const author = inspector.getByRole('region', { name: 'Physics scenarios', exact: true });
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

  await author.getByRole('button', { name: 'Remove physics scenario', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Remove physics scenario', exact: true });
  await confirmation.getByRole('button', { name: 'Confirm physics scenario removal' }).click();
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
