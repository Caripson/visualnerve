import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const queueFixture = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));

async function openStudio(page: Page) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  return password;
}

function studio(page: Page) {
  return page.getByRole('region', { name: 'Studio', exact: true });
}

function panel(page: Page, name: string) {
  return page.getByRole('region', { name: `${name} panel`, exact: true });
}

function windowButton(page: Page) {
  return page.getByRole('button', { name: 'Window', exact: true });
}

async function windowAction(page: Page, action: string) {
  await windowButton(page).click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

async function expectDefaultDocks(page: Page) {
  const charts = studio(page).locator('.studio-dock-charts');
  const stage = studio(page).locator('.studio-dock-stage');
  const cast = panel(page, 'Cast');
  const inspector = panel(page, 'Inspector');
  const score = panel(page, 'Score');
  await expect(cast).toHaveAttribute('data-dock', 'left');
  await expect(inspector).toHaveAttribute('data-dock', 'right');
  await expect(score).toHaveAttribute('data-dock', 'bottom');

  const [canvas, preview, left, right, bottom] = await Promise.all(
    [charts, stage, cast, inspector, score].map(async (element) => (await element.boundingBox())!),
  );
  expect(left.x + left.width).toBeLessThanOrEqual(canvas.x + 1);
  expect(canvas.x + canvas.width).toBeCloseTo(preview.x, 0);
  expect(canvas.y + canvas.height).toBeCloseTo(bottom.y, 0);
  expect(canvas.x).toBeCloseTo(bottom.x, 0);
  expect(canvas.width).toBeCloseTo(bottom.width, 0);
  expect(preview.x).toBeCloseTo(right.x, 0);
  expect(preview.width).toBeCloseTo(right.width, 0);
  expect(preview.y + preview.height).toBeCloseTo(right.y, 0);
  expect(canvas.width).toBeGreaterThan(preview.width);
  expect(canvas.height).toBeGreaterThan(148);
}

async function drag(page: Page, handle: Locator, deltaX: number, deltaY: number) {
  await expect(handle).toBeVisible();
  const { x, y, width, height } = (await handle.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + deltaX, y + height / 2 + deltaY, { steps: 6 });
  await page.mouse.up();
}

test('opens Studio with a temporary fit and saves an explicit chart camera', async ({ page }) => {
  const password = await openStudio(page);
  const charts = panel(page, 'Charts');
  const viewport = charts.locator('.react-flow__viewport');
  await expect(viewport).not.toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  const opened = await exportStudio(page);
  expect(opened.graph.diagram.settings.viewport).toBeUndefined();

  const initialTransform = await viewport.evaluate((view) => getComputedStyle(view).transform);
  await charts.getByRole('button', { name: 'Fit view', exact: true }).press('Enter');
  await expect(viewport).not.toHaveCSS('transform', initialTransform);
  const fitted = await exportStudio(page);
  expect(fitted.graph.diagram.version).toBe(opened.graph.diagram.version + 1);
  expect(fitted.graph.diagram.settings.viewport).toBeDefined();
  expect(fitted.graph.diagram.settings.viewportDevice).toBe('desktop');

  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect((await exportStudio(page)).graph.diagram).toEqual(fitted.graph.diagram);
});

test('keeps icon controls in Charts usable with the keyboard', async ({ page }) => {
  await openStudio(page);
  const checkIcon = async (control: Locator, title: string) => {
    await expect(control).toHaveAttribute('title', title);
    await expect(control).toHaveText('');
    await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
  };

  for (const name of ['Explore data', 'Understand', 'Examples']) {
    const control = page.locator('.editor-toolbar').getByRole('button', { name, exact: true });
    await checkIcon(control, name);
    await control.press('Enter');
    await expect(control).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(control).toHaveAttribute('aria-expanded', 'false');
    await expect(control).toBeFocused();
  }

  const node = studio(page).locator('.react-flow__node').filter({ hasText: 'Intake' });
  await node.press('Enter');
  const selection = studio(page).getByRole('group', { name: 'Selection actions' });
  const status = selection.getByLabel('Choose status', { exact: true });
  const select = selection.getByRole('combobox', { name: 'Selection status' });
  await checkIcon(status, 'Status');
  await status.press('Enter');
  await expect(select).toBeVisible();
  await select.selectOption('in-progress');
  await expect(select).toBeHidden();
  await expect(status).toBeFocused();

  const done = selection.getByRole('button', { name: 'Mark selected objects done' });
  await checkIcon(done, 'Mark as Done');
  await done.press('Enter');
  const reopen = selection.getByRole('button', { name: 'Reopen selected objects' });
  await checkIcon(reopen, 'Reopen as In progress');
  await reopen.press('Enter');
  await status.press('Enter');
  await expect(select).toHaveValue('in-progress');
});

test.describe('Chart selection with touch', () => {
  test.use({ hasTouch: true, viewport: { width: 768, height: 1024 } });

  test('keeps Chart selection tools tappable with Score docked on a tablet', async ({ page }) => {
    await openStudio(page);
    await expect(panel(page, 'Score')).toBeVisible();
    await expect(panel(page, 'Score')).toHaveAttribute('data-dock', 'bottom');
    await page.getByRole('button', { name: 'Fit diagram', exact: true }).tap();
    await studio(page).locator('.react-flow__node').getByText('Intake', { exact: true }).tap();

    const selection = studio(page).getByRole('group', { name: 'Selection actions' });
    const status = selection.getByLabel('Choose status', { exact: true });
    const select = selection.getByRole('combobox', { name: 'Selection status' });
    await status.tap();
    await select.selectOption('in-progress');
    await selection.getByRole('button', { name: 'Mark selected objects done' }).tap();
    await expect(selection.getByRole('button', { name: 'Reopen selected objects' })).toBeVisible();
    await expect(panel(page, 'Score')).toBeVisible();
  });
});

test('opens Paint from the top Window menu and restores its floating position after docking', async ({
  page,
}) => {
  const password = await openStudio(page);
  const paint = panel(page, 'Paint');
  await expect(paint).toBeHidden();
  const menu = page.locator('.site-shell .studio-top-menu');
  await menu.getByRole('button', { name: 'Window', exact: true }).press('Enter');
  await menu.getByRole('button', { name: 'Open Paint', exact: true }).press('Enter');
  await expect(paint).toHaveAttribute('data-dock', 'floating');
  await paint.getByRole('button', { name: 'New bitmap', exact: true }).click();
  const name = paint.getByRole('textbox', { name: 'Bitmap name' });
  await name.fill('West signal');
  const dock = (await studio(page).locator('.studio-dock-body').boundingBox())!;
  const initial = (await paint.boundingBox())!;
  expect(initial).toMatchObject({ width: 660, height: 500 });
  expect(Math.abs(initial.x + initial.width / 2 - dock.x - dock.width / 2)).toBeLessThan(1);
  expect(Math.abs(initial.y + initial.height / 2 - dock.y - dock.height / 2)).toBeLessThan(1);
  await drag(page, paint.getByRole('button', { name: 'Move floating Paint panel' }), 36, 20);
  await paint.getByRole('button', { name: 'Resize floating Paint panel' }).press('ArrowRight');
  const moved = { ...initial, x: initial.x + 36, y: initial.y + 20, width: initial.width + 10 };
  await expect.poll(() => paint.boundingBox()).toEqual(moved);
  await paint.getByRole('button', { name: 'Move floating Paint panel' }).press('Alt+ArrowLeft');
  await expect(paint).toHaveAttribute('data-dock', 'left');
  await windowAction(page, 'Close Paint');
  await expect(paint).toBeHidden();
  await windowAction(page, 'Open Paint');
  await expect(paint).toHaveAttribute('data-dock', 'left');
  await expect(name).toHaveValue('West signal');
  await paint.getByRole('button', { name: 'Move Paint panel' }).press('Alt+f');
  await expect.poll(() => paint.boundingBox()).toEqual(moved);
  await expect(
    studio(page)
      .getByRole('status')
      .filter({ hasText: /^Layout saved$/ }),
  ).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect.poll(() => paint.boundingBox()).toEqual(moved);
});

test('restores an independently positioned second Score window across unlocking and compact switches', async ({
  page,
}) => {
  const password = await openStudio(page);
  const original = await exportStudio(page);
  const first = panel(page, 'Score');
  const second = panel(page, 'Score 2');
  const zoom = (view: Locator) => view.getByRole('combobox', { name: 'Score zoom', exact: true });
  const menu = page.locator('.site-shell .studio-top-menu');
  await expect(second).toBeHidden();
  await first.getByRole('button', { name: 'Maximize Score panel' }).press('Enter');
  await menu.getByRole('button', { name: 'Window', exact: true }).press('Enter');
  await menu.getByRole('button', { name: 'New Score Window', exact: true }).press('Enter');
  await expect(first).toHaveAttribute('data-expanded', 'false');
  await expect(second).toHaveAttribute('data-dock', 'floating');
  const initial = (await second.boundingBox())!;
  const primary = (await first.boundingBox())!;
  expect(initial.y + initial.height).toBeLessThanOrEqual(primary.y);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect
    .poll(async () => {
      const above = (await second.boundingBox())!;
      const below = (await first.boundingBox())!;
      return above.y + above.height - below.y;
    })
    .toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => second.boundingBox()).toEqual(initial);
  await drag(page, second.getByRole('button', { name: 'Move floating Score 2 panel' }), 72, 48);
  await second.getByRole('button', { name: 'Resize floating Score 2 panel' }).press('ArrowRight');
  const moved = { ...initial, x: initial.x + 72, y: initial.y + 48, width: initial.width + 10 };
  await expect.poll(() => second.boundingBox()).toEqual(moved);
  await expect.poll(() => first.boundingBox()).toEqual(primary);
  await expect(
    studio(page)
      .getByRole('status')
      .filter({ hasText: /^Layout saved$/ }),
  ).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect.poll(() => second.boundingBox()).toEqual(moved);
  await expect(first).toHaveAttribute('data-dock', 'bottom');

  await zoom(second).selectOption('200');
  await expect(zoom(first)).toHaveValue('100');
  await windowButton(page).focus();
  await page.setViewportSize({ width: 650, height: 850 });
  await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
  await windowAction(page, 'Open Score');
  await expect(zoom(first)).toHaveValue('100');
  await expect(second).toBeHidden();
  await windowAction(page, 'Open Score 2');
  await expect(first).toBeHidden();
  await expect(zoom(second)).toHaveValue('200');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => second.boundingBox()).toEqual(moved);
  await windowAction(page, 'Close Score 2');
  await expect(second).toBeHidden();
  await expect(first).toBeVisible();
  await windowAction(page, 'New Score Window');
  await expect.poll(() => second.boundingBox()).toEqual(moved);
  await expect(zoom(second)).toHaveValue('200');
  await windowAction(page, 'Reset panels');
  await expect(second).toBeHidden();
  await expectDefaultDocks(page);
  expect((await exportStudio(page)).graph).toEqual(original.graph);
});

