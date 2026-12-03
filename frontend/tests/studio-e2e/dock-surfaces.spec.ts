import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';

async function dragToEdge(page: Page, handle: Locator, edge: 'top' | 'left') {
  const body = page.locator('.studio-dock-body');
  const [grip, area] = await Promise.all([handle.boundingBox(), body.boundingBox()]);
  expect(grip).not.toBeNull();
  expect(area).not.toBeNull();
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(
      area!.x + (edge === 'left' ? 8 : area!.width / 2),
      area!.y + (edge === 'top' ? 8 : area!.height / 2),
      { steps: 12 },
    );
    await expect(body.locator(`[data-dock-zone="${edge}"]`)).toHaveAttribute('data-active', 'true');
  } finally {
    await page.mouse.up();
  }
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

test('docks both Stage and Charts with a grip or keyboard and restores their placement', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();

  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const stageGrip = stage.getByRole('button', { name: 'Move Stage panel', exact: true });
  const chartsGrip = charts.getByRole('button', { name: 'Move Charts panel', exact: true });
  const stageCanvas = stage.locator('.studio-stage-viewport');
  const chartsCanvas = charts.locator('.react-flow');
  await expectBefore(charts, stage, 'x');
  for (const canvas of [stageCanvas, chartsCanvas]) {
    await canvas.evaluate((element) => {
      (element as HTMLElement).dataset.dockProbe = 'original';
    });
  }

  await dragToEdge(page, stageGrip, 'top');
  await expectBefore(stage, charts, 'y');
  await dragToEdge(page, chartsGrip, 'left');
  await expectBefore(charts, stage, 'x');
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
