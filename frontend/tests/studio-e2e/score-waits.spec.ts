import { test, expect, type Locator } from '@playwright/test';
import { nightTrainMovie } from './wait-movie';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';

test.use({ viewport: { width: 1680, height: 1200 }, actionTimeout: 10000 });
test('click, key and timer cues on the same Score work in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(135000);
  const movie = nightTrainMovie();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'train.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  await expect(
    page.getByRole('heading', { name: 'Nattåget', level: 1, exact: true }),
  ).toBeVisible();
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const dock = page.locator('.studio-dock-stage');
  await button(page, 'Window').click();
  await button(page, 'Close Charts').click();
  if ((await button(dock, 'Preview Stage').getAttribute('aria-pressed')) === 'false')
    await button(dock, 'Preview Stage').click();
  const exercise = async (stage: Locator, transport: Locator, studio: boolean) => {
    const frame = stage.locator('[data-stage-frame]');
    const root = studio ? stage.locator('.studio-stage') : stage;
    const title = (s: string) => stage.getByText(s, { exact: true }).first();
    const status = (s: string) =>
      transport.getByText((studio ? 'Waiting' : 'Score waiting') + ' for ' + s, { exact: true });
    const click = async () => {
      const r = (await frame.boundingBox())!;
      await stage.page().mouse.click(r.x + r.width * 0.47, r.y + r.height * 0.22);
    };
    await button(transport, 'Play').click();
    await expect(title('Klicka på scenen')).toBeVisible();
    await expect(status('click on Stage')).toBeVisible();
    await root.press('x');
    await expect(status('click on Stage')).toBeVisible();
    await button(stage, 'Börja om').click();
    await expect(title('Klicka på scenen')).toBeVisible();
    await click();
    await expect(status('1.5 s')).toBeVisible();
    await button(transport, 'Pause').click();
    await click();
    // Pausing longer than the wait must not consume any simulation time.
    await stage.page().waitForTimeout(1610);
    await expect(title('Dörrarna stängs …')).toBeVisible();
    await button(transport, 'Play').click();
    await expect(title('Tryck på en tangent')).toBeVisible();
    await expect(status('key press on Stage')).toBeVisible();
    await expect(root).toBeFocused();
    await stage.page().keyboard.press('Shift');
    await stage.page().keyboard.press('Alt+x');
    await click();
    await expect(status('key press on Stage')).toBeVisible();
    await stage.page().keyboard.press('Space');
    await expect(title('Mot norr')).toBeVisible();
    await expect(status('click or key on Stage')).toBeVisible();
    await expect(status('8 s')).toBeVisible();
    await click();
    await expect(title('Klicka på scenen')).toBeVisible();
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  };
  await exercise(dock, controls, true);
  await button(controls, 'Stop run').click();
  expect(authored(await exportStudio(page)).cues).toEqual(authored(movie).cues);
  await offlinePackage(page, browser, async (player) =>
    exercise(player.getByRole('region', { name: 'Stage', exact: true }), player, false),
  );
});

test('edits input and timer cues through Tempo and Cues with undo and reload', async ({ page }) => {
  const movie = nightTrainMovie();
  const project = authored(movie);
  delete project.cues;
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'waits.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(movie)),
  });
  const title = page.getByRole('heading', { name: 'Nattåget', level: 1, exact: true });
  await expect(title).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const dialog = (name: string) => page.getByRole('dialog', { name, exact: true });
  const choose = (where: Locator, name: string) =>
    where.getByRole('combobox', { name, exact: true });
  const tempo = dialog('Add tempo point');
  const cue = dialog('Add cue');
  const edit = dialog('Edit cue');
  await button(score, 'Add tempo point at playhead').click();
  await expect(choose(tempo, 'Tempo rate').locator('option[value="1.25"]')).toHaveText(
    '1.25× · 37.5 fps',
  );
  await tempo.getByLabel('Tempo frame').fill('6');
  await choose(tempo, 'Wait cue').selectOption('waitInput');
  await expect(choose(cue, 'Cue action')).toHaveValue('waitInput');
  await expect(cue.getByLabel('Cue frame')).toHaveValue('6');
  await choose(cue, 'Input device').selectOption('pointer');
  await button(cue, 'Add cue').click();
  const first = button(score, 'Cue at frame 6, Wait for click');
  await expect(first).toBeVisible();
  await button(score, 'Add cue at playhead').click();
  await cue.getByLabel('Cue frame').fill('6');
  await choose(cue, 'Cue action').selectOption('waitInput');
  await expect(button(cue, 'Add cue')).toBeDisabled();
  await choose(cue, 'Cue action').selectOption('waitTime');
  const seconds = cue.getByLabel('Wait duration (seconds)');
  await seconds.fill('0.0001');
  await expect(button(cue, 'Add cue')).toBeDisabled();
  await seconds.fill('1.25');
  await choose(cue, 'Cue destination').selectOption(project.markers![2].id);
  await button(cue, 'Add cue').click();
  const timer = button(score, 'Cue at frame 6, Wait for 1.25 s, then go to Körsignal');
  await expect(timer).toBeVisible();
  await first.press('Enter');
  await choose(edit, 'Input device').selectOption('either');
  await button(edit, 'Save cue').click();
  const both = button(score, 'Cue at frame 6, Wait for click or key');
  await expect(both).toBeVisible();
  await button(page, 'Undo').click();
  await expect(first).toBeVisible();
  await button(page, 'Redo').click();
  await expect(both).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await expect(timer).toBeVisible();
  await expect(both).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved.cues?.map((c) => c.action)).toEqual([
    { kind: 'waitInput' },
    { kind: 'waitTime', durationMs: 1250, markerId: project.markers![2].id },
  ]);
  await button(score, 'Add tempo point at playhead').click();
  await tempo.getByLabel('Tempo frame').fill('6');
  await choose(tempo, 'Wait cue').selectOption('waitTime');
  await expect(edit.getByLabel('Wait duration (seconds)')).toHaveValue('1.25');
  await page.keyboard.press('Escape');
});