test('docks, moves, resizes and restores the local panel layout after unlocking', async ({
  page,
}) => {
  const password = await openStudio(page);
  await expect(
    page
      .locator('.site-shell .studio-top-menu')
      .getByRole('button', { name: 'Window', exact: true }),
  ).toBeVisible();
  await expect(windowButton(page)).toHaveCount(1);
  await expectDefaultDocks(page);

  const chartsTools = page.locator('.editor-toolbar');
  for (const name of ['Auto layout', 'Examples']) {
    const tool = chartsTools.getByRole('button', { name, exact: true });
    await expect(tool).toHaveAttribute('title', name);
    await expect(tool).toHaveText('');
    await expect(tool.locator('svg[aria-hidden="true"]')).toBeVisible();
  }
  const examples = chartsTools.getByRole('button', { name: 'Examples', exact: true });
  await examples.press('Enter');
  await expect(examples).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(examples).toHaveAttribute('aria-expanded', 'false');
  await expect(examples).toBeFocused();

  const cast = panel(page, 'Cast');
  await expect(cast).toHaveAttribute('data-inline', 'true');
  const placement = cast.getByRole('combobox', { name: 'Dock Cast panel', exact: true });
  await placement.selectOption('right');
  await expect(cast).toHaveAttribute('data-dock', 'right');
  await placement.selectOption('floating');
  await expect(cast).toHaveAttribute('data-dock', 'floating');
  const initial = (await cast.boundingBox())!;

  await drag(page, cast.getByRole('button', { name: 'Move floating Cast panel' }), 48, 36);
  await expect
    .poll(() => cast.boundingBox())
    .toEqual({
      ...initial,
      x: initial.x + 48,
      y: initial.y + 36,
    });
  await cast.getByRole('button', { name: 'Resize floating Cast panel' }).press('ArrowRight');
  const arranged = {
    ...initial,
    x: initial.x + 48,
    y: initial.y + 36,
    width: initial.width + 10,
  };
  await expect.poll(() => cast.boundingBox()).toEqual(arranged);

  const inspector = panel(page, 'Inspector');
  const reopenInspector = page.getByRole('button', { name: 'Open Inspector', exact: true });
  await inspector.getByRole('button', { name: 'Close Inspector panel', exact: true }).click();
  await expect(inspector).toBeHidden();
  await expect(windowButton(page)).toBeFocused();
  await expect(
    studio(page)
      .getByRole('status')
      .filter({ hasText: /^Layout saved$/ }),
  ).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(placement).toHaveValue('floating');
  await expect.poll(() => cast.boundingBox()).toEqual(arranged);
  await expect(inspector).toBeHidden();
  await windowButton(page).click();
  await expect(reopenInspector).toBeVisible();
  await reopenInspector.press('Enter');
  await expect(inspector).toBeVisible();
  await expect(windowButton(page)).toBeFocused();

  await windowAction(page, 'Reset panels');
  await expectDefaultDocks(page);
});

