import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

test('renames and restores a closed tab group from Window after unlocking', async ({ page }) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const title = page.getByRole('heading', {
    name: 'Studio · Shared Cast and two sprites',
    level: 1,
  });
  await expect(title).toBeVisible();
  const original = await exportStudio(page);

  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const window = button('Window');
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const name = page.getByRole('textbox', { name: 'Tab group name', exact: true });
  const save = button('Save group name');
  const frame = code.getByLabel('Frame for code', { exact: true });
  const arrange = async (label: string) => {
    await window.press('Enter');
    const source = page.getByRole('combobox', { name: 'Panel to arrange' });
    if (!(await source.isVisible()))
      await page.getByText('Arrange panels', { exact: true }).press('Enter');
    await source.selectOption({ label });
  };
  const expectGroupClosed = async () => {
    await expect(window).toBeFocused();
    await expect(window).toHaveAttribute('aria-expanded', 'false');
    await expect(score).toBeHidden();
    await expect(code).toBeHidden();
  };

  await window.click();
  await button('Open Code').click();
  await arrange('Code');
  await page.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Score' });
  await name.fill('Editing');
  await save.click();
  await window.press('Escape');
  const editing = page.getByRole('tablist', { name: 'Grouped panels · Editing', exact: true });
  await expect(editing.getByRole('tab')).toHaveText(['Score', 'Code']);
  await expect(code).toHaveAttribute('data-dock', 'bottom');
  await frame.fill('17');
  await frame.evaluate((element) => {
    element.dataset.dockProbe = 'original';
  });
  await editing.getByRole('tab', { name: 'Code', exact: true }).press('Shift+ArrowLeft');
  await expect(editing.getByRole('tab')).toHaveText(['Code', 'Score']);
  await editing.getByRole('tab', { name: 'Score', exact: true }).click();
  await expect(code).toBeHidden();
  await expect(score).toHaveAttribute('data-dock', 'bottom');
  const docked = await score.boundingBox();
  await window.press('Enter');
  await button('Close group Editing').press('Enter');
  await expectGroupClosed();
  await window.press('Enter');
  await button('Open group Editing').press('Enter');
  await expect(editing.getByRole('tab', { name: 'Score', exact: true })).toBeFocused();
  await expect(score).toHaveAttribute('data-dock', 'bottom');
  await expect.poll(() => score.boundingBox()).toEqual(docked);

  await arrange('Score');
  await expect(name).toHaveValue('Editing');
  await page.getByRole('combobox', { name: 'Group placement' }).selectOption('floating');
  await name.fill('Animation');
  await save.press('Enter');
  await window.press('Escape');
  const animation = page.getByRole('tablist', { name: 'Grouped panels · Animation', exact: true });
  const scoreTab = animation.getByRole('tab', { name: 'Score', exact: true });
  await expect(score).toHaveAttribute('data-dock', 'floating');
  const initial = (await score.boundingBox())!;
  await button('Move floating Score panel').press('Shift+ArrowRight');
  await button('Move floating Score panel').press('ArrowDown');
  await button('Resize floating Score panel').press('Shift+ArrowRight');
  await button('Resize floating Score panel').press('ArrowDown');
  const moved = (await score.boundingBox())!;
  expect(moved.x).toBeGreaterThan(initial.x);
  expect(moved.y).toBeGreaterThan(initial.y);
  expect(moved.width).toBeGreaterThan(initial.width);
  expect(moved.height).toBeGreaterThan(initial.height);

  const expectFloatingGroupRestored = async () => {
    await expect(scoreTab).toBeFocused();
    await expect(scoreTab).toHaveAttribute('aria-selected', 'true');
    await expect(animation.getByRole('tab')).toHaveText(['Code', 'Score']);
    await expect(score).toHaveAttribute('data-dock', 'floating');
    await expect.poll(() => score.boundingBox()).toEqual(moved);
    await expect(code).toBeHidden();
  };

  await window.click();
  await expect(button('Close group Editing')).toHaveCount(0);
  await button('Close group Animation').click();
  await expectGroupClosed();
  await window.press('Enter');
  await button('Open group Animation').press('Enter');
  await expectFloatingGroupRestored();
  await scoreTab.press('Home');
  await expect(frame).toHaveValue('17');
  await expect(frame).toHaveAttribute('data-dock-probe', 'original');
  await animation.getByRole('tab', { name: 'Code', exact: true }).press('End');
  await expect(scoreTab).toBeFocused();

  await window.press('Enter');
  await button('Close group Animation').press('Enter');
  await expectGroupClosed();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await expect(score).toBeHidden();
  await expect(code).toBeHidden();
  await window.click();
  await button('Open group Animation').click();
  await expectFloatingGroupRestored();
  expect((await exportStudio(page)).graph).toEqual(original.graph);
});
