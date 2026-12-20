import { expect, test, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';
import { button } from './player-preview-fixtures';

const source = `on run
  create scene "Launch" frames 90
  create node "note" named "Lift off" at 40 60 as card
  place node card in scene "Launch" from 10 for 60 frames at 120 160 as "Fly in"
  keyframe "Fly in" at 0 position 120 160
  keyframe "Fly in" at 59 position 450 250
end`;

async function openLaunchReview(page: Page) {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /^New diagram\b/ })
    .first()
    .click();
  const create = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await create.getByLabel('Template collection').selectOption('studio');
  await create.getByRole('button', { name: /^Blank Studio\b/ }).click();
  await create.getByLabel('New diagram name').fill('Launch rehearsal');
  await button(create, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: 'Launch rehearsal', level: 1 })).toBeVisible();
  const original = authored(await exportStudio(page));

  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (0)', { exact: true }).click();
  const open = button(cast, 'Open Behavior library');
  await open.click();
  const library = page.getByRole('dialog', { name: 'Behavior library menu', exact: true });
  const name = 'Animate a Chart node';
  await library.getByText('Reusable templates', { exact: true }).click();
  await library
    .getByRole('combobox', { name: 'Behavior template', exact: true })
    .selectOption({ label: name });
  await button(library, 'Copy as editable draft').click();
  await expect(library.getByRole('textbox', { name: 'Behavior source', exact: true })).toHaveValue(
    source,
  );
  await button(library, 'Activate source').click();

  const workflow = library.getByRole('article', { name, exact: true });
  const result = workflow.getByRole('region', { name: 'Workflow result', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const scene = score.getByRole('combobox', { name: 'Scene to edit', exact: true });
  const apply = button(workflow, 'Apply changes');
  async function review() {
    await workflow.getByText('Manual workflow', { exact: true }).click();
    await button(workflow, 'Run workflow').click();
    await expect(result.getByRole('status')).toHaveText('Review changes · one Undo');
    await expect(apply).toBeEnabled();
    await expect(result).toContainText('Launch');
    await expect(result).toContainText('Fly in');
    await expect(result).toContainText('Add note “Lift off” at (40, 60)');
    await expect(scene.getByRole('option', { name: 'Launch', exact: true })).toHaveCount(0);
    await expect(button(cast, 'Lift off')).toHaveCount(0);
  }
  await review();
  return { password, scene, apply, result, workflow, original, review, library, open, cast, score };
}

test('discards a Studio workflow review when another tab edits the scene', async ({
  context,
  page,
}) => {
  const { password, scene, apply, result, library, original } = await openLaunchReview(page);
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const picker = sibling.locator('.studio-scene-picker');
    await picker.getByLabel('Scene settings', { exact: true }).click();
    await picker.getByLabel('Scene name', { exact: true }).fill('Newer edit');
    await button(picker, 'Save scene').click();
    await expect(picker.getByRole('option', { name: 'Newer edit', exact: true })).toHaveCount(1);
    await page.bringToFront();
    await expect(scene.getByRole('option', { name: 'Newer edit', exact: true })).toHaveCount(1);
    await apply.click();
    await expect(result.getByRole('alert')).toContainText('Run the workflow again');
    await page.keyboard.press('Escape');
    await expect(library).toBeHidden();
    const saved = await exportStudio(page);
    expect(saved.graph.nodes).toEqual([]);
    expect(authored(saved)).toEqual({
      ...original,
      scenes: [{ ...original.scenes[0], name: 'Newer edit' }],
    });
  } finally {
    await sibling.close();
  }
});

test('previews a Studio workflow, applies an editable Score animation and undoes it in one step', async ({
  page,
}) => {
  const { scene, apply, result, workflow, original, review, library, open, cast, score } =
    await openLaunchReview(page);
  await button(workflow, 'Cancel workflow').click();
  await expect(result.getByRole('status')).toHaveText('Workflow cancelled.');
  await expect(apply).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(library).toBeHidden();
  const cancelled = await exportStudio(page);
  expect(cancelled.graph.nodes).toEqual([]);
  expect(authored(cancelled)).toEqual(original);

  await open.click();
  await review();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await apply.click();
  await expect(result.getByRole('alert')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(scene.getByRole('option', { name: 'Launch', exact: true })).toHaveCount(0);
  await expect(button(cast, 'Lift off')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(library).toBeHidden();
  const afterFailure = await exportStudio(page);
  expect(afterFailure.graph.nodes).toEqual([]);
  expect(authored(afterFailure)).toEqual(original);

  await open.click();
  await review();
  await apply.click();
  await expect(result.getByRole('status')).toHaveText('Workflow complete');
  await page.keyboard.press('Escape');
  await expect(library).toBeHidden();
  const applied = await exportStudio(page);
  const project = authored(applied);
  expect(applied.graph.nodes).toMatchObject([{ title: 'Lift off', x: 40, y: 60 }]);
  expect(project.scenes).toEqual([
    ...original.scenes,
    expect.objectContaining({ name: 'Launch', frameCount: 90 }),
  ]);
  expect(project.sprites).toMatchObject([{ name: 'Fly in', nodeId: applied.graph.nodes[0].id }]);
  expect(project.spans).toMatchObject([
    { spriteId: project.sprites[0].id, firstFrame: 10, endFrame: 70 },
  ]);

  // The two offsets are relative to the placement's first frame.
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const sprite = page.locator(`.studio-stage [data-sprite-id="${project.sprites[0].id}"]`);
  await controls
    .getByRole('combobox', { name: 'Preview scene', exact: true })
    .selectOption({ label: 'Launch' });
  async function preview(frame: number) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText(`Previewing Launch, frame ${frame}`, { exact: true }),
    ).toBeVisible();
  }
  await preview(9);
  await expect(sprite).toBeHidden();
  await preview(10);
  await expect(sprite).toContainText('Lift off');
  await expect(sprite).toHaveCSS('left', '120px');
  await expect(sprite).toHaveCSS('top', '160px');
  await preview(40);
  await expect
    .poll(() => sprite.evaluate((element) => parseFloat(getComputedStyle(element).left)))
    .toBeCloseTo(120 + (330 * 30) / 59, 1);
  await preview(69);
  await expect(sprite).toHaveCSS('left', '450px');
  await expect(sprite).toHaveCSS('top', '250px');
  await preview(70);
  await expect(sprite).toBeHidden();
  await button(controls, 'Return to live Score').click();

  await scene.selectOption({ label: 'Launch' });
  await score.locator(`[data-span-id="${project.spans[0].id}"]`).getByRole('button').press('Enter');
  const lastKey = project.tracks![0].keyframes.find(({ frame }) => frame === 59)!;
  await score.locator(`[data-keyframe-id="${lastKey.id}"]`).press('Enter');
  const keyframe = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  await expect(keyframe.getByLabel('X position (px)')).toBeEditable();
  await expect(keyframe.getByLabel('X position (px)')).toHaveValue('450');
  await page.keyboard.press('Escape');
  await expect(keyframe).toBeHidden();

  await button(page, 'Undo').click();
  const undone = await exportStudio(page);
  expect(undone.graph.nodes).toEqual([]);
  expect(authored(undone)).toEqual(original);
  expect(undone.graph.diagram.settings.behaviors).toEqual(
    cancelled.graph.diagram.settings.behaviors,
  );
});