for (const mode of ['Workspace', 'Stage'] as const) {
  test(`uses native ${mode} fullscreen and restores focus and selection on exit`, async ({
    page,
  }) => {
    await openStudio(page);
    const root = studio(page);
    const invoker = root.getByRole('button', { name: `${mode} fullscreen`, exact: true });
    const exit = root.getByRole('button', { name: 'Exit fullscreen', exact: true });
    const stage = root.locator('.studio-stage');
    const stageTools = stage.locator('.react-flow__controls');
    const site = page.getByRole('navigation', { name: 'Site', exact: true });
    const guide = site.getByRole('link', { name: 'Guide', exact: true });
    const scoreSelection = panel(page, 'Score').getByRole('button', { name: /^Intake detail,/ });
    await scoreSelection.press('Enter');
    await expect(scoreSelection).toHaveAttribute('aria-pressed', 'true');
    const selection = stage.locator('[data-sprite-id][data-selected="true"]');
    const selectedId = (await selection.getAttribute('data-sprite-id'))!;
    const selectedSprite = stage.locator(`[data-sprite-id="${selectedId}"]`);
    const nativeFullscreen = () =>
      page.evaluate(() => document.fullscreenElement === document.body);

    if (mode === 'Workspace') {
      await expect(invoker).toHaveAttribute('title', 'Workspace fullscreen');
      await expect(invoker.locator('svg[aria-hidden="true"]')).toBeVisible();
    }
    await invoker.click();
    await expect(exit).toHaveAttribute('title', 'Exit fullscreen');
    await expect(exit.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(root).toHaveAttribute('data-studio-fullscreen', mode.toLowerCase());
    await expect.poll(nativeFullscreen).toBe(true);
    await expect(exit).toBeFocused();
    await expect(stage).toBeVisible();
    for (const name of [
      'Guide',
      'Workspace',
      'API reference',
      'Privacy',
      'Johan Caripson · MPL-2.0',
      'Report an issue on GitHub',
    ]) {
      const link = site.getByRole('link', { name, exact: true });
      await expect(link).toBeVisible();
      // Firefox can leave native fullscreen during Playwright's synthetic trial clicks.
      await expect
        .poll(() =>
          link.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          }),
        )
        .toBe(true);
    }
    await expect(page.getByRole('button', { name: 'New diagram', exact: true })).toBeHidden();
    if (mode === 'Workspace') {
      await expectDefaultDocks(page);
      await expect(root.getByRole('button', { name: 'Window', exact: true })).toBeVisible();
      await expect(stageTools).toBeVisible();
      await expect(selectedSprite).toHaveAttribute('data-selected', 'true');
      await exit.press('Enter');
    } else {
      await expect(stageTools).toBeHidden();
      // Selecting a later sprite in the editor does not seek the presentation.
      await expect(selectedSprite).toHaveCount(0);
      const openingSprite = stage.locator('[data-sprite-id]');
      await expect(openingSprite).toHaveCount(1);
      await expect(openingSprite).toBeVisible();
      await expect(openingSprite).toHaveAttribute('data-selected', 'false');
      await expect(root.getByRole('navigation', { name: 'Studio panels' })).toBeHidden();
      await expect(windowButton(page)).toBeHidden();
      for (const name of ['Cast', 'Inspector', 'Score'])
        await expect(panel(page, name)).toBeHidden();
      await page.evaluate(() => document.exitFullscreen());
    }
    await expect.poll(nativeFullscreen).toBe(false);
    await expectDefaultDocks(page);
    await expect(stageTools).toBeVisible();
    await expect(selectedSprite).toHaveAttribute('data-selected', 'true');
    await expect(scoreSelection).toHaveAttribute('aria-pressed', 'true');
    await expect(invoker).toBeFocused();
    await expect(guide).toHaveAttribute('href', '/help/');
    await guide.click({ trial: true });
  });

  test(`keeps the compact site menu available during ${mode} fullscreen fallback`, async ({
    page,
  }) => {
    await openStudio(page);
    await page.setViewportSize({ width: 650, height: 850 });
    const root = studio(page);
    if (mode === 'Stage') {
      await root.getByRole('button', { name: 'Stage', exact: true }).click();
    }
    await page.evaluate(() => {
      HTMLElement.prototype.requestFullscreen = () =>
        Promise.reject(new Error('Fullscreen unavailable'));
    });
    const invoker = root.getByRole('button', { name: `${mode} fullscreen`, exact: true });
    const site = page.getByRole('navigation', { name: 'Site', exact: true });
    const more = site.getByRole('button', { name: 'Site', exact: true });
    const apiReference = site.getByRole('link', { name: 'API reference', exact: true });

    await invoker.click();
    await expect(root).toHaveAttribute('data-fullscreen-fallback', 'true');
    await site
      .getByRole('link', { name: 'Guide', exact: true })
      .click({ trial: true, timeout: 2500 });
    await more.click();
    await apiReference.click({ trial: true });
    await more.press('Escape');
    await expect(apiReference).toBeHidden();
    await expect(root).toHaveAttribute('data-studio-fullscreen', mode.toLowerCase());
    await expect(more).toBeFocused();
    await more.press('Escape');
    await expect(root).not.toHaveAttribute('data-studio-fullscreen', mode.toLowerCase());
    await expect(invoker).toBeFocused();
  });
}

