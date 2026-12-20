import { readFile } from 'node:fs/promises';
import { expect, test, type Locator } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { observeAudio } from './audio-meter';
import { offlinePackage } from './offline-playback';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

const tones = [
  ['A4 / MP3', '#ff9676', 'chime.mp3', 440],
  ['C♯5 / Ogg Vorbis', '#ffd67b', 'chime-vorbis.ogg', 554],
  ['E5 / Ogg Opus', '#6ddbc0', 'chime-opus.ogg', 659],
  ['A5 / FLAC', '#a8a2fc', 'chime.flac', 880],
] as const;

async function playKeys(stage: Locator, controls: Locator, canvas?: Locator) {
  const page = stage.page();
  const meter = await observeAudio(page, 'audio[data-sound-channel="1"]');
  const pulse = stage.locator('[data-drawing="Pulse"]');
  async function active(index: number) {
    const [label, color, file, hz] = tones[index];
    await expect(stage.getByText(label, { exact: true })).toBeVisible();
    await expect(pulse).toHaveAttribute('fill', color);
    await meter.expectTone(file, hz);
  }
  try {
    await button(controls, 'Play').click();
    for (let i = 0; i < tones.length; i++) await active(i);
    await expect(stage.getByText('Ready to play', { exact: true })).toBeVisible();
    await expect(pulse).toHaveCount(0);
    // A script channel retains its last element for the next key press.
    await expect(meter.sound).toHaveJSProperty('paused', true);
    if (canvas) {
      await canvas.focus();
    } else {
      for (let i = 0; i < 10 && !(await stage.evaluate((s) => s === document.activeElement)); i++)
        await page.keyboard.press('Tab');
    }
    await expect(canvas ?? stage).toBeFocused();
    await page.keyboard.press('1');
    await active(0);
    const dot = await stage.locator('[data-drawing="Dot 3"]').boundingBox();
    if (!dot) throw new Error('Missing playable dot');
    await page.mouse.click(dot.x + dot.width / 2, dot.y + dot.height / 2);
    await active(2);
    await page.keyboard.press('2');
    await active(1);
    await button(controls, 'Pause').click();
  } finally {
    await meter.close();
  }
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
}

test('plays and draws Color keys from Cast in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Color keys\b/ }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill('Color keys');
  await button(dialog, 'Create diagram').click();
  await expect(
    page.getByRole('heading', { name: 'Color keys', level: 1, exact: true }),
  ).toBeVisible();

  const { mediaAssets } = authored(await exportStudio(page));
  const originals = await Promise.all(
    tones.map(async ([, , file]) => {
      const bytes = await readFile(
        new URL('../../src/studio/template-fixtures/' + file, import.meta.url),
      );
      return { durationMs: 2000, data: bytes.toString('base64') };
    }),
  );
  expect(mediaAssets).toMatchObject(originals);

  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
    await cast.getByText('Behaviors (1)', { exact: true }).click();
  await button(cast, 'Open in Code · Play keys').click();
  const editor = page.getByRole('region', { name: 'Code panel', exact: true });
  await button(editor, 'Review saved source').click();
  const review = editor.getByRole('group', { name: 'Review Play keys', exact: true });
  await expect(review.locator('code')).toContainText('on startMovie');
  await button(review, 'Allow saved source').click();
  await expect(button(editor, 'Revoke execution trust')).toBeVisible();
  await button(editor, 'Close Code panel').click();

  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await playKeys(stage, controls, stage.getByRole('group', { name: 'Stage canvas', exact: true }));
  await button(controls, 'Stop run').click();

  await offlinePackage(page, browser, async (player) => {
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText('Play keys · v4', { exact: true }).click();
    await button(sources, 'Allow Play keys').click();
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    await playKeys(stage, player);
  });
});
