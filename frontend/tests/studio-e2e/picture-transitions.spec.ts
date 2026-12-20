import { expect, test, type Locator } from '@playwright/test';
import { openWorkspace, exportFrame, exportStudio, authored } from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';
import { mountainMovie } from './picture-transition-movie';
import { sample } from './frame-pixels';

test.use({ viewport: { width: 1680, height: 1200 }, actionTimeout: 10000 });
const sunrise = [252, 150, 102],
  day = [84, 198, 234],
  evening = [246, 194, 88],
  night = [24, 52, 98];
const mix = [168, 174, 168];
const expected = new Map([
  [30, [sunrise, sunrise]],
  [45, [mix, mix]],
  [60, [day, day]],
  [105, [day, evening]],
  [165, [evening, night]],
  [180, [night, night]],
]);

test('compares two-picture transitions on Stage, in SVG and PNG, and in a detached Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(155000);
  const movie = mountainMovie(true);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'mountain.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(
    page.getByRole('heading', { name: 'Fjälljus', level: 1, exact: true }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-dock-stage');
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(stage, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(stage, 'Preview Stage').click();
  const points = [
    [70, 25],
    [570, 25],
    [15, 312],
  ];
  const check = async (stage: Locator, colors: number[][], bytes?: Buffer, mime = 'png') => {
    const pixels = await sample(
      stage.page(),
      bytes ?? (await stage.locator('[data-stage-frame]').screenshot({ scale: 'css' })),
      points,
      640,
      400,
      mime,
    );
    const target = [...colors, [16, 30, 48]];
    for (let i = 0; i < target.length; i++)
      for (let c = 0; c < 3; c++)
        expect(
          Math.abs(pixels[i][c] - target[i][c]),
          JSON.stringify({ mime, target, pixels }),
        ).toBeLessThanOrEqual(2);
  };
  const seek = async (frame: number) => {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(
      controls.getByText('Previewing Dygnet, frame ' + frame, { exact: true }),
    ).toBeVisible();
  };
  for (const frame of [30, 45, 60, 105, 165, 180, 105]) {
    await seek(frame);
    await check(stage, expected.get(frame)!);
    if (frame === 45 || frame === 105 || frame === 165)
      for (const format of ['svg', 'png'] as const)
        await check(
          stage,
          expected.get(frame)!,
          await exportFrame(page, format),
          format === 'svg' ? 'svg+xml' : 'png',
        );
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await check(stage, [day, day]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await check(stage, [day, evening]);
  const switcher = button(score, 'Transitions playback');
  await switcher.click();
  await expect(switcher).toHaveAttribute('aria-pressed', 'false');
  await seek(105);
  await check(stage, [evening, evening]);
  await button(page, 'Undo').click();
  await expect(switcher).toHaveAttribute('aria-pressed', 'true');
  await button(score, 'Push at frame 150, 30 frames').click();
  const dialog = page.getByRole('dialog', { name: 'Edit transition', exact: true });
  await expect(dialog.getByLabel('Transition direction')).toHaveValue('left');
  await expect(dialog.getByLabel('Transition area')).toHaveValue('custom');
  await expect(dialog.getByLabel('Source frame')).toHaveValue('125');
  await dialog.getByLabel('Transition direction').selectOption('right');
  await dialog.getByLabel('Source frame').fill('10');
  await button(dialog, 'Save transition point').click();
  await expect(dialog).toBeHidden();
  await seek(165);
  await check(stage, [night, sunrise]);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page)).transitionPoints?.[2].direction).toBe('left');
  await offlinePackage(page, browser, async (player) => {
    const view = player.getByRole('region', { name: 'Stage', exact: true });
    await button(player, 'Play').click();
    const atMidpoint = async (frame: number) => {
      await expect
        .poll(
          async () =>
            await sample(
              view.page(),
              await view.locator('[data-stage-frame]').screenshot({ scale: 'css' }),
              points.slice(0, 2),
              640,
              400,
            ),
        )
        .toEqual(expected.get(frame));
    };
    await atMidpoint(45);
    for (const [name, index] of [
      ['Kväll', 105],
      ['Natt', 165],
      ['Dag', 45],
    ] as const) {
      await button(view, name).click();
      await atMidpoint(index);
    }
    await button(player, 'Pause').click();
    await button(player, 'Verify replay').click();
    await expect(player.getByText(/^Replay verified at /)).toBeVisible();
  });
});
