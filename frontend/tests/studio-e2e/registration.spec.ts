import { offlinePlayback } from './offline-playback';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator } from '@playwright/test';
import { unzipSync } from 'fflate';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';

function fixture() {
  const { graph, studio, add, place } = interactiveExample('Pin an image', 'Registration', {
    widthPx: 480,
    heightPx: 300,
    background: '#fff8dd',
  });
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
  const first = add('Tile', { kind: 'asset', assetId }, 80, 100, 80, 80);
  const second = place('Second tile', studio.cast[0].id, 300, 120, 80, 80);
  studio.sprites[0].transform.rotationRad = Math.PI / 2;
  for (const sprite of studio.sprites) sprite.matte = true;
  studio.tracks = [
    {
      id: randomUUID(),
      spanId: studio.spans[1].id,
      property: 'scale',
      keyframes: [{ id: randomUUID(), frame: 0, value: 1.5 }],
    },
  ];
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, first, second };
}

test('sets a shared bitmap registration point and a sprite pivot with rotation, scale and Matte in Studio and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, first, second } = fixture();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'registration.json',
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
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const registration = inspector.getByRole('form', { name: 'Registration point' });
  const pivot = inspector.getByRole('form', { name: 'Pivot' });
  const input = (name: string) => inspector.getByRole('spinbutton', { name, exact: true });
  const picker = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  const sprite = (view: Locator, id: string) => view.locator(`[data-sprite-id="${id}"]`);
  const rotated = sprite(stage, first);
  const enlarged = sprite(stage, second);
  await button(cast, 'Tile').click();
  await button(cast, 'Edit registration point').click();
  const preview = button(registration, 'Set registration point on image');
  await expect(preview).toBeVisible();
  await expect(input('Registration X (px)')).toHaveValue('4');
  const box = (await preview.boundingBox())!;
  await preview.click({ position: { x: box.width / 4, y: box.height / 2 } });
  await expect(input('Registration X (px)')).toHaveValue('2');
  await preview.press('ArrowDown');
  await expect(input('Registration Y (px)')).toHaveValue('5');
  await input('Registration Y (px)').fill('4');
  await button(registration, 'Save registration point').click();
  await expect(rotated).toHaveCSS('top', '120px');
  await expect(enlarged).toHaveCSS('left', '320px');
  await undo.click();
  await expect(rotated).toHaveCSS('top', '100px');
  await expect(enlarged).toHaveCSS('left', '300px');
  await redo.click();
  await expect(rotated).toHaveCSS('top', '120px');
  await picker.selectOption(second);
  await expect(input('Pivot X (%)')).toHaveValue('25');
  await expect(input('X (px)')).toHaveValue('300');
  await button(pivot, 'Middle right').click();
  await expect(input('Pivot X (%)')).toHaveValue('100');
  await input('Pivot X (%)').fill('75');
  await button(pivot, 'Save pivot').click();
  await expect(enlarged).toHaveCSS('left', '280px');
  await button(pivot, 'Use Cast registration point').click();
  await expect(enlarged).toHaveCSS('left', '320px');
  await undo.click();
  await expect(enlarged).toHaveCSS('left', '280px');
  await button(inspector, 'Edit Cast registration point').click();
  await button(registration, 'Reset registration point to center').click();
  await expect(rotated).toHaveCSS('top', '100px');
  await expect(enlarged).toHaveCSS('left', '280px');
  await undo.click();
  await expect(rotated).toHaveCSS('top', '120px');
  const saved = authored(await exportStudio(page));
  expect(saved.cast[0].content).toMatchObject({ regPoint: { x: 0.25, y: 0.5 } });
  expect(saved.sprites[0]).not.toHaveProperty('pivot');
  expect(saved.sprites[1].pivot).toEqual({ x: 0.75, y: 0.5 });
  expect(saved.sprites.map((s) => s.transform)).toEqual(
    authored(envelope).sprites.map((s) => s.transform),
  );
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await picker.selectOption(second);
  await expect(input('Pivot X (%)')).toHaveValue('75');

  const verifyPositions = async (view: Locator) => {
    await expect(sprite(view, first)).toHaveCSS('top', '120px');
    await expect(sprite(view, first)).toHaveCSS('left', '80px');
    await expect(sprite(view, second)).toHaveCSS('left', '270px');
    await expect(sprite(view, second)).toHaveCSS('top', '120px');
    await expect(sprite(view, second)).toHaveCSS('transform', /^matrix\(1\.5,/);
    await expect(sprite(view, second)).toHaveCSS('clip-path', /^path\(/);
  };
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await verifyPositions(stage);
  await button(controls, 'Pause').click();
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('translate(120 160) rotate(90) scale(1)');
  expect(svg).toContain('translate(310 160) rotate(0) scale(1.5)');
  expect(svg.match(/clip-path="url\(#matte-0\)"/g)).toHaveLength(2);
  const png = await exportFrame(page, 'png');
  const colors = await page.evaluate(async (data) => {
    const i = new Image();
    i.src = 'data:image/png;base64,' + data;
    await i.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 300;
    const c = canvas.getContext('2d')!;
    c.drawImage(i, 0, 0);
    const pixel = (x: number, y: number) => [...c.getImageData(x, y, 1, 1).data];
    return [
      pixel(100, 140),
      pixel(280, 190),
      pixel(145, 135),
      pixel(272, 122),
      pixel(120, 160),
      pixel(310, 160),
    ];
  }, png.toString('base64'));
  for (const color of colors.slice(0, 2)) expect(color).toEqual([220, 68, 32, 255]);
  for (const color of colors.slice(2)) expect(color).toEqual([255, 248, 221, 255]);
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
    await button(player, 'Play').click();
    await verifyPositions(player.getByRole('region', { name: 'Stage', exact: true }));
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('flips and tilts one Tile around the Cast pin, including the Matte cutout, without editing its twin', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { envelope, first, second } = fixture();
  const project = authored(envelope);
  const content = project.cast[0].content;
  if (content.kind !== 'asset') throw Error('Missing Tile');
  content.regPoint = { x: 0.25, y: 0.625 };
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'tilt.json',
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
  const sprite = (view: Locator, id: string) => view.locator('[data-sprite-id="' + id + '"]');
  const tile = sprite(stage, first);
  const h = button(inspector, 'Flip horizontal'),
    v = button(inspector, 'Flip vertical');
  const skew = inspector.getByRole('spinbutton', { name: 'Skew (°)', exact: true });
  async function tilt(angle: number) {
    await skew.fill(String(angle));
    await skew.press('Enter');
  }
  const top = async (el: Locator) => el.evaluate((node) => parseFloat(getComputedStyle(node).top));
  await picker.selectOption(first);
  await expect(h).toHaveAttribute('aria-pressed', 'false');
  await h.click();
  await expect(h).toHaveAttribute('aria-pressed', 'true');
  await expect(tile).toHaveCSS('top', '80px');
  await expect(tile).toHaveCSS('left', '90px');
  await v.click();
  await expect(tile).toHaveCSS('left', '70px');
  await tilt(90);
  await expect(tile).toBeHidden();
  await expect(inspector.getByRole('status').filter({ hasText: 'Edge-on' })).toBeVisible();
  await tilt(30);
  await expect(tile).toBeVisible();
  await expect.poll(() => top(tile)).toBeCloseTo(75);
  await button(page, 'Undo').click();
  await expect(tile).toBeHidden();
  await button(page, 'Redo').click();
  await expect.poll(() => top(tile)).toBeCloseTo(75);
  const lock = inspector.getByRole('checkbox', { name: 'Lock geometry' });
  await lock.click();
  await expect(lock).toBeChecked();
  await expect(h).toBeDisabled();
  await expect(skew).toBeDisabled();
  await lock.click();
  await expect(lock).not.toBeChecked();
  await expect(v).toBeEnabled();
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toEqual(project.cast);
  expect(saved.sprites[1]).toEqual(project.sprites[1]);
  expect(saved.sprites[0].transform).toEqual({
    ...project.sprites[0].transform,
    flipH: true,
    flipV: true,
    skewDeg: 30,
  });
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await picker.selectOption(first);
  await expect(skew).toHaveValue('30');
  await expect(v).toHaveAttribute('aria-pressed', 'true');
  async function check(view: Locator) {
    const drawn = sprite(view, first);
    await expect(drawn).toHaveCSS('clip-path', /^path\(/);
    const pin = await drawn.evaluate((node) => {
      const css = getComputedStyle(node);
      const m = new DOMMatrixReadOnly(css.transform);
      const dx = -20,
        dy = 10;
      return {
        x: parseFloat(css.left) + 40 + m.a * dx + m.c * dy,
        y: parseFloat(css.top) + 40 + m.b * dx + m.d * dy,
        axes: [m.a, m.b, m.c, m.d],
      };
    });
    // Firefox rounds computed left/top to units of 1/60 of a CSS pixel.
    expect(Math.abs(pin.x - 120)).toBeLessThan(1 / 60);
    expect(Math.abs(pin.y - 140)).toBeLessThan(1 / 60);
    [0, -1, Math.sqrt(0.75), 0.5].forEach((value, i) => expect(pin.axes[i]).toBeCloseTo(value));
    await expect(sprite(view, second)).toHaveCSS('left', '330px');
    await expect(sprite(view, second)).toHaveCSS('top', '105px');
  }
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByLabel('Preview frame', { exact: true }).fill('12');
  await button(controls, 'Preview').click();
  await check(stage);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await check(stage);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('matrix(');
  expect(svg.match(/clip-path="url\(#matte-0\)"/g)).toHaveLength(2);
  const png = await exportFrame(page, 'png');
  const colors = await page.evaluate(async (data) => {
    const i = new Image();
    i.src = 'data:image/png;base64,' + data;
    await i.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 300;
    const c = canvas.getContext('2d')!;
    c.drawImage(i, 0, 0);
    return [
      [94, 80],
      [85, 130],
      [111, 115],
    ].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data]);
  }, png.toString('base64'));
  expect(colors).toEqual([
    [220, 68, 32, 255],
    [255, 248, 221, 255],
    [255, 248, 221, 255],
  ]);
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, check);
});
