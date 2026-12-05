import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';

async function openStudio(page: Page) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  return password;
}

function dock(page: Page) {
  return page.getByRole('region', { name: 'Studio', exact: true }).locator('.studio-dock-body');
}

function panel(page: Page, name: string) {
  return page.getByRole('region', { name: `${name} panel`, exact: true });
}

function windowMenu(page: Page) {
  return page.locator('.site-shell .studio-top-menu');
}

async function windowAction(page: Page, action: string) {
  const menu = windowMenu(page);
  await menu.getByRole('button', { name: 'Window', exact: true }).click();
  await menu.getByRole('button', { name: action, exact: true }).click();
}

async function arrange(page: Page, name: string, placement: string) {
  const menu = windowMenu(page);
  const button = menu.getByRole('button', { name: 'Window', exact: true });
  await button.click();
  const panelPicker = menu.getByRole('combobox', { name: 'Panel to arrange' });
  if (!(await panelPicker.isVisible()))
    await menu.getByText('Arrange panels', { exact: true }).click();
  await panelPicker.selectOption({ label: name });
  await menu.getByRole('combobox', { name: 'Panel placement' }).selectOption({ label: placement });
  if ((await button.getAttribute('aria-expanded')) === 'true') await button.press('Escape');
}

async function expectVerticalPlacement(page: Page, name: string, placement: 'top' | 'bottom') {
  const target = panel(page, name);
  const charts = dock(page).locator('.studio-dock-charts');
  await expect(target).toHaveAttribute('data-dock', placement);
  await expect(target).toBeVisible();
  await expect(charts).toBeVisible();
  await expect
    .poll(async () => {
      const [window, area] = await Promise.all([target.boundingBox(), charts.boundingBox()]);
      if (!window || !area) return Infinity;
      const gap =
        placement === 'top'
          ? area.y - (window.y + window.height)
          : window.y - (area.y + area.height);
      return Math.max(
        Math.abs(gap),
        Math.abs(window.x - area.x),
        Math.abs(window.width - area.width),
      );
    })
    .toBeLessThan(1);
}

async function dragPanel(page: Page, grip: Locator, placement: 'top' | 'floating') {
  await expect(grip).toBeVisible();
  const [handle, body] = await Promise.all([grip.boundingBox(), dock(page).boundingBox()]);
  expect(handle).not.toBeNull();
  expect(body).not.toBeNull();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(
      body!.x + body!.width / 2,
      body!.y + (placement === 'top' ? 8 : body!.height / 2),
      { steps: 12 },
    );
    const zone = dock(page).locator(`.studio-dock-drop-zones [data-dock-zone="${placement}"]`);
    await expect(zone).toBeVisible();
    await expect(zone).toHaveAttribute('data-active', 'true');
  } finally {
    await page.mouse.up();
  }
  await expect(dock(page).locator('.studio-dock-drop-zones')).toBeHidden();
}

test('places Score above Charts from Window and reclaims the bottom area when Score closes', async ({
  page,
}) => {
  const password = await openStudio(page);
  const charts = dock(page).locator('.studio-dock-charts');
  const score = panel(page, 'Score');
  const siteNavigation = page.getByRole('navigation', { name: 'Site', exact: true });

  for (const width of [901, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const window = windowMenu(page).getByRole('button', { name: 'Window', exact: true });
    await window.click();
    for (const name of [
      'Workspace',
      'Guide',
      'API reference',
      'Privacy',
      'Johan Caripson · MPL-2.0',
      'Report an issue on GitHub',
    ]) {
      await siteNavigation
        .getByRole('link', { name, exact: true })
        .click({ trial: true, timeout: 2500 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await window.press('Escape');
  }

  await expectVerticalPlacement(page, 'Score', 'bottom');
  await arrange(page, 'Score', 'Top');
  await expectVerticalPlacement(page, 'Score', 'top');
  await arrange(page, 'Score', 'Bottom');
  await expectVerticalPlacement(page, 'Score', 'bottom');
  const withScore = (await charts.boundingBox())!;

  await windowAction(page, 'Close Score');
  await expect(score).toBeHidden();
  await expect
    .poll(async () => (await charts.boundingBox())?.height ?? 0)
    .toBeGreaterThan(withScore.height);
  const [expanded, body] = await Promise.all([charts.boundingBox(), dock(page).boundingBox()]);
  expect(expanded!.y + expanded!.height).toBeCloseTo(body!.y + body!.height, 0);

  await windowAction(page, 'Open Score');
  await arrange(page, 'Score', 'Top');
  await expectVerticalPlacement(page, 'Score', 'top');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await expectVerticalPlacement(page, 'Score', 'top');
});

test('drags Cast by its title from the sidebar and floats or docks it with the keyboard', async ({
  page,
}) => {
  await openStudio(page);
  const cast = panel(page, 'Cast');
  const castTitle = cast.getByRole('heading', { name: 'Cast', exact: true });
  const move = cast.getByRole('button', { name: 'Move Cast panel', exact: true });
  const moveFloating = cast.getByRole('button', { name: 'Move floating Cast panel', exact: true });

  await expect(cast).toHaveAttribute('data-dock', 'left');
  await dragPanel(page, castTitle, 'top');
  await expectVerticalPlacement(page, 'Cast', 'top');
  await dragPanel(page, move, 'floating');
  await expect(cast).toHaveAttribute('data-dock', 'floating');
  await moveFloating.press('Alt+ArrowUp');
  await expectVerticalPlacement(page, 'Cast', 'top');
  await expect(move).toBeFocused();
  await move.press('Alt+f');
  await expect(cast).toHaveAttribute('data-dock', 'floating');
  await expect(moveFloating).toBeFocused();

  // Leave one lower dock to verify that keyboard docking directly adjoins Charts.
  await windowAction(page, 'Close Score');
  await moveFloating.press('Alt+ArrowDown');
  await expectVerticalPlacement(page, 'Cast', 'bottom');
});

test('keeps arrangement available in the narrow Window menu', async ({ page }) => {
  await openStudio(page);
  await page.setViewportSize({ width: 650, height: 850 });
  const menu = page.locator('.studio-compact-menu-bar');
  const button = menu.getByRole('button', { name: 'Window', exact: true });
  const score = panel(page, 'Score');
  await expect(button).toBeVisible();
  await expect(score).toBeHidden();

  await button.press('Enter');
  await menu.getByText('Arrange panels', { exact: true }).press('Enter');
  await menu.getByRole('combobox', { name: 'Panel to arrange' }).selectOption({ label: 'Score' });
  await menu.getByRole('combobox', { name: 'Panel placement' }).selectOption({ label: 'Top' });
  await button.press('Escape');
  await expect(button).toBeFocused();

  await button.press('Enter');
  await menu.getByRole('button', { name: 'Open Score', exact: true }).press('Enter');
  await expect(score).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'top');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectVerticalPlacement(page, 'Score', 'top');
});
