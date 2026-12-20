import { skymningspostGif } from './skymningspost';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type Locator } from '@playwright/test';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';
import { offlinePlayback } from './offline-playback';

const gif = fileURLToPath(new URL('../fixtures/studio/three-colors.gif', import.meta.url));
test.use({ actionTimeout: 10000 });
async function open(page: Page) {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection').selectOption('studio');
  await dialog.getByRole('button', { name: /^Blank Studio\b/ }).click();
  await dialog.getByLabel('New diagram name').fill('Light show');
  await button(dialog, 'Create diagram').click();
  const title = page.getByRole('heading', { name: 'Light show', exact: true, level: 1 });
  await expect(title).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const input = cast.getByLabel('Import image to Cast');
  const sequence = page.getByRole('dialog', { name: 'Import image sequence', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-dock-stage');
  return { password, title, cast, input, sequence, controls, stage };
}

async function sample(img: Locator) {
  return img.evaluate((el) => {
    const image = el as HTMLImageElement;
    // Playback can replace src during decode(). Sample a loaded frame in one
    // browser task and let expect.poll retry while the next frame is loading.
    if (!image.complete || !image.naturalWidth || !image.naturalHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const center = [...context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data];
    return [center, context.getImageData(0, 0, 1, 1).data[3]];
  });
}
const red = [235, 70, 42, 255],
  green = [65, 152, 90, 255],
  blue = [52, 92, 245, 255],
  gold = [255, 170, 34, 255];

test('GIF frames share one Score sprite through Paint, Undo, reload, frame exports, replay and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { password, title, input, sequence, controls, stage } = await open(page);
  await input.setInputFiles(gif);
  const preview = sequence.getByAltText('Sequence preview');
  await expect(preview).toBeVisible();
  await expect.poll(() => sample(preview)).toEqual([red, 0]);
  await button(sequence, 'Preview frame 2').click();
  await expect.poll(() => sample(preview)).toEqual([green, 0]);
  await sequence.getByLabel('Sequence name').fill('Lights');
  await button(sequence, 'Cast to Time').click();
  await expect(sequence).toBeHidden();
  const saved = authored(await exportStudio(page));
  expect(saved.cast.map((m) => m.name)).toEqual([
    'three-colors 001.png',
    'three-colors 002.png',
    'three-colors 003.png',
  ]);
  expect(saved.sprites).toHaveLength(1);
  expect(saved.spans).toHaveLength(1);
  const { id } = saved.sprites[0];
  expect(saved.spans[0]).toMatchObject({
    spriteId: id,
    firstFrame: 0,
    endFrame: 45,
    castFrames: saved.cast.map(({ id: castId }, i) => ({ castId, frame: i * 15 })),
  });
  const image = (view: Locator) => view.locator('[data-sprite-id="' + id + '"] img');
  async function check(frame: number, color: number[]) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect.poll(() => sample(image(stage))).toEqual([color, 0]);
  }
  await check(30, blue);
  await check(14, red);
  await check(15, green);
  await button(page, 'Edit current frame in Paint').click();
  const paint = page.getByRole('region', { name: 'Paint panel', exact: true });
  const canvas = paint.getByLabel('Paint bitmap', { exact: true });
  await paint.getByLabel('Foreground color').fill('#ffaa22');
  await canvas.press('g');
  await canvas.click();
  await expect(
    paint.getByRole('status', { name: 'Updating this image changes 1 sprite', exact: true }),
  ).toBeVisible();
  await button(paint, 'Update Cast image').click();
  await button(paint, 'Close Paint panel').click();
  await check(15, gold);
  await button(page, 'Undo').click();
  await check(15, green);
  await button(page, 'Redo').click();
  await check(15, gold);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await check(0, red);
  await check(44, blue);
  await check(29, gold);
  const changed = authored(await exportStudio(page));
  expect(changed.spans).toEqual(saved.spans);
  const png = await exportFrame(page, 'png');
  const pixels = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 720;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return [[...ctx.getImageData(640, 360, 1, 1).data], ctx.getImageData(620, 346, 1, 1).data[3]];
  }, png.toString('base64'));
  expect(pixels).toEqual([gold, 0]);
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain(changed.assets.find((a) => !saved.assets.some((b) => a.id === b.id))!.data);
  for (const a of saved.assets) expect(svg).not.toContain(a.data);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect.poll(() => sample(image(stage)), { intervals: [40] }).toEqual([gold, 0]);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, async (view) => {
    await expect.poll(() => sample(image(view)), { intervals: [40] }).toEqual([gold, 0]);
    await expect.poll(() => sample(image(view)), { intervals: [40] }).toEqual([blue, 0]);
  });
});

