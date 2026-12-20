import { fileURLToPath } from 'node:url';
import { test, expect, type Locator } from '@playwright/test';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePlayback } from './offline-playback';

const movie = fileURLToPath(new URL('../fixtures/studio/archipelago.mov', import.meta.url));
test.use({ actionTimeout: 10000 });

async function tour(stage: Locator) {
  const page = stage.page();
  const viewer = stage.locator('[data-panorama-live]');
  const canvas = viewer.locator('canvas');
  await expect(viewer).toHaveAttribute('data-panorama-node', '1');
  await canvas.evaluate((el) => {
    const trace: string[] = [];
    el.setAttribute('data-trace', '');
    for (const name of ['hotspot-enter', 'hotspot-exit', 'trigger', 'node-exit', 'node-enter']) {
      el.addEventListener('vn-panorama:' + name, (e) => {
        const { nodeId, hotspotId, targetNodeId } = (e as CustomEvent).detail;
        trace.push([name, nodeId, hotspotId, targetNodeId].filter(Boolean).join(':'));
        el.setAttribute('data-trace', trace.join(' '));
      });
    }
  });
  const rect = (await canvas.boundingBox())!;
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;
  await page.mouse.move(rect.x + rect.width * 0.12, y);
  await page.mouse.move(x, y);
  await expect(viewer.locator('[data-hotspot="1"]')).toHaveAttribute('data-active', 'true');
  await page.mouse.down();
  await page.mouse.move(x - rect.width * 0.28, y + rect.height * 0.12, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await viewer.getAttribute('data-pan'))).toBeGreaterThan(30);
  await expect.poll(async () => Number(await viewer.getAttribute('data-tilt'))).toBeGreaterThan(4);
  await expect(viewer).toHaveAttribute('data-panorama-node', '1');
  await canvas.press('Shift+ArrowRight');
  await canvas.press('Shift+ArrowRight');
  await expect(viewer.locator('[data-hotspot="1"]')).toHaveCount(0);
  await canvas.press('Home');
  await canvas.press('+');
  await expect(viewer).toHaveAttribute('data-fov', '55');
  await canvas.press('ArrowLeft');
  await expect(viewer).toHaveAttribute('data-pan', '-5');
  await canvas.press('Home');
  await canvas.evaluate((el) =>
    el.addEventListener('vn-panorama:node-exit', (e) => e.preventDefault(), { once: true }),
  );
  await page.mouse.click(x, y);
  await expect(canvas).toHaveAttribute('data-trace', /trigger:1:1:2 node-exit:1:2$/);
  await expect(viewer).toHaveAttribute('data-panorama-node', '1');
  await page.mouse.click(x, y);
  await expect(viewer).toHaveAttribute('data-panorama-node', '2');
  await expect(canvas).toHaveAttribute(
    'data-trace',
    /hotspot-enter:1:1 .*trigger:1:1:2 node-exit:1:2 hotspot-exit:1:1 node-enter:2/,
  );
  await expect(canvas).toBeFocused();
  await page.keyboard.press('Tab');
  const back = button(viewer, 'Harbor');
  await expect(back).toBeFocused();
  await back.press('Enter');
  await expect(viewer).toHaveAttribute('data-panorama-node', '1');
  await expect(canvas).toHaveAttribute('data-trace', /node-enter:1/);
}

test('imports two linked QuickTime VR views and navigates them in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection').selectOption('studio');
  await dialog.getByRole('button', { name: /^Blank Studio\b/ }).click();
  await dialog.getByLabel('New diagram name').fill('Island tour');
  await button(dialog, 'Create diagram').click();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const stage = page.locator('.studio-dock-stage');
  await button(cast, 'Add panorama').click();
  const editor = page.getByRole('dialog', { name: 'Add panorama' });
  await editor.getByLabel('Panorama files').setInputFiles(movie);
  await expect(editor.getByRole('combobox', { name: 'View', exact: true })).toHaveValue('1');
  await button(editor, 'Test links').click();
  const preview = page.getByRole('dialog', { name: 'Test panorama links' });
  await preview.locator('[data-panorama-live] canvas').click();
  await expect(preview.locator('[data-panorama-live]')).toHaveAttribute('data-panorama-node', '2');
  await button(preview, 'Back to map').click();
  await button(editor, 'Save panorama').click();
  await expect(editor).toBeHidden();
  await button(cast, 'Place untimed on Stage').click();
  await expect(stage.locator('[data-panorama-ready]')).toBeVisible();
  const project = authored(await exportStudio(page));
  expect(project.sprites).toHaveLength(1);
  expect(project.assets).toHaveLength(2);
  expect(project.cast[0].content).toMatchObject({
    kind: 'panorama',
    startNodeId: 1,
    nodes: [
      { name: 'Harbor', hotspots: [{ targetNodeId: 2 }] },
      { name: 'Lighthouse', hotspots: [{ targetNodeId: 1 }] },
    ],
  });
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('data:image/png;base64,');
  for (const a of project.assets) expect(svg.includes(a.data)).toBe(false);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(stage.locator('[data-panorama-ready]')).toBeVisible();
  await button(stage, 'Preview Stage').click();
  await tour(stage);
  const canvas = stage.locator('[data-panorama-live] canvas');
  await canvas.click();
  await expect(stage.locator('[data-panorama-live]')).toHaveAttribute('data-panorama-node', '2');
  await canvas.press('ArrowRight');
  await expect(stage.locator('[data-panorama-live]')).toHaveAttribute('data-pan', '5');
  const pixels = await canvas.evaluate((e) => (e as HTMLCanvasElement).toDataURL());
  const destination = (await exportFrame(page, 'svg')).toString('utf8');
  expect(destination.includes(pixels)).toBe(true);
  expect(svg.includes(pixels)).toBe(false);
  const png = await exportFrame(page, 'png');
  const colors = await page.evaluate(
    async ({ data, pixels }) => {
      async function center(url: string) {
        const image = new Image();
        image.src = url;
        await image.decode();
        const ctx = document.createElement('canvas').getContext('2d')!;
        ctx.drawImage(
          image,
          Math.floor(image.width / 2),
          Math.floor(image.height / 2),
          1,
          1,
          0,
          0,
          1,
          1,
        );
        return [...ctx.getImageData(0, 0, 1, 1).data];
      }
      return Promise.all([center('data:image/png;base64,' + data), center(pixels)]);
    },
    { data: png.toString('base64'), pixels },
  );
  expect(colors[0]).toEqual(colors[1]);
  await offlinePlayback(page, browser, tour);
});
