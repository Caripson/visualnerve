import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { tempoScoreFixture } from './tempo-score-fixture';

const button = (parent: Page | Locator, name: string) =>
  parent.getByRole('button', { name, exact: true });

async function openMovie(page: Page) {
  const { envelope, point, title } = await tempoScoreFixture();
  envelope.graph.simulation!.defaults.durationSeconds = 30;
  const project = authored(envelope);
  project.tempoPoints = [{ ...point, frame: 0, rate: 0.25 }];
  // Neither wait should fire when starting inside the range. After Clear loop
  // the second one catches the very first frame outside the selection.
  project.cues = [0, 36].map((frame) => ({
    id: randomUUID(),
    sceneId: point.sceneId,
    frame,
    action: { kind: 'wait', signal: frame === 0 ? 'before' : 'after' },
  }));
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-loop.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const controls = score.getByRole('region', { name: 'Score controls', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Edit Score frames', exact: true });
  const loop = async () => {
    await dialog.getByRole('combobox', { name: 'Frame action', exact: true }).selectOption('loop');
    await button(dialog, 'Loop selected frames').press('Enter');
    await expect(dialog).toBeHidden();
    await expect(controls.getByText('Playing', { exact: true })).toBeVisible();
  };
  return { controls, ruler, score, dialog, loop, project };
}

test.use({ viewport: { width: 1680, height: 1100 } });

test('loops a range from the ruler in both Score windows and clears it while paused', async ({
  page,
}) => {
  const { controls, ruler, score, dialog, loop, project } = await openMovie(page);
  await button(page, 'Window').click();
  await button(page, 'New Score Window').click();
  const second = page.getByRole('region', { name: 'Score 2 panel', exact: true });
  const otherRuler = second.getByRole('slider', { name: 'Score playhead', exact: true });
  await second.getByRole('combobox', { name: 'Score zoom' }).selectOption('200');
  await second.locator('.studio-score-scroll').evaluate((port) => {
    port.scrollLeft = 20 * 36;
  });
  await score.getByRole('region', { name: 'Score channels and frames' }).scrollIntoViewIfNeeded();
  const rect = (await ruler.boundingBox())!;
  const step = rect.width / project.scenes[0].frameCount;
  const y = rect.y + rect.height / 2;
  await page.keyboard.down('Shift');
  await page.mouse.move(rect.x + 35.5 * step, y);
  await page.mouse.down();
  await page.mouse.move(rect.x + 22.5 * step, y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(dialog.getByLabel('First frame', { exact: true })).toHaveValue('22');
  await expect(dialog.getByLabel('Last frame', { exact: true })).toHaveValue('35');
  await loop();
  await expect(ruler).toBeFocused();
  for (const [view, scale] of [
    [ruler, 1],
    [otherRuler, 2],
  ] as const) {
    const band = view.locator('.studio-score-loop-range');
    await expect(band).toHaveAttribute('data-loop-start', '22');
    await expect(band).toHaveAttribute('data-loop-end', '36');
    await expect(view).toHaveAccessibleDescription(/Loop frames 22 through 35\./);
    expect((await band.boundingBox())!.width).toBeCloseTo(14 * step * scale);
  }
  // Watch the running Score cross the sprite change at 30, wrap and return.
  const live = controls.getByText(/^Live frame /);
  for (const frames of [/^Live frame 3[0-5]$/, /^Live frame 2[2-9]$/, /^Live frame 3[0-5]$/])
    await expect.poll(() => live.textContent(), { intervals: [100] }).toMatch(frames);
  await button(controls, 'Pause').click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  const paused = await ruler.getAttribute('aria-valuenow');
  await expect(otherRuler).toHaveAttribute('aria-valuenow', paused!);
  await button(controls, 'Clear loop').click();
  await expect(page.locator('.studio-score-loop-range')).toHaveCount(0);
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', paused!);
  await button(controls, 'Play').click();
  await expect(controls.getByText('Waiting for after', { exact: true })).toBeVisible();
  await expect(live).toHaveText('Live frame 36');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
});

test('loops the last frame from Edit Score and resets without editing the project', async ({
  page,
}) => {
  const { controls, ruler, score, dialog, loop } = await openMovie(page);
  const before = authored(await exportStudio(page));
  await button(controls, 'Play').press('Enter');
  await expect(controls.getByText('Waiting for before', { exact: true })).toBeVisible();
  await button(controls, 'Pause').press('Enter');
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  const tick = async () =>
    Number((await controls.getByText(/^Simulation /).getAttribute('title'))!.split(' ').at(-1));
  const pausedAt = await tick();
  const edit = button(score, 'Edit Score');
  await edit.press('Enter');
  await page.getByRole('menuitem', { name: 'Edit Frames…', exact: true }).press('Enter');
  await dialog.getByLabel('First frame', { exact: true }).fill('119');
  await dialog.getByLabel('Last frame', { exact: true }).fill('119');
  await loop();
  await expect(edit).toBeFocused();
  await expect(ruler).toHaveAttribute('aria-valuenow', '119');
  await expect(ruler.locator('.studio-score-loop-range')).toHaveAttribute('data-loop-end', '120');
  await expect.poll(tick).toBeGreaterThan(pausedAt + 1200);
  await expect(controls.getByText('Live frame 119', { exact: true })).toBeVisible();
  await button(controls, 'Pause').press('Enter');
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  await button(controls, 'Verify replay').press('Enter');
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Reset').press('Enter');
  await expect(controls.getByText('Ready', { exact: true })).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  await expect(ruler.locator('.studio-score-loop-range')).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(before);
});
