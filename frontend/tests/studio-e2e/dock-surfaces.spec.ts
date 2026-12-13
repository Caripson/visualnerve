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

async function openWindowSection(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Window', exact: true });
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
  const summary = page.getByText(name, { exact: true });
  if (!(await summary.evaluate((element) => element.closest('details')?.open)))
    await summary.click();
  return menu;
}

async function floatingRect(surface: Locator) {
  return surface.evaluate((element) => {
    const body = element.closest('.studio-dock-body')!.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return [rect.x - body.x, rect.y - body.y, rect.width, rect.height].map(Math.round);
  });
}

test('keeps Chart selection tools and pickers usable in a narrow split', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  await stage.getByRole('button', { name: 'Move Stage panel', exact: true }).press('Alt+ArrowLeft');
  await expectBefore(stage, charts, 'x');
  const canvas = charts.locator('.react-flow');
  const node = canvas.locator('.react-flow__node').filter({ hasText: 'Intake' });
  await charts.getByRole('button', { name: 'Fit view', exact: true }).click();
  await node.click();
  const tools = charts.getByRole('group', { name: 'Selection actions', exact: true });
  const divider = page.getByRole('separator', { name: 'Resize Stage and Charts' });
  const normalWidth = (await canvas.boundingBox())!.width;
  await divider.press('End');
  await expect(divider).toHaveAttribute('aria-valuenow', '75');
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeLessThan(normalWidth);

  async function expectInsideCharts(element: Locator) {
    await expect(element).toBeVisible();
    const [viewport, area] = await Promise.all([canvas.boundingBox(), element.boundingBox()]);
    expect(area!.x).toBeGreaterThanOrEqual(viewport!.x);
    expect(area!.x + area!.width).toBeLessThanOrEqual(viewport!.x + viewport!.width);
    expect(area!.y).toBeGreaterThanOrEqual(viewport!.y);
    expect(area!.y + area!.height).toBeLessThanOrEqual(viewport!.y + viewport!.height);
  }

  await expectInsideCharts(tools);
  const chooseColor = tools.getByLabel('Choose color', { exact: true });
  const chooseIcon = tools.getByLabel('Choose icon', { exact: true });
  const colors = tools.locator('.color-picker .picker-panel');
  const icons = tools.locator('.icon-picker');
  await chooseColor.press('Enter');
  await expectInsideCharts(colors);
  await chooseIcon.press('Enter');
  await expect(colors).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 700 });
  await expectInsideCharts(icons);
  const search = icons.getByRole('textbox', { name: 'Search icons', exact: true });
  await expect(search).toBeFocused();
  const viewport = canvas.locator('.react-flow__viewport');
  const view = await viewport.getAttribute('style');
  await icons.hover();
  await page.mouse.wheel(0, 100);
  await expect.poll(() => icons.evaluate((panel) => panel.scrollTop)).toBeGreaterThan(0);
  await expect(viewport).toHaveAttribute('style', view!);
  await search.press('Escape');
  await expect(icons).toBeHidden();
  await expect(chooseIcon).toBeFocused();
  await chooseIcon.press('Enter');
  await icons.getByRole('button', { name: 'Icon: Nature', exact: true }).click();
  await expect(node.locator('[data-area-icon="nature"]')).toBeVisible();

  await divider.press('Home');
  await expect(divider).toHaveAttribute('aria-valuenow', '25');
  await expectInsideCharts(tools);
  await chooseColor.click();
  await colors.getByRole('button', { name: 'Color: Forest', exact: true }).click();
  await expect(chooseColor).toBeFocused();
});

