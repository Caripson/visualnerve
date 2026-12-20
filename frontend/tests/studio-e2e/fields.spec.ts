import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage, windowMenu } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

async function editLabel(page: Page, stage: Locator, controls: Locator) {
  const postal = stage.getByRole('textbox', { name: 'Postal code', exact: true });
  const city = stage.getByRole('textbox', { name: 'City', exact: true });
  await button(controls, 'Play').click();
  await expect(postal).toBeEditable();
  await expect(city).toBeEditable();
  const heading = stage.locator('.studio-stage-shape').filter({ hasText: /^Parcel label$/ });
  await expect(heading).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(heading).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await postal.click();
  await page.keyboard.type('12A3');
  await expect(postal).toHaveValue('123');
  await page.keyboard.press('Tab');
  await expect(city).toBeFocused();
  await page.keyboard.type('Lund');
  await expect(city).toHaveValue('Lund');
  await page.keyboard.press('Shift+Tab');
  await expect(postal).toBeFocused();
  await postal.press('End');
  await postal.press('Shift+ArrowLeft');
  await postal.press('9');
  await expect(postal).toHaveValue('129');
  await postal.press('Backspace');
  await expect(postal).toHaveValue('12');
  await postal.press('8');
  await expect(postal).toHaveValue('128');
  // A clipboard replacement must not bypass the field's normal key handlers.
  await postal.press('Shift+ArrowLeft');
  await postal.evaluate((element) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'A7');
    const paste = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: data,
    });
    // Firefox constructs an empty clipboard for synthetic events.
    if (!paste.clipboardData?.getData('text/plain'))
      Object.defineProperty(paste, 'clipboardData', { value: data });
    element.dispatchEvent(paste);
  });
  await expect(postal).toHaveValue('127');
  // Exercise a user cut without touching the host's clipboard.
  await postal.press('Shift+ArrowLeft');
  const copied = await postal.evaluate((element) => {
    const data = new DataTransfer();
    const cut = new ClipboardEvent('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(cut, 'clipboardData', { value: data });
    element.dispatchEvent(cut);
    return data.getData('text/plain');
  });
  expect(copied).toBe('7');
  await expect(postal).toHaveValue('12');
  await postal.press('7');
  await expect(postal).toHaveValue('127');
  await postal.press('Enter');
  await expect(city).toBeFocused();
  await expect(city).toHaveValue('Lund');
  await expect(postal).toHaveValue('127');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(postal).toHaveValue('');
  await expect(city).toHaveValue('');
  await button(controls, 'Pause').click();
}

async function editHeadline(page: Page, stage: Locator, controls: Locator) {
  const field = stage.getByRole('textbox', { name: 'Headline', exact: true });
  const selected = () => page.evaluate(() => getSelection()?.toString());
  await button(controls, 'Play').click();
  await expect(field).toBeFocused();
  await expect.poll(selected).toBe('quiet');
  const first = field.locator('span').first();
  const last = field.locator('span').last();
  await page.keyboard.press('Enter');
  await expect(field).toHaveText('A bright morning');
  await expect.poll(selected).toBe('bright');
  await expect(first).toHaveText('bright');
  await expect(first).toHaveCSS('font-weight', '700');
  await expect(first).toHaveCSS('font-style', 'italic');
  await expect(first).toHaveCSS('color', 'rgb(183, 67, 23)');
  await expect(last).toHaveText('morning');
  await expect(last).toHaveCSS('color', 'rgb(19, 116, 102)');
  await page.keyboard.press('Enter');
  await expect.poll(selected).toBe('quiet');
  await page.keyboard.type('cold');
  await expect(field).toHaveText('A cold morning');
  await expect(first).toHaveText('cold');
  await expect(last).toHaveText('morning');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(stage.getByText('cold', { exact: true })).toHaveCSS('font-style', 'italic');
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(field).toHaveText('A quiet morning');
  await expect.poll(selected).toBe('quiet');
  await button(controls, 'Pause').click();
}

async function editProof(page: Page, stage: Locator, controls: Locator) {
  const draft = stage.getByRole('textbox', { name: 'Draft', exact: true });
  const proof = stage.getByRole('textbox', { name: 'Proof', exact: true });
  await button(controls, 'Play').click();
  await expect(draft).toHaveValue('Morning tide');
  await expect(proof).toHaveCount(0);
  await draft.focus();
  await draft.selectText();
  await page.keyboard.type('Evening tide');
  await expect(draft).toHaveValue('Evening tide');
  await button(stage, 'Activate Proof').click();
  await expect(proof).toBeFocused();
  await expect(proof).toHaveValue('Morning tide');
  await proof.press('Enter');
  await expect(proof).toHaveCount(0);
  await expect(draft).toHaveValue('Evening tide');
  await button(stage, 'Activate Proof').click();
  await expect(proof).toBeFocused();
  await proof.press('Shift+Enter');
  await expect(proof).toHaveCount(0);
  await expect(draft).toHaveCount(0);
  await expect(stage.getByText('Evening tide', { exact: true })).toBeVisible();
  await button(stage, 'Activate Draft').click();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('Evening tide');
  await expect(proof).toHaveCount(0);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(draft).toHaveValue('Morning tide');
  await expect(proof).toHaveCount(0);
  await button(controls, 'Pause').click();
}