test('one GIF frame and numbered files can be selected, reordered and placed later from Cast', async ({
  page,
}) => {
  const { cast, input, sequence } = await open(page);
  await input.setInputFiles(gif);
  await button(sequence, 'Preview frame 2').click();
  await button(sequence, 'Only this frame').click();
  await sequence.getByLabel('Place on Score').uncheck();
  await button(sequence, 'Import to Cast').click();
  await expect(sequence).toBeHidden();
  const first = authored(await exportStudio(page));
  expect(first.cast.map((m) => m.name)).toEqual(['three-colors 002.png']);
  expect(first.spans).toHaveLength(0);
  const file = (n: number) => ({
    name: 'Still ' + n + '.png',
    mimeType: 'image/png',
    buffer: Buffer.from(first.assets[0].data, 'base64'),
  });
  await input.setInputFiles([file(10), file(2)]);
  await button(sequence, 'Reverse order').click();
  await sequence.getByLabel('Place on Score').uncheck();
  await button(sequence, 'Import to Cast').click();
  await expect(sequence).toBeHidden();
  await button(cast, 'three-colors 002.png').click();
  await button(cast, 'Cast to Time').click();
  const dialog = page.getByRole('dialog', { name: 'Cast to Time', exact: true });
  await dialog.getByRole('spinbutton', { name: 'Frames per image' }).fill('6');
  await dialog.getByRole('combobox', { name: 'Scene', exact: true }).selectOption('');
  await button(dialog, 'Cast to Time').click();
  await expect(dialog).toBeHidden();
  const next = authored(await exportStudio(page));
  expect(next.cast.map((m) => m.name)).toEqual([
    'three-colors 002.png',
    'Still 10.png',
    'Still 2.png',
  ]);
  expect(next.assets).toHaveLength(1);
  expect(next.scenes[1].frameCount).toBe(18);
  expect(next.spans[0].castFrames).toEqual(
    next.cast.map(({ id: castId }, i) => ({ frame: i * 6, castId })),
  );
  await button(page, 'Undo').click();
  const undo = authored(await exportStudio(page));
  expect(undo.cast).toEqual(next.cast);
  expect(undo.spans).toHaveLength(0);
  expect(undo.scenes).toHaveLength(1);
});

test('Exchange Cast Member replaces only the selected Score frame, with the original restored on the next', async ({
  page,
}) => {
  const { input, sequence, controls, stage } = await open(page);
  await input.setInputFiles(gif);
  await sequence.getByLabel('First Score frame').fill('4');
  await button(sequence, 'Cast to Time').click();
  await expect(sequence).toBeHidden();
  const saved = authored(await exportStudio(page));
  const span = page.locator('.studio-score-span[data-span-id="' + saved.spans[0].id + '"]');
  await span.locator('button').first().click();
  await button(page, 'Exchange Cast Member').click();
  const dialog = page.getByRole('dialog', { name: 'Exchange Cast Member', exact: true });
  await dialog.getByRole('spinbutton', { name: 'Score frame' }).fill('13');
  await dialog
    .getByRole('combobox', { name: 'Cast member', exact: true })
    .selectOption(saved.cast[2].id);
  await dialog.getByLabel('This frame only').check();
  await button(dialog, 'Apply exchange').click();
  await expect(dialog).toBeHidden();
  await expect(span.locator('[data-cast-frame]')).toHaveCount(5);
  for (const [frame, color] of [
    [12, red],
    [13, blue],
    [14, red],
    [19, green],
  ] as const) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect.poll(() => sample(stage.locator('[data-sprite-id] img'))).toEqual([color, 0]);
  }
  await button(controls, 'Return to live Score').click();
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page)).spans).toEqual(saved.spans);
});