function stageFraming(canvas: Locator) {
  return canvas.evaluate((element) => {
    const surface = element.querySelector('.react-flow__viewport')!;
    const { width, height } = element.getBoundingClientRect();
    const matrix = new DOMMatrixReadOnly(getComputedStyle(surface).transform);
    return {
      center: [
        Math.round((width / 2 - matrix.e) / matrix.a),
        Math.round((height / 2 - matrix.f) / matrix.a),
      ],
      zoom: matrix.a,
    };
  });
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
  await page.getByText('Arrange surfaces', { exact: true }).press('Space');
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

test('cancels the Stage and Charts split resize when the workspace changes bounds', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  await stage.getByRole('button', { name: 'Move Stage panel', exact: true }).press('Alt+ArrowLeft');
  const divider = stage.getByRole('separator', { name: 'Resize Stage and Charts', exact: true });
  const size = (await divider.getAttribute('aria-valuenow'))!;
  const dock = page.locator('.studio-dock-body');
  const originalWidth = (await dock.boundingBox())!.width;
  const bounds = (await divider.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + 54, y, { steps: 4 });
    await expect(divider).not.toHaveAttribute('aria-valuenow', size);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(async () => (await dock.boundingBox())!.width).toBeLessThan(originalWidth);
    await expect(divider).toHaveAttribute('aria-valuenow', size);
    await expect(divider).toBeFocused();
    await page.mouse.move(x + 68, y, { steps: 2 });
    await expect(divider).toHaveAttribute('aria-valuenow', size);
  } finally {
    await page.mouse.up();
  }
  await expect(divider).toHaveAttribute('aria-valuenow', size);

  await divider.press('ArrowRight');
  await expect
    .poll(async () => Number(await divider.getAttribute('aria-valuenow')))
    .toBeGreaterThan(Number(size));
  await expect(divider).toBeFocused();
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
  await expect(placement.locator('option')).toHaveText(['Left', 'Right', 'Floating']);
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

test('floats, moves, resizes and docks Stage and Charts without replacing their canvases', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const body = page.locator('.studio-dock-body');
  const stage = body.locator('.studio-dock-stage');
  const charts = body.locator('.studio-dock-charts');
  const stageTitle = stage.getByRole('heading', { name: 'Stage', exact: true });
  const stageGrip = stage.getByRole('button', { name: 'Move Stage panel', exact: true });
  const chartsGrip = charts.getByRole('button', { name: 'Move Charts panel', exact: true });
  const stageCanvas = stage.locator('.studio-stage-viewport');
  const canvases = [stageCanvas, charts.locator('.react-flow')];
  for (const canvas of canvases)
    await canvas.evaluate((element) => ((element as HTMLElement).dataset.dockProbe = 'original'));

  const sprite = stageCanvas.getByRole('button', {
    name: 'Select sprite Intake front',
    exact: true,
  });
  await sprite.press('Enter');
  const spriteElement = sprite.locator('..');
  await expect(spriteElement).toHaveAttribute('data-selected', 'true');
  await stageGrip.press('Alt+ArrowLeft');
  await expectBefore(stage, charts, 'x');
  const splitWidth = (await charts.boundingBox())!.width;
  await expect.poll(async () => (await stageFraming(stageCanvas)).center).toEqual([310, 160]);
  const fitted = await stageFraming(stageCanvas);
  await stageCanvas.getByRole('button', { name: /^zoom in$/i }).click();
  await expect
    .poll(async () => (await stageFraming(stageCanvas)).zoom)
    .toBeGreaterThan(fitted.zoom);
  const canvasArea = (await stageCanvas.boundingBox())!;
  await page.mouse.move(canvasArea.x + 30, canvasArea.y + 24);
  await page.mouse.down();
  await page.mouse.move(canvasArea.x + 91, canvasArea.y + 46, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await stageFraming(stageCanvas)).center)
    .not.toEqual(fitted.center);
  const manual = await stageFraming(stageCanvas);

  const titleBar = (await stageTitle.boundingBox())!;
  await page.mouse.move(titleBar.x + titleBar.width / 2, titleBar.y + titleBar.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(titleBar.x + titleBar.width / 2, titleBar.y + titleBar.height / 2 + 20);
    const target = body.locator('.studio-dock-surface-float-target');
    await expect(target).toBeVisible();
    const bounds = (await target.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 6 });
  } finally {
    await page.mouse.up();
  }
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect.poll(async () => (await charts.boundingBox())!.width).toBeGreaterThan(splitWidth);
  await expect.poll(() => stageFraming(stageCanvas)).toEqual(manual);

  const stageStart = await floatingRect(stage);
  const floatingTitle = (await stageTitle.boundingBox())!;
  const x = floatingTitle.x + floatingTitle.width / 2;
  const y = floatingTitle.y + floatingTitle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 24, y + 32, { steps: 6 });
  await page.mouse.up();
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect.poll(async () => (await floatingRect(stage))[0]).toBe(stageStart[0] - 24);

  const movedStage = await floatingRect(stage);
  await stageGrip.press('ArrowDown');
  await expect.poll(async () => (await floatingRect(stage))[1]).toBeGreaterThan(movedStage[1]);
  await expect(stageGrip).toBeFocused();
  const stageResize = stage.getByRole('button', {
    name: 'Resize floating Stage panel',
    exact: true,
  });
  await stageResize.press('ArrowRight');
  await expect.poll(async () => (await floatingRect(stage))[2]).toBeGreaterThan(stageStart[2]);
  await expect.poll(() => stageFraming(stageCanvas)).toEqual(manual);

  await openWindowSection(page, 'Arrange surfaces');
  await page
    .getByRole('combobox', { name: 'Charts placement', exact: true })
    .selectOption('floating');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await page.getByRole('button', { name: 'Bring Stage to front', exact: true }).click();
  await expect(stage).toHaveAttribute('data-floating-raised', 'true');
  await openWindowSection(page, 'Arrange surfaces');
  await page.getByRole('button', { name: 'Bring Charts to front', exact: true }).click();
  await expect(charts).toHaveAttribute('data-floating-raised', 'true');
  const chartsStart = await floatingRect(charts);
  await chartsGrip.press('ArrowRight');
  await expect.poll(async () => (await floatingRect(charts))[0]).toBeGreaterThan(chartsStart[0]);
  const chartsResize = charts.getByRole('button', {
    name: 'Resize floating Charts panel',
    exact: true,
  });
  await chartsResize.press('ArrowDown');
  await expect.poll(async () => (await floatingRect(charts))[3]).toBeGreaterThan(chartsStart[3]);

  await stageGrip.press('Alt+ArrowLeft');
  await expect(stage).toHaveAttribute('data-surface-placement', 'left');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  await chartsGrip.press('Alt+ArrowRight');
  await expectBefore(stage, charts, 'x');
  await expect(charts).toHaveAttribute('data-surface-placement', 'right');
  await expect.poll(() => stageFraming(stageCanvas)).toEqual(manual);
  await expect(chartsGrip).toBeFocused();
  await expect(spriteElement).toHaveAttribute('data-selected', 'true');
  for (const canvas of canvases)
    await expect(canvas).toHaveAttribute('data-dock-probe', 'original');
});

