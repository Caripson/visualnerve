import { stageMouse } from './stage-mouse';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

async function tryParcels(
  page: Page,
  stage: Locator,
  controls: Locator,
  freeId: string,
  railId: string,
) {
  const sprite = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);
  const free = sprite(freeId);
  const guided = sprite(railId);
  await button(controls, 'Play').click();
  await expect(free).toHaveAttribute('data-stage-moveable', 'true');
  await expect(guided).toHaveAttribute('data-stage-moveable', 'true');
  await expect(free).toHaveCSS('cursor', 'grab');
  await free.scrollIntoViewIfNeeded();
  const move = await stageMouse(page, stage, 640, 360);
  // Pick up near the left edge. Keep the offset through motion and release.
  const start = await move(88, 126);
  await page.mouse.down();
  const end = await move(490, 146);
  const left = 70 + end.x - start.x;
  await expect(free).toHaveCSS('left', left + 'px');
  await page.mouse.up();
  await expect(free).toHaveCSS('top', 88 + end.y - start.y + 'px');
  const railStart = await move(118, 262);
  await page.mouse.down();
  const middle = await move(302, 196);
  await expect(guided).toHaveCSS('left', 70 + middle.x - railStart.x + 'px');
  await expect(guided).toHaveCSS('top', '223px');
  await move(580, 318);
  await page.mouse.up();
  await expect(guided).toHaveCSS('left', '472px');
  await expect(guided).toHaveCSS('top', '224px');
  await expect(guided).not.toHaveAttribute('data-stage-moveable', 'true');
  await expect(free).toHaveAttribute('data-stage-moveable', 'true');
  await move(520, 262);
  await page.mouse.down();
  await move(150, 262);
  await page.mouse.up();
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(guided).toHaveCSS('left', '472px');
  await expect(free).toHaveCSS('left', left + 'px');
  await button(controls, 'Reset').click();
  await expect(guided).toHaveCSS('left', '70px');
  await expect(free).toHaveCSS('left', '70px');
}

test('drags the free parcel and locks a second copy on delivery in Studio and the exported offline Player and verifies both replays', async ({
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
  await dialog.getByRole('button', { name: /^Parcel sorting\b/ }).click();
  const title = 'Parcel sorting';
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const envelope = await exportStudio(page);
  const project = authored(envelope);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  const named = (name: string) => project.sprites.find((item) => item.name === name)!.id;
  expect(envelope.graph.diagram.metadata.studioTemplate).toBe('studio-moveable');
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
  await tryParcels(page, stage, controls, named('Free parcel'), named('Rail parcel'));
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
    await tryParcels(
      offline,
      player.getByRole('region', { name: 'Stage', exact: true }),
      player,
      named('Free parcel'),
      named('Rail parcel'),
    );
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
