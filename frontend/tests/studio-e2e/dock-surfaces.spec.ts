import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';

async function dragSurface(
  page: Page,
  handle: Locator,
  target:
    | { edge: 'top' | 'left' }
    | { surface: 'stage' | 'charts'; pane: Locator; title?: Locator; blankTitle?: boolean },
) {
  const body = page.locator('.studio-dock-body');
  const destination = 'edge' in target ? body : (target.title ?? target.pane);
  const [grip, area] = await Promise.all([handle.boundingBox(), destination.boundingBox()]);
  expect(grip).not.toBeNull();
  expect(area).not.toBeNull();
  const dropPoint = {
    x: area!.x + ('edge' in target && target.edge === 'left' ? 8 : area!.width / 2),
    y: area!.y + ('edge' in target && target.edge === 'top' ? 8 : area!.height / 2),
  };
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(dropPoint.x, dropPoint.y, { steps: 12 });
    if ('edge' in target) {
      const marker = body.locator(`[data-dock-zone="${target.edge}"] span`);
      await expect(marker).toBeVisible();
      const label = (await marker.boundingBox())!;
      await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2);
      await expect(body.locator(`[data-dock-zone="${target.edge}"]`)).toHaveAttribute(
        'data-active',
        'true',
      );
    } else {
      if (target.title) {
        const topZone = body.locator('[data-dock-zone="top"]');
        await expect(topZone).toBeVisible();
        const bounds = (await topZone.boundingBox())!;
        expect(dropPoint.x).toBeGreaterThan(bounds.x);
        expect(dropPoint.x).toBeLessThan(bounds.x + bounds.width);
        expect(dropPoint.y).toBeGreaterThan(bounds.y);
        expect(dropPoint.y).toBeLessThan(bounds.y + bounds.height);
        if (target.blankTitle) {
          expect(
            await page.evaluate(({ x, y }) => {
              const hit = document.elementFromPoint(x, y);
              return (
                !!hit?.closest('.studio-dock-surface-header') &&
                !hit.closest('.studio-dock-surface-title, button')
              );
            }, dropPoint),
          ).toBe(true);
        }
        await expect(topZone).toHaveAttribute('data-active', 'false');
      }
      await expect(target.pane.locator(`[data-surface-drop="${target.surface}"]`)).toBeVisible();
    }
  } finally {
    await page.mouse.up();
  }
  await expect(body.locator('.studio-dock-drop-zones, .studio-dock-surface-drop')).toHaveCount(0);
}

async function expectBefore(first: Locator, second: Locator, axis: 'x' | 'y') {
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all([first.boundingBox(), second.boundingBox()]);
      if (!a || !b) return Infinity;
      return a[axis] + (axis === 'x' ? a.width : a.height) - b[axis];
    })
    .toBeLessThanOrEqual(1);
}

