import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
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

async function groupCodeWithScore(page: Page) {
  await windowButton(page).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  await arrange(page, 'Code');
  await page.getByRole('combobox', { name: 'Tab with panel' }).selectOption({ label: 'Score' });
  await windowButton(page).press('Escape');
}

function plainHeaderPoint(header: Locator) {
  return header.evaluate((element) => {
    const box = element.getBoundingClientRect();
    for (const y of [box.top + 18, box.top + 10, box.bottom - 3]) {
      for (const offset of [0.5, 0.25, 0.75]) {
        const x = box.left + box.width * offset;
        if (document.elementFromPoint(x, y) === element) return { x, y };
      }
    }
    throw new Error('Expected an exposed area of the group header.');
  });
}

async function moveAlongTopAndDock(page: Page, target: Locator) {
  const dock = page.locator('.studio-dock-body');
  const header = target.locator('.studio-dock-panel-header').first();
  const top = dock.locator('[data-dock-zone="top"]');
  const body = (await dock.boundingBox())!;
  const edgeDepth = Math.min(56, body.height * 0.2);
  const initial = (await target.boundingBox())!;
  const from = await plainHeaderPoint(header);
  expect(from.y).toBeLessThan(body.y + edgeDepth);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  try {
    await page.mouse.move(from.x + 80, from.y, { steps: 10 });
    await expect(top).toHaveAttribute('data-active', 'false');
    expect((await target.boundingBox())!.x).toBeCloseTo(initial.x + 80, 0);
  } finally {
    await page.mouse.up();
  }
  await expect(target).toHaveAttribute('data-dock', 'floating');
  expect((await target.boundingBox())!.x).toBeCloseTo(initial.x + 80, 0);

  const moved = await plainHeaderPoint(header);
  await page.mouse.move(moved.x, moved.y);
  await page.mouse.down();
  try {
    await page.mouse.move(moved.x + 30, body.y + edgeDepth + 30, { steps: 10 });
    await expect(top).toHaveAttribute('data-active', 'false');
    await page.mouse.move(moved.x + 30, moved.y, { steps: 10 });
    await expect(top).toHaveAttribute('data-active', 'true');
  } finally {
    await page.mouse.up();
  }
  await expect(target).toHaveAttribute('data-dock', 'top');
}

test('moves a floating utility panel along the top edge and docks after re-entering', async ({
  page,
}) => {
  await openStudio(page);
  const inspector = panel(page, 'Inspector');
  await inspector.getByRole('combobox', { name: 'Dock Inspector panel' }).selectOption('floating');
  await expect(inspector).toHaveAttribute('data-dock', 'floating');
  await moveAlongTopAndDock(page, inspector);
  await expect(
    inspector.getByRole('button', { name: 'Move Inspector panel', exact: true }),
  ).toBeFocused();
});

