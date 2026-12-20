import { createHash, randomUUID } from 'node:crypto';
import { encodeBitmapPng } from '../../src/studio/bitmap';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioEnvelope } from '../../src/studio/document';
import { offlinePackage } from './offline-playback';
import { stageMouse } from './stage-mouse';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

function fixture() {
  const { graph, studio, add } = interactiveExample('Matte artwork', 'Cutout', {
    widthPx: 480,
    heightPx: 300,
    background: '#fff8dd',
  });
  const buttonId = add('Behind', { kind: 'button', text: 'Under' }, 100, 10, 280, 280);
  // Keep the underlying color distinct from the white pixel sample in every theme.
  studio.sprites[0].opacity = 0.6;
  const assetId = randomUUID();
  // Original 8×8 orange square with a pure white 3×3 notch and a transparent 2×2 opening.
  studio.assets.push({
    id: assetId,
    formatVersion: 1,
    mime: 'image/png',
    encoding: 'base64',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAH0lEQVR4nGP4jwTuuChgYAbKFaAJMEAx+QoIWkG6AgDN1ptqymFnJAAAAABJRU5ErkJggg==',
    byteLength: 88,
    widthPx: 8,
    heightPx: 8,
    sha256: '6fa18b26c520421190d4704d41f718fefbcc5833b0b8064c6be8a5359cd687c4',
  });
  const front = add('Cutout', { kind: 'asset', assetId }, 160, 70, 160, 160);
  studio.sprites[1].transform.rotationRad = Math.PI / 4;
  const oval = add(
    'Oval',
    { kind: 'shape', shape: 'ellipse', style: { fill: '#2b7882' } },
    284,
    16,
    88,
    68,
  );
  studio.sprites[2].matte = true;
  const phases = ['enter', 'within', 'leave', 'down', 'upOutside', 'up'];
  const definitions = [
    {
      id: randomUUID(),
      version: 4,
      name: 'Track pointer',
      source: [
        'on spritePointer',
        ...phases.map(
          (phase, i) => `  if event.phase == "${phase}" then
    draw rectangle "${phase}" at 8, ${i * 20 + 8} size 12, 12 color "#266539"
  end if`,
        ),
        'end',
        'on spriteActivated',
        '  draw rectangle "Filled" at 8, 184 size 12, 12 color "#2b7882"',
        'end',
      ].join('\n'),
    },
    {
      id: randomUUID(),
      version: 4,
      name: 'Count clicks',
      source: `property hits as number = 0

on spriteActivated
  set hits to hits + 1
  draw rectangle "Through" at 8, 152 size hits * 10, 12 color "#276f88"
end`,
    },
  ] as const;
  graph.diagram.settings.behaviors = { definitions: [...definitions], bindings: [] };
  studio.behaviorInstances = [front, buttonId, oval].map((spriteId) => ({
    id: randomUUID(),
    definitionId: definitions[spriteId === buttonId ? 1 : 0].id,
    spriteId,
    enabled: true,
    parameters: {},
  }));
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, front, buttonId, definitions };
}

async function checkExport(page: Page) {
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('<clipPath id="matte-0"><path');
  expect(svg).toContain('clip-path="url(#matte-0)"');
  const png = await exportFrame(page, 'png');
  const [ink, notch, hole, under] = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 300;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
    return [pixel(170, 150), pixel(240, 79), pixel(240, 166), pixel(120, 79)];
  }, png.toString('base64'));
  expect(ink).toEqual([220, 68, 32, 255]);
  expect(under).not.toEqual([255, 255, 255, 255]);
  expect(notch).toEqual(under);
  expect(hole).toEqual(under);
}