test('dismisses the Score modal before exiting Workspace fullscreen fallback with Escape', async ({
  page,
}) => {
  await openStudio(page);
  await page.evaluate(() => {
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.reject(new Error('Fullscreen unavailable'));
  });
  const root = studio(page);
  const invoker = root.getByRole('button', { name: 'Workspace fullscreen', exact: true });
  const edit = panel(page, 'Score').getByRole('button', { name: 'Edit Score', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Score placement preferences', exact: true });
  const duration = dialog.getByRole('spinbutton', {
    name: 'New sprite duration (frames)',
    exact: true,
  });

  await invoker.click();
  await expect(root).toHaveAttribute('data-fullscreen-fallback', 'true');
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await edit.press('Enter');
  await page.getByRole('menuitem', { name: 'Placement Preferences', exact: true }).press('Enter');
  await expect(duration).toBeFocused();

  await duration.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(root).toHaveAttribute('data-studio-fullscreen', 'workspace');
  await expect(edit).toBeFocused();

  await edit.press('Escape');
  await expect(root).not.toHaveAttribute('data-studio-fullscreen');
  await expect(invoker).toBeFocused();
});

test('places movie code beside Stage and keeps separate frame and movie drafts', async ({
  page,
}) => {
  await openStudio(page);
  const code = panel(page, 'Code');
  const scope = code.getByRole('combobox', { name: 'Code scope', exact: true });
  const source = code.getByRole('textbox', { name: /Visual Nerve Script/ });
  const frameDraft = 'on frameEntered\n  signal score "Frame"\nend';
  const movieDraft = 'on startMovie\n  create bitmap "Beacon" size 16, 16\nend';
  const scripting = async () => {
    await windowButton(page).click();
    await page.getByText('Layout sets', { exact: true }).click();
    await page
      .getByRole('combobox', { name: 'Layout', exact: true })
      .selectOption({ label: 'Movie scripting' });
    await page.getByRole('button', { name: 'Apply layout', exact: true }).click();
    await expect(scope).toHaveValue('movie');
  };
  await windowAction(page, 'Open Code');
  await code.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await source.fill(frameDraft);
  await scripting();
  const stage = studio(page).locator('.studio-dock-stage');
  await expect(stage).toBeVisible();
  await expect(studio(page).locator('.studio-dock-charts')).toBeHidden();
  await expect(panel(page, 'Score')).toHaveAttribute('data-dock', 'bottom');
  await expect(panel(page, 'Cast')).toBeVisible();
  await expect(code).toHaveAttribute('data-dock', 'right');
  expect((await stage.boundingBox())!.width).toBeGreaterThan(300);
  await code.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await source.fill(movieDraft);
  await scope.selectOption('frame');
  await expect(source).toHaveValue(frameDraft);
  await scripting();
  await expect(source).toHaveValue(movieDraft);
  await windowAction(page, 'Open Charts');
  await expect(studio(page).locator('.studio-dock-charts')).toBeVisible();
  await expect(source).toHaveValue(movieDraft);
});

test('opens other panels and Stage from Window while Score is maximized', async ({ page }) => {
  await openStudio(page);
  const score = panel(page, 'Score');
  const code = panel(page, 'Code');
  const stage = studio(page).locator('.studio-dock-stage');
  const frame = code.getByLabel('Frame for code', { exact: true });
  const source = code.getByRole('textbox', { name: /Visual Nerve Script/ });
  const draft = 'on frameEntered\n  signal score "opening"\nend';
  const selectWindowItem = async (label: string) => {
    await windowButton(page).press('Enter');
    const item = page.getByRole('button', { name: label, exact: true });
    await expect(item).toBeVisible();
    await item.press('Enter');
    await expect(windowButton(page)).toBeFocused();
  };

  await score.getByRole('button', { name: 'Maximize Score panel', exact: true }).press('Enter');
  await expect(score).toHaveAttribute('data-expanded', 'true');
  await expect(code).toBeHidden();
  const timeline = score.getByRole('region', { name: 'Score channels and frames', exact: true });
  await expect
    .poll(() =>
      timeline.evaluate((port) => {
        const content = port.closest('.studio-dock-panel-content')!.getBoundingClientRect();
        return Math.abs(content.bottom - port.getBoundingClientRect().bottom);
      }),
    )
    .toBeLessThan(2);
  await selectWindowItem('Open Code');
  await expect(code).toHaveAttribute('data-expanded', 'true');
  await expect(frame).toBeVisible();
  await frame.fill('17');
  await code.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await source.fill(draft);

  await selectWindowItem('Open Score');
  await expect(score).toHaveAttribute('data-expanded', 'true');
  await expect(code).toBeHidden();
  await selectWindowItem('Open Code');
  await expect(code).toHaveAttribute('data-expanded', 'true');
  await expect(frame).toHaveValue('17');
  await expect(source).toHaveValue(draft);

  await selectWindowItem('Open Stage');
  await expect(stage).toBeVisible();
  await expect(score).toHaveAttribute('data-expanded', 'false');
  await expect(score).toHaveAttribute('data-dock', 'bottom');
  await expect(score).toBeVisible();
  await expect(frame).toBeVisible();
  await expect(frame).toHaveValue('17');
  await expect(source).toHaveValue(draft);
});

test('preserves the maximized Score when closing Player export from Window', async ({ page }) => {
  await openStudio(page);
  const score = panel(page, 'Score');
  const stage = studio(page).locator('.studio-dock-stage');
  const window = windowButton(page);
  const maximize = score.getByRole('button', { name: 'Maximize Score panel', exact: true });
  const restore = score.getByRole('button', { name: 'Restore Score panel', exact: true });
  const exportPackage = page.getByRole('button', { name: 'Export Player package', exact: true });

  await maximize.press('Enter');
  await expect(score).toHaveAttribute('data-expanded', 'true');
  await window.press('Enter');
  await exportPackage.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(window).toBeFocused();
  await expect(score).toHaveAttribute('data-expanded', 'true');
  await expect(stage).toHaveAttribute('data-covered', 'true');

  await restore.press('Enter');
  await expect(maximize).toBeFocused();
  await expect(score).toHaveAttribute('data-dock', 'bottom');
  await expect(stage).toHaveAttribute('data-covered', 'false');

  await maximize.press('Enter');
  await window.press('Enter');
  await page.getByText('Layout sets', { exact: true }).press('Enter');
  await page
    .getByRole('combobox', { name: 'Layout', exact: true })
    .selectOption({ label: 'Animation' });
  await page.getByRole('button', { name: 'Apply layout', exact: true }).press('Enter');
  await expect(window).toBeFocused();
  await expect(score).toHaveAttribute('data-expanded', 'false');
  await expect(stage).toHaveAttribute('data-covered', 'false');
});

test('keeps the active maximized panel while switching through a compact Window menu', async ({
  page,
}) => {
  await openStudio(page);
  const dock = page.locator('.studio-dock');
  const score = panel(page, 'Score');
  const code = panel(page, 'Code');
  const window = windowButton(page);
  const closeScore = page.getByRole('button', { name: 'Close Score', exact: true });
  await score.getByRole('button', { name: 'Maximize Score panel', exact: true }).press('Enter');
  await window.press('Enter');
  await closeScore.focus();
  await expect(closeScore).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dock).toHaveAttribute('data-studio-compact', 'true');
  await expect(score).toBeVisible();
  await expect(closeScore).toBeFocused();
  await expect(window).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Open Code', exact: true }).press('Enter');
  await expect(code).toBeVisible();
  await expect(score).toBeHidden();
  await expect(window).toBeFocused();
  const frame = code.getByLabel('Frame for code', { exact: true });
  await frame.fill('17');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dock).toHaveAttribute('data-studio-compact', 'false');
  await expect(code).toHaveAttribute('data-expanded', 'true');
  await expect(frame).toHaveValue('17');
  await expect(frame).toBeFocused();
  await expect(score).toBeHidden();

  await code.getByRole('button', { name: 'Restore Code panel', exact: true }).press('Enter');
  await expect(score).toBeVisible();
  await expect(frame).toHaveValue('17');
  await expect(code).toHaveAttribute('data-expanded', 'false');
});

