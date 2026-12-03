import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';
const panel = (page: Page, name: string) =>
  page.getByRole('region', { name: `${name} panel`, exact: true });
const windowButton = (page: Page) => page.getByRole('button', { name: 'Window', exact: true });

async function openStudio(page: Page) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  return password;
}

async function arrange(page: Page, name: string) {
  await windowButton(page).press('Enter');
  const source = page.getByRole('combobox', { name: 'Panel to arrange' });
  if (!(await source.isVisible()))
    await page.getByText('Arrange panels', { exact: true }).press('Enter');
  await source.selectOption({ label: name });
}

test('groups by drag and keeps Code mounted through tab switching, folding and moves', async ({
  page,
}) => {
  const password = await openStudio(page);
  await windowButton(page).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  const code = panel(page, 'Code');
  const score = panel(page, 'Score');
  const input = code.getByLabel('Frame for code', { exact: true });
  await input.fill('17');
  await input.evaluate((element) => {
    element.dataset.dockProbe = 'original';
  });

  const grip = code.getByRole('button', { name: 'Move Code panel', exact: true });
  const header = score.locator('.studio-dock-panel-header').first();
  const [from, to] = await Promise.all([grip.boundingBox(), header.boundingBox()]);
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 12 });
    await expect(header).toHaveAttribute('data-tab-drop', 'true');
  } finally {
    await page.mouse.up();
  }
  await expect(score).toBeHidden();
  await expect(code).toHaveAttribute('data-dock', 'bottom');
  const codeTab = page.getByRole('tab', { name: 'Code', exact: true });
  const scoreTab = page.getByRole('tab', { name: 'Score', exact: true });
  await expect(codeTab).toHaveAttribute('aria-selected', 'true');
  await codeTab.press('ArrowLeft');
  await expect(scoreTab).toBeFocused();
  await expect(score).toBeVisible();
  await scoreTab.press('ArrowRight');
  await expect(codeTab).toBeFocused();
  await expect(input).toHaveValue('17');
  await expect(input).toHaveAttribute('data-dock-probe', 'original');

  await grip.press('Alt+Shift+ArrowUp');
  await expect(code).toHaveAttribute('data-dock', 'top');
  await code.getByRole('button', { name: 'Fold tab group', exact: true }).click();
  await expect(codeTab).toBeVisible();
  await expect(input).toBeHidden();
  await code.getByRole('button', { name: 'Unfold tab group', exact: true }).click();
  await expect(input).toHaveAttribute('data-dock-probe', 'original');

  const inspector = panel(page, 'Inspector');
  await inspector.getByRole('combobox', { name: 'Dock Inspector panel' }).selectOption('top');
  await arrange(page, 'Code');
  await page.getByRole('button', { name: 'Move panel up', exact: true }).press('Enter');
  await windowButton(page).press('Escape');
  expect((await code.boundingBox())!.y).toBeLessThan((await inspector.boundingBox())!.y);
  await codeTab.press('Home');
  await expect(scoreTab).toBeFocused();
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(scoreTab).toHaveAttribute('aria-selected', 'true');
  expect((await score.boundingBox())!.y).toBeLessThan((await inspector.boundingBox())!.y);
});

test('groups and separates panels from Window on a compact workspace', async ({ page }) => {
  await openStudio(page);
  await page.setViewportSize({ width: 650, height: 850 });
  await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
  await arrange(page, 'Cast');
  await page.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Inspector' });
  await windowButton(page).press('Escape');
  const cast = panel(page, 'Cast');
  const inspector = panel(page, 'Inspector');
  const castTab = page.getByRole('tab', { name: 'Cast', exact: true });
  const inspectorTab = page.getByRole('tab', { name: 'Inspector', exact: true });
  await expect(cast).toBeVisible();
  await expect(castTab).toHaveAttribute('aria-selected', 'true');
  await castTab.press('Home');
  await expect(inspectorTab).toBeFocused();
  await expect(inspector).toBeVisible();
  await inspectorTab.press('End');
  await expect(castTab).toBeFocused();
  await expect(cast).toBeVisible();

  await arrange(page, 'Cast');
  await page.getByRole('button', { name: 'Separate tab', exact: true }).press('Enter');
  await windowButton(page).press('Escape');
  await expect(cast).toBeVisible();
  await expect(castTab).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(inspector).toBeVisible();
  await expect(cast).toBeVisible();
});

test('opens the requested frame source through an inactive folded Code tab', async ({ page }) => {
  await openWorkspace(page);
  const queue = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  await expect(
    page.getByRole('heading', { name: 'Studio · Checkout Behaviors', level: 1 }),
  ).toBeVisible();
  await windowButton(page).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  await arrange(page, 'Code');
  await page.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Score' });
  await windowButton(page).press('Escape');
  await page.getByRole('tab', { name: 'Score', exact: true }).click();
  await panel(page, 'Score').getByRole('button', { name: 'Fold tab group', exact: true }).click();
  await expect(panel(page, 'Code')).toBeHidden();

  const cast = panel(page, 'Cast');
  await cast.getByText('Behaviors (4)', { exact: true }).click();
  await cast.getByRole('button', { name: 'Open in Code · Present the rush', exact: true }).click();
  const code = panel(page, 'Code');
  await expect(page.getByRole('tab', { name: 'Code', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue('60');
  await expect(
    code.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toBeVisible();
});