test('an aborted encrypted sequence import leaves no partial sprites and retry is one Undo step', async ({
  page,
}) => {
  const { input, stage, sequence } = await open(page);
  await input.setInputFiles(gif);
  await button(sequence, 'Reverse order').click();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await button(sequence, 'Cast to Time').click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(sequence.getByRole('alert')).toContainText('aborted');
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(0);
  await button(sequence, 'Cast to Time').click();
  await expect(sequence).toBeHidden();
  const saved = authored(await exportStudio(page));
  expect(saved.cast.map((m) => m.name)).toEqual([
    'three-colors 003.png',
    'three-colors 002.png',
    'three-colors 001.png',
  ]);
  expect(saved.sprites).toHaveLength(1);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toMatchObject({
    assets: [],
    cast: [],
    sprites: [],
    spans: [],
  });
});

test('plays one animated GIF member through Inspector, scrub, frame export, reload and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { password, title, cast, input, sequence, controls, stage } = await open(page);
  await input.setInputFiles(gif);
  await sequence
    .getByRole('combobox', { name: 'Import as', exact: true })
    .selectOption('animatedGif');
  await sequence.getByLabel('Sequence name').fill('Beacon');
  await sequence.getByLabel('GIF span (frames)').fill('90');
  await button(sequence, 'Import animated GIF').click();
  await expect(sequence).toBeHidden();
  const project = authored(await exportStudio(page));
  expect(project.cast).toHaveLength(1);
  expect(project.sprites).toHaveLength(1);
  expect(project.assets).toHaveLength(3);
  const { id } = project.sprites[0];
  const content = project.cast[0].content;
  if (content.kind !== 'animatedGif') throw new Error('Expected an animated GIF.');
  expect(content.frames.map((f) => f.delayMs)).toEqual([500, 500, 500]);
  const image = (view: Locator) => view.locator('[data-sprite-id="' + id + '"] img');
  await expect.poll(() => sample(image(stage))).toEqual([red, 0]);
  await cast.getByText('Preview GIF', { exact: true }).click();
  const castImage = cast.getByAltText('GIF preview');
  await cast.getByRole('slider', { name: 'GIF preview frame' }).press('End');
  await expect.poll(() => sample(castImage)).toEqual([blue, 0]);
  await expect.poll(() => sample(image(stage))).toEqual([red, 0]);
  await button(cast, 'Rewind GIF preview').click();
  await expect.poll(() => sample(castImage)).toEqual([red, 0]);
  await cast.getByText('Preview GIF', { exact: true }).click();
  const inspector = page.getByRole('region', { name: 'GIF playback', exact: true });
  await inspector.getByLabel('GIF timing').selectOption('fixed');
  await inspector.getByLabel('GIF frame rate').fill('2');
  await inspector.getByLabel('First GIF frame').fill('2');
  await inspector.getByLabel('GIF play count').selectOption('custom');
  await inspector.getByLabel('Total plays').fill('2');
  await button(inspector, 'Apply GIF playback').click();
  await expect.poll(() => sample(image(stage))).toEqual([green, 0]);
  const saved = authored(await exportStudio(page));
  expect(saved.sprites[0].gif).toMatchObject({
    mode: 'fixed',
    fixedRate: 2,
    startFrame: 1,
    loopCount: 2,
  });
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await expect(cast.getByText('Beacon', { exact: true }).first()).toBeVisible();
  for (const [frame, color] of [
    [15, blue],
    [30, red],
    [75, blue],
    [14, green],
    [16, blue],
  ] as const) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect.poll(() => sample(image(stage))).toEqual([color, 0]);
  }
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  for (const asset of project.assets)
    expect(svg.includes(asset.data)).toBe(asset.id === content.frames[2].assetId);
  const png = await exportFrame(page, 'png');
  const center = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const context = document.createElement('canvas').getContext('2d')!;
    context.drawImage(img, Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, png.toString('base64'));
  expect(center).toEqual(blue);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect.poll(() => sample(image(stage)), { intervals: [40] }).toEqual([blue, 0]);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, async (view) => {
    for (const color of [green, blue, red, green, blue])
      await expect.poll(() => sample(image(view)), { intervals: [40] }).toEqual([color, 0]);
  });
});

