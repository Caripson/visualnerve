import { expect, test, type Page } from '@playwright/test';
import { acknowledge } from './fixtures';
import { createBehaviorDemo } from '../../src/behaviors/demo';
import { getBehaviorLibrary, setBehaviorLibrary } from '../../src/behaviors/document';

test.skip(
  process.env.VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW !== '1',
  'Requires the Behavior preview build',
);

const library = (page: Page) => page.getByRole('button', { name: 'Behavior library', exact: true });
const code = (page: Page) => page.getByRole('textbox', { name: 'Behavior source', exact: true });
const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Source suggestions' });

async function openDemo(page: Page, demo = 'behaviors-editor') {
  await page.goto(`?behaviors=1&demo=${demo}`);
  await acknowledge(page);
  await expect(library(page)).toBeVisible();
}

async function allowSavedSource(page: Page, name: string) {
  await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await page.getByText('Saved source', { exact: true }).click();
  await page.getByRole('button', { name: 'Allow saved source', exact: true }).click();
}

test('the recipe library copies editable source and links each editor surface to Help', async ({
  page,
}) => {
  await openDemo(page);
  await library(page).click();
  await expect(page.getByRole('link', { name: 'Behavior guide', exact: true })).toHaveAttribute(
    'href',
    '/help/behaviors/',
  );
  await page.getByText('Reusable templates', { exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Behavior template', exact: true })
    .selectOption({ label: 'Set status on connection' });
  await expect(
    page.getByRole('link', { name: 'Template recipe help', exact: true }),
  ).toHaveAttribute('href', '/help/behaviors/#set-status-on-connection');
  await page.getByRole('button', { name: 'Copy as editable draft', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Visual Nerve Script reference', exact: true }),
  ).toHaveAttribute('href', '/help/visual-nerve-script/#source-and-identifiers');
  const source = code(page);
  const draft = await source.inputValue();
  expect(draft).toContain('set status of event.target to nextStatus');
  await source.fill('on connectionAdded\n  nope\nend');
  await expect(page.getByRole('link', { name: 'Diagnostic help', exact: true })).toHaveAttribute(
    'href',
    '/help/behaviors/#troubleshoot-a-behavior',
  );
  await source.fill(draft.replace('in-progress', 'done'));
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  await page.keyboard.press('Escape');

  const sourceCard = page.locator('.react-flow__node').filter({ hasText: 'Källa A' });
  const targetCard = page.locator('.react-flow__node').filter({ hasText: 'Mål A' });
  await sourceCard.click();
  const bindings = page.getByRole('region', { name: 'Behaviors', exact: true });
  await expect(bindings.getByRole('link', { name: 'Binding help', exact: true })).toHaveAttribute(
    'href',
    '/help/behaviors/#attach-and-configure',
  );
  await bindings
    .getByRole('combobox', { name: 'Behavior to add', exact: true })
    .selectOption({ label: 'Set status on connection' });
  await bindings.getByRole('button', { name: 'Add behavior', exact: true }).click();
  await page.getByRole('button', { name: 'Connect nodes', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Connect nodes' });
  await dialog
    .getByRole('combobox', { name: 'Connection from' })
    .selectOption({ label: 'Källa A' });
  await dialog.getByRole('combobox', { name: 'Connection to' }).selectOption({ label: 'Mål A' });
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(targetCard.getByTestId('node-status')).toHaveAttribute('aria-label', 'Status: Done');
});

test('the source editor completes typed fields by keyboard and opens a saved draft diagnostic', async ({
  page,
}) => {
  await openDemo(page);
  await library(page).click();
  const definition = 'Namnge nästa nod';
  const edit = page.getByRole('button', { name: `Edit ${definition}`, exact: true });
  await edit.click();
  const source = code(page);
  await expect(page.getByText('Language version 1 · Supported')).toBeVisible();
  await expect(page.getByText('Working draft', { exact: true })).toBeVisible();
  await expect(page.locator('.behavior-code-input [data-token=field]')).toHaveText('event.target');
  await source.focus();
  await source.press('Tab');
  await expect(page.getByRole('button', { name: 'Suggestions', exact: true })).toBeFocused();

  await source.fill('on connectionAdded\n  rename event.');
  await source.press('Control+Space');
  await expect(suggestions(page).getByRole('option')).toHaveCount(2);
  await source.press('ArrowDown');
  await expect(suggestions(page).getByRole('option', { name: /event.target/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await source.press('Enter');
  await expect(source).toHaveValue('on connectionAdded\n  rename event.target');
  await expect(source).toBeFocused();
  expect(await source.evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe(
    'on connectionAdded\n  rename event.target'.length,
  );

  const invalid = 'on connectionAdded\n  nonsense\nend';
  await source.fill(invalid);
  await page.getByRole('button', { name: 'Open working draft at line 2, column 3' }).click();
  await expect(source).toBeFocused();
  expect(await source.evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe(
    invalid.indexOf('nonsense'),
  );
  await expect(page.getByRole('button', { name: 'Activate source' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await edit.click();
  await expect(source).toHaveValue(invalid);
  await page.getByText('Saved source', { exact: true }).click();
  await expect(page.getByLabel(`${definition} source`, { exact: true })).toContainText(
    'rename event.target to nextName',
  );
});

test('unknown language versions expose plain source and diagnostics without activation', async ({
  page,
}) => {
  const graph = createBehaviorDemo('behaviors-editor');
  const current = getBehaviorLibrary(graph);
  const original = current.definitions[0];
  const source = 'source in a future language version';
  const unknown = { ...original, version: 99, source };
  const imported = setBehaviorLibrary(graph, { ...current, definitions: [unknown] });
  await page.goto('?behaviors=1');
  await acknowledge(page);
  await page.getByLabel('Import file').setInputFiles({
    name: 'future-behavior.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await library(page).click();
  const definition = page.getByRole('article', { name: original.name });
  await expect(definition).toContainText('Unsupported language version');
  await definition.getByRole('button', { name: /Open .* source at line 1, column 1/ }).click();
  await expect(definition.locator('.behavior-source-line[aria-current=location]')).toHaveText(
    source,
  );
  await expect(definition.locator('.behavior-source-code [data-token]')).toHaveCount(0);
  await definition.getByRole('button', { name: `Edit ${original.name}`, exact: true }).click();
  await expect(code(page)).toHaveValue(source);
  await expect(page.getByRole('button', { name: 'Suggestions', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Activate source', exact: true })).toBeDisabled();
});

test.describe('touch source tools', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 430, height: 900 } });

  test('taps a suggestion and a diagnostic on a phone viewport', async ({ page }) => {
    await openDemo(page);
    await library(page).tap();
    await page.getByRole('button', { name: 'Edit Namnge nästa nod', exact: true }).tap();
    const source = code(page);
    await source.fill('on connectionAdded\n  rename event.ta');
    await source.press('Escape');
    await expect(suggestions(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Suggestions', exact: true }).tap();
    await suggestions(page)
      .getByRole('option', { name: /event.target/ })
      .tap();
    await expect(source).toHaveValue('on connectionAdded\n  rename event.target');

    await page.getByRole('button', { name: /Open working draft at line 2/ }).tap();
    await expect(source).toBeFocused();
  });
});

test('editor trace opens the evaluated source revision after reactivation', async ({ page }) => {
  const graph = createBehaviorDemo('behaviors-editor');
  const current = getBehaviorLibrary(graph);
  const definition = current.definitions[0];
  const [from, , to] = graph.nodes;
  const imported = setBehaviorLibrary(graph, {
    ...current,
    bindings: [
      {
        id: 'trace-source-binding',
        definitionId: definition.id,
        nodeId: from.id,
        parameters: {},
        enabled: true,
      },
    ],
  });
  await page.goto('?behaviors=1');
  await acknowledge(page);
  await page.getByLabel('Import file').setInputFiles({
    name: 'editor-source.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await library(page).click();
  await allowSavedSource(page, definition.name);
  await library(page).click();
  await page.getByRole('button', { name: 'Connect nodes', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Connect nodes' });
  await dialog
    .getByRole('combobox', { name: 'Connection from' })
    .selectOption({ label: from.title });
  await dialog.getByRole('combobox', { name: 'Connection to' }).selectOption({ label: to.title });
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.locator(`.react-flow__node[data-id="${to.id}"]`)).toContainText(
    'Kvalitetskontroll',
  );

  await library(page).click();
  await page.getByRole('button', { name: `Edit ${definition.name}`, exact: true }).click();
  await code(page).fill(
    '# New revision\n' + definition.source.replace('Kvalitetskontroll', 'Ny kontroll'),
  );
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  await page.getByText('Behavior trace (1)', { exact: true }).click();
  const link = page.getByRole('button', { name: /captured editor source at line 4, column 3/ });
  await link.click();
  const captured = page.getByRole('region', { name: 'Captured editor source', exact: true });
  await expect(captured).toContainText('Language version 1');
  await expect(captured).toContainText('Kvalitetskontroll');
  await expect(captured).not.toContainText('Ny kontroll');
  await expect(captured.locator('.behavior-source-line[aria-current=location]')).toHaveText(
    /rename event.target to nextName/,
  );
  await captured.getByRole('button', { name: 'Close source', exact: true }).click();
  await expect(link).toBeFocused();
});

test('saved simulation trace opens captured source independently of replay approval', async ({
  page,
}) => {
  await openDemo(page, 'behaviors-cashier');
  await expect(page.getByRole('region', { name: 'Process Simulator' })).toBeVisible();
  await page.getByText(/Replay and compare runs/).click();

  await library(page).click();
  await allowSavedSource(page, 'Kötröskel');
  await allowSavedSource(page, 'Öppna reservkassa');
  await page.keyboard.press('Escape');
  await page.getByLabel('Simulation speed').selectOption('max');
  await page.getByRole('button', { name: 'Play simulation', exact: true }).click();
  await expect(page.locator('.simulation-run-status')).toHaveText('completed');
  const trace = page.getByRole('list', { name: 'Simulated Behavior events' });
  const pass = trace.getByRole('listitem').filter({ hasText: /Send “öppna” to Kassor/ });
  await expect(pass).toBeVisible();
  const savedRun = await page.getByLabel('Replay run').inputValue();

  await library(page).click();
  await page.getByRole('button', { name: 'Edit Kötröskel', exact: true }).click();
  const original = await code(page).inputValue();
  await code(page).fill('# Later revision\n' + original.replace('= 15', '= 25'));
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  await page.keyboard.press('Escape');

  await page.reload();
  await page.getByText(/Replay and compare runs/).click();
  await page.getByLabel('Replay run').selectOption(savedRun);
  await pass.getByRole('button', { name: /Kötröskel captured run source at line/ }).click();
  const captured = page.getByRole('region', { name: 'Kötröskel', exact: true });
  await expect(captured).toContainText('Language version 1');
  await expect(captured).toContainText('= 15');
  await expect(captured).not.toContainText('= 25');
  await expect(captured.locator('.behavior-source-line[aria-current=location]')).toHaveText(
    /send "öppna"/,
  );
  const approval = page.getByRole('button', { name: 'Allow replay of captured source' });
  await expect(approval).toBeVisible();
  await approval.click();
  const replay = page.getByRole('slider', { name: 'Replay simulated time' });
  await replay.focus();
  await replay.press('End');
  await page.getByRole('button', { name: 'Inspect this moment' }).click();
  await pass.getByRole('button', { name: /Kötröskel captured run source at line/ }).click();
  await expect(captured.locator('.behavior-source-line[aria-current=location]')).toHaveText(
    /send "öppna"/,
  );
});
