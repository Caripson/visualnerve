import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { authored, exportFrame, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';

test.use({ actionTimeout: 10000 });

async function example(page: Page, template: string, title: string) {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: new RegExp('^' + template + '\\b') }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const movie = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  return { cast, code, movie, stage, controls };
}

async function approve(movie: Locator, name: string) {
  await button(movie, 'Review saved source').click();
  const prompt = movie.getByRole('group', { name: 'Review ' + name, exact: true });
  await button(prompt, 'Allow saved source').click();
}

test('creates a movie script in Cast and draws on an empty Stage at startMovie', async ({
  page,
}) => {
  const { cast, code, movie, stage, controls } = await example(
    page,
    'Blank Studio',
    'First drawing',
  );
  await button(cast, 'New movie script').click();
  await expect(code.getByLabel('Code scope')).toHaveValue('movie');
  const form = movie.getByRole('form', { name: 'Edit Studio Behavior source' });
  const input = form.getByRole('textbox', { name: /Visual Nerve Script/ });
  await expect(input).toHaveValue('on startMovie\nend');
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Opening');
  await input.fill(`On startmovie
  draw rectangle "Panel" at 12, 12 size 200, 80 color "#126751"
  draw ellipse "Spot" at 40, 26 size 40, 40 color "#ffe985"
End startMovie`);
  await button(form, 'Save and attach').click();
  await approve(movie, 'Opening');
  const active = movie
    .getByRole('group', { name: 'Opening', exact: true })
    .getByRole('checkbox', { name: 'Enabled' });
  await active.click();
  await expect(active).toBeChecked();
  await button(code, 'Close Code panel').click();
  await cast.locator('.studio-cast-behaviors > summary').click();
  await expect(button(cast, 'Edit source · Opening')).toBeVisible();
  const content = authored(await exportStudio(page));
  expect(content.movieBehaviors).toMatchObject([{ enabled: true }]);
  expect(content.sprites).toEqual([]);
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect(stage.locator('[data-drawing="Panel"]')).toHaveAttribute('width', '200');
  await expect(stage.locator('[data-drawing="Spot"]')).toHaveAttribute('fill', '#ffe985');
  await button(controls, 'Pause').click();
  // Blank Studio already has a transparent frame. Only the clip rectangle and Panel remain.
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg.match(/<rect\b/g)).toHaveLength(2);
  expect(svg).toContain('#126751');
  expect(svg).toContain('#ffe985');
  expect(svg).not.toContain('data-drawing');
  await button(controls, 'Reset').click();
  await expect(stage.locator('[data-drawing]')).toHaveCount(0);
});

async function tryDrawing(page: Page, stage: Locator, controls: Locator) {
  await button(controls, 'Play').click();
  const sun = stage.locator('[data-drawing="Sun"]');
  await expect(sun).toHaveAttribute('cx', '350');
  await expect(stage.locator('[data-drawing]')).toHaveCount(24);
  const sky = await stage.locator('[data-drawing="Sky"]').boundingBox();
  if (!sky) throw new Error('Missing sky');
  const move = (x: number, y: number) =>
    page.mouse.move(sky.x + (sky.width * x) / 640, sky.y + (sky.height * y) / 210);
  await move(350, 151);
  await page.mouse.down();
  await move(245, 90);
  await expect
    .poll(async () => Math.abs(Number(await sun.getAttribute('cx')) - 245))
    .toBeLessThan(3);
  await page.mouse.up();
  const newX = Number(await sun.getAttribute('cx'));
  expect(Math.abs(Number(await sun.getAttribute('cy')) - 90)).toBeLessThan(3);
  await expect(stage.locator('[data-drawing="Light 1"]')).toHaveAttribute('x1', String(newX - 51));
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(sun).toHaveAttribute('cx', String(newX));
  return newX;
}