test('switches between Charts, Stage and individual panels in a compact workspace', async ({
  page,
}) => {
  await openStudio(page);
  await page.setViewportSize({ width: 650, height: 850 });
  const root = studio(page);
  const siteNavigation = page.getByRole('navigation', { name: 'Site', exact: true });
  const moreSiteLinks = siteNavigation.getByRole('button', { name: 'Site', exact: true });
  const apiReference = siteNavigation.getByRole('link', { name: 'API reference', exact: true });
  const switcher = root.getByRole('navigation', { name: 'Studio panels' });
  const chartsButton = switcher.getByRole('button', { name: 'Charts', exact: true });
  const stageButton = switcher.getByRole('button', { name: 'Stage', exact: true });
  const stage = root.locator('.studio-stage');
  const cast = panel(page, 'Cast');
  const score = panel(page, 'Score');

  await expect(chartsButton).toHaveAttribute('aria-pressed', 'true');
  await expect(stage).toBeHidden();
  await stageButton.click();
  await expect(stage).toBeVisible();
  await expect(siteNavigation.getByRole('link', { name: 'Guide', exact: true })).toBeVisible();
  await moreSiteLinks.click();
  await expect(apiReference).toBeVisible();
  await moreSiteLinks.press('Escape');
  await expect(apiReference).toBeHidden();
  await expect(cast).toBeHidden();
  await expect(score).toBeHidden();
  await windowAction(page, 'Open Cast');
  await expect(cast).toBeVisible();
  await expect(stage).toBeHidden();
  await expect(cast.getByRole('combobox', { name: 'Dock Cast panel' })).toBeHidden();

  await windowAction(page, 'Open Score');
  await expect(score).toBeVisible();
  await expect(cast).toBeHidden();
  await score.getByRole('button', { name: 'Close Score panel', exact: true }).press('Escape');
  await expect(windowButton(page)).toBeFocused();
  await expect(score).toBeHidden();
  await expect(stageButton).toHaveAttribute('aria-pressed', 'true');
  await expect(stage).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(stageButton).toBeHidden();
  await expectDefaultDocks(page);
  await expect(moreSiteLinks).toBeHidden();
  await expect(apiReference).toBeVisible();
});

test('keeps a dismissed Score panel docked after returning from compact Studio', async ({
  page,
}) => {
  await openStudio(page);
  const dock = page.locator('.studio-dock');
  const score = panel(page, 'Score');
  const maximize = score.getByRole('button', { name: 'Maximize Score panel', exact: true });
  const stage = dock.locator('.studio-dock-stage');
  const showStage = dock
    .getByRole('navigation', { name: 'Studio panels', exact: true })
    .getByRole('button', { name: 'Stage', exact: true });
  const resize = async (compact: boolean) => {
    await page.setViewportSize(
      compact ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    );
    await expect(dock).toHaveAttribute('data-studio-compact', String(compact));
  };

  await maximize.press('Enter');
  await expect(
    score.getByRole('button', { name: 'Restore Score panel', exact: true }),
  ).toBeFocused();
  await resize(true);
  await expect(score).toBeVisible();
  await resize(false);
  await expect(score).toHaveAttribute('data-expanded', 'true');

  await resize(true);
  await expect(score).toBeVisible();
  await showStage.press('Enter');
  await expect(showStage).toHaveAttribute('aria-pressed', 'true');
  await expect(showStage).toBeFocused();
  await expect(score).toBeHidden();
  await resize(false);
  await expect(score).toHaveAttribute('data-expanded', 'false');
  await expectDefaultDocks(page);
  await expect(
    stage.getByRole('button', { name: 'Maximize Stage panel', exact: true }),
  ).toBeFocused();

  await maximize.press('Enter');
  await resize(true);
  await expect(score).toBeVisible();
  const window = windowButton(page);
  await window.press('Enter');
  await page.getByRole('button', { name: 'Close Score', exact: true }).press('Enter');
  await expect(score).toBeHidden();
  await expect(window).toBeFocused();
  await resize(false);
  await expect(score).toHaveAttribute('data-expanded', 'false');
  await expectDefaultDocks(page);
  await expect(window).toBeFocused();
});

test('keeps Stage fitted during rapid Score resizes without interrupting resize observation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1540, height: 1200 });
  await openStudio(page);
  await windowAction(page, 'Close Charts');
  await windowAction(page, 'Close Inspector');
  const stage = studio(page).locator('.studio-dock-stage');
  const score = panel(page, 'Score');
  const handle = score.getByRole('separator', { name: 'Resize Score panel', exact: true });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const initial = (await score.boundingBox())!.height;
  for (let i = 0; i < 6; i++) {
    const grip = (await handle.boundingBox())!;
    const x = grip.x + grip.width / 2;
    const y = grip.y + grip.height / 2;
    const grow = i % 2 === 0;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x, y + (grow ? -305 : 305), { steps: 10 });
    } finally {
      await page.mouse.up();
    }
    const canvas = (await stage.boundingBox())!;
    const timeline = (await score.boundingBox())!;
    if (grow) expect(timeline.height).toBeGreaterThan(initial + 200);
    else expect(timeline.height).toBeCloseTo(initial, 0);
    expect(canvas.y + canvas.height).toBeCloseTo(timeline.y, 0);
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(errors).toEqual([]);
});

