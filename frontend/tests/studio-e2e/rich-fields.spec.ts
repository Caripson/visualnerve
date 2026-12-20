import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { actor, decorative, openScriptedStage, scriptedStageFixture } from './scripted-stage';

async function checkStageExport(page: Page) {
  for (const format of ['svg', 'png']) {
    await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
    await dialog.getByRole('combobox', { name: 'Stage export format' }).selectOption(format);
    const downloading = page.waitForEvent('download');
    await button(dialog, 'Export').click();
    const bytes = await readFile(await (await downloading).path());
    await expect(dialog).toBeHidden();
    if (format === 'svg') {
      expect(bytes.toString()).toContain('fill="#197563">cde</tspan>');
      expect(bytes.toString()).toContain('font-style="italic">fg</tspan>');
      continue;
    }
    const markedPixels = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(15, 20, 250, 50).data;
      let n = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i] === 25 && pixels[i + 1] === 117 && pixels[i + 2] === 99) n++;
      return n;
    }, bytes.toString('base64'));
    expect(markedPixels).toBeGreaterThan(10);
  }
}

async function editText(page: Page, stage: Locator, controls: Locator) {
  const field = stage.getByRole('textbox', { name: actor, exact: true });
  const other = stage.getByRole('textbox', { name: decorative, exact: true });
  const first = field.locator('span').first();
  await button(controls, 'Play').click();
  await expect(field).toBeEditable();
  await expect(first).toHaveText('cde');
  await expect(first).toHaveCSS('font-weight', '700');
  await expect(first).toHaveCSS('font-size', '20px');
  await expect(first).toHaveCSS('color', 'rgb(25, 117, 99)');
  // Home scrolls on some macOS editing hosts. Start inside the left padding.
  await field.click({ position: { x: 4, y: 17 } });
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('cde');
  await page.keyboard.press('q');
  await expect(field).toHaveText('abqfg');
  await expect(first).toHaveText('q');
  await field.evaluate((element) => {
    const data = new DataTransfer();
    data.setData('text/plain', '<&😀');
    const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: data });
    element.dispatchEvent(paste);
  });
  await expect(field).toHaveText('abq<&😀fg');
  await expect(first).toHaveText('q<&😀');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('f');
  const copied = await field.evaluate((element) => {
    const data = new DataTransfer();
    const cut = new ClipboardEvent('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(cut, 'clipboardData', { value: data });
    element.dispatchEvent(cut);
    return data.getData('text/plain');
  });
  expect(copied).toBe('f');
  await expect(field).toHaveText('abq<&😀g');
  await expect(field.locator('span').last()).toHaveCSS('font-style', 'italic');

  // Use only event-local data, leaving the machine's clipboard untouched.
  const formats = await field.evaluate((element) => {
    const selection = document.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    const data = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return { text: data.getData('text/plain'), html: data.getData('text/html') };
  });
  expect(formats.text).toBe('abq<&😀g');
  expect(formats.html).toContain('font-weight:bold');
  await page.keyboard.press('Tab');
  await expect(other).toBeFocused();
  await other.evaluate((element, formats) => {
    (element as HTMLTextAreaElement).select();
    const data = new DataTransfer();
    data.setData('text/plain', formats.text);
    data.setData('text/html', formats.html);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
  }, formats);
  await expect(other).toHaveText('abq<&😀g');
  await expect(other).toBeFocused();
  await expect(other.locator('span').filter({ hasText: 'q<&😀' })).toHaveCSS('font-weight', '700');
  await page.keyboard.press('z');
  await expect(other).toHaveText('abq<&😀gz');
  await expect(other.locator('span').last()).toHaveCSS('font-style', 'italic');
  await page.keyboard.press('Shift+Tab');
  await expect(field).toBeFocused();
  await button(controls, 'Pause').click();
  const views = stage.locator('.studio-stage-text-content[data-styled]');
  const paused = views.filter({ hasText: /g$/ });
  await expect(views.filter({ hasText: /gz$/ })).toHaveText('abq<&😀gz');
  await expect(paused).toHaveText('abq<&😀g');
  await expect(paused.locator('span').first()).toHaveText('q<&😀');
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(views.filter({ hasText: /gz$/ }).locator('span').last()).toHaveCSS(
    'font-style',
    'italic',
  );
  await expect(paused.locator('span').first()).toHaveText('q<&😀');
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(field).toHaveText('abcdefg');
  await expect(other).toHaveValue('Plain');
  await expect(first).toHaveText('cde');
  await button(controls, 'Pause').click();
}

test('preserves inline styles across native Stage selections, paste, cut, replay and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const fixture = scriptedStageFixture();
  const project = authored(fixture.envelope);
  delete fixture.envelope.graph.diagram.settings.behaviors;
  delete project.behaviorInstances;
  const sprite = project.sprites.find(({ id }) => id === fixture.spriteId)!;
  sprite.transform.widthPx = 250;
  project.cast.find(({ id }) => id === sprite.castId)!.content = {
    kind: 'text',
    text: 'abcdefg',
    editable: true,
    style: { textAlign: 'left', fontSizePx: 15 },
    runs: [
      { start: 2, end: 5, color: '#197563', fontWeight: 'bold', fontSizePx: 20 },
      { start: 5, end: 7, fontStyle: 'italic' },
    ],
  };
  const second = project.sprites.find(({ id }) => id === fixture.decorativeId)!;
  project.cast.find(({ id }) => id === second.castId)!.content = {
    kind: 'text',
    text: 'Plain',
    editable: true,
  };
  await openScriptedStage(page, fixture);
  await checkStageExport(page);
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await editText(page, stage, controls);
  await button(controls, 'Stop run').click();
  const publish = await openExport(page);
  await review(publish);
  const download = page.waitForEvent('download');
  await button(publish, 'Download Player package').click();
  const archive = await download;
  const buffer = await readFile(await archive.path());
  const hosting = await servePackage(unzipSync(buffer), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const offline = await viewer.newPage();
    await offline.goto(hosting.url);
    const open = offline.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    // WebKit's offline emulation also denies access to a local ZIP via blob:.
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
    await editText(offline, player.getByRole('region', { name: 'Stage', exact: true }), player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
