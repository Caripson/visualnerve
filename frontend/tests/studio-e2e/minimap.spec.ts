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
  dotId: string,
  mirrorId: string,
  checkExport = false,
) {
  const sprite = (id: string) => stage.locator(`[data-sprite-id="${id}"]`);
  const dot = sprite(dotId);
  const marker = sprite(mirrorId);
  const north = stage.locator('[data-drawing="North tick"]');
  const west = stage.locator('[data-drawing="West tick"]');
  await button(controls, 'Play').click();
  await expect(dot).toHaveAttribute('data-stage-moveable', 'true');
  await expect(marker).toHaveCSS('left', '336px');
  await expect(marker).toHaveCSS('top', '156px');
  await expect(marker).toHaveCSS('width', '48px');
  await expect(marker).toHaveCSS('height', '48px');
  await dot.scrollIntoViewIfNeeded();
  const move = await stageMouse(page, stage, 640, 360);
  const start = await move(82, 174);
  await page.mouse.down();
  const end = await move(160, 198);
  const x = 70 + end.x - start.x;
  const y = 162 + end.y - start.y;
  const cx = 252 + 2 * (x - 28 + 12);
  const cy = 88 + 2 * (y - 128 + 12);
  await expect(dot).toHaveCSS('left', x + 'px');
  await expect(dot).toHaveCSS('top', y + 'px');
  await expect(marker).toHaveCSS('left', cx - 24 + 'px');
  await expect(marker).toHaveCSS('top', cy - 24 + 'px');
  await page.mouse.up();
  await expect(north).toHaveAttribute('x1', String(cx));
  await expect(west).toHaveAttribute('y1', String(cy));
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(marker).toHaveCSS('left', cx - 24 + 'px');
  await expect(north).toHaveAttribute('x1', String(cx));
  if (checkExport) {
    const svg = (await exportFrame(page, 'svg')).toString('utf8');
    expect(svg).toContain(`translate(${cx} ${cy})`);
    expect(svg).toContain('rx="22.5"');
    expect(svg).toContain('data:image/png;base64,');
    const png = await exportFrame(page, 'png');
    const colors = await page.evaluate(
      async ({ data, cx, cy, x, y }) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
        return [pixel(x + 12, y + 12), pixel(cx + 16, cy), pixel(cx, 82), pixel(246, cy)];
      },
      { data: png.toString('base64'), cx, cy, x, y },
    );
    for (const color of colors) expect(color).toEqual([227, 72, 41, 255]);
  }
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect(dot).toHaveCSS('left', '70px');
  await expect(marker).toHaveCSS('left', '336px');
  await expect(north).toHaveAttribute('x1', '360');
  await dot.press('ArrowRight');
  await expect(dot).toHaveCSS('left', '74px');
  await expect(marker).toHaveCSS('left', '344px');
  await expect(north).toHaveAttribute('x1', '368');
  await button(controls, 'Pause').click();
}

test('maps a harbor marker at two scales in Studio, frame exports and the offline Player', async ({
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
  await dialog.getByRole('button', { name: /^Map explorer\b/ }).click();
  const title = 'Map explorer';
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const envelope = await exportStudio(page);
  const project = authored(envelope);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  const named = (name: string) => project.sprites.find((item) => item.name === name)!.id;
  expect(envelope.graph.diagram.metadata.studioTemplate).toBe('studio-minimap');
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
  await explore(page, stage, controls, named('Mini marker'), named('Large marker'), true);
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
      named('Mini marker'),
      named('Large marker'),
    );
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