test('cancels a panel resize when the workspace changes bounds and keeps the saved layout', async ({
  page,
}) => {
  const password = await openStudio(page);
  const score = panel(page, 'Score');
  const dock = page.locator('.studio-dock-body');
  const handle = score.getByRole('separator', { name: 'Resize Score panel', exact: true });
  const height = async () => (await score.boundingBox())!.height;
  const savedHeight = await height();
  const originalWidth = (await dock.boundingBox())!.width;
  const bounds = (await handle.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x, y - 56, { steps: 4 });
    await expect.poll(height).toBeGreaterThan(savedHeight);
    await expect(handle).toBeFocused();

    // Keep the pointer pressed while resizing the window in the same desktop mode.
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(async () => (await dock.boundingBox())!.width).toBeLessThan(originalWidth);
    await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'false');
    await expect.poll(height).toBe(savedHeight);
    await expect(handle).toBeFocused();
    await page.mouse.move(x, y - 74, { steps: 2 });
    await expect.poll(height).toBe(savedHeight);
  } finally {
    await page.mouse.up();
  }
  await expect.poll(height).toBe(savedHeight);

  const narrowed = (await handle.boundingBox())!;
  const nextX = narrowed.x + narrowed.width / 2;
  const nextY = narrowed.y + narrowed.height / 2;
  await page.mouse.move(nextX, nextY);
  await page.mouse.down();
  try {
    await page.mouse.move(nextX, nextY - 44, { steps: 4 });
    await expect.poll(height).toBeGreaterThan(savedHeight);
    await dock.evaluate((element: HTMLElement) => {
      // Resize during pointer-up so the new bounds precede the ResizeObserver callback.
      element.addEventListener(
        'pointerup',
        () => {
          element.style.width = `${element.getBoundingClientRect().width - 80}px`;
        },
        { once: true, capture: true },
      );
    });
  } finally {
    await page.mouse.up();
  }
  await expect.poll(height).toBe(savedHeight);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect.poll(height).toBe(savedHeight);

  await handle.press('Shift+ArrowUp');
  await expect.poll(height).toBeGreaterThan(savedHeight);
  await expect(handle).toBeFocused();
});

test('keeps the Cast search, selection and focus when the workspace becomes compact', async ({
  page,
}) => {
  await openStudio(page);
  const dock = page.locator('.studio-dock');
  const cast = panel(page, 'Cast');
  const member = cast.getByRole('button', { name: 'Intake card', exact: true });
  const search = cast.getByRole('searchbox', { name: 'Search Cast by name', exact: true });
  await expect(cast).toHaveAttribute('data-inline', 'true');
  await member.click();
  await expect(member).toHaveAttribute('aria-pressed', 'true');
  await search.fill('Intake');
  await expect(search).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dock).toHaveAttribute('data-studio-compact', 'true');
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Intake');
  await page.keyboard.type(' card');
  await expect(search).toHaveValue('Intake card');
  await expect(member).toHaveAttribute('aria-pressed', 'true');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dock).toHaveAttribute('data-studio-compact', 'false');
  await expect(cast).toHaveAttribute('data-inline', 'true');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Intake card');
  await expect(member).toHaveAttribute('aria-pressed', 'true');

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(cast).toHaveAttribute('data-inline', 'false');
  await expect(dock).toHaveAttribute('data-studio-compact', 'false');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Intake card');
});

test('keeps focus and the Code draft when the workspace becomes compact', async ({ page }) => {
  await openStudio(page);
  await windowAction(page, 'Open Code');
  const dock = page.locator('.studio-dock');
  const code = panel(page, 'Code');
  const frame = code.getByLabel('Frame for code', { exact: true });
  const charts = dock.locator('.studio-dock-charts');
  const chartZoom = charts.getByRole('button', { name: 'Zoom In', exact: true });
  const chartsSwitch = dock
    .getByRole('navigation', { name: 'Studio panels', exact: true })
    .getByRole('button', { name: 'Charts', exact: true });
  const stage = dock.locator('.studio-dock-stage');
  const stageZoom = stage.getByRole('button', { name: 'Zoom In', exact: true });
  const resize = async (width: number, height: number, compact: boolean) => {
    await page.setViewportSize({ width, height });
    await expect(dock).toHaveAttribute('data-studio-compact', String(compact));
  };

  await frame.fill('17');
  await expect(frame).toBeFocused();
  await resize(390, 844, true);
  await expect(frame).toBeVisible();
  await expect(frame).toBeFocused();
  await expect(frame).toHaveValue('17');
  await page.keyboard.press('ArrowUp');
  await expect(frame).toHaveValue('18');

  await resize(1440, 900, false);
  await expect(frame).toBeFocused();
  await expect(frame).toHaveValue('18');
  await chartZoom.focus();
  await expect(chartZoom).toBeFocused();
  await resize(390, 844, true);
  await expect(chartZoom).toBeHidden();
  await expect(charts).toBeVisible();
  await expect(chartsSwitch).toBeFocused();
  await expect(code).toBeHidden();

  await resize(1440, 900, false);
  await stageZoom.focus();
  await resize(390, 844, true);
  await expect(stageZoom).toBeFocused();
  await expect(charts).toBeHidden();

  await resize(1440, 900, false);
  await windowButton(page).focus();
  await resize(390, 844, true);
  await expect(windowButton(page)).toBeFocused();
  await expect(code).toBeHidden();
  await windowButton(page).press('Enter');
  await page.getByRole('button', { name: 'Open Code', exact: true }).press('Enter');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveValue('18');

  await resize(1440, 900, false);
  const placement = code.getByRole('combobox', { name: 'Dock Code panel', exact: true });
  await placement.focus();
  await resize(390, 844, true);
  await expect(placement).toBeHidden();
  await expect(code).toBeFocused();
  await expect(frame).toHaveValue('18');
});

test('keeps keyboard focus on the chosen surface when the narrow switcher disappears', async ({
  page,
}) => {
  await openStudio(page);
  const dock = page.locator('.studio-dock');
  const switcher = dock.getByRole('navigation', { name: 'Studio panels', exact: true });
  for (const surface of ['Stage', 'Charts']) {
    await page.setViewportSize({ width: 390, height: 844 });
    const choose = switcher.getByRole('button', { name: surface, exact: true });
    await choose.press('Enter');
    await expect(choose).toBeFocused();
    await expect(choose).toHaveAttribute('aria-pressed', 'true');

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(choose).toBeHidden();
    await expect(dock.getByRole('button', { name: `Maximize ${surface} panel` })).toBeFocused({
      timeout: 2500,
    });
    await expectDefaultDocks(page);
  }
});

