import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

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

async function selectPanelToArrange(page: Page, name: string) {
  const menu = windowMenu(page);
  const button = menu.getByRole('button', { name: 'Window', exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  const panelPicker = menu.getByRole('combobox', { name: 'Panel to arrange' });
  if (!(await panelPicker.isVisible()))
    await menu.getByText('Arrange panels', { exact: true }).click();
  await panelPicker.selectOption({ label: name });
  return button;
}

async function arrange(page: Page, name: string, placement: string) {
  const button = await selectPanelToArrange(page, name);
  const menu = windowMenu(page);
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

async function expectFieldInView(field: Locator) {
  await expect(field).toBeFocused();
  await expect
    .poll(() =>
      field.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return element === document.elementFromPoint(x + width / 2, y + height / 2);
      }),
    )
    .toBe(true);
}

for (const area of ['Inspector', 'Cast'] as const) {
  test(`keeps a focused ${area} draft visible when the Studio workspace gets shorter`, async ({
    page,
  }) => {
    const desktop = { width: 1440, height: 1000 };
    await page.setViewportSize(desktop);
    await openStudio(page);
    const before = authored(await exportStudio(page));
    const sprite = before.sprites.find(({ name }) => name === 'Intake front')!;
    const member = before.cast[0];
    let field: Locator;
    const draft = area === 'Inspector' ? '0.62' : 'Renamed shared original';
    if (area === 'Inspector') {
      await dock(page)
        .locator('.studio-dock-stage')
        .getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true })
        .click();
      field = panel(page, area).getByRole('spinbutton', { name: 'Opacity', exact: true });
    } else {
      const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
      await cast.getByRole('button', { name: member.name, exact: true }).click();
      await cast.getByRole('button', { name: 'Rename', exact: true }).click();
      field = cast.getByRole('textbox', { name: 'Cast member name', exact: true });
    }

    await field.scrollIntoViewIfNeeded();
    await field.fill(draft);
    if (area === 'Cast')
      await field.evaluate((input) => (input as HTMLInputElement).setSelectionRange(8, 14));
    await expectFieldInView(field);
    const layout = page.locator('.studio-dock');
    if (area === 'Inspector') {
      await page.setViewportSize({ width: desktop.width, height: 660 });
      await expect(layout).toHaveAttribute('data-studio-compact', 'false');
      await expectFieldInView(field);
    }
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(layout).toHaveAttribute('data-studio-compact', 'true');
    await expectFieldInView(field);
    await expect(page.getByRole('button', { name: 'Window', exact: true })).toBeInViewport();
    await expect(field).toHaveValue(draft);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectFieldInView(field);
    await expect(field).toHaveValue(draft);

    const savedName = 'Renamed Cast original';
    if (area === 'Cast') {
      await page.keyboard.insertText('Cast');
      await expect(field).toHaveValue(savedName);
    }
    await page.keyboard.press('Enter');
    await page.setViewportSize(desktop);
    const after = authored(await exportStudio(page));
    expect(after).toEqual(
      area === 'Inspector'
        ? {
            ...before,
            sprites: before.sprites.map((item) =>
              item.id === sprite.id ? { ...item, opacity: Number(draft) } : item,
            ),
          }
        : {
            ...before,
            cast: before.cast.map((item) =>
              item.id === member.id ? { ...item, name: savedName } : item,
            ),
          },
    );
  });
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

test('reorders side dock panels and tab groups by their visible left-to-right order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1550, height: 940 });
  const password = await openStudio(page);
  const cast = panel(page, 'Cast');
  const score = panel(page, 'Score');
  const code = panel(page, 'Code');
  const inspector = panel(page, 'Inspector');
  const menu = windowMenu(page);
  const movePanelLeft = menu.getByRole('button', { name: 'Move panel left', exact: true });
  const movePanelRight = menu.getByRole('button', { name: 'Move panel right', exact: true });
  const moveGroupLeft = menu.getByRole('button', { name: 'Move group left', exact: true });
  const moveGroupRight = menu.getByRole('button', { name: 'Move group right', exact: true });
  const codeGrip = code.getByRole('button', { name: 'Move Code panel', exact: true });
  const expectLeftOf = async (left: Locator, right: Locator) => {
    await expect
      .poll(async () => {
        const [from, to] = await Promise.all([left.boundingBox(), right.boundingBox()]);
        return !!from && !!to && from.x + from.width <= to.x + 1;
      })
      .toBe(true);
  };

  await arrange(page, 'Score', 'Left');
  await expect(cast).toHaveAttribute('data-inline', 'true');
  const window = await selectPanelToArrange(page, 'Score');
  await expect(movePanelLeft).toHaveCount(0);
  await expect(movePanelRight).toHaveCount(0);
  await menu.getByRole('combobox', { name: 'Panel placement' }).selectOption({ label: 'Right' });
  await expectLeftOf(inspector, score);
  for (const [button, label] of [
    [movePanelLeft, 'Move panel left'],
    [movePanelRight, 'Move panel right'],
  ] as const) {
    await expect(button).toHaveAttribute('title', label);
    await expect(button).toHaveText('');
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
  }
  await expect(movePanelRight).toBeDisabled();
  await movePanelLeft.press('Enter');
  await expectLeftOf(score, inspector);
  await expect(movePanelLeft).toBeDisabled();
  await expect(movePanelLeft).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(window).toBeFocused();

  await selectPanelToArrange(page, 'Code');
  await menu.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Score' });
  await selectPanelToArrange(page, 'Score');
  await expect(score).toBeHidden();
  await expect(moveGroupLeft).toBeDisabled();
  await moveGroupRight.press('Enter');
  await expect(moveGroupRight).toBeDisabled();
  await expect(moveGroupRight).toBeFocused();
  await expectLeftOf(inspector, code);
  await page.keyboard.press('Escape');

  await codeGrip.press('ArrowLeft');
  await expectLeftOf(code, inspector);
  await expect(codeGrip).toBeFocused();
  await codeGrip.press('Alt+Shift+ArrowLeft');
  await expect(code).toHaveAttribute('data-dock', 'left');
  await inspector.getByRole('combobox', { name: 'Dock Inspector panel' }).selectOption('left');
  await expectLeftOf(code, inspector);
  await selectPanelToArrange(page, 'Code');
  await expect(moveGroupLeft).toBeDisabled();
  await moveGroupRight.press('Enter');
  await expectLeftOf(inspector, code);
  await expect(moveGroupRight).toBeDisabled();
  await page.keyboard.press('Escape');

  await windowAction(page, 'Close Code');
  await expectLeftOf(inspector, score);
  await expect(score).toHaveAttribute('data-dock', 'left');
  await windowAction(page, 'Open Code');
  await expectLeftOf(inspector, code);
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(code).toHaveAttribute('data-dock', 'left');
  await expectLeftOf(inspector, code);
  await page.getByRole('tab', { name: 'Score', exact: true }).press('Enter');
  await expectLeftOf(inspector, score);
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
  // macOS Option+F can report the resulting character while keeping the physical key code.
  await move.dispatchEvent('keydown', {
    key: 'ƒ',
    code: 'KeyF',
    altKey: true,
    bubbles: true,
    cancelable: true,
  });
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