test('moves a floating tab group along the top edge and docks both tabs after re-entering', async ({
  page,
}) => {
  await openStudio(page);
  await groupCodeWithScore(page);
  const code = panel(page, 'Code');
  const frame = code.getByLabel('Frame for code', { exact: true });
  await frame.fill('17');
  const dockedGrip = code.getByRole('button', { name: 'Move Code panel', exact: true });
  await dockedGrip.focus();
  await dockedGrip.dispatchEvent('keydown', {
    key: 'Ï',
    code: 'KeyF',
    altKey: true,
    shiftKey: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(code).toHaveAttribute('data-dock', 'floating');
  const grip = code.getByRole('button', { name: 'Move floating Code panel', exact: true });
  await expect(grip).toBeFocused();
  for (let move = 0; move < 4; move++) await grip.press('Shift+ArrowUp');
  await moveAlongTopAndDock(page, code);
  await expect(frame).toHaveValue('17');
  const codeTab = code.getByRole('tab', { name: 'Code', exact: true });
  await expect(codeTab).toHaveAttribute('aria-selected', 'true');
  await codeTab.press('ArrowLeft');
  await expect(panel(page, 'Score')).toHaveAttribute('data-dock', 'top');
});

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
  await expect(code.getByRole('button', { name: 'Move tab group', exact: true })).toBeHidden();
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
  const moveUp = page.getByRole('button', { name: 'Move panel up', exact: true });
  await moveUp.press('Enter');
  await expect(moveUp).toBeDisabled();
  await expect(moveUp).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(windowButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(windowButton(page)).toBeFocused();
  expect((await code.boundingBox())!.y).toBeLessThan((await inspector.boundingBox())!.y);

  const tabs = page.getByRole('tablist', { name: 'Grouped panels', exact: true }).getByRole('tab');
  await expect(tabs).toHaveText(['Score', 'Code']);
  await codeTab.press('Shift+ArrowLeft');
  await expect(tabs).toHaveText(['Code', 'Score']);
  await expect(codeTab).toBeFocused();
  await expect(codeTab).toHaveAttribute('aria-selected', 'true');
  await expect(input).toHaveAttribute('data-dock-probe', 'original');
  await expect(input).toHaveValue('17');
  await codeTab.press('Shift+ArrowLeft');
  await expect(tabs).toHaveText(['Code', 'Score']);
  await codeTab.press('End');
  await expect(scoreTab).toBeFocused();
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(tabs).toHaveText(['Code', 'Score']);
  await expect(scoreTab).toHaveAttribute('aria-selected', 'true');
  expect((await score.boundingBox())!.y).toBeLessThan((await inspector.boundingBox())!.y);
});

test('drags a tab group from its header and moves a single tab from its grip', async ({ page }) => {
  await openStudio(page);
  await groupCodeWithScore(page);

  const score = panel(page, 'Score');
  const code = panel(page, 'Code');
  const codeTab = code.getByRole('tab', { name: 'Code', exact: true });
  const input = code.getByLabel('Frame for code', { exact: true });
  const header = code.locator('.studio-dock-panel-header').first();
  const dock = page.locator('.studio-dock-body');
  await expect(code).toHaveAttribute('data-dock', 'bottom');
  await expect(codeTab).toHaveAttribute('aria-selected', 'true');
  await input.fill('17');
  await input.evaluate((element) => (element.dataset.dockProbe = 'original'));

  const from = await plainHeaderPoint(header);
  const body = await dock.boundingBox();
  expect(body).not.toBeNull();
  const middle = body!.x + body!.width / 2;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  try {
    await page.mouse.move(middle, body!.y + 8, { steps: 12 });
    await expect(dock.locator('[data-dock-zone="top"]')).toHaveAttribute('data-active', 'true');
    await expect(code).toHaveAttribute('data-dock', 'bottom');
  } finally {
    await page.mouse.up();
  }
  await expect(code).toHaveAttribute('data-dock', 'top');
  await expect(codeTab).toHaveAttribute('aria-selected', 'true');
  await expect(input).toHaveAttribute('data-dock-probe', 'original');
  await expect(input).toHaveValue('17');
  await codeTab.press('ArrowLeft');
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(score.getByRole('tab', { name: 'Score', exact: true })).toBeFocused();
  await score.getByRole('tab', { name: 'Code', exact: true }).click();

  const grip = await code
    .getByRole('button', { name: 'Move Code panel', exact: true })
    .boundingBox();
  expect(grip).not.toBeNull();
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  try {
    await page.mouse.move(middle, body!.y + body!.height - 8, { steps: 12 });
    await expect(dock.locator('[data-dock-zone="bottom"]')).toHaveAttribute('data-active', 'true');
  } finally {
    await page.mouse.up();
  }
  await expect(code).toHaveAttribute('data-dock', 'bottom');
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(codeTab).toHaveCount(0);
  await expect(input).toHaveAttribute('data-dock-probe', 'original');
  await expect(input).toHaveValue('17');
});

test.describe('utility group touch', () => {
  test.use({ hasTouch: true, viewport: { width: 768, height: 1024 } });

  test('moves both tabs with the touch group grip', async ({ browserName, context, page }) => {
    test.skip(browserName !== 'chromium', 'Touch drag dispatch uses Chromium CDP.');
    await openStudio(page);
    await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'false');
    await groupCodeWithScore(page);
    const code = panel(page, 'Code');
    const score = panel(page, 'Score');
    await expect(code).toHaveAttribute('data-dock', 'bottom');
    await code.getByRole('tab', { name: 'Score', exact: true }).tap();
    await expect(score).toHaveAttribute('data-dock', 'bottom');
    await score.getByRole('tab', { name: 'Code', exact: true }).tap();
    const groupGrip = code.getByRole('button', { name: 'Move tab group', exact: true });
    await expect(groupGrip).toBeVisible();
    const handle = (await groupGrip.boundingBox())!;
    expect(handle.width).toBeGreaterThanOrEqual(44);
    expect(handle.height).toBeGreaterThanOrEqual(44);
    const dock = page.locator('.studio-dock-body');
    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    const bounds = await dock.boundingBox();
    expect(bounds).not.toBeNull();
    const to = { x: bounds!.x + bounds!.width / 2, y: bounds!.y + 8 };
    const client = await context.newCDPSession(page);
    try {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
      for (const progress of [0.2, 0.6, 1]) {
        const point = {
          x: from.x + (to.x - from.x) * progress,
          y: from.y + (to.y - from.y) * progress,
        };
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
      }
      await expect(dock.locator('[data-dock-zone="top"]')).toHaveAttribute('data-active', 'true');
      await expect(code).toHaveAttribute('data-dock', 'bottom');
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await client.detach();
    }
    await expect(code).toHaveAttribute('data-dock', 'top');
    // Linux Chromium can omit the click on the next tap after a CDP touch drag.
    await code.getByRole('tab', { name: 'Score', exact: true }).press('Enter');
    await expect(score).toHaveAttribute('data-dock', 'top');
    await expect(score.getByRole('tab', { name: 'Score', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await score.getByRole('button', { name: 'Move tab group', exact: true }).press('Alt+ArrowDown');
    await expect(score).toHaveAttribute('data-dock', 'bottom');
    await score.getByRole('tab', { name: 'Code', exact: true }).press('Enter');
    await expect(code).toHaveAttribute('data-dock', 'bottom');
  });
});

test('groups and separates panels from Window on a compact workspace', async ({ page }) => {
  await openStudio(page);
  await page.setViewportSize({ width: 650, height: 850 });
  await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
  await arrange(page, 'Cast');
  const tabTarget = page.getByRole('combobox', { name: 'Tab with panel', exact: true });
  await tabTarget.focus();
  await tabTarget.selectOption({ label: 'Inspector' });
  await expect(tabTarget).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(windowButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(windowButton(page)).toBeFocused();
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
  await page.getByRole('button', { name: 'Separate tab', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Panel placement', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(windowButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(windowButton(page)).toBeFocused();
  await expect(cast).toBeVisible();
  await expect(castTab).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(inspector).toBeVisible();
  await expect(cast).toBeVisible();

  await windowButton(page).press('Enter');
  await page.getByRole('button', { name: 'Close Score', exact: true }).press('Enter');
  await page.setViewportSize({ width: 650, height: 850 });
  await arrange(page, 'Cast');
  await expect(tabTarget.getByRole('option')).toHaveText(['Choose a panel', 'Inspector']);
  await tabTarget.focus();
  await tabTarget.selectOption({ label: 'Inspector' });
  await expect(tabTarget).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Panel placement', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(windowButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(windowButton(page)).toBeFocused();
  await expect(castTab).toHaveAttribute('aria-selected', 'true');
});

test('keeps focus in Code while typing after activating the selected tab', async ({ page }) => {
  await openStudio(page);
  await groupCodeWithScore(page);
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  const code = panel(page, 'Code');
  const tab = code.getByRole('tab', { name: 'Code', exact: true });
  const frame = code.getByLabel('Frame for code', { exact: true });
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await tab.press('Enter');
  await expect(tab).toBeFocused();

  await frame.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('1');
  await expect(frame).toBeFocused();
  await page.keyboard.press('7');
  await expect(frame).toHaveValue('17');
  await expect(frame).toBeFocused();
});

test('opens folded panel content from Window and preserves its draft', async ({ page }) => {
  await openStudio(page);
  await groupCodeWithScore(page);
  const code = panel(page, 'Code');
  const score = panel(page, 'Score');
  const window = windowButton(page);
  const frame = code.getByLabel('Frame for code', { exact: true });
  const codeTab = page.getByRole('tab', { name: 'Code', exact: true });
  const scoreTab = page.getByRole('tab', { name: 'Score', exact: true });
  const fold = (panel: Locator) =>
    panel.getByRole('button', { name: 'Fold tab group', exact: true }).press('Enter');
  const openCode = async () => {
    await window.press('Enter');
    const show = page.getByRole('button', { name: 'Open Code', exact: true });
    await expect(show).toHaveAttribute('aria-pressed', 'false');
    await show.press('Enter');
    await expect(window).toBeFocused();
    await expect(codeTab).toHaveAttribute('aria-selected', 'true');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveValue('17');
  };

  await frame.fill('17');
  await codeTab.press('ArrowLeft');
  await fold(score);
  await expect(scoreTab).toHaveAttribute('aria-selected', 'true');
  await openCode();

  await fold(code);
  await expect(frame).toBeHidden();
  await openCode();

  await fold(code);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
  await openCode();

  await window.press('Enter');
  await page.getByRole('button', { name: 'Close Code', exact: true }).press('Enter');
  await expect(window).toBeFocused();
  await expect(frame).toBeHidden();
});

test('maximizes folded panel content and restores the saved group and focus', async ({ page }) => {
  const password = await openStudio(page);
  await groupCodeWithScore(page);
  const code = panel(page, 'Code');
  const frame = code.getByLabel('Frame for code', { exact: true });
  const maximize = code.getByRole('button', { name: 'Maximize Code panel', exact: true });
  const restore = code.getByRole('button', { name: 'Restore Code panel', exact: true });
  const fold = code.getByRole('button', { name: 'Fold tab group', exact: true });
  const unfold = code.getByRole('button', { name: 'Unfold tab group', exact: true });
  const window = windowButton(page);
  const dock = page.locator('.studio-dock-body');
  const fillsDock = async () => {
    await expect
      .poll(async () => {
        const [bounds, workspace] = await Promise.all([code.boundingBox(), dock.boundingBox()]);
        if (!bounds || !workspace) return Infinity;
        return Math.max(
          Math.abs(bounds.x - workspace.x),
          Math.abs(bounds.y - workspace.y),
          Math.abs(bounds.width - workspace.width),
          Math.abs(bounds.height - workspace.height),
        );
      })
      .toBeLessThan(2);
  };

  await frame.fill('17');
  await fold.press('Enter');
  await expect(frame).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await maximize.press('Enter');
  await expect(restore).toBeFocused();
  await expect(frame).toBeVisible();
  await expect(frame).toHaveValue('17');
  await fillsDock();
  await window.press('Enter');
  await expect(page.getByRole('button', { name: 'Close Code', exact: true })).toBeVisible();
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await fillsDock();
  await expect(frame).toHaveValue('17');
  await expect(window).toBeFocused();
  await page.setViewportSize(desktop);
  await expect(restore).toBeVisible();
  await fillsDock();
  await window.press('Escape');

  await restore.press('Escape');
  await expect(maximize).toBeFocused();
  await expect(frame).toBeHidden();
  await expect(unfold).toBeVisible();
  await expect(code).toHaveAttribute('data-dock', 'bottom');
  await expect(page.getByRole('tab', { name: 'Code', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await unfold.press('Enter');
  await expect(frame).toHaveValue('17');
  await fold.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await maximize.press('Enter');
  await expect(frame).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(maximize).toBeVisible();
  await expect(unfold).toBeVisible();
  await expect(frame).toBeHidden();
});

test('opens the requested frame source through an inactive folded Code tab', async ({ page }) => {
  await openWorkspace(page);
  const queue = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  await expect(
    page.getByRole('heading', { name: 'Studio · Checkout Behaviors', level: 1 }),
  ).toBeVisible();
  await groupCodeWithScore(page);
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
