import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import {
  holdStudioVaultLeaseCheck,
  injectStudioWriteFault,
  type StudioWriteTestWindow,
} from './studio-write-fault-fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';
const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const queueTitle = 'Studio · Normalday and Rush';

async function openLayoutSets(page: Page) {
  const window = page.getByRole('button', { name: 'Window', exact: true });
  if ((await window.getAttribute('aria-expanded')) !== 'true') await window.click();
  const layout = page.getByRole('combobox', { name: 'Layout', exact: true });
  if (!(await layout.isVisible())) await page.getByText('Layout sets', { exact: true }).click();
  return layout;
}

async function applyLayout(page: Page, name: string) {
  const layout = await openLayoutSets(page);
  await layout.selectOption({ label: name });
  await page.getByRole('button', { name: 'Apply layout', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Window', exact: true })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
}

async function openTwoDiagrams(page: Page) {
  const password = await openWorkspace(page);
  const importer = page.getByLabel('Import file', { exact: true });
  await importer.setInputFiles(queue);
  const queueHeading = page.getByRole('heading', { name: queueTitle, exact: true, level: 1 });
  await expect(queueHeading).toBeVisible();
  await importer.setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  return { password, heading, queueHeading };
}

test('keeps the latest queued layout when switching diagrams', async ({ page }) => {
  const { password, heading, queueHeading } = await openTwoDiagrams(page);
  const original = await exportStudio(page);

  const navigation = await page.evaluateHandle(() => {
    const subtle = crypto.subtle;
    const encrypt = subtle.encrypt;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    subtle.encrypt = async function (algorithm, key, data) {
      if (new TextDecoder().decode(data).includes('"logicalId":"last-diagram"')) {
        subtle.encrypt = encrypt;
        held = true;
        await gate;
      }
      return encrypt.call(this, algorithm, key, data);
    };
    return { held: () => held, release };
  });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const placement = score.getByRole('combobox', { name: 'Dock Score panel', exact: true });
  try {
    await page.getByRole('button', { name: queueTitle, exact: true }).click();
    await expect.poll(() => navigation.evaluate(({ held }) => held())).toBe(true);
    await placement.selectOption('top');
    await expect(score).toHaveAttribute('data-dock', 'top');
    await placement.selectOption('right');
    await expect(score).toHaveAttribute('data-dock', 'right');
  } finally {
    await navigation.evaluate(({ release }) => release());
    await navigation.dispose();
  }

  await expect(queueHeading).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'right');

  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(queueHeading).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'right');
  await page.getByRole('button', { name: title, exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'right');
  expect((await exportStudio(page)).graph).toEqual(original.graph);
});

test('applies a retried encrypted layout to the active diagram', async ({ page }) => {
  const { password, queueHeading } = await openTwoDiagrams(page);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const placement = score.getByRole('combobox', { name: 'Dock Score panel', exact: true });
  const saved = page.getByRole('status').filter({ hasText: /^Layout saved$/ });
  const failure = page.getByRole('alert').filter({ hasText: /^Settings could not be saved:/ });
  const retry = failure.getByRole('button', { name: 'Retry save', exact: true });
  await placement.selectOption('top');
  await expect(saved).toBeVisible();

  await injectStudioWriteFault(page, 'abort', 'settings');
  await placement.selectOption('right');
  await expect(score).toHaveAttribute('data-dock', 'right');
  await expect(failure).toContainText('Encrypted workspace transaction aborted.');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false, recordSucceeded: true });

  await page.getByRole('button', { name: queueTitle, exact: true }).click();
  await expect(queueHeading).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'top');
  await retry.press('Enter');
  await expect(failure).toBeHidden();
  await expect(score).toHaveAttribute('data-dock', 'right');
  const original = await exportStudio(page);

  await injectStudioWriteFault(page, 'quota', 'settings');
  await placement.selectOption('top');
  await expect(failure).toContainText('Injected Studio write quota failure.');
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(saved).toBeHidden();
  await retry.press('Enter');
  await expect(failure).toBeHidden();
  await expect(saved).toBeVisible();

  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(queueHeading).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'top');
  expect((await exportStudio(page)).graph).toEqual(original.graph);
});

