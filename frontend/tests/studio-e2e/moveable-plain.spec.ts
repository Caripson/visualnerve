import { randomUUID } from 'node:crypto';
import { stageMouse } from './stage-mouse';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { blankGraph } from '../../src/model/types';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioEnvelope,
} from '../../src/studio/document';
import type { StudioPlayerContent } from '../../src/studio/player/document';
import { authored, exportFrame, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';

function counters() {
  const graph = blankGraph('Two counters', 'freeform');
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const castId = randomUUID();
  project.stageFrame = { widthPx: 480, heightPx: 240, background: '#ffffff' };
  const frameCount = 1800;
  project.scenes.push({ id: sceneId, name: 'Try a move', frameCount });
  project.cues = [
    { id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'done' } },
  ];
  project.cast.push({
    id: castId,
    name: 'Counter',
    content: { kind: 'shape', shape: 'ellipse', style: { fill: '#277958' } },
  });
  for (const [name, xPx] of [
    ['Loose', 40],
    ['Fixed', 360],
  ] as const) {
    const spriteId = randomUUID();
    const channelId = randomUUID();
    project.channels.push({ id: channelId, name, sceneId });
    project.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx: 40, widthPx: 80, heightPx: 80, rotationRad: 0 },
    });
    project.spans.push({
      id: randomUUID(),
      spriteId,
      channelId,
      firstFrame: 0,
      endFrame: frameCount,
    });
  }
  graph.diagram.settings.studio = project;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph } satisfies StudioEnvelope;
}

test('drags one of two counters without any scripts in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const envelope = counters();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'counters.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const [loose, fixed] = authored(envelope).spans;
  const score = page.getByRole('region', { name: 'Score editing', exact: true });
  await score.locator(`[data-span-id="${loose.id}"] > button`).press('Enter');
  await score.getByRole('checkbox', { name: 'Moveable', exact: true }).press('Space');
  await expect(
    page
      .getByRole('region', { name: 'Inspector panel', exact: true })
      .getByRole('checkbox', { name: 'Moveable', exact: true }),
  ).toBeChecked();
  const timeline = score.getByRole('region', { name: 'Score channels and frames' });
  await timeline.evaluate((el) => {
    el.scrollLeft = 1200;
    el.scrollTop = el.scrollHeight;
  });
  const symbol = score.locator(`[data-span-id="${loose.id}"] > button span svg`);
  await expect(symbol).toBeInViewport();
  const header = timeline.locator('.studio-score-ruler .studio-score-track-label');
  expect((await symbol.boundingBox())!.x).toBeGreaterThanOrEqual(
    await header.evaluate((el) => el.getBoundingClientRect().right),
  );
  const saved = await exportStudio(page);
  const initial = authored(saved);
  expect(saved.graph.diagram.settings.behaviors?.definitions ?? []).toEqual([]);
  expect(initial.spans).toEqual([{ ...loose, moveable: true }, fixed]);

  async function tryCounters(view: Page, stage: Locator, controls: Locator) {
    const counter = stage.locator(`[data-sprite-id="${loose.spriteId}"]`);
    const stationary = stage.locator(`[data-sprite-id="${fixed.spriteId}"]`);
    await expect(button(controls, 'Play')).toBeEnabled();
    await button(controls, 'Play').click();
    await expect(counter).toHaveAttribute('data-stage-moveable', 'true');
    await expect(stationary).not.toHaveAttribute('data-stage-moveable', 'true');
    await counter.scrollIntoViewIfNeeded();
    const move = await stageMouse(view, stage, 480, 240);
    const begin = async (x: number, y: number) => {
      const position = await move(x, y);
      await view.mouse.down();
      return position;
    };
    await begin(400, 80);
    await move(320, 180);
    await view.mouse.up();
    const start = await begin(60, 80);
    const end = await move(220, 160);
    const left = 40 + end.x - start.x,
      top = 40 + end.y - start.y;
    await expect(counter).toHaveCSS('left', left + 'px');
    await view.mouse.up();
    await expect(counter).toHaveCSS('top', top + 'px');

    // Losing focus during a second drag restores the previous drop.
    const second = await begin(240, 160);
    const interrupted = await move(120, 80);
    await expect(counter).toHaveCSS('left', left + interrupted.x - second.x + 'px');
    await view.evaluate(() => window.dispatchEvent(new Event('blur')));
    await view.mouse.up();
    await expect(counter).toHaveCSS('left', left + 'px');
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    await expect(counter).toHaveCSS('left', left + 'px');
    await expect(counter).toHaveCSS('top', top + 'px');
    await expect(stationary).toHaveCSS('left', '360px');
    await expect(stationary).toHaveCSS('top', '40px');
    if (view === page) {
      const svg = (await exportFrame(page, 'svg')).toString('utf8');
      expect(svg).toContain(`translate(${left + 40} ${top + 40})`);
      expect(svg).toContain('translate(400 80)');
    }
    await button(controls, 'Reset').click();
    await expect(counter).toHaveCSS('left', '40px');
    await expect(counter).toHaveCSS('top', '40px');
  }

  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await tryCounters(page, stage, controls);
  await button(controls, 'Stop run').click();
  expect(authored(await exportStudio(page))).toEqual(initial);

  const publish = await openExport(page);
  await expect(button(publish, 'Review package')).toBeVisible();
  await review(publish);
  const download = page.waitForEvent('download');
  await button(publish, 'Download Player package').click();
  const archive = await download;
  const buffer = await readFile(await archive.path());
  const files = unzipSync(buffer);
  const content = JSON.parse(
    new TextDecoder().decode(files['content.json']),
  ) as StudioPlayerContent;
  const settings = content.graph.diagram.settings;
  expect(settings.behaviors?.definitions ?? []).toEqual([]);
  expect(getStudioProject(content.graph)?.spans).toEqual(initial.spans);
  const hosting = await servePackage(files, false);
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
    await expect(
      player.getByRole('heading', { name: envelope.graph.diagram.name, level: 1 }),
    ).toBeVisible();
    await expect(player.getByRole('region', { name: 'Behavior sources', exact: true })).toHaveCount(
      0,
    );
    await tryCounters(offline, player.getByRole('region', { name: 'Stage', exact: true }), player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