test('docks Stage and Charts by their titles and resizes and restores the split', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();

  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const chartsGrip = charts.getByRole('button', { name: 'Move Charts panel', exact: true });
  const stageTitle = stage.getByRole('heading', { name: 'Stage', exact: true });
  const chartsTitle = charts.getByRole('heading', { name: 'Charts', exact: true });
  const stageTitleText = stageTitle.locator('.studio-dock-surface-title');
  const chartsTitleText = chartsTitle.locator('.studio-dock-surface-title');
  const divider = stage.getByRole('separator', { name: 'Resize Stage and Charts' });
  const stageCanvas = stage.locator('.studio-stage-viewport');
  const chartsCanvas = charts.locator('.react-flow');
  await expectBefore(charts, stage, 'x');
  for (const canvas of [stageCanvas, chartsCanvas]) {
    await canvas.evaluate((element) => {
      (element as HTMLElement).dataset.dockProbe = 'original';
    });
  }

  const preview = stage.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await preview.click();
  await expect(preview).toHaveAttribute('aria-pressed', 'false');

  await dragSurface(page, chartsTitleText, {
    surface: 'stage',
    pane: stage,
    title: stageTitleText,
  });
  await expectBefore(stage, charts, 'x');
  await dragSurface(page, stageTitleText, {
    surface: 'charts',
    pane: charts,
    title: chartsTitleText,
  });
  await expectBefore(charts, stage, 'x');

  await dragSurface(page, stageTitle, {
    surface: 'charts',
    pane: charts,
    title: chartsTitle,
    blankTitle: true,
  });
  await expectBefore(stage, charts, 'x');
  await dragSurface(page, chartsTitle, {
    surface: 'stage',
    pane: stage,
    title: stageTitle,
    blankTitle: true,
  });
  await expectBefore(charts, stage, 'x');

  await dragSurface(page, stageTitle, { surface: 'charts', pane: charts });
  await expectBefore(stage, charts, 'x');
  await dragSurface(page, chartsTitle, { surface: 'stage', pane: stage });
  await expectBefore(charts, stage, 'x');

  await dragSurface(page, stageTitle, { edge: 'top' });
  await expectBefore(stage, charts, 'y');
  await expect(divider).toHaveAttribute('aria-orientation', 'horizontal');
  const initialHeight = (await stage.boundingBox())!.height;
  const grip = (await divider.boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x, y + 60, { steps: 6 });
    await expect
      .poll(async () => (await stage.boundingBox())!.height)
      .toBeGreaterThan(initialHeight);
  } finally {
    await page.mouse.up();
  }
  await expect.poll(async () => (await stage.boundingBox())!.height).toBeGreaterThan(initialHeight);

  await dragSurface(page, chartsTitle, { edge: 'left' });
  await expectBefore(charts, stage, 'x');
  await expect(divider).toHaveAttribute('aria-orientation', 'vertical');
  const initialWidth = (await stage.boundingBox())!.width;
  await divider.press('ArrowLeft');
  await expect.poll(async () => (await stage.boundingBox())!.width).toBeGreaterThan(initialWidth);
  await chartsGrip.press('Alt+ArrowDown');
  await expectBefore(stage, charts, 'y');
  await expect(chartsGrip).toBeFocused();

  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.press('Enter');
  await page.getByText('Arrange surfaces', { exact: true }).press('Enter');
  const placement = page.getByRole('combobox', { name: 'Stage placement', exact: true });
  const size = page.getByRole('slider', { name: 'Stage split percentage', exact: true });
  await expect(placement).toHaveValue('top');
  await placement.selectOption('bottom');
  const originalHeight = (await stage.boundingBox())!.height;
  await size.press('End');
  await expect(size).toHaveValue('75');
  await window.press('Escape');
  await expectBefore(charts, stage, 'y');
  await expect
    .poll(async () => (await stage.boundingBox())!.height)
    .toBeGreaterThan(originalHeight);
  await expect(stageCanvas).toHaveAttribute('data-dock-probe', 'original');
  await expect(chartsCanvas).toHaveAttribute('data-dock-probe', 'original');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expectBefore(charts, stage, 'y');
  await window.press('Enter');
  await page.getByText('Arrange surfaces', { exact: true }).press('Enter');
  await expect(size).toHaveValue('75');
});

test('opens the other surface when docking a solo view and keeps that split across viewport sizes', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const chartsTitle = charts.getByRole('heading', { name: 'Charts', exact: true });
  const stageTitle = stage.getByRole('heading', { name: 'Stage', exact: true });
  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.click();
  await page.getByRole('button', { name: 'Close Stage', exact: true }).click();
  await expect(stage).toBeHidden();
  await dragSurface(page, chartsTitle, { edge: 'left' });
  await expectBefore(charts, stage, 'x');

  await window.click();
  await page.getByRole('button', { name: 'Close Charts', exact: true }).click();
  await expect(charts).toBeHidden();
  await dragSurface(page, stageTitle, { edge: 'top' });
  await expectBefore(stage, charts, 'y');

  await page.setViewportSize({ width: 650, height: 850 });
  const switcher = page.getByRole('navigation', { name: 'Studio panels', exact: true });
  await switcher.getByRole('button', { name: 'Charts', exact: true }).click();
  await expect(chartsTitle).toBeVisible();
  await expect(stage).toBeHidden();
  await expect(charts.getByRole('button', { name: 'Move Charts panel' })).toHaveCount(0);
  await switcher.getByRole('button', { name: 'Stage', exact: true }).click();
  await expect(stageTitle).toBeVisible();
  await expect(charts).toBeHidden();
  await expect(stage.getByRole('button', { name: 'Move Stage panel' })).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectBefore(stage, charts, 'y');
});