test('keeps paused Score and keyboard focus through chart views and compact surface switches', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queueFixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
  ).toBeVisible();
  const dock = page.locator('.studio-dock');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  const status = score.locator('.studio-score-position').getByRole('status');
  const clock = score.getByText(/^Simulation /);
  const position = score.getByText(/^Live frame /);
  const reset = score.getByRole('button', { name: 'Reset', exact: true });
  const sprite = dock.locator('.studio-dock-stage [data-sprite-id]').first();
  const spriteId = (await sprite.getAttribute('data-sprite-id'))!;
  const selection = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  await sprite.locator('.studio-stage-sprite-control').press('Enter');
  await expect(selection).toHaveValue(spriteId);

  await score.getByRole('button', { name: 'Play', exact: true }).press('Enter');
  await expect(clock).not.toHaveText('Simulation 0.000 s');
  await score.getByRole('button', { name: 'Pause', exact: true }).press('Enter');
  await expect(status).toHaveText('Paused');
  const pausedTime = (await clock.textContent())!;
  const pausedPosition = (await position.textContent())!;
  const expectPaused = async () => {
    await expect(status).toHaveText('Paused');
    await expect(clock).toHaveText(pausedTime);
    await expect(position).toHaveText(pausedPosition);
  };

  const spatialView = page.getByRole('button', { name: '3D view', exact: true });
  const overview = page.getByRole('button', { name: '2D view', exact: true });
  await spatialView.press('Enter');
  await expect(spatialView).toHaveAttribute('aria-pressed', 'true');
  await expect(score).toBeHidden();
  await overview.press('Enter');
  await expect(overview).toHaveAttribute('aria-pressed', 'true');
  await expectPaused();
  await expect(selection).toHaveValue(spriteId);

  const switcher = dock.getByRole('navigation', { name: 'Studio panels', exact: true });
  for (const surface of ['Stage', 'Charts']) {
    await reset.focus();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dock).toHaveAttribute('data-studio-compact', 'true');
    await expect(reset).toBeFocused();
    await expectPaused();
    const choose = switcher.getByRole('button', { name: surface, exact: true });
    await choose.press('Enter');
    await expect(choose).toHaveAttribute('aria-pressed', 'true');
    await expect(choose).toBeFocused({ timeout: 2500 });
    await expect(score).toBeHidden();
    await expect(dock.locator(`.studio-dock-${surface.toLowerCase()}`)).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(choose).toBeHidden();
    await expect(
      dock.getByRole('button', { name: `Maximize ${surface} panel`, exact: true }),
    ).toBeFocused();
    await expectPaused();
    await expect(selection).toHaveValue(spriteId);
  }
});

test('opens Code and Stage independently while Score remains available', async ({ page }) => {
  await openStudio(page);
  const score = panel(page, 'Score');
  const charts = studio(page).locator('.studio-dock-charts');
  const stage = studio(page).locator('.studio-dock-stage');
  const code = panel(page, 'Code');
  await expect(stage).toBeVisible();
  await expect(code).toBeHidden();
  await windowAction(page, 'Open Code');
  await expect(code).toBeVisible();
  await expect(score).toBeVisible();
  await expect(stage).toBeVisible();
  await windowAction(page, 'Close Stage');
  await expect(stage).toBeHidden();
  await expect(score).toBeVisible();
  await expect(code).toBeVisible();
  await windowAction(page, 'Open Stage');
  await expect(stage).toBeVisible();
  await windowAction(page, 'Close Charts');
  await expect(charts).toBeHidden();
  await expect(stage).toBeVisible();
  const canvas = (await stage.boundingBox())!;
  const timeline = (await score.boundingBox())!;
  expect(canvas.x).toBeCloseTo(timeline.x, 0);
  expect(canvas.width).toBeCloseTo(timeline.width, 0);
  expect(canvas.y + canvas.height).toBeCloseTo(timeline.y, 0);
  await expect(code).toBeVisible();
  await windowAction(page, 'Close Stage');
  await expect(stage).toBeHidden();
  await expect(charts).toBeVisible();
  await code.getByRole('button', { name: 'Close Code panel', exact: true }).click();
  await expect(code).toBeHidden();
  await expect(score).toBeVisible();
  await expect(windowButton(page)).toBeFocused();
});

test.describe('Process Simulator in the Diagram layout', () => {
  test.use({ hasTouch: true, viewport: { width: 1440, height: 900 } });

  test('creates and runs three nodes with Cast, Score and Code closed', async ({ page }) => {
    await openWorkspace(page);
    await page
      .getByRole('button', { name: /^New diagram/ })
      .first()
      .click();
    const creation = page.getByRole('dialog', { name: 'New diagram', exact: true });
    await creation.getByRole('button', { name: /^Process Simulator/ }).click();
    await creation
      .getByLabel('New diagram name', { exact: true })
      .fill('Three-node Studio process');
    await creation.getByRole('button', { name: 'Create diagram', exact: true }).click();
    const setup = page.getByRole('dialog', { name: 'Set up your process', exact: true });
    await setup.getByRole('button', { name: 'Set up later', exact: true }).click();

    const expectClosedTools = async () => {
      for (const name of ['Cast', 'Score', 'Code']) await expect(panel(page, name)).toBeHidden();
    };
    await expectClosedTools();
    await windowButton(page).press('Enter');
    for (const name of ['Cast', 'Score', 'Code'])
      await expect(page.getByRole('button', { name: `Open ${name}`, exact: true })).toBeVisible();
    await page.getByText('Layout sets', { exact: true }).press('Enter');
    await page
      .getByRole('combobox', { name: 'Layout', exact: true })
      .selectOption({ label: 'Diagram' });
    await page.getByRole('button', { name: 'Apply layout', exact: true }).press('Enter');
    await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
    await windowButton(page).press('Escape');

    await page.getByRole('button', { name: 'Start guided setup', exact: true }).click();
    const next = setup.getByRole('button', { name: 'Continue', exact: true });
    await setup.getByLabel('Work item name', { exact: true }).fill('Parcel');
    await setup.getByRole('button', { name: /^A fixed batch/ }).click();
    await setup.getByLabel('Batch size (items)', { exact: true }).fill('3');
    await next.click();
    await setup.getByLabel('Work step name', { exact: true }).fill('Pack parcel');
    await setup.getByLabel('Processing time (minutes/item)', { exact: true }).fill('1');
    await next.click();
    await setup.getByLabel('Revenue per completed item (SEK)', { exact: true }).fill('50');
    await next.click();
    await setup.getByRole('button', { name: 'Create process', exact: true }).click();
    await expect(setup).toBeHidden();
    const charts = studio(page).locator('.studio-dock-charts');
    await expect(charts.locator('.react-flow__node')).toHaveCount(3);
    await expect(charts.locator('.react-flow__edge')).toHaveCount(2);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await expectClosedTools();

    await page.setViewportSize({ width: 390, height: 844 });
    const simulator = page.getByRole('region', { name: 'Process Simulator', exact: true });
    const details = simulator.getByRole('button', { name: 'Open simulation details', exact: true });
    const sheet = page.getByRole('dialog', { name: 'Simulation details', exact: true });
    const speed = sheet.getByLabel('Simulation speed', { exact: true });
    const back = sheet.getByRole('button', { name: 'Back to diagram', exact: true });
    const status = simulator.locator('.simulation-run-status');
    const clock = simulator.getByLabel('Simulated time', { exact: true });
    await details.tap();
    await speed.selectOption('1');
    await back.tap();
    await simulator.getByRole('button', { name: 'Play simulation', exact: true }).tap();
    await expect(status).toHaveText('running');
    await expect(clock).not.toHaveText('0h 0m 0s');
    await simulator.getByRole('button', { name: 'Pause simulation', exact: true }).tap();
    await expect(status).toHaveText('paused');
    const pausedTime = await clock.textContent();

    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 844, height: 390 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(clock).toHaveText(pausedTime!);
      await expect(
        simulator.getByRole('button', { name: 'Resume simulation', exact: true }),
      ).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      await expectClosedTools();
    }

    await details.tap();
    await sheet.getByRole('button', { name: 'Reset simulation', exact: true }).tap();
    await expect(clock).toHaveText('0h 0m 0s');
    await speed.selectOption('10');
    await speed.selectOption('100');
    await speed.selectOption('max');
    await back.tap();
    await simulator.getByRole('button', { name: /^(Play|Resume|Rerun) simulation$/ }).tap();
    await expect(status).toHaveText('completed');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(simulator.locator('[data-metric="Completed"]')).toHaveText('3');
    await expectClosedTools();
  });
});

