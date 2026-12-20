import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { enableStudioSpritePhysics } from '../../src/studio/physics-authoring';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const source = new URL('../fixtures/studio/project.json', import.meta.url);
const originalTitle = 'Studio · Shared Cast and two sprites';

async function openProject(page: Page, envelope?: StudioEnvelope) {
  const password = await openWorkspace(page);
  const fixture = envelope ?? (JSON.parse(await readFile(source, 'utf8')) as StudioEnvelope);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-sizing.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: originalTitle, level: 1 })).toBeVisible();
  return password;
}

async function dragHandle(
  page: Page,
  handle: Locator,
  delta: { xPx: number; yPx: number },
  finish = true,
) {
  // Selecting a sprite can resize Stage as its Inspector opens. Wait for the
  // handle to settle before measuring the fitted camera and the pointer start.
  await handle.hover({ trial: true });
  const { x, y, zoom } = await handle.evaluate((element) => {
    const viewport = element.closest('.react-flow__viewport')!;
    const box = element.getBoundingClientRect();
    return {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
      zoom: new DOMMatrix(getComputedStyle(viewport).transform).a,
    };
  });
  // Firefox truncates fractional pointer coordinates. Use whole screen pixels
  // and test the corresponding Stage distance, even when Fit zooms far out.
  const dx = Math.round(delta.xPx * zoom);
  const dy = Math.round(delta.yPx * zoom);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  if (finish) await page.mouse.up();
  return { xPx: dx / zoom, yPx: dy / zoom };
}

function stageWidth(artwork: Locator) {
  return artwork.evaluate((element) => Number.parseFloat(getComputedStyle(element).width));
}

test('keeps saved bounds after a failed Stage resize and retries the original drag', async ({
  page,
}) => {
  const password = await openProject(page);
  const initial = await exportStudio(page);
  const before = authored(initial);
  const sprite = before.sprites[0];
  const stage = page.locator('.studio-stage');
  const artwork = stage.locator(`[data-sprite-id="${sprite.id}"]`);
  const select = stage.getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true });
  const handle = stage.getByRole('button', { name: `Resize width of ${sprite.name}`, exact: true });
  const retry = page.getByRole('button', { name: 'Retry Stage geometry', exact: true });
  await select.click();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  const drag = await dragHandle(page, handle, { xPx: 24, yPx: 0 }, false);
  await expect.poll(() => stageWidth(artwork)).toBeCloseTo(sprite.transform.widthPx + drag.xPx, 1);
  const proposedWidth = await stageWidth(artwork);
  await page.mouse.up();

  await expect(retry).toBeVisible();
  await expect(retry.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, recordSucceeded: true, committed: false });
  await expect(artwork).toHaveCSS('width', `${sprite.transform.widthPx}px`);
  const failed = await exportStudio(page);
  expect(failed.graph.diagram.version).toBe(initial.graph.diagram.version);
  expect(authored(failed)).toEqual(before);

  await retry.press('Enter');
  await expect.poll(() => stageWidth(artwork)).toBeCloseTo(proposedWidth, 1);
  await expect(retry).toBeHidden();
  const committed = await exportStudio(page);
  const result = authored(committed);
  expect(committed.graph.diagram.version).toBe(initial.graph.diagram.version + 1);
  expect(result.sprites[0].transform.widthPx).toBeCloseTo(proposedWidth, 1);
  expect(result.sprites[1]).toEqual(before.sprites[1]);
  expect(result.cast).toEqual(before.cast);
  expect(result.spans).toEqual(before.spans);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(result);
});

