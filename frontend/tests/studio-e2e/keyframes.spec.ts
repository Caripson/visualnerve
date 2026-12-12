import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const countdown = fileURLToPath(
  new URL('../../src/studio/template-fixtures/countdown.json', import.meta.url),
);

async function openCountdown(page: Page) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(countdown);
  await expect(page.getByRole('heading', { name: 'Studio · Countdown', level: 1 })).toBeVisible();
  return password;
}

function countdownCard(page: Page) {
  return page.locator('.studio-stage [data-sprite-id="daa20000-0000-4000-8000-000000000028"]');
}

test('keeps a Score keyframe dialog draft after an encrypted save fails', async ({ page }) => {
  const password = await openCountdown(page);
  const initial = authored(await exportStudio(page));
  const track = initial.tracks!.find(({ property }) => property === 'position')!;
  const span = initial.spans.find(({ id }) => id === track.spanId)!;
  const [original] = track.keyframes;
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score.locator(`[data-span-id="${span.id}"]`).getByRole('button').press('Enter');
  const point = score.locator(`[data-keyframe-id="${original.id}"]`);
  await point.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  const x = dialog.getByLabel('X position (px)', { exact: true });
  const easing = dialog.getByRole('combobox', { name: /Easing to next keyframe/ });
  const save = dialog.getByRole('button', { name: 'Save keyframe', exact: true });
  await x.fill('-71');
  await easing.selectOption('ease-in-out');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(x).toHaveValue('-71');
  await expect(easing).toHaveValue('ease-in-out');
  await expect(point).toHaveCount(1);

  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(point).toBeFocused();
  const saved = authored(await exportStudio(page));
  expect(saved.tracks?.find(({ id }) => id === track.id)?.keyframes).toEqual([
    {
      ...original,
      value: { ...(original.value as { xPx: number; yPx: number }), xPx: -71 },
      easing: 'ease-in-out',
    },
    ...track.keyframes.slice(1),
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('keeps a keyframe and Inspector selection after its removal fails to save', async ({
  page,
}) => {
  await openCountdown(page);
  const initial = authored(await exportStudio(page));
  const track = initial.tracks!.find(({ property }) => property === 'position')!;
  const [original] = track.keyframes;
  await page
    .getByRole('combobox', { name: 'Stage sprite' })
    .selectOption({ label: 'Countdown card' });
  const editor = page.getByRole('region', { name: 'Keyframes', exact: true });
  const choices = editor.getByRole('combobox', { name: 'Keyframe', exact: true });
  await choices.selectOption(original.id);
  const remove = editor.getByRole('button', { name: 'Remove keyframe', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await remove.click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(editor.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(choices).toHaveValue(original.id);
  expect(authored(await exportStudio(page))).toEqual(initial);

  await remove.press('Enter');
  await expect(editor.getByRole('alert')).toBeHidden();
  await expect(choices).toHaveValue('');
  expect(
    authored(await exportStudio(page)).tracks?.find(({ id }) => id === track.id)?.keyframes,
  ).toEqual(track.keyframes.slice(1));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('previews and plays the countdown, including the animated card in Stage fullscreen', async ({
  page,
}) => {
  await openCountdown(page);
  const stage = page.locator('.studio-stage');
  const card = countdownCard(page);
  const control = page.getByRole('region', { name: 'Score controls', exact: true });
  const frame = control.getByLabel('Preview frame', { exact: true });
  const preview = control.getByRole('button', { name: 'Preview', exact: true });
  const leave = control.getByRole('button', { name: 'Return to live Score', exact: true });
  const play = control.getByRole('button', { name: 'Play', exact: true });
  const pause = control.getByRole('button', { name: 'Pause', exact: true });

  await expect(card).toHaveCSS('left', '72px');
  await frame.fill('12');
  await preview.click();
  await expect(control.getByText('Previewing Countdown, frame 12')).toBeVisible();
  await expect(card).toHaveCSS('left', '-64px');
  await expect(card).toHaveCSS('opacity', '0.85');
  await expect(card).toHaveCSS('transform', 'matrix(0.95, 0, 0, 0.95, 0, 0)');
  await expect(card.locator('.studio-stage-shape')).toHaveCSS(
    'background-color',
    'rgb(75, 126, 112)',
  );
  await expect(control.getByText('Simulation 0.000 s')).toBeVisible();

  await frame.fill('60');
  await preview.click();
  await expect(stage.getByText('2', { exact: true })).toBeVisible();
  await expect(stage.getByText('3', { exact: true })).toBeHidden();
  const fullscreen = page.getByRole('button', { name: 'Stage fullscreen', exact: true });
  await fullscreen.click();
  await expect(control).toBeHidden();
  await expect(stage.getByText('2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect(fullscreen).toBeFocused();
  await expect(control.getByText('Previewing Countdown, frame 60')).toBeVisible();
  await expect(leave).toHaveAttribute('title', 'Return to live Score');
  await expect(leave).toHaveText('');
  await expect(leave.locator('svg[aria-hidden="true"]')).toBeVisible();
  await leave.press('Enter');
  await expect(control.getByText('Ready', { exact: true })).toBeVisible();

  await play.click();
  await expect(
    stage
      .locator('[data-span-id="daa20000-0000-4000-8000-000000000033"]')
      .getByText('3', { exact: true }),
  ).toBeVisible();
  await pause.click();
  await expect(control.getByText('Paused', { exact: true })).toBeVisible();
  const frozen = await control.getByText(/^Simulation /).textContent();
  const frozenOpacity = await card.evaluate((element) => getComputedStyle(element).opacity);
  await frame.fill('149');
  await preview.click();
  await expect(control.getByText('Previewing Countdown, frame 149')).toBeVisible();
  await expect(card).toHaveCSS('opacity', '0');
  await expect(control.getByText(/^Simulation /)).toHaveText(frozen!);
  await leave.click();
  await expect(control.getByText('Paused', { exact: true })).toBeVisible();
  await expect(card).toHaveCSS('opacity', frozenOpacity);
  await control.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(control.getByText('Ready', { exact: true })).toBeVisible();
  await expect(card).toHaveCSS('left', '-200px');
});

test('adds, edits, removes, undoes and reopens keyframes with stable IDs', async ({ page }) => {
  const password = await openCountdown(page);
  await page
    .getByRole('combobox', { name: 'Stage sprite' })
    .selectOption({ label: 'Countdown card' });
  const editor = page.getByRole('region', { name: 'Keyframes', exact: true });
  const choices = editor.getByRole('combobox', { name: 'Keyframe', exact: true });
  const offset = editor.getByLabel('Frame offset', { exact: true });
  const x = editor.getByLabel('X position (px)', { exact: true });
  await offset.fill('12');
  await x.fill('-60');
  await editor.getByRole('button', { name: 'Add keyframe', exact: true }).click();
  const added = authored(await exportStudio(page)).tracks?.find(
    (track) => track.property === 'position',
  );
  const key = added?.keyframes.find(({ frame }) => frame === 12);
  expect(key?.value).toEqual({ xPx: -60, yPx: 108 });

  await choices.selectOption({ label: 'Offset 12' });
  await offset.fill('14');
  await x.fill('-24');
  await editor.getByRole('button', { name: 'Save keyframe', exact: true }).click();
  const modified = authored(await exportStudio(page)).tracks?.find(({ id }) => id === added?.id);
  expect(modified?.keyframes.find(({ id }) => id === key?.id)).toEqual({
    id: key?.id,
    frame: 14,
    value: { xPx: -24, yPx: 108 },
  });
  const remove = editor.getByRole('button', { name: 'Remove keyframe', exact: true });
  await expect(remove).toHaveAttribute('title', 'Remove keyframe');
  await expect(remove).toHaveText('');
  await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
  await remove.press('Enter');
  await expect(choices.getByRole('option', { name: 'Offset 14', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(choices.getByRole('option', { name: 'Offset 14', exact: true })).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(choices.getByRole('option', { name: 'Offset 14', exact: true })).toHaveCount(1);
  expect(authored(await exportStudio(page)).tracks?.find(({ id }) => id === added?.id)).toEqual(
    modified,
  );
});

test('authors a full eased turn and renders the same rotation in paused playback and seek', async ({
  page,
}) => {
  await openCountdown(page);
  await page
    .getByRole('combobox', { name: 'Stage sprite' })
    .selectOption({ label: 'Countdown card' });
  const editor = page.getByRole('region', { name: 'Keyframes', exact: true });
  await editor.getByRole('combobox', { name: 'Animated property' }).selectOption('rotation');
  const offset = editor.getByLabel('Frame offset', { exact: true });
  const radians = editor.getByLabel('Rotation (rad)', { exact: true });
  const easing = editor.getByRole('combobox', { name: 'Easing to next keyframe', exact: true });
  const add = editor.getByRole('button', { name: 'Add keyframe', exact: true });
  await offset.fill('0');
  await radians.fill('0');
  await easing.selectOption('ease-in');
  await add.click();
  await offset.fill('40');
  await radians.fill(String(2 * Math.PI));
  await easing.selectOption('linear');
  await add.click();

  const saved = authored(await exportStudio(page)).tracks?.find(
    ({ property }) => property === 'rotation',
  );
  expect(saved?.keyframes).toMatchObject([
    { frame: 0, value: 0, easing: 'ease-in' },
    { frame: 40, value: 2 * Math.PI },
  ]);
  const card = countdownCard(page);
  const direction = () =>
    card.evaluate((element) => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
      return Math.atan2(matrix.b, matrix.a);
    });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const frame = controls.getByLabel('Preview frame', { exact: true });
  const preview = controls.getByRole('button', { name: 'Preview', exact: true });
  const leave = controls.getByRole('button', { name: 'Return to live Score', exact: true });
  await frame.fill('10');
  await preview.click();
  await expect(controls.getByText('Previewing Countdown, frame 10')).toBeVisible();
  await expect.poll(direction).toBeCloseTo(Math.PI / 8, 5);
  await leave.click();

  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  const liveFrame = controls.getByText(/^Live frame /);
  const tick = controls.getByText(/^Simulation /);
  const before = await Promise.all([liveFrame.textContent(), tick.textContent()]);
  const pausedAngle = await direction();
  await frame.fill(before[0]!.slice('Live frame '.length));
  await preview.click();
  await expect(controls.getByText(/^Previewing Countdown, frame /)).toBeVisible();
  await expect.poll(direction).toBeCloseTo(pausedAngle, 5);
  await leave.click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  await expect(liveFrame).toHaveText(before[0]!);
  await expect(tick).toHaveText(before[1]!);
});
