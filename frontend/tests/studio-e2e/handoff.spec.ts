import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportFrame, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';

test.use({ actionTimeout: 10000 });

async function example(page: Page, template: string, title: string) {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: new RegExp('^' + template + '\\b') }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const movie = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  return { code, movie, stage, controls };
}

async function approve(movie: Locator, name: string) {
  await button(movie, 'Review saved source').click();
  const prompt = movie.getByRole('group', { name: 'Review ' + name, exact: true });
  await button(prompt, 'Allow saved source').click();
}

test('holds a keyframed sun across the Score gap in Studio, frame exports and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const script = 'Hold the sun';
  const { code, movie, stage, controls } = await example(page, 'Score handoff', 'Catch the sun');
  const envelope = await exportStudio(page);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  const [first, second, cursorSpan] = authored(envelope).spans;
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  await code.getByRole('combobox', { name: 'Code scope', exact: true }).selectOption('movie');
  await movie
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: script });
  await approve(movie, script);
  await button(code, 'Close Code panel').click();
  await button(stage, 'Preview Stage').click();

  async function runHandoff(surface: Locator, transport: Locator, checkExport = false) {
    const sun = surface.locator(`[data-sprite-id="${first.spriteId}"]`);
    const cursor = surface.locator(`[data-sprite-id="${cursorSpan.spriteId}"]`);
    await button(transport, 'Play').click();
    // Each stop is a Score wait cue. Its position stays exact until the next click.
    await expect(cursor).toHaveCSS('left', '189px');
    await expect(sun).toHaveCSS('left', '168px');
    await sun.click();
    await expect(cursor).toHaveCSS('left', '429px');
    await expect(sun).toHaveCSS('left', '168px');
    await expect(sun).toHaveAttribute('data-span-id', first.id);
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
    await expect(sun).toHaveCSS('left', '168px');
    await expect(sun).toHaveCSS('top', '60px');
    if (checkExport) {
      await expect(
        transport.getByRole('group', { name: 'Score channels under script control' }),
      ).toHaveText('Channel 1 · Sun · Script control from frame 30');
      const svg = (await exportFrame(page, 'svg')).toString('utf8');
      expect(svg).toContain('#ffda54');
      expect(svg).toContain('translate(200 92)');
      const png = await exportFrame(page, 'png');
      const pixel = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return [...context.getImageData(200, 92, 1, 1).data];
      }, png.toString('base64'));
      expect(pixel).toEqual([255, 218, 84, 255]);
    }
    await button(transport, 'Play').click();
    await sun.click();
    await expect(cursor).toHaveCSS('left', '549px');
    await expect(sun).toHaveCSS('left', '528px');
    await expect(sun).toHaveAttribute('data-span-id', second.id);
    if (checkExport)
      await expect(
        transport.getByRole('group', { name: 'Score channels under script control' }),
      ).toHaveCount(0);
    await sun.click();
    await expect(cursor).toHaveCSS('left', '189px');
    await expect(sun).toHaveAttribute('data-span-id', first.id);
    await button(transport, 'Reset').click();
    await expect(cursor).toHaveCSS('left', '69px');
    await expect(sun).toHaveCSS('left', '48px');
  }
  await runHandoff(stage, controls, true);
  await button(controls, 'Stop run').click();

  const publish = await openExport(page);
  await expect(button(publish, 'Review package')).toBeVisible();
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

    await runHandoff(player.getByRole('region', { name: 'Stage', exact: true }), player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