test('sequence colors use GIF tables and one common crop for selected images', async ({ page }) => {
  test.setTimeout(110000);
  const { password, title, input, sequence } = await open(page);
  await input.setInputFiles({
    name: 'Skymningspost.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from(skymningspostGif()),
  });
  await sequence.getByLabel('Import as').selectOption('animatedGif');
  const options = sequence.getByRole('combobox', { name: 'Image options', exact: true });
  await options.selectOption('import');
  await expect(sequence.getByLabel('Use as movie palette')).toBeChecked();
  await sequence.getByLabel('Palette name').fill('Solnedgång');
  await expect(sequence.getByRole('img', { name: 'Sequence palette' }).locator('span')).toHaveCount(
    32,
  );
  await expect(sequence.getByLabel('GIF span (frames)')).toHaveValue('90');
  await button(sequence, 'Import animated GIF').click();
  await expect(sequence).toBeHidden();
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toHaveLength(2);
  const [animation, palette] = saved.cast;
  expect(palette.name).toBe('Solnedgång');
  expect(saved.paletteCastId).toBe(palette.id);
  if (animation.content.kind !== 'animatedGif') throw new Error('Expected GIF member');
  expect(animation.content.frames.map((f) => f.delayMs)).toEqual(
    Array(12).fill([80, 80, 90]).flat(),
  );
  expect(animation.content.frames[0].paletteIndices).toContain(30);
  expect(animation.content.frames[2].paletteIndices).toContain(31);
  expect(saved.spans[0].endFrame).toBe(90);
  await button(page, 'Undo').click();
  const undone = authored(await exportStudio(page));
  expect(undone.cast).toHaveLength(0);
  expect(undone.assets).toHaveLength(0);
  await button(page, 'Redo').click();
  await expect(
    button(page.getByRole('region', { name: 'Cast panel', exact: true }), 'Skymningspost'),
  ).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  expect(authored(await exportStudio(page)).cast).toEqual(saved.cast);

  const stills = await page.evaluate(() =>
    [1, 8, 14].map((x) => {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 8;
      const g = c.getContext('2d')!;
      g.fillStyle = 'white';
      g.fillRect(0, 0, 16, 8);
      g.fillStyle = '#423164';
      g.fillRect(x, 2, 1, 3);
      return c.toDataURL().split(',')[1];
    }),
  );
  await input.setInputFiles(
    stills.map((data, i) => ({
      name: 'Moving ' + i + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(data, 'base64'),
    })),
  );
  await options.selectOption('nearest');
  await expect(sequence.getByRole('alert')).toContainText('no indexed palette');
  await expect(button(sequence, 'Cast to Time')).toBeDisabled();
  await options.selectOption('convert');
  await sequence.getByLabel('Color depth').selectOption('4');
  await sequence.getByLabel('Dither', { exact: true }).check();
  await sequence.getByLabel('Trim white space').check();
  await expect(sequence.getByText('14 × 3 px')).toBeVisible();
  await sequence.getByLabel('Include frame 3').uncheck();
  await button(sequence, 'Reverse order').click();
  await button(sequence, 'Preview frame 2').click();
  await expect(sequence.getByText('8 × 3 px')).toBeVisible();
  await button(sequence, 'Cast to Time').click();
  await expect(sequence).toBeHidden();
  const final = authored(await exportStudio(page));
  expect(final.cast.slice(2).map((m) => m.name)).toEqual(['Moving 1.png', 'Moving 0.png']);
  for (const member of final.cast.slice(2)) {
    const c = member.content;
    if (c.kind !== 'asset') throw new Error('Expected bitmap');
    expect(c.paletteIndices).toContain(0);
    expect(final.assets.find((a) => a.id === c.assetId)).toMatchObject({ widthPx: 8, heightPx: 3 });
  }
  expect(final.sprites.at(-1)?.transform).toMatchObject({ widthPx: 8, heightPx: 3 });
});