for (const target of ['its own canvas', 'Score', 'its canvas in a short workspace']) {
  test(`floats either surface when dropped over ${target}`, async ({ page }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    if (target === 'its canvas in a short workspace')
      await page.setViewportSize({ width: 1440, height: 450 });

    const body = page.locator('.studio-dock-body');
    const bounds = (await body.boundingBox())!;
    const stage = body.locator('.studio-dock-stage');
    const charts = body.locator('.studio-dock-charts');
    await stage
      .getByRole('button', { name: 'Move Stage panel', exact: true })
      .press('Alt+ArrowLeft');
    await expectBefore(stage, charts, 'x');

    for (const [pane, name, side] of [
      [stage, 'Stage', 'Left'],
      [charts, 'Charts', 'Right'],
    ] as const) {
      const title = pane
        .getByRole('heading', { name, exact: true })
        .locator('.studio-dock-surface-title');
      const destination =
        target === 'Score' ? body.getByRole('region', { name: 'Score panel', exact: true }) : pane;
      const header = (await title.boundingBox())!;
      const area = (await destination.boundingBox())!;
      const point = { x: area.x + area.width / 2, y: area.y + area.height * 0.6 };
      await page.mouse.move(header.x + header.width / 2, header.y + header.height / 2);
      await page.mouse.down();
      let previewRect;
      try {
        await page.mouse.move(point.x, point.y, { steps: 8 });
        const preview = body.locator('.studio-dock-float-preview');
        await expect(preview).toBeVisible({ timeout: 2000 });
        previewRect = await floatingRect(preview);
        const [x, y, width, height] = previewRect;
        expect(Math.abs(x - Math.min(point.x - bounds.x - 20, bounds.width - width))).toBeLessThan(
          2,
        );
        expect(
          Math.abs(y - Math.min(point.y - bounds.y - 16, bounds.height - height)),
        ).toBeLessThan(2);
      } finally {
        await page.mouse.up();
      }
      await expect(pane).toHaveAttribute('data-surface-placement', 'floating');
      await expect.poll(() => floatingRect(pane)).toEqual(previewRect);
      await pane
        .getByRole('button', { name: `Move ${name} panel`, exact: true })
        .press(`Alt+Arrow${side}`);
      await expectBefore(stage, charts, 'x');
    }
  });
}