test('protects a newer Stage position after a failed move and saves rapid keyboard steps', async ({
  page,
  context,
}) => {
  const password = await openProject(page);
  const before = authored(await exportStudio(page));
  const sprite = before.sprites[0];
  const originalX = sprite.transform.xPx;
  const artwork = page.locator(`.studio-stage [data-sprite-id="${sprite.id}"]`);
  const select = (tab: Page) =>
    tab
      .locator('.studio-stage')
      .getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true });
  const retry = page.getByRole('button', { name: 'Retry Stage geometry', exact: true });
  await select(page).click();
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await select(page).press('Shift+ArrowRight');
  await expect(retry).toBeVisible();
  await expect(artwork).toHaveCSS('left', `${originalX}px`);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await select(sibling).click();
    const x = sibling.getByRole('spinbutton', { name: 'X (px)', exact: true });
    const newX = originalX + 30;
    await x.fill(String(newX));
    await x.press('Enter');
    await expect(artwork).toHaveCSS('left', `${newX}px`);
    const newer = await exportStudio(sibling);

    await retry.click();
    await expect(page.getByRole('alert')).toContainText('The saved geometry');
    await expect(retry).toBeHidden();
    const preserved = await exportStudio(page);
    expect(preserved.graph.diagram.version).toBe(newer.graph.diagram.version);
    expect(authored(preserved)).toEqual(authored(newer));
    await page.getByRole('button', { name: 'Discard Stage geometry', exact: true }).click();

    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await select(page).evaluate((element) => {
      for (let step = 0; step < 3; step++)
        element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    await expect(retry).toBeVisible();
    await expect(artwork).toHaveCSS('left', `${newX}px`);
    await retry.press('Enter');
    await expect(artwork).toHaveCSS('left', `${newX + 3}px`);
    const moved = await exportStudio(page);
    expect(moved.graph.diagram.version).toBe(newer.graph.diagram.version + 3);
    expect(authored(moved).sprites[0].transform).toEqual({ ...sprite.transform, xPx: newX + 3 });
    expect(authored(moved).sprites[1]).toEqual(before.sprites[1]);
  } finally {
    await sibling.close();
  }
});

test('sizes one shared Cast sprite from Stage, with keyboard, cancel, undo and reopen', async ({
  page,
}) => {
  const password = await openProject(page);
  const before = authored(await exportStudio(page));
  const sprite = before.sprites[0];
  const stage = page.locator('.studio-stage');
  const artwork = stage.locator(`[data-sprite-id="${sprite.id}"]`);
  const select = stage.getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true });
  const width = stage.getByRole('button', { name: `Resize width of ${sprite.name}`, exact: true });
  const height = stage.getByRole('button', {
    name: `Resize height of ${sprite.name}`,
    exact: true,
  });
  await expect(width).toHaveCount(0);
  await select.click();
  await expect(width).toBeVisible();
  await expect(height).toBeVisible();

  const drag = await dragHandle(page, width, { xPx: 32, yPx: 0 });
  const expectedWidth = sprite.transform.widthPx + drag.xPx;
  await expect.poll(() => stageWidth(artwork)).toBeCloseTo(expectedWidth, 1);
  const savedWidth = await stageWidth(artwork);
  const wider = authored(await exportStudio(page));
  const { widthPx, ...otherGeometry } = wider.sprites[0].transform;
  expect(widthPx).toBeCloseTo(expectedWidth, 3);
  expect(otherGeometry).toEqual({
    xPx: sprite.transform.xPx,
    yPx: sprite.transform.yPx,
    heightPx: sprite.transform.heightPx,
    rotationRad: sprite.transform.rotationRad,
  });
  expect(wider.sprites[1]).toEqual(before.sprites[1]);
  expect(wider.cast).toEqual(before.cast);
  expect(wider.channels).toEqual(before.channels);
  expect(wider.spans).toEqual(before.spans);

  await height.press('Shift+ArrowDown');
  await expect(artwork).toHaveCSS('height', '90px');
  const draft = await dragHandle(page, width, { xPx: 24, yPx: 0 }, false);
  await expect.poll(() => stageWidth(artwork)).toBeCloseTo(savedWidth + draft.xPx, 1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect.poll(() => stageWidth(artwork)).toBe(savedWidth);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(wider);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(artwork).toHaveCSS('height', '90px');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  await expect(width).toHaveCount(0);
  await stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true }).press('Escape');
  await expect(width).toBeVisible();

  const lock = page.getByRole('checkbox', { name: 'Lock geometry', exact: true });
  await lock.click();
  await expect(lock).toBeChecked();
  await expect(width).toHaveCount(0);
  const locked = authored(await exportStudio(page));
  expect(locked.sprites[0]).toMatchObject({
    locked: true,
    transform: { ...sprite.transform, widthPx, heightPx: 90 },
  });

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect.poll(() => stageWidth(artwork)).toBe(savedWidth);
  expect(authored(await exportStudio(page))).toEqual(locked);
});

