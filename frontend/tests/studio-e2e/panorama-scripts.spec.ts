import { createHash, randomUUID } from 'node:crypto';
import { test, expect, type Locator } from '@playwright/test';
import type { StudioAssetV1 } from '../../src/studio/document';
import { createBitmap, encodeBitmapPng } from '../../src/studio/bitmap';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';
import { lighthouseMovie } from './lighthouse-movie';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

function sea(color: string): StudioAssetV1 {
  const data = Buffer.from(encodeBitmapPng(createBitmap(512, 256, color)));
  return {
    id: randomUUID(),
    formatVersion: 1,
    encoding: 'base64',
    mime: 'image/png',
    data: data.toString('base64'),
    widthPx: 512,
    heightPx: 256,
    byteLength: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
}

test('steers a panorama from a global movie script and replays a vetoed crossing offline', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const assets = [sea('#12515f'), sea('#d1a878')];
  const nodes = assets.map(({ id: assetId }, i) => ({
    assetId,
    id: i + 1,
    name: i ? 'Fyren' : 'Hamnen',
    pan: 0,
    tilt: 0,
    fieldOfView: 60,
    hotspots: [
      {
        id: i + 1,
        targetNodeId: 2 - i,
        name: i ? 'Till hamnen' : 'Till fyren',
        pan: 0,
        tilt: 0,
        width: 28,
        height: 34,
      },
    ],
  }));
  // Just above the 65° starting view. A single wheel step exposes it.
  nodes[0].hotspots.push({
    id: 3,
    targetNodeId: 2,
    name: 'Utkik',
    pan: 0,
    tilt: 34,
    width: 12,
    height: 2,
  });
  const envelope = lighthouseMovie(
    { kind: 'panorama', startNodeId: 1, widthPx: 640, heightPx: 360, nodes },
    assets,
  );

  async function exercise(stage: Locator, controls: Locator) {
    const viewer = stage.locator('[data-panorama-live]');
    const canvas = viewer.locator('canvas');
    const status = stage.locator('[data-runtime-channel="4"]');
    await button(controls, 'Play').click();
    await expect(status).toHaveText('INVÄNTA SIGNAL');
    await expect(viewer).toHaveAttribute('data-fov', '65');
    const lookout = button(viewer, 'Utkik');
    await expect(lookout).toHaveCount(0);
    const box = (await canvas.boundingBox())!;
    const mouse = stage.page().mouse;
    await mouse.move(box.x + box.width / 2, box.y + box.height * 0.02);
    await mouse.wheel(0, 100);
    await expect(viewer).toHaveAttribute('data-fov', '70');
    await expect(lookout).toHaveAttribute('data-active', 'true');
    await canvas.click();
    await expect(status).toHaveText('FRI PASSAGE');
    await expect(viewer).toHaveAttribute('data-panorama-node', '1');
    await expect(viewer).toHaveAttribute('data-fov', '45');
    await canvas.press('ArrowRight');
    await expect(viewer).toHaveAttribute('data-pan', '5');
    await canvas.press('Enter');
    await expect(viewer).toHaveAttribute('data-panorama-node', '2');
    await expect(viewer).toHaveAttribute('data-pan', '0');
    await expect(status).toHaveText('FRAMME');
    await button(viewer, 'Till hamnen').press('Enter');
    await expect(viewer).toHaveAttribute('data-panorama-node', '1');
    await expect(status).toHaveText('INVÄNTA SIGNAL');
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  await checkImportedMovie(page, browser, envelope, exercise);
});