test('moves a floating surface along an edge and docks after re-entering that edge', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const body = page.locator('.studio-dock-body');
  for (const [name, dx] of [
    ['Stage', -100],
    ['Charts', 100],
  ] as const) {
    const pane = body.locator(`.studio-dock-${name.toLowerCase()}`);
    const grip = pane.getByRole('button', { name: `Move ${name} panel`, exact: true });
    const heading = pane.getByRole('heading', { name, exact: true });
    await grip.press('Alt+F');
    for (let step = 0; step < 5; step++) await grip.press('ArrowUp');
    const [x, y, width, height] = await floatingRect(pane);
    expect(y).toBe(0);

    const header = (await heading.boundingBox())!;
    const point = { x: header.x + header.width / 2, y: header.y + header.height / 2 };
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + dx, point.y, { steps: 8 });
    await page.mouse.up();
    await expect(pane).toHaveAttribute('data-surface-placement', 'floating', { timeout: 2000 });
    await expect.poll(() => floatingRect(pane)).toEqual([x + dx, y, width, height]);

    await page.mouse.down();
    await page.mouse.move(point.x + dx, point.y + 110, { steps: 8 });
    await page.mouse.move(point.x + dx, point.y + 8, { steps: 8 });
    await expect(body.locator('[data-dock-zone="top"]')).toHaveAttribute('data-active', 'true');
    await page.mouse.up();
    await expect(pane).toHaveAttribute('data-surface-placement', 'top');
  }
});