test('moves both surfaces by their titles in a wide, short workspace', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const chartsTitle = charts.getByRole('heading', { name: 'Charts', exact: true });
  const stageTitle = stage.getByRole('heading', { name: 'Stage', exact: true });
  const chartsTitleText = chartsTitle.locator('.studio-dock-surface-title');
  const stageTitleText = stageTitle.locator('.studio-dock-surface-title');

  await page.setViewportSize({ width: 1440, height: 450 });
  await expectBefore(charts, stage, 'x');
  await dragSurface(page, stageTitleText, { edge: 'left' });
  await expectBefore(stage, charts, 'x');

  await dragSurface(page, chartsTitleText, { surface: 'stage', pane: stage });
  await expectBefore(charts, stage, 'x');

  await page.setViewportSize({ width: 1440, height: 900 });
  const stageGrip = stage.getByRole('button', { name: 'Move Stage panel', exact: true });
  await expect(stageGrip).toHaveAttribute('aria-keyshortcuts', /Alt\+ArrowUp/);
  await stageGrip.press('Alt+ArrowUp');
  await expectBefore(stage, charts, 'y');

  await page.setViewportSize({ width: 1440, height: 450 });
  await expectBefore(stage, charts, 'x');
  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.click();
  await page.getByText('Arrange surfaces', { exact: true }).click();
  const placement = page.getByRole('combobox', { name: 'Stage placement', exact: true });
  await expect(placement).toHaveValue('left');
  await expect(placement.locator('option')).toHaveText(['Left', 'Right']);
  await window.press('Escape');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expectBefore(stage, charts, 'y');
});

test('swaps both surfaces by their titles at 950px with the sidebar open', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const chartsTitle = charts.locator('.studio-dock-surface-title');
  const stageTitle = stage.locator('.studio-dock-surface-title');
  const canvases = [charts.locator('.react-flow'), stage.locator('.studio-stage-viewport')];
  for (const canvas of canvases) {
    await canvas.evaluate((element) => {
      (element as HTMLElement).dataset.dockProbe = 'original';
    });
  }

  await page.setViewportSize({ width: 950, height: 900 });
  await expect(page.locator('.sidebar')).toBeVisible();
  await expectBefore(charts, stage, 'x');
  await dragSurface(page, stageTitle, { surface: 'charts', pane: charts });
  await expectBefore(stage, charts, 'x');
  await dragSurface(page, chartsTitle, { surface: 'stage', pane: stage });
  await expectBefore(charts, stage, 'x');

  for (const canvas of canvases)
    await expect(canvas).toHaveAttribute('data-dock-probe', 'original');
});

test.describe('Studio surface touch', () => {
  test.use({ hasTouch: true });

  test('moves Stage by its title with a touch drag', async ({ context, page }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

    const stage = page.locator('.studio-dock-stage');
    const charts = page.locator('.studio-dock-charts');
    const heading = stage.getByRole('heading', { name: 'Stage', exact: true });
    const body = page.locator('.studio-dock-body');
    const [bar, area] = await Promise.all([heading.boundingBox(), body.boundingBox()]);
    expect(bar).not.toBeNull();
    expect(area).not.toBeNull();

    const client = await context.newCDPSession(page);
    const from = { x: bar!.x + bar!.width / 2, y: bar!.y + bar!.height / 2 };
    const to = { x: area!.x + area!.width / 2, y: area!.y + 8 };
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    try {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
      const marker = body.locator('[data-dock-zone="top"] span');
      await expect(marker).toBeVisible();
      const label = (await marker.boundingBox())!;
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: label.x + label.width / 2, y: label.y + label.height / 2 }],
      });
      await expect(body.locator('[data-dock-zone="top"]')).toHaveAttribute('data-active', 'true');
    } finally {
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await expectBefore(stage, charts, 'y');
  });
});