test.describe('Score transport with touch', () => {
  test.use({ hasTouch: true, viewport: { width: 1440, height: 900 } });

  test('keeps the active Score transport hittable when Animation rotates to a short viewport', async ({
    page,
  }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(queueFixture);
    await expect(
      page.getByRole('heading', { name: 'Studio · Normalday and Rush', level: 1 }),
    ).toBeVisible();
    await windowButton(page).tap();
    await page.getByText('Layout sets', { exact: true }).tap();
    await page
      .getByRole('combobox', { name: 'Layout', exact: true })
      .selectOption({ label: 'Animation' });
    await page.getByRole('button', { name: 'Apply layout', exact: true }).tap();
    await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

    const score = page.getByRole('region', { name: 'Score controls', exact: true });
    const transport = score.getByRole('group', { name: 'Simulation controls', exact: true });
    const play = transport.getByRole('button', { name: 'Play', exact: true });
    const pause = transport.getByRole('button', { name: 'Pause', exact: true });
    const reset = transport.getByRole('button', { name: 'Reset', exact: true });
    const stop = transport.getByRole('button', { name: 'Stop run', exact: true });
    const status = score.getByRole('status').filter({ hasText: /^(Playing|Paused|Ready)$/ });
    const clock = score.getByText(/^Simulation /);

    const touchPoint = (button: Locator) =>
      button.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const center = { x: x + width / 2, y: y + height / 2 };
        const target = document.elementFromPoint(center.x, center.y);
        return { ...center, hittable: !!target && element.contains(target) };
      });
    const tapWithoutScrolling = async (control: Locator) => {
      const { x, y, hittable } = await touchPoint(control);
      expect(hittable).toBe(true);
      await page.touchscreen.tap(x, y);
    };

    await play.tap();
    await expect(status).toHaveText('Playing');
    await expect(clock).not.toHaveText('Simulation 0.000 s');
    await pause.tap();
    await expect(status).toHaveText('Paused');
    await expect(stop).toHaveAttribute('title', 'Stop run');
    await expect(stop.locator('svg[aria-hidden="true"]')).toBeVisible();
    if (await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches)) {
      const { offsetWidth, offsetHeight } = await stop.evaluate((button: HTMLButtonElement) => ({
        offsetWidth: button.offsetWidth,
        offsetHeight: button.offsetHeight,
      }));
      expect(offsetWidth).toBeGreaterThanOrEqual(44);
      expect(offsetHeight).toBeGreaterThanOrEqual(44);
    }
    const pausedTime = await clock.textContent();
    const queued = score.getByText('4 inputs queued for Play', { exact: true });

    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await reset.focus();
      await page.setViewportSize(viewport);
      await expect(reset).toBeFocused();
      await expect(status).toHaveText('Paused');
      await expect(clock).toHaveText(pausedTime!);
      await expect
        .poll(async () => {
          const points = await Promise.all([play, pause, reset, stop].map(touchPoint));
          return points.every(({ hittable }) => hittable);
        })
        .toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      if (viewport.width === 390) {
        await score.getByRole('combobox', { name: 'Score marker', exact: true }).selectOption({
          label: 'Rush · frame 30',
        });
        const markerName = 'Go to marker on Play';
        const marker = score.getByRole('button', { name: markerName, exact: true });
        await expect(marker).toHaveAttribute('title', markerName);
        await expect(marker).toHaveText('');
        await expect(marker.locator('svg[aria-hidden="true"]')).toBeVisible();
        if (await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches)) {
          const box = (await marker.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
        for (const name of [
          'Hold Score on Play',
          'Resume Score on Play',
          'Next frame on Play',
          markerName,
        ]) {
          await tapWithoutScrolling(score.getByRole('button', { name, exact: true }));
        }
        await expect(queued).toBeVisible();
        await expect(clock).toHaveText(pausedTime!);
      }
    }

    await expect(queued).toHaveCount(1);
    await tapWithoutScrolling(play);
    await expect(status).toHaveText('Playing');
    await expect(queued).toBeHidden();
    await tapWithoutScrolling(pause);
    await expect(status).toHaveText('Paused');
    await tapWithoutScrolling(reset);
    await expect(status).toHaveText('Ready');
    await expect(clock).toHaveText('Simulation 0.000 s');
    await tapWithoutScrolling(stop);
    await expect(stop).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole('button', { name: 'Add scene', exact: true })).toBeVisible();
    await expect(play).toBeEnabled();
  });
});
