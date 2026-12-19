import { stageMouse } from './stage-mouse';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportFrame, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

async function explore(
  page: Page,
  stage: Locator,
  controls: Locator,
  probeId: string,
  studio = false,
) {
  const disc = stage.locator(`[data-sprite-id="${probeId}"]`);
  const paint = disc.locator('.studio-stage-ellipse');
  const blue = 'rgb(39, 100, 215)',
    orange = 'rgb(243, 138, 39)',
    green = 'rgb(17, 166, 115)';
  await button(controls, 'Play').click();
  await expect(disc).toHaveAttribute('data-stage-matte', 'true');
  await expect(disc).toHaveAttribute('data-stage-moveable', 'true');
  await expect(paint).toHaveCSS('background-color', blue);
  const labels = stage.locator('.studio-stage-text-content');
  await expect(labels).toHaveCount(6);
  expect(
    await labels.evaluateAll((items) =>
      items
        .filter(({ parentElement: box }) => box!.scrollHeight > box!.clientHeight)
        .map((item) => item.textContent),
    ),
  ).toEqual([]);
  await disc.scrollIntoViewIfNeeded();
  const move = await stageMouse(page, stage, 640, 360);
  await move(360, 180);
  await page.mouse.down();
  await move(410, 180);
  await expect(paint).toHaveCSS('background-color', orange);
  await move(470, 180);
  await page.mouse.up();
  await expect(paint).toHaveCSS('background-color', green);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(paint).toHaveCSS('background-color', green);
  if (studio) {
    const svg = (await exportFrame(page, 'svg')).toString('utf8');
    expect(svg).toContain('#11a673');
    expect(svg).toContain('clipPath');
    const png = await exportFrame(page, 'png');
    const colors = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return [
        [470, 180],
        [340, 150],
        [340, 210],
      ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    }, png.toString('base64'));
    expect(colors).toEqual([
      [17, 166, 115, 255],
      [238, 244, 243, 255],
      [238, 244, 243, 255],
    ]);
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
    const entry = panel
      .locator('[data-event="spriteMessage"][data-outcome="handled"]')
      .filter({ hasText: 'Matte · Intersects true · Within true' })
      .first();
    await entry.getByText('Sprite hits (1)', { exact: true }).click();
    await expect(entry).toContainText('Matte · Intersects true · Within true');
    await button(entry, 'Use event in trial').click();
    const pair = panel.getByRole('group', { name: 'Pair 1', exact: true });
    await expect(pair.getByLabel('Within')).toBeChecked();
    await pair.getByLabel('Within').uncheck();
    await button(panel, 'Run isolated trial').click();
    const result = panel.getByRole('region', { name: 'Trial result', exact: true });
    await expect(result).toContainText('#f38a27');
    await button(pair, 'Use saved positions').click();
    await expect(pair.getByLabel('Intersects')).not.toBeChecked();
    await button(panel, 'Run isolated trial').click();
    await expect(result).toContainText('#2764d7');
    await expect(paint).toHaveCSS('background-color', green);
    await button(panel, 'Close Behavior diagnostics panel').click();
  }
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(button(controls, 'Pause')).toBeEnabled();
  await expect(disc).toHaveAttribute('data-stage-key-target', probeId);
  await expect(disc).toHaveCSS('left', '340px');
  await expect(paint).toHaveCSS('background-color', blue);
  for (let i = 0; i < 4; i++) await disc.press('ArrowRight');
  await expect(disc).toHaveCSS('left', '380px');
  await expect(paint).toHaveCSS('background-color', orange);
  await button(controls, 'Pause').click();
}

test('compares a disc with a notched Matte in Studio, trial, frame exports and the offline Player', async ({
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
  await dialog.getByRole('button', { name: /^Matte lab\b/ }).click();
  const title = 'Matte lab';
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const envelope = await exportStudio(page);
  const project = authored(envelope);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  const named = (name: string) => project.sprites.find((item) => item.name === name)!.id;
  expect(envelope.graph.diagram.metadata.studioTemplate).toBe('studio-matte');
  for (const { definitionId, spriteId } of project.behaviorInstances!) {
    const definition = definitions.find((item) => item.id === definitionId)!;
    await approveScriptedStageSource(
      page,
      { spriteId, definition },
      project.sprites.find((item) => item.id === spriteId)!.name,
    );
  }
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await explore(page, stage, controls, named('Probe'), true);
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
    await explore(
      offline,
      player.getByRole('region', { name: 'Stage', exact: true }),
      player,
      named('Probe'),
    );
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
