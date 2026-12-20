import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openWorkspace, unlockStudioWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

test('temporarily hides tool panels from Window and F4 without changing the workspace layout', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const title = page.getByRole('heading', {
    name: 'Studio · Shared Cast and two sprites',
    level: 1,
  });
  await expect(title).toBeVisible();
  const panel = (name: string) => page.getByRole('region', { name: `${name} panel`, exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const window = button('Window');
  const windowAction = async (label: string) => {
    if ((await window.getAttribute('aria-expanded')) !== 'true') await window.click();
    await button(label).click();
  };
  const inspector = panel('Inspector');
  const cast = panel('Cast');
  const diagnostics = panel('Behavior diagnostics');
  const tools = panel('Stage').getByRole('group', { name: 'Stage tools', exact: true });
  const playback = panel('Stage').getByRole('group', {
    name: 'Stage playback controls',
    exact: true,
  });
  const expectWorkVisible = async (...extra: string[]) => {
    for (const name of ['Cast', 'Charts', 'Stage', 'Score', ...extra])
      await expect(panel(name)).toBeVisible();
  };

  await expectWorkVisible();
  await expect(tools).toBeVisible();
  await expect(inspector).toHaveAttribute('data-dock', 'right');
  const bounds = await inspector.boundingBox();
  await windowAction('Hide Panels');
  await expect(inspector).toBeHidden();
  await expect(tools).toBeHidden();
  await expectWorkVisible();
  await windowAction('Show Panels');
  await expect(tools).toBeVisible();
  await expect(inspector).toHaveAttribute('data-dock', 'right');
  await expect.poll(() => inspector.boundingBox()).toEqual(bounds);
  await expect(diagnostics).toBeHidden();

  await windowAction('Open Code');
  const frame = panel('Code').getByLabel('Frame for code', { exact: true });
  await frame.fill('17');
  await frame.press('F4');
  await expect(frame).toBeFocused();
  await expect(inspector).toBeVisible();
  await expect(tools).toBeVisible();

  for (const name of ['Paint', 'Vector Shape', 'Control', 'Behavior diagnostics']) {
    await windowAction(`Open ${name}`);
    await expect(panel(name)).toBeVisible();
  }
  await windowAction('Stage playback controls');
  await expect(playback).toBeVisible();
  await window.press('Enter');
  await page.getByText('Arrange panels', { exact: true }).press('Enter');
  await page
    .getByRole('combobox', { name: 'Panel to arrange' })
    .selectOption({ label: 'Inspector' });
  await page.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Cast' });
  await window.press('Escape');
  const inspectorTab = page.getByRole('tab', { name: 'Inspector', exact: true });
  const expectInspectorActive = async () => {
    await expect(inspectorTab).toHaveAttribute('aria-selected', 'true');
    await expect(inspector).toHaveAttribute('data-dock', 'left');
    await expect(cast).toBeHidden();
    await expect(diagnostics).toBeVisible();
    await expect(panel('Control')).toBeVisible();
    await expect(playback).toBeVisible();
  };
  await expectInspectorActive();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  const closeInspector = button('Close Inspector panel');
  await closeInspector.press('F4');
  await expect(window).toBeFocused();
  await expectWorkVisible('Code', 'Paint', 'Vector Shape');
  await expect(inspector).toBeHidden();
  await expect(tools).toBeHidden();
  await expect(diagnostics).toBeHidden();
  await expect(panel('Control')).toBeHidden();
  await expect(playback).toBeHidden();
  await expect(frame).toHaveValue('17');
  await page.keyboard.press('F4');
  await expect(closeInspector).toBeFocused();
  await expectInspectorActive();
  await expect(tools).toBeVisible();

  await windowAction('Stage tools');
  await expect(tools).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  await windowAction('Hide Panels');
  await expect(cast).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await expectInspectorActive();
  await expect(tools).toBeHidden();
});