test('sizes the displayed rotated and scaled sprite without changing its Score keyframe', async ({
  page,
}) => {
  const fixture = JSON.parse(await readFile(source, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  const sprite = project.sprites[0];
  sprite.transform.rotationRad = Math.PI / 2;
  project.tracks = [
    {
      id: 'dad10000-0000-4000-8000-000000000101',
      spanId: project.spans[0].id,
      property: 'scale',
      keyframes: [{ id: 'dad10000-0000-4000-8000-000000000102', frame: 0, value: 1.5 }],
    },
  ];
  await openProject(page, fixture);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score.getByRole('slider', { name: 'Score playhead', exact: true }).press('PageUp');
  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true }).click();
  const width = stage.getByRole('button', { name: `Resize width of ${sprite.name}`, exact: true });
  const drag = await dragHandle(page, width, { xPx: 0, yPx: 30 });
  const result = authored(await exportStudio(page));
  const widthChange = result.sprites[0].transform.widthPx - sprite.transform.widthPx;
  expect(widthChange).toBeCloseTo(drag.yPx / 1.5, 3);
  expect(result.sprites[0].transform.heightPx).toBe(sprite.transform.heightPx);
  expect(result.sprites[0].transform.xPx).toBeCloseTo(sprite.transform.xPx - widthChange / 2);
  expect(result.sprites[0].transform.yPx).toBeCloseTo(sprite.transform.yPx + widthChange * 0.75);
  expect(result.sprites[0].transform.rotationRad).toBe(sprite.transform.rotationRad);
  expect(result.tracks).toEqual(project.tracks);
  expect(result.spans).toEqual(project.spans);

  const preview = page.getByRole('form', { name: 'Preview Score position', exact: true });
  await preview.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(width).toHaveCount(0);
});

test('keeps the existing circle collider and its sprite synchronized while sizing', async ({
  page,
}) => {
  const fixture = JSON.parse(await readFile(source, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  const sprite = project.sprites[0];
  project.cast[0].content = { kind: 'shape', shape: 'ellipse' };
  sprite.transform.widthPx = sprite.transform.heightPx;
  fixture.graph = enableStudioSpritePhysics(fixture.graph, sprite.id);
  await openProject(page, fixture);
  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: `Select sprite ${sprite.name}`, exact: true }).click();
  await stage
    .getByRole('button', { name: `Resize width of ${sprite.name}`, exact: true })
    .press('Shift+ArrowRight');

  const result = authored(await exportStudio(page));
  const original = authored(fixture);
  const body = original.bodies![0];
  expect(result.sprites[0].transform).toEqual({
    ...sprite.transform,
    widthPx: sprite.transform.widthPx + 10,
    heightPx: sprite.transform.heightPx + 10,
  });
  expect(result.sprites[0].bodyId).toBe(body.id);
  expect(result.bodies?.[0].id).toBe(body.id);
  expect(result.bodies?.[0].collider).toEqual({
    id: body.collider.id,
    kind: 'circle',
    radiusM: (sprite.transform.widthPx + 10) / (2 * original.physics!.pixelsPerMetre),
  });
  expect(result.sprites[1]).toEqual(project.sprites[1]);
});

test('places a drawn circle at its original Cast size after the resized sprite is removed', async ({
  page,
}) => {
  const password = await openProject(page);
  const stage = page.locator('.studio-stage');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const circleMember = cast.getByRole('button', { name: 'Circle', exact: true });
  const selectCircle = stage.getByRole('button', { name: 'Select sprite Circle', exact: true });
  await stage.getByRole('button', { name: 'Draw circle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw circle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('Escape');
  await expect(circleMember).toBeVisible();

  const drawn = authored(await exportStudio(page));
  const original = drawn.sprites.find(({ name }) => name === 'Circle')!;
  const { widthPx, heightPx } = original.transform;
  expect(widthPx).toBe(heightPx);
  await stage
    .getByRole('button', { name: 'Resize width of Circle', exact: true })
    .press('Shift+ArrowRight');
  const resized = authored(await exportStudio(page));
  expect(resized.sprites.find(({ id }) => id === original.id)?.transform).toMatchObject({
    widthPx: widthPx + 10,
    heightPx,
  });
  await selectCircle.press('Delete');
  await page
    .getByRole('dialog', { name: 'Remove sprite', exact: true })
    .getByRole('button', { name: 'Confirm sprite removal', exact: true })
    .click();
  await expect(selectCircle).toHaveCount(0);
  expect(
    authored(await exportStudio(page)).sprites.some(({ castId }) => castId === original.castId),
  ).toBe(false);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await circleMember.click();
  await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();
  const reused = authored(await exportStudio(page));
  const placement = reused.sprites.find(({ castId }) => castId === original.castId)!;
  expect(placement.id).not.toBe(original.id);
  expect(placement.transform).toMatchObject({ widthPx, heightPx });
  expect(reused.cast.find(({ id }) => id === original.castId)?.content).toEqual({
    kind: 'shape',
    shape: 'ellipse',
    intrinsicSize: { widthPx, heightPx },
  });
});
