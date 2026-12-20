import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { CastContent } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';

const source = new URL('../fixtures/studio/project.json', import.meta.url);
const stageId = (index: number) => `dad20000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const originalFront = 'dad10000-0000-4000-8000-000000000002';
const originalDetail = 'dad10000-0000-4000-8000-000000000003';

function artwork() {
  const envelope = JSON.parse(readFileSync(source, 'utf8'));
  const project = envelope.graph.diagram.settings.studio;
  const sceneId = project.scenes[0].id;
  const markerId = stageId(7);
  project.stageFrame = { widthPx: 620, heightPx: 280, background: '#dededb' };
  project.markers = [{ id: markerId, sceneId, frame: 35, name: 'Detail' }];
  project.cues = [{ id: stageId(8), sceneId, frame: 35, action: { kind: 'wait', signal: 'stay' } }];
  const add = (index: number, name: string, content: CastContent, xPx: number, widthPx: number) => {
    project.cast.push({ id: stageId(index), name, content });
    project.sprites.push({
      id: stageId(index + 3),
      castId: stageId(index),
      name,
      opacity: 1,
      transform: { xPx, yPx: 25, widthPx, heightPx: 64, rotationRad: 0 },
    });
  };
  add(
    1,
    'Badge',
    {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#125634', stroke: '#ca3020', strokeWidthPx: 4 },
    },
    149,
    95,
  );
  add(
    2,
    'Caption',
    {
      kind: 'text',
      text: 'Ready to go',
      style: {
        color: '#334499',
        fontSizePx: 19,
        fontWeight: 'bold',
        fontStyle: 'italic',
        textAlign: 'right',
      },
    },
    274,
    180,
  );
  add(
    3,
    'Continue control',
    {
      kind: 'button',
      text: 'See detail',
      action: { kind: 'goto', markerId },
    },
    20,
    109,
  );
  add(
    9,
    'Hidden destination',
    { kind: 'button', text: 'Beyond frame', action: { kind: 'goto', markerId } },
    640,
    90,
  );
  add(
    10,
    'Partly clipped destination',
    { kind: 'button', text: 'At the edge', action: { kind: 'goto', markerId } },
    590,
    100,
  );
  return Buffer.from(JSON.stringify(envelope));
}

async function openArtwork(page: Page) {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-artwork.json',
    mimeType: 'application/json',
    buffer: artwork(),
  });
  const stage = page.locator('.studio-stage-viewport');
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'build');
  return stage;
}

test('styles Stage artwork and activates the native fullscreen button with the keyboard', async ({
  browserName,
  page,
}) => {
  const stage = await openArtwork(page);
  const badge = stage.locator(`[data-sprite-id="${stageId(4)}"] .studio-stage-ellipse`);
  const caption = stage.getByText('Ready to go', { exact: true });
  const button = stage.getByRole('button', { name: 'See detail', exact: true });
  await expect(badge).toHaveCSS('background-color', 'rgb(18, 86, 52)');
  await expect(badge).toHaveCSS('border-top-color', 'rgb(202, 48, 32)');
  await expect(badge).toHaveCSS('border-top-width', '4px');
  await expect(caption).toHaveCSS('color', 'rgb(51, 68, 153)');
  await expect(caption).toHaveCSS('font-size', '19px');
  await expect(caption).toHaveCSS('font-weight', '700');
  await expect(caption).toHaveCSS('font-style', 'italic');
  await expect(caption).toHaveCSS('text-align', 'right');
  await expect(button).toHaveCount(0);
  await expect(
    stage.getByRole('button', { name: 'Select sprite Continue control', exact: true }),
  ).toBeVisible();
  await expect(stage.locator(`[data-sprite-id="${originalFront}"]`)).toBeVisible();

  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await expect(button).toBeEnabled();
  expect(await button.evaluate((element) => element.tagName)).toBe('BUTTON');
  await expect(button).toHaveCSS('pointer-events', 'auto');
  const edge = stage.getByRole('button', { name: 'At the edge', exact: true });
  await expect(edge).toBeEnabled();
  await expect(stage.getByRole('button', { name: 'Beyond frame', exact: true })).toHaveCount(0);
  const clipped = stage.locator(`[data-sprite-id="${stageId(12)}"] button`);
  await expect(clipped).toBeDisabled();
  await expect(clipped).toHaveAttribute('inert', '');
  await expect(clipped).toHaveCSS('pointer-events', 'none');
  await button.focus();
  await page.keyboard.press('Tab');
  if (
    browserName === 'webkit' &&
    process.platform === 'darwin' &&
    !(await edge.evaluate((element) => element === document.activeElement))
  ) {
    // macOS WebKit can require Option+Tab to reach form controls.
    await button.focus();
    await page.keyboard.press('Alt+Tab');
  }
  await expect(edge).toBeFocused();
  await button.press('Space');
  await expect(stage.locator(`[data-sprite-id="${originalFront}"]`)).toBeHidden();
  await expect(stage.locator(`[data-sprite-id="${originalDetail}"]`)).toBeVisible();
});

test.describe('Stage touch input', () => {
  test.use({ hasTouch: true });

  test('zooms Stage by keyboard and touch in compact portrait and landscape', async ({ page }) => {
    const stage = await openArtwork(page);
    const charts = page.locator('.studio-dock-charts');
    const zoomIn = stage.getByRole('button', { name: 'Zoom In', exact: true });
    const zoomOut = stage.getByRole('button', { name: 'Zoom Out', exact: true });
    const fit = stage.getByRole('button', { name: 'Fit Stage', exact: true });
    const zoom = () =>
      stage
        .locator('.react-flow__viewport')
        .evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(charts).toHaveAttribute('data-covered', 'false');
    await expect(charts.locator('.react-flow__controls-zoomin')).toBeHidden();
    await expect(charts.locator('.react-flow__controls-zoomout')).toBeHidden();
    await page
      .getByRole('navigation', { name: 'Studio panels', exact: true })
      .getByRole('button', { name: 'Stage', exact: true })
      .tap();
    await expect(zoomIn).toBeEnabled();
    await expect(zoomIn).toBeVisible();
    const fittedZoom = await zoom();
    await zoomIn.press('Enter');
    await expect(zoomIn).toBeFocused();
    await expect(zoomIn).toHaveCSS('outline-style', 'solid');
    await expect.poll(zoom).toBeGreaterThan(fittedZoom);
    const manualZoom = await zoom();

    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(zoom).toBeCloseTo(manualZoom, 4);
    const viewport = (await stage.boundingBox())!;
    const targetBounds = await Promise.all(
      [zoomIn, zoomOut, fit].map(async (control) => {
        await expect(control).toBeVisible();
        const bounds = (await control.boundingBox())!;
        expect(bounds.width).toBeGreaterThanOrEqual(44);
        expect(bounds.height).toBeGreaterThanOrEqual(44);
        expect(bounds.y).toBeGreaterThanOrEqual(viewport.y);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.y + viewport.height);
        return bounds;
      }),
    );
    expect(targetBounds[1].y).toBeCloseTo(targetBounds[0].y, 0);
    expect(targetBounds[2].y).toBeCloseTo(targetBounds[0].y, 0);
    await zoomOut.tap();
    await expect.poll(zoom).toBeLessThan(manualZoom);
    await fit.tap();
    const frame = (await stage.locator('[data-stage-frame]').boundingBox())!;
    expect(frame.y).toBeGreaterThanOrEqual(viewport.y);
    expect(frame.y + frame.height).toBeLessThanOrEqual(viewport.y + viewport.height);
  });

  test('keeps Stage zoom and resizing separate in a small floating window', async ({ page }) => {
    const stage = await openArtwork(page);
    const floating = page.locator('.studio-dock-stage');
    const menu = page.getByRole('button', { name: 'Window', exact: true });
    await menu.click();
    await page.getByText('Arrange surfaces', { exact: true }).click();
    const placement = page.getByRole('combobox', { name: 'Stage placement', exact: true });
    await expect(placement).toBeVisible();
    await placement.selectOption('floating');
    await expect(floating).toHaveAttribute('data-surface-placement', 'floating');
    await menu.press('Escape');

    const resize = floating.getByRole('button', { name: 'Resize floating Stage panel' });
    const pane = (await floating.boundingBox())!;
    const handle = (await resize.boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(pane.x + 120, pane.y + 100, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await floating.boundingBox())!.width).toBe(176);

    const controls = stage.locator('.studio-stage-zoom');
    await expect
      .poll(() => controls.evaluate((element) => element.scrollWidth > element.clientWidth))
      .toBe(true);
    const fit = controls.getByRole('button', { name: 'Fit Stage', exact: true });
    await fit.focus();
    await expect(fit).toBeFocused();
    await expect.poll(() => controls.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await fit.tap({ trial: true });
    await resize.click({ trial: true });
    const strip = (await controls.boundingBox())!;
    expect(strip.x + strip.width).toBeLessThan((await resize.boundingBox())!.x);
  });

  test('keeps the Stage palette reachable in portrait and scrolls the rail without moving the canvas in landscape', async ({
    browserName,
    context,
    page,
  }) => {
    const stage = await openArtwork(page);
    const palette = page.getByRole('group', { name: 'Stage tools', exact: true });
    const tools = [
      'Select and move',
      'Draw rectangle',
      'Draw circle',
      'Add text',
      'Add button',
    ].map((name) => palette.getByRole('button', { name, exact: true }));
    const first = tools[0];
    const last = tools[tools.length - 1];
    const centerHit = (control: Locator) =>
      control.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
    const paletteScroll = () => palette.evaluate((element) => element.scrollTop);

    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('navigation', { name: 'Studio panels', exact: true })
      .getByRole('button', { name: 'Stage', exact: true })
      .tap();
    await expect(palette).toBeVisible();
    for (const control of tools) {
      await expect(control).toBeEnabled();
      await expect.poll(() => centerHit(control)).toBe(true);
      const bounds = (await control.boundingBox())!;
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('.application')).toHaveAttribute('data-compact-layout', 'true');
    await expect(page.locator('.studio-dock-stage')).toHaveAttribute('data-split', 'true');
    // Let the camera center the framed artwork and its rightmost sprite in the split Stage.
    await expect
      .poll(() =>
        stage.evaluate((viewport, spriteId) => {
          const bounds = viewport.getBoundingClientRect();
          const frame = viewport.querySelector('[data-stage-frame]')!.getBoundingClientRect();
          const sprite = viewport
            .querySelector(`[data-sprite-id="${spriteId}"]`)!
            .getBoundingClientRect();
          const corner = viewport
            .querySelector('.studio-stage-rulers .canvas-ruler-corner')!
            .getBoundingClientRect();
          const horizontal = frame.left - corner.right - (bounds.right - sprite.right);
          const vertical = frame.top - corner.bottom - (bounds.bottom - frame.bottom);
          return Math.max(Math.abs(horizontal), Math.abs(vertical));
        }, stageId(12)),
      )
      .toBeLessThan(1);
    await expect.poll(() => centerHit(first)).toBe(true);
    await expect.poll(() => centerHit(last)).toBe(false);
    const canvasBounds = await stage.boundingBox();
    const canvasTransform = () =>
      stage
        .locator('.react-flow__viewport')
        .evaluate((element) => getComputedStyle(element).transform);
    const originalTransform = await canvasTransform();
    const rail = (await palette.boundingBox())!;
    await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2);
    await page.mouse.wheel(0, 360);
    await expect.poll(paletteScroll).toBeGreaterThan(0);
    await expect.poll(() => centerHit(last)).toBe(true);
    expect(await stage.boundingBox()).toEqual(canvasBounds);
    expect(await canvasTransform()).toBe(originalTransform);

    await first.focus();
    await expect.poll(() => centerHit(first)).toBe(true);
    let tab = 'Tab';
    for (const [index, control] of tools.slice(1).entries()) {
      await page.keyboard.press(tab);
      if (
        index === 0 &&
        browserName === 'webkit' &&
        process.platform === 'darwin' &&
        !(await control.evaluate((element) => element === document.activeElement))
      ) {
        // macOS WebKit can require Option+Tab to reach form controls.
        await first.focus();
        tab = 'Alt+Tab';
        await page.keyboard.press(tab);
      }
      await expect(control).toBeFocused();
      await expect.poll(() => centerHit(control)).toBe(true);
    }
    expect(await stage.boundingBox()).toEqual(canvasBounds);
    expect(await canvasTransform()).toBe(originalTransform);

    const text = palette.getByRole('button', { name: 'Add text', exact: true });
    await text.press('Enter');
    const textPlacement = page.getByRole('group', { name: 'Place text on Stage', exact: true });
    await expect(textPlacement).toBeFocused();
    await textPlacement.press('Escape');
    await expect(textPlacement).toBeHidden();
    await expect(text).toBeFocused();
    await expect.poll(() => centerHit(text)).toBe(true);

    await last.tap();
    const drawing = page.getByRole('group', { name: 'Place button on Stage', exact: true });
    await expect(drawing).toBeVisible();
    const area = (await drawing.boundingBox())!;
    const from = { x: Math.round(area.x + area.width * 0.26), y: Math.round(area.y + 22) };
    const to = { x: from.x + 70, y: from.y + 32 };
    const outline = drawing.locator('.studio-shape-outline');
    const touch = browserName === 'chromium' ? await context.newCDPSession(page) : undefined;
    if (touch) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
      try {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
        await expect(outline).toBeVisible();
      } finally {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await touch.detach();
      }
    } else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      try {
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await expect(outline).toBeVisible();
      } finally {
        await page.mouse.up();
      }
    }
    const inline = stage.getByRole('form', { name: 'Add button to Stage', exact: true });
    await inline
      .getByRole('textbox', { name: 'Button label', exact: true })
      .fill('Landscape action');
    const create = inline.getByRole('button', { name: 'Create content', exact: true });
    await create.tap({ trial: true });
    // Linux Chromium can omit the click on the next tap after a CDP touch drag.
    await create.press('Enter');
    await expect(inline).toBeHidden();
    await expect(
      stage.getByRole('button', { name: 'Select sprite Landscape action', exact: true }),
    ).toBeVisible();
  });

  test('keeps a scrubbed button disabled and takes a touch in live fullscreen', async ({
    page,
  }) => {
    const stage = await openArtwork(page);
    await page.getByRole('button', { name: 'Preview Stage', exact: true }).tap();
    await page.getByRole('slider', { name: 'Score playhead', exact: true }).press('Home');
    const button = stage.getByRole('button', { name: 'See detail', exact: true });
    await expect(button).toBeDisabled();
    await expect(button).toHaveCSS('pointer-events', 'none');
    await page.getByRole('button', { name: 'Return to live Score', exact: true }).tap();

    await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).tap();
    await expect(button).toBeEnabled();
    await button.tap();
    await expect(stage.locator(`[data-sprite-id="${originalFront}"]`)).toBeHidden();
    await expect(stage.locator(`[data-sprite-id="${originalDetail}"]`)).toBeVisible();
  });

  test('keeps actions outside tall Stage text and button fields in landscape', async ({
    browserName,
    page,
  }) => {
    const viewport = await openArtwork(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('.application')).toHaveAttribute('data-compact-layout', 'true');
    const stage = page.locator('.studio-dock-stage .studio-stage');
    const palette = stage.getByRole('group', { name: 'Stage tools', exact: true });
    const actions = stage.getByRole('group', { name: 'Stage draft actions', exact: true });
    const create = actions.getByRole('button', { name: 'Create content', exact: true });
    const transform = () =>
      viewport
        .locator('.react-flow__viewport')
        .evaluate((element) => getComputedStyle(element).transform);

    for (const kind of ['text', 'button'] as const) {
      await palette.getByRole('button', { name: `Add ${kind}`, exact: true }).tap();
      const placement = stage.getByRole('group', {
        name: `Place ${kind} on Stage`,
        exact: true,
      });
      const originalTransform = await transform();
      const cameraBounds = (await viewport.boundingBox())!;
      const ruler = (await viewport
        .locator('.studio-stage-rulers .canvas-ruler-corner')
        .boundingBox())!;
      const area = (await placement.boundingBox())!;
      expect(area.x).toBeCloseTo(ruler.x + ruler.width, 0);
      expect(area.y).toBeCloseTo(ruler.y + ruler.height, 0);
      expect(area.width).toBeCloseTo(cameraBounds.width - ruler.width, 0);
      expect(area.height).toBeCloseTo(cameraBounds.height - ruler.height, 0);
      const from = { x: area.x + area.width * 0.1, y: area.y + area.height * 0.14 };
      const to = { x: area.x + area.width * 0.9, y: area.y + area.height * 0.86 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      await page.mouse.up();

      const form = stage.getByRole('form', { name: `Add ${kind} to Stage`, exact: true });
      const entry = form.getByRole('textbox');
      await expect(entry).toBeFocused();
      await expect(palette).toBeHidden();
      await expect(viewport.getByRole('group', { name: 'Stage draft actions' })).toHaveCount(0);
      expect(await viewport.boundingBox()).toEqual(cameraBounds);
      expect(await transform()).toBe(originalTransform);
      const field = (await entry.boundingBox())!;
      const toolbar = (await actions.boundingBox())!;
      expect(Math.abs(field.x - from.x)).toBeLessThan(2);
      expect(Math.abs(field.y - from.y)).toBeLessThan(2);
      expect(Math.abs(field.x + field.width - to.x)).toBeLessThan(2);
      expect(Math.abs(field.y + field.height - to.y)).toBeLessThan(2);
      expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(field.x);
      for (const button of await actions.getByRole('button').all())
        expect(
          await button.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
          }),
        ).toBe(true);

      if (kind === 'text') {
        await entry.fill('First line\nSecond line');
        await entry.press('Tab');
        if (
          browserName === 'webkit' &&
          process.platform === 'darwin' &&
          !(await create.evaluate((element) => element === document.activeElement))
        )
          await entry.press('Alt+Tab');
        await expect(create).toBeFocused();
        await create.press('Enter');
      } else {
        await entry.fill('Continue to next scene');
        await create.tap();
      }
      await expect(form).toBeHidden();
      await expect(actions).toBeHidden();
      await expect(palette).toBeVisible();
    }

    const window = page.getByRole('button', { name: 'Window', exact: true });
    await window.click();
    await page.getByRole('button', { name: 'Stage tools', exact: true }).click();
    await window.press('Escape');
    const withoutTools = await viewport.boundingBox();
    await stage.press('t');
    await stage.getByRole('group', { name: 'Place text on Stage', exact: true }).press('Enter');
    await expect(actions).toBeVisible();
    await expect(palette).toBeHidden();
    await stage.getByRole('textbox', { name: 'Text', exact: true }).press('Escape');
    await expect(actions).toBeHidden();
    await expect(palette).toBeHidden();
    expect(await viewport.boundingBox()).toEqual(withoutTools);

    await page.setViewportSize({ width: 1440, height: 900 });
    const saved = authored(await exportStudio(page));
    for (const [name, text] of [
      ['First line', 'First line\nSecond line'],
      ['Continue to next scene', 'Continue to next scene'],
    ]) {
      const member = saved.cast.find((item) => item.name === name)!;
      const sprite = saved.sprites.find(({ castId }) => castId === member.id)!;
      expect(member.content).toMatchObject({ text });
      expect(saved.spans.find(({ spriteId }) => spriteId === sprite.id)).toMatchObject({
        firstFrame: 0,
      });
    }
  });
});