async function editPrintDesk(page: Page, stage: Locator, controls: Locator) {
  const draft = stage.getByRole('textbox', { name: 'Draft', exact: true });
  const html = stage
    .locator('[data-sprite-id]')
    .filter({ has: page.getByRole('button', { name: 'Activate HTML proof', exact: true }) });
  const rtf = stage
    .locator('[data-sprite-id]')
    .filter({ has: page.getByRole('button', { name: 'Activate RTF proof', exact: true }) });
  await button(controls, 'Play').click();
  await expect(draft).toHaveText('A quiet harbour');
  await button(stage, 'Activate HTML proof').click();
  await expect(html).toHaveText('A quiet harbour');
  await expect(html.getByText('quiet', { exact: true })).toHaveCSS('font-style', 'italic');
  await expect(rtf).toHaveText('Click to print');
  await draft.evaluate((element) => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element.querySelector('span')!);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.type('busy');
  await expect(draft).toHaveText('A busy harbour');
  await button(stage, 'Activate RTF proof').press('Enter');
  await expect(rtf).toHaveText('A busy harbour');
  await expect(rtf.getByText('busy', { exact: true })).toHaveCSS('font-weight', '700');
  await expect(rtf.getByText('harbour', { exact: true })).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  await expect(html).toHaveText('A quiet harbour');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(draft).toHaveText('A quiet harbour');
  await expect(html).toHaveText('Click to print');
  await expect(rtf).toHaveText('Click to print');
  await button(controls, 'Pause').click();
}

for (const [title, templateKey, edit] of [
  ['Parcel label', 'studio-fields', editLabel],
  ['Headline editor', 'studio-headline', editHeadline],
  ['Proof sheet', 'studio-proof', editProof],
  ['Print desk', 'studio-print-desk', editPrintDesk],
] as const)
  test(`edits the ${title} in Studio and the exported offline Player and verifies both replays`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(110_000);
    await openWorkspace(page);
    await page
      .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
    await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
    await dialog.getByRole('button', { name: new RegExp('^' + title + '\\b') }).click();
    await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
    await button(dialog, 'Create diagram').click();
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    const envelope = await exportStudio(page);
    const project = authored(envelope);
    const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
    expect(envelope.graph.diagram.metadata.studioTemplate).toBe(templateKey);
    const approved = new Set<string>();
    for (const { definitionId, spriteId } of project.behaviorInstances!) {
      if (approved.has(definitionId)) continue;
      approved.add(definitionId);
      const definition = definitions.find((item) => item.id === definitionId)!;
      await approveScriptedStageSource(
        page,
        { spriteId, definition },
        project.sprites.find((item) => item.id === spriteId)!.name,
      );
    }
    if (templateKey === 'studio-print-desk') {
      const stageBox = await page.locator('.studio-dock-stage').boundingBox();
      expect(stageBox!.width).toBeGreaterThan(500);
      await windowMenu(page).click();
      await button(page, 'Open Code').click();
      const code = page.getByRole('region', { name: 'Code panel', exact: true });
      await code.getByRole('combobox', { name: 'Code scope', exact: true }).selectOption('movie');
      const movie = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
      await movie
        .getByRole('combobox', { name: 'Saved Behavior', exact: true })
        .selectOption({ label: 'Masthead' });
      await button(movie, 'Review saved source').click();
      await button(
        movie.getByRole('group', { name: 'Review Masthead', exact: true }),
        'Allow saved source',
      ).click();
      await button(code, 'Close Code panel').click();
    }
    const stage = page.locator('.studio-dock-stage');
    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    await button(stage, 'Preview Stage').click();
    await edit(page, stage, controls);
    await button(controls, 'Stop run').click();

    const publish = await openExport(page);
    await expect(button(publish, 'Review package')).toBeVisible();
    const included = await review(publish);
    if (templateKey === 'studio-proof') {
      await included.getByText(/^Included Stage text/).click();
      await included.getByText('Cast text · Title', { exact: true }).click();
      await expect(included.getByText('Playback editing override · Read-only')).toBeVisible();
    }
    if (templateKey === 'studio-headline') {
      await included.getByText(/^Included Stage text/).click();
      await included.getByText('Cast text · Headline', { exact: true }).click();
      await expect(
        included.getByText('Editable during playback · Tab moves to the next field'),
      ).toBeVisible();
      await included.getByText('Inline styles (2)', { exact: true }).click();
      await expect(included.getByText('"quiet"', { exact: true }).locator('..')).toContainText(
        '2–7 · Color #b74317 · Weight bold · Style italic',
      );
    }
    const download = page.waitForEvent('download');
    await button(publish, 'Download Player package').click();
    const archive = await download;
    const buffer = await readFile(await archive.path());
    const content = JSON.parse(new TextDecoder().decode(unzipSync(buffer)['content.json']));
    expect(JSON.stringify(content)).not.toContain(
      title === 'Parcel label'
        ? 'Lund'
        : title === 'Proof sheet'
          ? 'Evening tide'
          : title === 'Print desk'
            ? 'A busy harbour'
            : 'cold',
    );
    const hosting = await servePackage(unzipSync(buffer), false);
    const viewer = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const offline = await viewer.newPage();
      await offline.goto(hosting.url);
      const open = offline.getByLabel('Open Player package', { exact: true });
      await expect(open).toBeEnabled();
      const requests: string[] = [];
      await viewer.route(/^https?:/, (route) => {
        requests.push(route.request().url());
        return route.abort();
      });
      await open.setInputFiles({
        name: archive.suggestedFilename(),
        mimeType: 'application/zip',
        buffer,
      });
      const player = offline.getByRole('region', { name: 'Studio Player', exact: true });
      const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
      for (const { name, version, source } of definitions) {
        await expect(button(player, 'Play')).toBeDisabled();
        await sources.getByText(`${name} · v${version}`, { exact: true }).click();
        await expect(sources.getByLabel(`Source for ${name}`, { exact: true })).toHaveJSProperty(
          'textContent',
          source,
        );
        await button(sources, `Allow ${name}`).click();
      }
      await edit(offline, player.getByRole('region', { name: 'Stage', exact: true }), player);
      expect(requests).toEqual([]);
    } finally {
      await viewer.close();
      await hosting.close();
    }
  });
