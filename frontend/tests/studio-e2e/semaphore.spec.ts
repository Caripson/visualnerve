import { expect, test } from '@playwright/test';
import { authored, exportFrame, exportStudio, openWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';

test('Signal yard keeps both brass axles on their masts through Score preview, frame export and replay', async ({
  page,
}) => {
  test.setTimeout(80000);
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Signal yard\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Signal yard');
  await button(dialog, 'Create diagram').click();
  await expect(
    page.getByRole('heading', { name: 'Signal yard', level: 1, exact: true }),
  ).toBeVisible();
  const envelope = await exportStudio(page);
  const project = authored(envelope);
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const signal = (name: string) =>
    stage.locator('[data-sprite-id="' + project.sprites.find((v) => v.name === name)!.id + '"]');
  async function checkPins() {
    for (const [name, x, y] of [
      ['West signal', 157, 139],
      ['East signal', 434, 191],
    ] as const) {
      const pin = await signal(name).evaluate((el) => {
        const style = getComputedStyle(el);
        const matrix = new DOMMatrixReadOnly(style.transform);
        const w = parseFloat(style.width);
        return [
          parseFloat(style.left) + w / 2 - matrix.a * w * 0.4,
          parseFloat(style.top) + parseFloat(style.height) / 2 - matrix.b * w * 0.4,
        ];
      });
      // Browser layout rounds subpixels, notably a 31.2px arm in WebKit.
      expect(Math.abs(pin[0] - x)).toBeLessThan(0.06);
      expect(Math.abs(pin[1] - y)).toBeLessThan(0.06);
    }
  }
  for (const frame of [0, 18, 114, 208, 299]) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Mountain pass, frame ' + frame, { exact: true }),
    ).toBeVisible();
    await checkPins();
    if (frame !== 114) continue;
    const png = await exportFrame(page, 'png');
    const axleColors = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 450;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return [
        [157, 139],
        [434, 191],
      ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    }, png.toString('base64'));
    for (const [r, g, b, a] of axleColors) {
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
      expect(a).toBe(255);
    }
    const svg = (await exportFrame(page, 'svg')).toString('utf8');
    expect(svg.match(/rotate\(-36\)/g)).toHaveLength(2);
  }
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect(signal('West signal')).toHaveCSS('transform', /^matrix\(0\.809/);
  await button(controls, 'Pause').click();
  await checkPins();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await checkPins();
  await button(controls, 'Stop run').click();
});
