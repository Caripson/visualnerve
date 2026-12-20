import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openWorkspace } from './fixtures';

const source = new URL('../fixtures/studio/project.json', import.meta.url);
const stageFrame = { widthPx: 400, heightPx: 400, background: '#23a468' };
const crossingSprite = 'dad10000-0000-4000-8000-000000000003';

async function openFramedStage(page: Page) {
  const envelope = JSON.parse(readFileSync(source, 'utf8'));
  envelope.graph.diagram.settings.studio.stageFrame = stageFrame;
  // Preview opens at frame 0. Put the crossing artwork on the opening span
  // so Build and Preview can exercise the same DOM node and its clipping.
  const [opening, later] = envelope.graph.diagram.settings.studio.spans;
  [opening.spriteId, later.spriteId] = [later.spriteId, opening.spriteId];
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'framed-stage.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const stage = page.locator('.studio-stage-viewport');
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'build');
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  return stage;
}

function camera(stage: Locator) {
  return stage.locator('.react-flow__viewport').evaluate((viewport) => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
    return { x: matrix.e, y: matrix.f, zoom: matrix.a };
  });
}

async function sampleStage(page: Page, stage: Locator, points: { x: number; y: number }[]) {
  const screenshot = await stage.screenshot({ scale: 'css' });
  return page.evaluate(
    async ({ base64, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data]);
    },
    { base64: screenshot.toString('base64'), points },
  );
}

test('edits off-frame sprites in Build and crops the same scene to its fitted audience frame', async ({
  page,
}) => {
  const stage = await openFramedStage(page);
  const frame = stage.locator('[data-stage-frame]');
  const crossing = stage.locator(`[data-sprite-id="${crossingSprite}"]`);
  const control = stage.getByRole('button', { name: 'Select sprite Intake detail', exact: true });
  await expect(frame).toHaveCSS('background-color', 'rgb(35, 164, 104)');
  await expect(frame).toHaveCSS('outline-style', 'solid');
  const buildFrame = (await frame.boundingBox())!;
  const button = (await control.boundingBox())!;
  const offFrameX = Math.ceil(buildFrame.x + buildFrame.width - button.x + 8);
  expect(offFrameX).toBeLessThan(button.width);
  await control.click({ position: { x: offFrameX, y: button.height / 2 } });
  await control.press('ArrowRight');
  await expect(crossing).toHaveCSS('left', '341px');

  await stage.getByRole('button', { name: 'Zoom in', exact: false }).click();
  const manual = await camera(stage);
  await crossing.evaluate((element: HTMLElement) => {
    element.dataset.frameProbe = 'original';
    element.style.boxShadow = '0 0 0 30px rgb(52, 60, 255)';
    element.querySelector<HTMLElement>('.studio-stage-shape')!.style.backgroundColor = '#f03055';
  });
  const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await expect(crossing).toHaveAttribute('data-frame-probe', 'original');
  await preview.click();
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'build');
  await expect.poll(() => camera(stage)).toEqual(manual);

  // Chromium cannot resize its window during native fullscreen.
  await page.evaluate(() => {
    document.body.requestFullscreen = () => Promise.reject(new Error('Fullscreen unavailable'));
  });
  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Studio', exact: true })).toHaveAttribute(
    'data-fullscreen-fallback',
    'true',
  );
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await expect(crossing).toHaveAttribute('data-frame-probe', 'original');
  await expect(control).toHaveCount(0);
  await expect(stage.getByRole('button', { name: 'Fit Stage', exact: true })).toBeHidden();
  await expect(frame).toHaveCSS('outline-style', 'none');
  const [viewport, audience, sprite] = await Promise.all([
    stage.boundingBox(),
    frame.boundingBox(),
    crossing.boundingBox(),
  ]);
  if (!viewport || !audience || !sprite)
    throw new Error('The Stage, frame and sprite must be visible.');
  expect(audience.width).toBeCloseTo(audience.height, 0);
  expect(audience.height).toBeCloseTo(viewport.height, 0);
  expect(audience.x - viewport.x).toBeCloseTo((viewport.width - audience.width) / 2, 0);
  const x = audience.x - viewport.x;
  const right = x + audience.width;
  const y = sprite.y + sprite.height / 2 - viewport.y;
  const [background, visiblePaint, clippedPaint] = await sampleStage(page, stage, [
    { x: x + 5, y: 5 },
    { x: right - 6, y },
    { x: right + 8, y },
  ]);
  expect(background).toEqual([35, 164, 104, 255]);
  expect(visiblePaint[0]).toBeGreaterThan(150);
  expect(visiblePaint[1]).toBeLessThan(110);
  expect(clippedPaint).toEqual([0, 0, 0, 255]);

  const originalViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await stage.boundingBox())!.height).toBeLessThan(viewport.height);
  await expect
    .poll(async () => {
      const [surface, fitted] = await Promise.all([stage.boundingBox(), frame.boundingBox()]);
      if (!surface || !fitted) return Infinity;
      return Math.max(
        Math.abs(fitted.height - surface.height),
        Math.abs(fitted.x - surface.x - (surface.width - fitted.width) / 2),
      );
    })
    .toBeLessThan(1);
  await page.setViewportSize(originalViewport);
  await expect
    .poll(async () => (await stage.boundingBox())!.height)
    .toBeCloseTo(viewport.height, 0);

  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'build');
  await expect(control).toBeVisible();
  await expect(crossing).toHaveAttribute('data-frame-probe', 'original');
  await expect.poll(() => camera(stage)).toEqual(manual);
});
