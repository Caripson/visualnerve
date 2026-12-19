import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

async function trySlider(
  page: Page,
  stage: Locator,
  controls: Locator,
  handleId: string,
  sunId: string,
) {
  const sprite = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);
  const handle = sprite(handleId);
  const sun = sprite(sunId);
  const frame = stage.locator('[data-stage-frame]');
  const check = async (x: number, y: number) => {
    await expect(handle).toHaveCSS('left', x + 'px');
    await expect(handle).toHaveCSS('top', '250px');
    await expect(sun).toHaveCSS('top', y + 'px');
  };
  await button(controls, 'Play').click();
  await expect(handle).toHaveAttribute('data-stage-pointer-sprite', 'true');
  await handle.scrollIntoViewIfNeeded();
  await expect(handle.locator('.studio-stage-shape')).toHaveCSS(
    'background-color',
    'rgb(0, 121, 99)',
  );
  await expect(button(stage, 'Activate Handle')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(button(stage, 'Activate Handle')).toHaveCSS('border-top-width', '0px');
  await check(234, 82);
  const box = (await frame.boundingBox())!;
  const move = (x: number, y: number) =>
    page.mouse.move(box.x + (x * box.width) / 500, box.y + (y * box.height) / 320);
  await move(256, 266);
  await page.mouse.down();
  await move(40, 290);
  await check(84, 132);
  await expect(sun.locator('.studio-stage-shape')).toHaveCSS(
    'background-color',
    'rgb(255, 137, 83)',
  );
  await move(464, 115);
  await check(384, 32);
  await page.mouse.up();
  await expect(sun.locator('.studio-stage-shape')).toHaveCSS(
    'background-color',
    'rgb(255, 206, 98)',
  );
  const action = button(stage, 'Activate Handle');
  await action.press('ArrowLeft');
  await check(369, 37);
  await action.press('Shift+ArrowLeft');
  await check(366, 38);
  await action.press('ArrowRight');
  await check(381, 33);
  await action.press('ArrowRight');
  await check(384, 32);
  await action.press('Enter');
  await check(84, 132);
  await button(stage, 'Activate Handle').press('Space');
  await check(159, 107);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await check(159, 107);
  await button(controls, 'Reset').click();
  await check(234, 82);
}

test('drags the Daylight slider in Studio and the exported offline Player and verifies both replays', async ({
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
  await dialog.getByRole('button', { name: /^Daylight slider\b/ }).click();
  const title = 'The light at sea';
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const envelope = await exportStudio(page);
  const project = authored(envelope);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  const named = (name: string) => project.sprites.find((item) => item.name === name)!.id;
  expect(envelope.graph.diagram.metadata.studioTemplate).toBe('studio-slider');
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
  await trySlider(page, stage, controls, named('Handle'), named('Sun'));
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
    await trySlider(
      offline,
      player.getByRole('region', { name: 'Stage', exact: true }),
      player,
      named('Handle'),
      named('Sun'),
    );
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
