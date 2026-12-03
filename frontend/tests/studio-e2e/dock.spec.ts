import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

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
  return studio(page).getByRole('region', { name: `${name} panel`, exact: true });
}

async function expectDefaultDocks(page: Page) {
  const stage = studio(page).locator('.studio-stage');
  const cast = panel(page, 'Cast');
  const inspector = panel(page, 'Inspector');
  const score = panel(page, 'Score');
  await expect(cast).toHaveAttribute('data-dock', 'left');
  await expect(inspector).toHaveAttribute('data-dock', 'right');
  await expect(score).toHaveAttribute('data-dock', 'bottom');

  const [canvas, left, right, bottom] = await Promise.all(
    [stage, cast, inspector, score].map(async (element) => (await element.boundingBox())!),
  );
  expect(left.x + left.width).toBeCloseTo(canvas.x, 0);
  expect(canvas.x + canvas.width).toBeCloseTo(right.x, 0);
  expect(canvas.y + canvas.height).toBeCloseTo(bottom.y, 0);
  expect(canvas.width).toBeGreaterThan(240);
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

test('docks, moves, resizes and restores the local panel layout after unlocking', async ({
  page,
}) => {
  const password = await openStudio(page);
  await expectDefaultDocks(page);

  const cast = panel(page, 'Cast');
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
  const reopenInspector = studio(page).getByRole('button', { name: 'Open Inspector', exact: true });
  await inspector.getByRole('button', { name: 'Close Inspector panel', exact: true }).click();
  await expect(inspector).toBeHidden();
  await expect(reopenInspector).toBeFocused();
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
  await expect(reopenInspector).toBeVisible();
  await expect(inspector).toBeHidden();
  await reopenInspector.press('Enter');
  await expect(inspector).toBeVisible();

  await studio(page).getByRole('button', { name: 'Reset panels', exact: true }).click();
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
    const scoreSelection = panel(page, 'Score').getByRole('button', { name: /^Intake detail,/ });
    await scoreSelection.press('Enter');
    await expect(scoreSelection).toHaveAttribute('aria-pressed', 'true');
    const selection = stage.locator('[data-sprite-id][data-selected="true"]');
    const selectedId = (await selection.getAttribute('data-sprite-id'))!;
    const selectedSprite = stage.locator(`[data-sprite-id="${selectedId}"]`);
    const nativeFullscreen = () =>
      page.evaluate(
        () => document.fullscreenElement?.classList.contains('studio-workspace') ?? false,
      );

    await invoker.click();
    await expect(root).toHaveAttribute('data-studio-fullscreen', mode.toLowerCase());
    await expect.poll(nativeFullscreen).toBe(true);
    await expect(exit).toBeFocused();
    await expect(stage).toBeVisible();
    if (mode === 'Workspace') {
      await expectDefaultDocks(page);
      await expect(stageTools).toBeVisible();
      await expect(selectedSprite).toHaveAttribute('data-selected', 'true');
      await exit.press('Enter');
    } else {
      await expect(stageTools).toBeHidden();
      await expect(selectedSprite).toBeVisible();
      await expect(selectedSprite).toHaveAttribute('data-selected', 'false');
      await expect(root.getByRole('navigation', { name: 'Studio panels' })).toBeHidden();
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
  });
}

test('switches between Stage and individual panels in a compact workspace', async ({ page }) => {
  await openStudio(page);
  await page.setViewportSize({ width: 650, height: 850 });
  const root = studio(page);
  const switcher = root.getByRole('navigation', { name: 'Studio panels' });
  const stageButton = switcher.getByRole('button', { name: 'Stage', exact: true });
  const stage = root.locator('.studio-stage');
  const cast = panel(page, 'Cast');
  const score = panel(page, 'Score');
  const openCast = switcher.getByRole('button', { name: 'Open Cast', exact: true });
  const openScore = switcher.getByRole('button', { name: 'Open Score', exact: true });

  await expect(stageButton).toHaveAttribute('aria-pressed', 'true');
  await expect(stage).toBeVisible();
  await expect(cast).toBeHidden();
  await expect(score).toBeHidden();
  await openCast.click();
  await expect(cast).toBeVisible();
  await expect(stage).toBeHidden();
  await expect(cast.getByRole('combobox', { name: 'Dock Cast panel' })).toBeHidden();

  await openScore.click();
  await expect(score).toBeVisible();
  await expect(cast).toBeHidden();
  const closeScore = switcher.getByRole('button', { name: 'Close Score', exact: true });
  await closeScore.press('Escape');
  await expect(openScore).toBeFocused();
  await expect(score).toBeHidden();
  await expect(stageButton).toHaveAttribute('aria-pressed', 'true');
  await expect(stage).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(stageButton).toBeHidden();
  await expectDefaultDocks(page);
});