async function tryPinwheels(page: Page, stage: Locator, controls: Locator) {
  await button(controls, 'Play').click();
  const sprite = (n: number) => stage.locator(`[data-runtime-channel="${n}"]`);
  await expect(stage.locator('[data-runtime-channel]')).toHaveCount(17);
  const original = await sprite(21).getAttribute('data-sprite-id');
  const angle = async (n: number) => sprite(n).evaluate((el) => getComputedStyle(el).transform);
  const initial = await angle(11);
  await expect.poll(() => angle(11)).not.toBe(initial);
  await sprite(14).click();
  await expect(sprite(31)).toHaveText('Stopped');
  const stopped = await angle(11);
  const moving = await angle(21);
  await expect.poll(() => angle(21)).not.toBe(moving);
  expect(await angle(11)).toBe(stopped);
  await sprite(30).click();
  await expect(sprite(24)).toHaveCount(0);
  await expect(sprite(32)).toHaveCount(0);
  await expect(sprite(30)).toHaveText('Add right wheel');
  await sprite(30).click();
  await expect(sprite(24)).toHaveCount(1);
  expect(await sprite(21).getAttribute('data-sprite-id')).not.toBe(original);
  await expect(sprite(32)).toHaveText('Spinning');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  expect(await angle(11)).toBe(stopped);
  await expect(sprite(31)).toHaveText('Stopped');
  if (await page.getByRole('region', { name: 'Score panel', exact: true }).count()) {
    const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
    await expect(button(cast, 'Blue vane')).toHaveAccessibleDescription(/2 script channels/);
    await controls.getByText('Script channels (17)', { exact: true }).click();
    const rows = page.getByRole('table', { name: 'Script channels' }).getByRole('row');
    await expect(rows).toHaveCount(18);
    await expect(rows.filter({ hasText: 'Blue vane' })).toHaveCount(2);
  }
}

async function verifySunrise(page: Page, stage: Locator, controls: Locator) {
  const newX = await tryDrawing(page, stage, controls);
  const svg = (await exportFrame(page, 'svg', true)).toString('utf8');
  // The drawing named Sky has the same color as the omitted background.
  expect(svg.match(/#ffddac/g)).toHaveLength(1);
  expect(svg).toContain(`cx="${newX}"`);
  expect(svg).toContain('#ff6d35');
  const png = await exportFrame(page, 'png');
  const pixel = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(245, 90, 1, 1).data];
  }, png.toString('base64'));
  expect(pixel).toEqual([255, 109, 53, 255]);
}

for (const [template, title, script] of [
  ['Scripted sunrise', 'Morning on the bay', 'First light'],
  ['Pinwheels', 'Summer wind', 'Breeze'],
] as const)
  test(`runs ${template} without saved sprites in Studio, frame export and the offline Player`, async ({
    page,
    browser,
  }) => {
    test.setTimeout(110_000);
    const { code, movie, stage, controls } = await example(page, template, title);
    const envelope = await exportStudio(page);
    const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
    expect(authored(envelope).sprites).toHaveLength(0);
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Code', exact: true }).click();
    await code.getByRole('combobox', { name: 'Code scope', exact: true }).selectOption('movie');
    await movie
      .getByRole('combobox', { name: 'Saved Behavior', exact: true })
      .selectOption({ label: script });
    await approve(movie, script);
    await button(code, 'Close Code panel').click();
    await button(stage, 'Preview Stage').click();
    if (template === 'Pinwheels') {
      await tryPinwheels(page, stage, controls);
      const svg = (await exportFrame(page, 'svg')).toString('utf8');
      expect(svg).toContain('#275e92');
      expect(svg).toContain('Stopped');
      expect(svg).toContain('Spinning');
      expect((await exportFrame(page, 'png')).length).toBeGreaterThan(5000);
    } else await verifySunrise(page, stage, controls);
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

      await (template === 'Pinwheels' ? tryPinwheels : tryDrawing)(
        offline,
        player.getByRole('region', { name: 'Stage', exact: true }),
        player,
      );
      expect(requests).toEqual([]);
    } finally {
      await viewer.close();
      await hosting.close();
    }
  });