async function tryMatte(page: Page, stage: Locator, controls: Locator, capture = false) {
  const cutout = stage.locator('[data-stage-matte]').filter({ has: page.locator('img') });
  const oval = stage
    .locator('[data-stage-matte]')
    .filter({ has: page.locator('.studio-stage-ellipse') });
  const draw = (name: string) => stage.locator(`[data-drawing="${name}"]`);
  await button(controls, 'Play').click();
  await expect(cutout).toHaveAttribute('data-stage-pointer-sprite', 'true');
  await cutout.scrollIntoViewIfNeeded();
  await expect(cutout).toHaveCSS('clip-path', /^path\(/);
  await expect(oval).toHaveCSS('clip-path', /^ellipse\(/);
  const move = await stageMouse(page, stage, 480, 300);
  // A 45-degree rotation puts the white notch on the upper tip of the diamond.
  await move(170, 150);
  await expect(draw('enter')).toBeVisible();
  await expect(draw('within')).toBeVisible();
  await page.mouse.down();
  await expect(draw('down')).toBeVisible();
  await move(240, 79);
  await expect(draw('leave')).toBeVisible();
  await page.mouse.up();
  await expect(draw('upOutside')).toBeVisible();
  await expect(draw('Through')).toHaveCount(0);
  await expect(draw('Filled')).toHaveCount(0);
  await page.mouse.down();
  await page.mouse.up();
  await expect(draw('Through')).toHaveAttribute('width', '10');
  await move(240, 150);
  await page.mouse.down();
  await page.mouse.up();
  await expect(draw('Through')).toHaveAttribute('width', '20');
  // Both presentation cameras auto-fit. Enlarge the panel or viewport and
  // verify that Stage zoom actually changed before taking another sample.
  const zoom = () =>
    stage.locator('[data-stage-frame]').evaluate((el) => el.getBoundingClientRect().width / 480);
  const initialZoom = await zoom();
  if (capture) await button(stage, 'Maximize Stage panel').click();
  else await page.setViewportSize({ width: 1550, height: 1200 });
  await expect.poll(zoom).toBeGreaterThan(initialZoom + 0.1);
  await cutout.scrollIntoViewIfNeeded();
  const magnified = await stageMouse(page, stage, 480, 300);
  await magnified(240, 79);
  await page.mouse.down();
  await page.mouse.up();
  await expect(draw('Through')).toHaveAttribute('width', '30');
  await magnified(290, 22);
  await page.mouse.down();
  await page.mouse.up();
  await expect(draw('Through')).toHaveAttribute('width', '40');
  await expect(draw('Filled')).toHaveCount(0);
  await magnified(328, 50);
  await page.mouse.down();
  await page.mouse.up();
  await expect(draw('Filled')).toBeVisible();
  await expect(draw('up')).toBeVisible();
  if (capture) await button(stage, 'Restore Stage panel').click();
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(draw('Through')).toHaveAttribute('width', '40');
  await expect(draw('upOutside')).toBeVisible();
  if (capture) await checkExport(page);
  await button(controls, 'Reset').click();
  await expect(draw('Through')).toHaveCount(0);
}

test('rotated PNG Matte passes clicks through white and transparent pixels in Studio, frame exports and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, front, buttonId, definitions } = fixture();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'matte.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const picker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const stage = page.locator('.studio-dock-stage');
  // Loading the ruler preference refits the frame to the remaining Stage area.
  await expect(button(stage, 'Stage vertical ruler')).toBeVisible();
  const width = () =>
    stage.locator('[data-stage-frame]').evaluate((el) => el.getBoundingClientRect().width);
  const before = await width();
  await button(stage, 'Zoom In').click();
  await expect.poll(width).toBeGreaterThan(before * 1.15);
  const pickAtCenter = async () => {
    const move = await stageMouse(page, stage, 480, 300);
    await move(240, 150);
    await page.mouse.down();
    await page.mouse.up();
  };
  await picker.selectOption(buttonId);
  await pickAtCenter();
  await expect(picker).toHaveValue(front);
  const ink = page.getByRole('combobox', { name: 'Ink', exact: true });
  await expect(ink).toHaveValue('copy');
  await ink.selectOption('matte');
  await expect(ink).toHaveValue('matte');
  await pickAtCenter();
  await expect(picker).toHaveValue(buttonId);
  const project = authored(await exportStudio(page));
  expect(project.sprites.map((s) => s.matte)).toEqual([undefined, true, true]);
  await approveScriptedStageSource(page, { spriteId: front, definition: definitions[0] }, 'Cutout');
  await approveScriptedStageSource(
    page,
    { spriteId: buttonId, definition: definitions[1] },
    'Behind',
  );
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await tryMatte(page, stage, controls, true);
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
    await tryMatte(offline, player.getByRole('region', { name: 'Stage', exact: true }), player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('a reflected skewed PNG sends clicks through its two transformed openings in Studio and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  const { envelope, front, buttonId, definitions } = fixture();
  const cutout = authored(envelope).sprites[1];
  cutout.matte = true;
  cutout.transform.flipH = true;
  cutout.transform.skewDeg = 30;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'reflected.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: envelope.graph.diagram.name, level: 1, exact: true }),
  ).toBeVisible();
  await approveScriptedStageSource(page, { spriteId: front, definition: definitions[0] }, 'Cutout');
  await approveScriptedStageSource(
    page,
    { spriteId: buttonId, definition: definitions[1] },
    'Behind',
  );
  async function check(stage: Locator, controls: Locator) {
    await button(controls, 'Play').click();
    const tile = stage.locator('[data-stage-matte]').filter({ has: stage.page().locator('img') });
    await expect(tile).toHaveAttribute('data-stage-pointer-sprite', 'true');
    await tile.scrollIntoViewIfNeeded();
    const move = await stageMouse(stage.page(), stage, 480, 300);
    const hit = async (x: number, y: number) => {
      await move(x, y);
      await stage.page().mouse.down();
      await stage.page().mouse.up();
    };
    const through = stage.locator('[data-drawing="Through"]');
    const filled = stage.locator('[data-drawing="Filled"]');
    // Rotate the reflected local x axis to 225° and the tilted y axis to 165°.
    // The white notch has moved from (240,79) to the lower right.
    await hit(324, 172);
    await expect(through).toHaveAttribute('width', '10');
    await hit(240, 150);
    await expect(through).toHaveAttribute('width', '20');
    await expect(filled).toHaveCount(0);
    await hit(240, 100);
    await expect(filled).toBeVisible();
    await expect(through).toHaveAttribute('width', '20');
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-dock-stage');
  await button(stage, 'Preview Stage').click();
  await check(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version } of definitions) {
      await sources.getByText(name + ' · v' + version, { exact: true }).click();
      await button(sources, 'Allow ' + name).click();
    }
    await check(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});

test('distorts one corner on Stage and preserves the three anchors, Cast, holes and projected clicks in Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  const { envelope, front, buttonId, definitions } = fixture();
  const project = authored(envelope);
  const cutout = project.sprites[1];
  cutout.matte = true;
  cutout.transform.rotationRad = Math.PI / 2;
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'corners.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const title = page.getByRole('heading', {
    name: envelope.graph.diagram.name,
    level: 1,
    exact: true,
  });
  await expect(title).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const picker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const tool = button(stage, 'Distort corners');
  const reset = button(inspector, 'Reset corners');
  const first = button(stage, 'Distort top left of Cutout');
  const points = () =>
    stage
      .locator('[data-corner]')
      .evaluateAll((nodes) =>
        nodes.map((el) => [
          parseFloat((el as HTMLElement).style.left),
          parseFloat((el as HTMLElement).style.top),
        ]),
      );
  const original = [
    [320, 70],
    [320, 230],
    [160, 230],
    [160, 70],
  ];
  const moved = [[370, 120], ...original.slice(1)];
  await picker.selectOption(front);
  await tool.click();
  await expect(first).toBeVisible();
  await expect.poll(points).toEqual(original);
  const move = await stageMouse(page, stage, 480, 300);
  await move(320, 70);
  await page.mouse.down();
  await move(370, 120);
  await expect.poll(async () => (await points())[0][0]).toBeGreaterThan(366);
  expect((await points()).slice(1)).toEqual(original.slice(1));
  await first.press('Escape');
  await page.mouse.up();
  await expect.poll(points).toEqual(original);
  await expect(reset).toHaveCount(0);
  await move(320, 70);
  await page.mouse.down();
  await move(370, 120);
  await page.mouse.up();
  await expect(reset).toBeEnabled();
  expect(Math.abs((await points())[0][1] - 120)).toBeLessThan(3);
  expect((await points()).slice(1)).toEqual(original.slice(1));
  await button(page, 'Undo').click();
  await expect.poll(points).toEqual(original);
  // Shift nudges are measured in Stage space, even with a rotated local axis.
  for (const arrow of ['Right', 'Down'])
    for (let i = 0; i < 5; i++) await first.press('Shift+Arrow' + arrow);
  await expect.poll(points).toEqual(moved);
  await reset.click();
  await expect.poll(points).toEqual(original);
  await button(page, 'Undo').click();
  await expect.poll(points).toEqual(moved);
  await button(page, 'Redo').click();
  await expect.poll(points).toEqual(original);
  await button(page, 'Undo').click();
  await expect.poll(points).toEqual(moved);
  const lock = inspector.getByRole('checkbox', { name: 'Lock geometry' });
  await lock.click();
  await expect(first).toHaveCount(0);
  await expect(reset).toBeDisabled();
  await lock.click();
  await expect(first).toBeVisible();
  await first.press('v');
  await expect(first).toHaveCount(0);
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toEqual(project.cast);
  expect(saved.sprites[1].transform).toEqual({
    ...cutout.transform,
    quad: [
      { x: 0.3125, y: -0.3125 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
  });
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await picker.selectOption(front);
  await tool.click();
  await expect.poll(points).toEqual(moved);
  await first.press('Escape');
  await expect(first).toHaveCount(0);
  await approveScriptedStageSource(page, { spriteId: front, definition: definitions[0] }, 'Cutout');
  await approveScriptedStageSource(
    page,
    { spriteId: buttonId, definition: definitions[1] },
    'Behind',
  );
  async function check(view: Locator, controls: Locator) {
    await button(controls, 'Play').click();
    const tile = view.locator('[data-stage-matte]').filter({ has: view.page().locator('img') });
    await expect(tile).toHaveAttribute('data-stage-pointer-sprite', 'true');
    await expect(tile).toHaveCSS('transform', /^matrix3d/);
    await tile.scrollIntoViewIfNeeded();
    const mouse = await stageMouse(view.page(), view, 480, 300);
    const hit = async (x: number, y: number) => {
      await mouse(x, y);
      await view.page().mouse.down();
      await view.page().mouse.up();
    };
    const through = view.locator('[data-drawing="Through"]');
    const filled = view.locator('[data-drawing="Filled"]');
    // The new center lies at the intersection of the two diagonals, not the
    // average of the four corners. The transparent opening follows it.
    await hit(265, 175);
    await expect(through).toHaveAttribute('width', '10');
    await hit(336, 138);
    await expect(through).toHaveAttribute('width', '20');
    await expect(filled).toHaveCount(0);
    await hit(232, 144);
    await expect(filled).toBeVisible();
    await expect(through).toHaveAttribute('width', '20');
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await check(stage, controls);
  for (const format of ['png', 'svg'] as const) {
    const file = await exportFrame(page, format);
    const colors = await page.evaluate(
      async (data) => {
        const image = new Image();
        image.src = data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 300;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        return [
          [232, 144],
          [336, 138],
          [265, 175],
          [125, 138],
        ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
      },
      'data:image/' + (format === 'svg' ? 'svg+xml' : 'png') + ';base64,' + file.toString('base64'),
    );
    expect(colors[0]).toEqual([220, 68, 32, 255]);
    expect(colors[1]).toEqual(colors[3]);
    expect(colors[2]).toEqual(colors[3]);
  }
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version } of definitions) {
      await sources.getByText(name + ' · v' + version, { exact: true }).click();
      await button(sources, 'Allow ' + name).click();
    }
    await check(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});

test('switches Ink, restores the selected Cast mask and passes clicks through it in Studio and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(125000);
  const { envelope, front, buttonId, definitions } = fixture();
  const project = authored(envelope);
  project.sprites[1].transform.rotationRad = 0;
  function addMask(name: string, grays: number[]) {
    const data = new Uint8ClampedArray(
      grays.flatMap((c) => (c < 0 ? [0, 0, 0, 0] : [c, c, c, 255])),
    );
    const bytes = Buffer.from(encodeBitmapPng({ width: 4, height: 1, data }));
    const assetId = randomUUID();
    project.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      widthPx: 4,
      heightPx: 1,
      data: bytes.toString('base64'),
      byteLength: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    const id = randomUUID();
    project.cast.push({ id, name, content: { kind: 'asset', assetId } });
    return id;
  }
  const first = addMask('Right', [255, 128, 0, 0]);
  const second = addMask('Left', [0, 128, 255, -1]);
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'mask.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const stage = page.locator('.studio-dock-stage');
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const picker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const ink = inspector.getByRole('combobox', { name: 'Ink', exact: true });
  const mask = inspector.getByRole('combobox', { name: 'Mask image', exact: true });
  const select = async (mode: string) => {
    await ink.selectOption(mode);
    await expect(ink).toHaveValue(mode);
    await expect(ink).toBeEnabled();
  };
  await picker.selectOption(front);
  await expect(ink).toHaveValue('copy');
  await select('blend');
  await select('matte');
  await select('mask');
  await expect(mask).toHaveValue(first);
  await button(inspector, 'Edit mask in Paint').click();
  const paint = page.getByRole('region', { name: 'Paint panel', exact: true });
  await expect(paint.getByLabel('Open Cast image')).toHaveValue(first);
  await expect(paint.getByLabel('Paint bitmap')).toBeVisible();
  await button(paint, 'Close Paint panel').click();
  await picker.selectOption(front);
  await expect(mask).toHaveValue(first);
  await select('backgroundTransparent');
  const key = inspector.getByRole('textbox', { name: 'Transparent color', exact: true });
  await key.fill('#dc4420');
  await key.press('Enter');
  await expect(key).toHaveValue('#dc4420');
  await expect(ink).toBeEnabled();
  const sample = async (format: 'png' | 'svg') => {
    const file = await exportFrame(page, format);
    return page.evaluate(
      async (data) => {
        const image = new Image();
        image.src = data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 300;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        return [
          [180, 196],
          [220, 196],
          [260, 196],
          [300, 196],
          [128, 196],
          [180, 90],
        ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
      },
      'data:image/' + (format === 'svg' ? 'svg+xml' : 'png') + ';base64,' + file.toString('base64'),
    );
  };
  const keyed = await sample('png');
  expect(keyed[0]).toEqual(keyed[4]);
  expect(keyed[5]).toEqual([255, 255, 255, 255]);
  await select('notCopy');
  expect((await sample('png'))[0]).toEqual([35, 187, 223, 255]);
  await select('copy');
  await select('mask');
  await mask.selectOption(second);
  await expect(mask).toHaveValue(second);
  await button(page, 'Undo').click();
  await expect(mask).toHaveValue(first);
  await button(page, 'Redo').click();
  await expect(mask).toHaveValue(second);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await picker.selectOption(front);
  await expect(mask).toHaveValue(second);
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toEqual(project.cast);
  expect(saved.assets).toEqual(project.assets);
  expect(saved.sprites[1].ink).toEqual({ kind: 'mask', castId: second });
  expect(saved.sprites[1].matte).toBeFalsy();
  for (const format of ['png', 'svg'] as const) {
    const [black, gray, white, clear, under, notch] = await sample(format);
    expect(black).toEqual([220, 68, 32, 255]);
    expect(white).toEqual(under);
    expect(clear).toEqual(under);
    expect(notch).toEqual([255, 255, 255, 255]);
    for (let i = 0; i < 3; i++)
      expect(Math.abs(gray[i] - (black[i] + under[i]) / 2)).toBeLessThan(3);
  }
  await approveScriptedStageSource(page, { spriteId: front, definition: definitions[0] }, 'Cutout');
  await approveScriptedStageSource(
    page,
    { spriteId: buttonId, definition: definitions[1] },
    'Behind',
  );
  async function check(view: Locator, controls: Locator) {
    await button(controls, 'Play').click();
    const tile = view.locator('[data-stage-ink="mask"]');
    await expect(tile).toHaveAttribute('data-stage-pointer-sprite', 'true');
    await tile.scrollIntoViewIfNeeded();
    const move = await stageMouse(view.page(), view, 480, 300);
    async function hit(x: number) {
      await move(x, 196);
      await view.page().mouse.down();
      await view.page().mouse.up();
    }
    const through = view.locator('[data-drawing="Through"]');
    const filled = view.locator('[data-drawing="Filled"]');
    await hit(260);
    await expect(through).toHaveAttribute('width', '10');
    await hit(300);
    await expect(through).toHaveAttribute('width', '20');
    await expect(filled).toHaveCount(0);
    await hit(220);
    await expect(filled).toBeVisible();
    await expect(through).toHaveAttribute('width', '20');
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await check(stage, controls);
  await button(controls, 'Stop run').click();
  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    for (const { name, version } of definitions) {
      await sources.getByText(name + ' · v' + version, { exact: true }).click();
      await button(sources, 'Allow ' + name).click();
    }
    await check(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});