test('recovers both floating surfaces from a saved layout after unlock and a compact viewport', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const charts = page.locator('.studio-dock-charts');
  const menu = await openWindowSection(page, 'Arrange surfaces');
  await page
    .getByRole('combobox', { name: 'Stage placement', exact: true })
    .selectOption('floating');
  await menu.press('Escape');
  await charts.getByRole('button', { name: 'Move Charts panel', exact: true }).press('Alt+F');
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  const saved = [await floatingRect(stage), await floatingRect(charts)];

  await openWindowSection(page, 'Layout sets');
  await page.getByRole('button', { name: 'Save current layout', exact: true }).click();
  await page.getByRole('textbox', { name: 'Layout name', exact: true }).fill('Two floating views');
  await page.getByRole('button', { name: 'Save layout', exact: true }).click();
  const picker = page.getByRole('combobox', { name: 'Layout', exact: true });
  await expect(picker).toContainText('Two floating views');
  await page.getByRole('button', { name: 'Reset panels', exact: true }).click();
  await expectBefore(charts, stage, 'x');

  await openWindowSection(page, 'Layout sets');
  await picker.selectOption({ label: 'Two floating views' });
  await page.getByRole('button', { name: 'Apply layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  expect([await floatingRect(stage), await floatingRect(charts)]).toEqual(saved);

  const stageResize = stage.getByRole('button', {
    name: 'Resize floating Stage panel',
    exact: true,
  });
  const resizeBox = (await stageResize.boundingBox())!;
  const resizeX = resizeBox.x + resizeBox.width / 2;
  const resizeY = resizeBox.y + resizeBox.height / 2;
  await page.mouse.move(resizeX, resizeY);
  await page.mouse.down();
  try {
    await page.mouse.move(resizeX + 20, resizeY + 20, { steps: 4 });
    await expect.poll(async () => (await floatingRect(stage))[2]).toBeGreaterThan(saved[0][2]);
    await page.setViewportSize({ width: 650, height: 850 });
    await expect(stageResize).toHaveCount(0);
    await page.mouse.move(8, 3);
  } finally {
    await page.mouse.up();
  }
  const switcher = page.getByRole('navigation', { name: 'Studio panels', exact: true });
  await switcher.getByRole('button', { name: 'Charts', exact: true }).click();
  await expect(charts).toBeVisible();
  await expect(stage).toBeHidden();
  await expect(charts).not.toHaveAttribute('data-surface-placement', 'floating');
  await switcher.getByRole('button', { name: 'Stage', exact: true }).click();
  await expect(stage).toBeVisible();
  await expect(charts).toBeHidden();
  await expect(stage).not.toHaveAttribute('data-surface-placement', 'floating');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  expect([await floatingRect(stage), await floatingRect(charts)]).toEqual(saved);

  const stageTitle = stage.getByRole('heading', { name: 'Stage', exact: true });
  const titleBox = (await stageTitle.boundingBox())!;
  const titleX = titleBox.x + titleBox.width / 2;
  const titleY = titleBox.y + titleBox.height / 2;
  await page.mouse.move(titleX, titleY);
  await page.mouse.down();
  await page.mouse.move(titleX - 24, titleY + 32, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await floatingRect(stage))[0]).toBe(saved[0][0] - 24);
  const movedStage = await floatingRect(stage);

  await charts
    .getByRole('button', { name: 'Move Charts panel', exact: true })
    .press('Alt+ArrowLeft');
  await expect(charts).toHaveAttribute('data-surface-placement', 'left');
  await menu.click();
  await page.getByRole('button', { name: 'Close Stage', exact: true }).click();
  await expect(stage).toBeHidden();
  await expect(charts).toBeVisible();
  await openWindowSection(page, 'Arrange surfaces');
  await expect(page.getByRole('combobox', { name: 'Stage placement', exact: true })).toHaveValue(
    'floating',
  );
  await expect(
    page.getByRole('slider', { name: 'Stage split percentage', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Open Stage', exact: true }).click();
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(stage).toBeVisible();
  expect(await floatingRect(stage)).toEqual(movedStage);
});

test('keeps keyboard focus visible behind a floating Studio panel', async ({
  page,
  browserName,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const select = stage.getByRole('button', { name: 'Select and move', exact: true });
  const rectangle = stage.getByRole('button', { name: 'Draw rectangle', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const scoreDock = score.getByRole('combobox', { name: 'Dock Score panel', exact: true });
  await scoreDock.selectOption('floating');
  const scoreGrip = score.getByRole('button', { name: 'Move floating Score panel', exact: true });

  const previous = (await select.boundingBox())!;
  const tool = (await rectangle.boundingBox())!;
  const panel = (await score.boundingBox())!;
  const grip = (await scoreGrip.boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  const left = tool.x + tool.width / 2 - panel.width * 0.65;
  const top = (previous.y + previous.height + tool.y) / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + left - panel.x, y + top - panel.y, { steps: 10 });
  await page.mouse.up();
  await expect(score).toHaveAttribute('data-dock', 'floating');

  const centerHit = (locator: Locator) =>
    locator.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      if (element.contains(hit)) return 'control';
      return hit?.closest('[aria-label="Score panel"]')?.getAttribute('aria-label');
    });
  const expectKeyboardReveal = async (before: Locator, covered: Locator) => {
    await expect.poll(() => centerHit(covered)).toBe('Score panel');
    await before.focus();
    // macOS WebKit uses Option+Tab to include buttons in sequential focus navigation.
    await page.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(covered).toBeFocused();
    await expect(covered.and(page.locator(':focus-visible'))).toHaveCount(1);
    await expect.poll(() => centerHit(covered)).toBe('control');
  };

  await select.click();
  await expectKeyboardReveal(select, rectangle);
  await page.keyboard.press('Enter');
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true');
  const position = await floatingRect(score);

  await scoreGrip.press('Tab');
  await expect(scoreDock).toBeFocused();
  await expect.poll(() => centerHit(scoreDock)).toBe('control');
  await expect.poll(() => centerHit(rectangle)).toBe('Score panel');
  expect(await floatingRect(score)).toEqual(position);

  await scoreGrip.press('Shift+ArrowUp');
  await scoreGrip.press('Shift+ArrowUp');
  const charts = page.locator('.studio-dock-charts');
  const chartsGrip = charts.getByRole('button', { name: 'Move Charts panel', exact: true });
  const expandCharts = charts.getByRole('button', { name: 'Maximize Charts panel', exact: true });
  await expectKeyboardReveal(chartsGrip, expandCharts);
  await scoreGrip.press('Tab');
  await expect(scoreDock).toBeFocused();
  await expect.poll(() => centerHit(expandCharts)).toBe('Score panel');
});

test('restores explicit floating foreground without saving a temporary pointer raise', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const charts = page.locator('.studio-dock-charts');
  const stageTitle = stage.getByRole('heading', { name: 'Stage', exact: true });
  for (const name of ['Charts', 'Stage']) {
    await openWindowSection(page, 'Arrange surfaces');
    await page
      .getByRole('combobox', { name: `${name} placement`, exact: true })
      .selectOption('floating');
  }
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');

  const overlapWith = (selector: string, name: string) => () =>
    charts.evaluate(
      (chartsPane, { selector, name }) => {
        const otherPane = chartsPane.closest('.studio-dock-body')!.querySelector(selector)!;
        const other = otherPane.getBoundingClientRect();
        const charts = chartsPane.getBoundingClientRect();
        const left = Math.max(other.left, charts.left);
        const top = Math.max(other.top, charts.top);
        const right = Math.min(other.right, charts.right);
        const bottom = Math.min(other.bottom, charts.bottom);
        if (left >= right || top >= bottom) return;
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        if (chartsPane.contains(hit)) return 'Charts';
        if (otherPane.contains(hit)) return name;
      },
      { selector, name },
    );
  const overlapTarget = overlapWith('.studio-dock-stage', 'Stage');
  await expect.poll(overlapTarget).toBe('Stage');
  await openWindowSection(page, 'Arrange surfaces');
  await page.getByRole('button', { name: 'Bring Charts to front', exact: true }).click();
  await expect.poll(overlapTarget).toBe('Charts');

  await stageTitle.click();
  await expect.poll(overlapTarget).toBe('Stage');
  const name = 'Charts in front';
  await openWindowSection(page, 'Layout sets');
  await page.getByRole('button', { name: 'Save current layout', exact: true }).click();
  await page.getByRole('textbox', { name: 'Layout name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save layout', exact: true }).click();
  const picker = page.getByRole('combobox', { name: 'Layout', exact: true });
  await expect(picker).toContainText(name);
  await page.getByRole('button', { name: 'Reset panels', exact: true }).click();
  await expectBefore(charts, stage, 'x');
  await openWindowSection(page, 'Layout sets');
  await picker.selectOption({ label: name });
  await page.getByRole('button', { name: 'Apply layout', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  await expect.poll(overlapTarget).toBe('Charts');

  await stageTitle.click();
  await expect.poll(overlapTarget).toBe('Stage');
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(charts).toHaveAttribute('data-surface-placement', 'floating');
  await expect.poll(overlapTarget).toBe('Charts');

  await test.step('brings a single utility ahead of the saved Charts foreground', async () => {
    const arrange = () => openWindowSection(page, 'Arrange panels');
    await arrange();
    await page.getByRole('combobox', { name: 'Panel to arrange', exact: true }).selectOption({
      label: 'Inspector',
    });
    await page
      .getByRole('combobox', { name: 'Panel placement', exact: true })
      .selectOption('floating');
    const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
    await expect(inspector).toHaveAttribute('data-dock', 'floating');
    await openWindowSection(page, 'Arrange surfaces');
    await page.getByRole('button', { name: 'Bring Charts to front', exact: true }).click();
    const overlapInspector = overlapWith(
      '.studio-dock-panel[aria-label="Inspector panel"]',
      'Inspector',
    );
    await expect.poll(overlapInspector).toBe('Charts');
    await arrange();
    const front = page.getByRole('button', { name: 'Bring panel to front', exact: true });
    await expect(front).toHaveAttribute('title', 'Bring panel to front');
    await expect(front).toHaveText('');
    await expect(front.locator('svg[aria-hidden="true"]')).toBeVisible();
    await front.click();
    await expect.poll(overlapInspector).toBe('Inspector');
  });
});

test('maximizes Stage and Charts inside Studio and restores the original surfaces and focus', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();

  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  const stage = studio.locator('.studio-dock-stage');
  const charts = studio.locator('.studio-dock-charts');
  const stageCanvas = stage.locator('.studio-stage-viewport');
  const canvases = [stageCanvas, charts.locator('.react-flow')];
  for (const canvas of canvases)
    await canvas.evaluate((element) => ((element as HTMLElement).dataset.dockProbe = 'original'));

  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const span = score.getByRole('button', { name: /^Intake front,/ });
  await span.press('Enter');
  const selected = stageCanvas.locator('[data-sprite-id][data-selected="true"]');
  const selectedId = await selected.getAttribute('data-sprite-id');
  const stageGrip = stage.getByRole('button', { name: 'Move Stage panel', exact: true });
  await stageGrip.press('Alt+ArrowLeft');
  await expectBefore(stage, charts, 'x');
  const split = [await floatingRect(stage), await floatingRect(charts)];
  await stageGrip.press('Alt+F');
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  const floated = [await floatingRect(stage), await floatingRect(charts)];

  const maximizeStage = stage.getByRole('button', { name: 'Maximize Stage panel', exact: true });
  await maximizeStage.press('Enter');
  await expect(stage).toHaveAttribute('data-expanded', 'true');
  await expect(charts).toBeHidden();
  await expect(score).toBeHidden();
  await expect(
    stage.getByRole('button', { name: 'Restore Stage panel', exact: true }),
  ).toBeFocused();
  await expect.poll(async () => (await floatingRect(stage))[2]).toBeGreaterThan(floated[0][2]);
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(studio).not.toHaveAttribute('data-studio-fullscreen', 'stage');
  await expect(selected).toHaveAttribute('data-sprite-id', selectedId!);

  const stageFullscreen = stage.getByRole('button', { name: 'Stage fullscreen', exact: true });
  await stageFullscreen.click();
  await expect(studio).toHaveAttribute('data-studio-fullscreen', 'stage');
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(stage).not.toHaveAttribute('data-expanded', 'true');
  await studio.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect(stage).toHaveAttribute('data-expanded', 'true');
  await expect(stageFullscreen).toBeFocused();

  await stageCanvas.getByRole('button', { name: /^zoom in$/i }).press('Escape');
  await expect(stage).not.toHaveAttribute('data-expanded', 'true');
  await expect(charts).toBeVisible();
  await expect(maximizeStage).toBeFocused();
  expect([await floatingRect(stage), await floatingRect(charts)]).toEqual(floated);

  const menu = await openWindowSection(page, 'Arrange surfaces');
  const maximizeCharts = page.getByRole('button', { name: 'Maximize Charts', exact: true });
  await maximizeCharts.click();
  await expect(charts).toHaveAttribute('data-expanded', 'true');
  await expect(stage).toBeHidden();
  const restoreCharts = charts.getByRole('button', { name: 'Restore Charts panel', exact: true });
  await expect(restoreCharts).toBeFocused();
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await restoreCharts.press('Escape');
  await expect(menu).toBeFocused();
  await expect(span).toHaveAttribute('aria-pressed', 'true');
  await expect(selected).toHaveAttribute('data-sprite-id', selectedId!);
  for (const canvas of canvases)
    await expect(canvas).toHaveAttribute('data-dock-probe', 'original');

  await openWindowSection(page, 'Arrange surfaces');
  await maximizeCharts.click();
  await openWindowSection(page, 'Arrange surfaces');
  await page.getByRole('button', { name: 'Restore Charts', exact: true }).click();
  await expect(charts).not.toHaveAttribute('data-expanded', 'true');
  expect([await floatingRect(stage), await floatingRect(charts)]).toEqual(floated);

  await maximizeStage.press('Enter');
  await expect(stage).toHaveAttribute('data-expanded', 'true');
  await stage.getByRole('button', { name: 'Stage settings', exact: true }).click();
  await expect(stage).not.toHaveAttribute('data-expanded', 'true');
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  expect(await floatingRect(stage)).toEqual(floated[0]);
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await expect(inspector.getByLabel('Frame width (px)', { exact: true })).toBeVisible();
  await expect(inspector).toBeFocused();

  await openWindowSection(page, 'Arrange surfaces');
  await maximizeCharts.click();
  await expect(charts).toHaveAttribute('data-expanded', 'true');
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(stage).toHaveAttribute('data-surface-placement', 'floating');
  await expect(charts).not.toHaveAttribute('data-expanded', 'true');
  expect([await floatingRect(stage), await floatingRect(charts)]).toEqual(floated);
  await stageGrip.press('Alt+ArrowLeft');
  await expectBefore(stage, charts, 'x');
  expect([await floatingRect(stage), await floatingRect(charts)]).toEqual(split);
});

test('opens Window from the workspace with Alt+W and returns keyboard focus', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const zoom = stage.getByRole('button', { name: /^zoom in$/i });
  const menu = page.getByRole('button', { name: 'Window', exact: true });
  const menuItems = page.locator('.studio-dock-window-menu');
  const chartsOption = menuItems.getByRole('button', { name: 'Close Charts', exact: true });
  await zoom.focus();
  await page.keyboard.press('Alt+w');
  await expect(menu).toHaveAttribute('aria-keyshortcuts', 'Alt+W');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(menu).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(chartsOption).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(menu).toBeFocused();
  const arrangePanels = menuItems.getByText('Arrange panels', { exact: true });
  await arrangePanels.focus();
  await page.keyboard.press('Tab');
  await expect(menuItems.getByText('Arrange surfaces', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(zoom).toBeFocused();

  const sprite = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  await sprite.focus();
  await page.keyboard.press('Alt+w');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(sprite).toBeFocused();

  await zoom.focus();
  await page.setViewportSize({ width: 390, height: 844 });
  const compactWindow = page.locator('.studio-compact-menu-bar').getByRole('button', {
    name: 'Window',
    exact: true,
  });
  await expect(compactWindow).toBeVisible();
  await expect(zoom).toBeFocused();
  await page.keyboard.press('Alt+w');
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'true');
  await expect(compactWindow).toBeFocused();
  await page.keyboard.press('Alt+w');
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'false');
  await expect(zoom).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  const stageGrip = stage.getByRole('button', { name: 'Move Stage panel', exact: true });
  await stageGrip.focus();
  await page.keyboard.press('Alt+w');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(stageGrip).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'false');
  await expect(compactWindow).toBeFocused();
});

test('keeps Window keyboard focus between compact and desktop Studio layouts', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

  const stage = page.locator('.studio-dock-stage');
  const compactWindow = page.locator('.studio-compact-menu-bar').getByRole('button', {
    name: 'Window',
    exact: true,
  });
  const desktopWindow = page.locator('.studio-top-menu').getByRole('button', {
    name: 'Window',
    exact: true,
  });
  await expect(desktopWindow).toBeVisible();
  await stage.getByRole('button', { name: 'Maximize Stage panel', exact: true }).press('Enter');
  const restore = stage.getByRole('button', { name: 'Restore Stage panel', exact: true });
  await expect(restore).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(compactWindow).toBeVisible();
  await expect(restore).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(stage).not.toHaveAttribute('data-expanded', 'true');
  await expect(compactWindow).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(desktopWindow).toBeVisible();
  await expect(desktopWindow).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(desktopWindow).toHaveAttribute('aria-expanded', 'true');
  const chartsOption = page.locator('.studio-dock-window-menu').getByRole('button', {
    name: /^(Open|Close) Charts$/,
  });
  await chartsOption.focus();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'true');
  await expect(chartsOption).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'false');
  await expect(compactWindow).toBeFocused();

  const brand = page.locator('a.site-brand');
  await brand.focus();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(desktopWindow).toBeVisible();
  await expect(brand).toBeFocused();

  await desktopWindow.press('Enter');
  await page.getByText('Arrange surfaces', { exact: true }).press('Enter');
  const stagePlacement = page.getByRole('combobox', { name: 'Stage placement', exact: true });
  await stagePlacement.focus();
  await expect(stagePlacement).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(stagePlacement).toBeHidden();
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'true');
  await expect(compactWindow).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(compactWindow).toHaveAttribute('aria-expanded', 'false');
  await expect(compactWindow).toBeFocused();
});

test.describe('Studio surface touch', () => {
  test.use({ hasTouch: true });

  test('moves Stage by its title with a touch drag', async ({ browserName, context, page }) => {
    test.skip(browserName !== 'chromium', 'Touch drag dispatch uses Chromium CDP.');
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
