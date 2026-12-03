import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { CastContent } from '../../src/studio/document';
import { openWorkspace } from './fixtures';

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
  await expect(edge).toBeFocused();
  await button.press('Space');
  await expect(stage.locator(`[data-sprite-id="${originalFront}"]`)).toBeHidden();
  await expect(stage.locator(`[data-sprite-id="${originalDetail}"]`)).toBeVisible();
});

test.describe('Stage touch input', () => {
  test.use({ hasTouch: true });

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
});