test('switches, renames and reopens encrypted workspace layouts without editing the project', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();
  const documentActions = page.locator('.document-actions');
  for (const name of ['Open collaboration and participants', 'Export']) {
    const action = documentActions.getByRole('button', { name, exact: true });
    await expect(action).toHaveAttribute('title', name);
    await expect(action).toHaveText('');
    await expect(action.locator('svg[aria-hidden="true"]')).toBeVisible();
  }
  const original = await exportStudio(page);

  const window = page.getByRole('button', { name: 'Window', exact: true });
  const charts = page.locator('.studio-dock-charts');
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const tools = page.getByRole('group', { name: 'Stage tools', exact: true });
  const palette = page.getByRole('button', { name: 'Stage tools', exact: true });

  await score.getByRole('combobox', { name: 'Dock Score panel' }).selectOption('top');
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(tools).toBeVisible();
  await window.click();
  await palette.click();
  await expect(palette).toHaveAttribute('aria-pressed', 'false');
  await expect(stage).toBeVisible();
  await expect(tools).toBeHidden();

  await openLayoutSets(page);
  const saveCurrent = page.getByRole('button', { name: 'Save current layout', exact: true });
  await expect(saveCurrent).toHaveAttribute('title', 'Save current layout');
  await expect(saveCurrent).toHaveText('');
  await expect(saveCurrent.locator('svg[aria-hidden="true"]')).toBeVisible();
  await saveCurrent.press('Enter');
  const layoutName = page.getByRole('textbox', { name: 'Layout name', exact: true });
  await expect(layoutName).toBeFocused();
  await layoutName.fill('Score above');
  await page.getByRole('button', { name: 'Save layout', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Layout', exact: true })).toContainText(
    'Score above',
  );

  await page.getByRole('button', { name: 'Save current layout', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Layout name', exact: true });
  await name.fill('score ABOVE');
  await name.press('Enter');
  await expect(
    page.getByRole('alert').filter({ hasText: 'A layout already has that name.' }),
  ).toBeVisible();
  await expect(name).toHaveValue('score ABOVE');
  await name.press('Escape');
  await expect(name).toBeHidden();

  await applyLayout(page, 'Diagram');
  await expect(charts).toBeVisible();
  await expect(stage).toBeHidden();
  await expect(score).toBeHidden();
  await applyLayout(page, 'Animation');
  await expect(charts).toBeHidden();
  await expect(stage).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'bottom');
  await expect(tools).toBeVisible();

  const picker = await openLayoutSets(page);
  await picker.selectOption({ label: 'Score above' });
  const rename = page.getByRole('button', { name: 'Rename layout', exact: true });
  await expect(rename).toHaveAttribute('title', 'Rename layout');
  await expect(rename).toHaveText('');
  await expect(rename.locator('svg[aria-hidden="true"]')).toBeVisible();
  await rename.press('Enter');
  await page.getByRole('textbox', { name: 'Layout name', exact: true }).fill('Review animation');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(picker).toContainText('Review animation');

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(tools).toBeVisible();
  await applyLayout(page, 'Review animation');
  await expect(charts).toBeVisible();
  await expect(stage).toBeVisible();
  await expect(score).toHaveAttribute('data-dock', 'top');
  await expect(tools).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  const narrowPicker = await openLayoutSets(page);
  await narrowPicker.selectOption({ label: 'Review animation' });
  const remove = page.getByRole('button', { name: 'Remove layout', exact: true });
  await expect(remove).toHaveAttribute('title', 'Remove layout');
  await expect(remove).toHaveText('');
  await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
  await remove.click();
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(narrowPicker).not.toContainText('Review animation');
  await window.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(score).toHaveAttribute('data-dock', 'top');
  const restored = await exportStudio(page);
  expect(restored.graph).toEqual({
    ...original.graph,
    diagram: {
      ...original.graph.diagram,
      version: restored.graph.diagram.version,
      updatedAt: restored.graph.diagram.updatedAt,
    },
  });
});

test('requires a fresh layout rename and removal review after another tab changes its name', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const original = await exportStudio(page);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score.getByRole('combobox', { name: 'Dock Score panel' }).selectOption('top');
  const picker = await openLayoutSets(page);
  await page.getByRole('button', { name: 'Save current layout', exact: true }).press('Enter');
  await page.getByRole('textbox', { name: 'Layout name' }).fill('Score above');
  await page.getByRole('button', { name: 'Save layout', exact: true }).press('Enter');
  await expect(picker).toContainText('Score above');
  await picker.selectOption({ label: 'Score above' });
  const rename = page.getByRole('button', { name: 'Rename layout', exact: true });
  await rename.press('Enter');
  const draft = page.getByRole('textbox', { name: 'Layout name' });
  await draft.fill('Older draft');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await expect(sibling.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    let siblingPicker = await openLayoutSets(sibling);
    async function renameInSibling(from: string, to: string) {
      await siblingPicker.selectOption({ label: from });
      await sibling.getByRole('button', { name: 'Rename layout', exact: true }).press('Enter');
      await sibling.getByRole('textbox', { name: 'Layout name' }).fill(to);
      await sibling.getByRole('button', { name: 'Save name', exact: true }).press('Enter');
      await expect(siblingPicker).toContainText(to);
    }

    const submit = page.getByRole('button', { name: 'Save name', exact: true });
    const gate = await holdStudioVaultLeaseCheck(page);
    try {
      await submit.evaluate((button, probe) => {
        probe.arm();
        (button as HTMLButtonElement).click();
      }, gate);
      await expect.poll(() => gate.evaluate((probe) => probe.held())).toBe(true);
      await renameInSibling('Score above', 'Animation desk');
      await expect(picker).toContainText('Animation desk');
    } finally {
      await gate.evaluate((probe) => probe.release());
      await gate.dispose();
    }
    await expect(page.locator('.studio-layout-sets-content')).toHaveAttribute('aria-busy', 'false');
    await sibling.reload();
    await unlockStudioWorkspace(sibling, password);
    siblingPicker = await openLayoutSets(sibling);
    const persisted = siblingPicker
      .locator('option')
      .filter({ hasText: /Older draft|Animation desk/ });
    await expect(persisted).toHaveText('Animation desk');

    const conflict = page.getByRole('alert').filter({ hasText: 'This saved layout changed.' });
    await expect(conflict).toBeVisible();
    await expect(draft).toHaveValue('Older draft');
    await draft.press('Escape');
    await expect(rename).toBeFocused();
    await picker.selectOption({ label: 'Animation desk' });
    const remove = page.getByRole('button', { name: 'Remove layout', exact: true });
    await remove.press('Enter');
    const removal = page.getByRole('group', { name: 'Remove saved layout' });
    await expect(removal).toContainText('Remove “Animation desk”?');
    await renameInSibling('Animation desk', 'Shared layout');
    await expect(picker).toContainText('Shared layout');
    await expect(removal).toContainText('Remove “Animation desk”?');
    const confirm = removal.getByRole('button', { name: 'Confirm removal' });
    await expect(confirm).toBeDisabled();
    await expect(conflict).toBeVisible();
    await removal.getByRole('button', { name: 'Cancel' }).press('Enter');
    await remove.press('Enter');
    await expect(removal).toContainText('Remove “Shared layout”?');
    await confirm.press('Enter');
    await expect(siblingPicker).not.toContainText('Shared layout');
    await page.getByRole('button', { name: 'Window', exact: true }).press('Escape');
    await expect(score).toHaveAttribute('data-dock', 'top');
    expect((await exportStudio(page)).graph).toEqual(original.graph);
  } finally {
    await sibling.close();
  }
});

test('restores a named side-dock order from a compact workspace', async ({ page }) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();
  const original = await exportStudio(page);
  const window = page.getByRole('button', { name: 'Window', exact: true });
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await window.press('Enter');
  await page.getByRole('button', { name: 'Open Code', exact: true }).press('Enter');
  await window.press('Enter');
  await page.getByText('Arrange panels', { exact: true }).press('Enter');
  await page
    .getByRole('combobox', { name: 'Panel to arrange', exact: true })
    .selectOption({ label: 'Code' });
  await page
    .getByRole('combobox', { name: 'Tab with panel', exact: true })
    .selectOption({ label: 'Score' });
  await page
    .getByRole('combobox', { name: 'Group placement', exact: true })
    .selectOption({ label: 'Right' });
  await expect(code).toHaveAttribute('data-dock', 'right');
  await expect(inspector).toHaveAttribute('data-dock', 'right');
  await expect(code.getByRole('tab', { name: 'Code', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  const codeComesFirst = async () => {
    const [codeArea, inspectorArea] = await Promise.all([
      code.boundingBox(),
      inspector.boundingBox(),
    ]);
    if (!codeArea || !inspectorArea) return undefined;
    return codeArea.x < inspectorArea.x;
  };
  const before = (await codeComesFirst())!;
  const move = page.getByRole('button', {
    name: before ? 'Move group right' : 'Move group left',
    exact: true,
  });
  await move.press('Enter');
  await expect(move).toBeFocused();
  await expect.poll(codeComesFirst).toBe(!before);

  await openLayoutSets(page);
  await page.getByRole('button', { name: 'Save current layout', exact: true }).press('Enter');
  await page
    .getByRole('textbox', { name: 'Layout name', exact: true })
    .fill('Side-by-side authoring');
  await page.getByRole('button', { name: 'Save layout', exact: true }).press('Enter');
  await applyLayout(page, 'Diagram');
  await expect(code).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await applyLayout(page, 'Side-by-side authoring');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(codeComesFirst).toBe(!before);
  await expect(code.getByRole('tab', { name: 'Code', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect.poll(codeComesFirst).toBe(!before);
  const reopened = await exportStudio(page);
  expect(reopened.graph).toEqual({
    ...original.graph,
    diagram: {
      ...original.graph.diagram,
      version: reopened.graph.diagram.version,
      updatedAt: reopened.graph.diagram.updatedAt,
    },
  });
});
