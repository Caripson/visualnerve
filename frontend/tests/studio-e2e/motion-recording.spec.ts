import { expect, test, type Page, type Locator } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { projectStudioKeyframes } from '../../src/studio/keyframes';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePlayback } from './offline-playback';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

test.use({ actionTimeout: 10000 });
async function open(page: Page) {
  const graph = blankGraph('Motion takes');
  const p = emptyStudioProject();
  p.stageFrame = { background: '#fffacd', widthPx: 600, heightPx: 320 };
  const sceneId = crypto.randomUUID();
  p.scenes = [{ id: sceneId, name: 'Flight', frameCount: 8 }];
  for (const [index, name] of ['Blue', 'Red'].entries()) {
    const channelId = crypto.randomUUID(),
      castId = crypto.randomUUID(),
      spriteId = crypto.randomUUID();
    p.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'ellipse', style: { fill: index ? '#ff3322' : '#0033bb' } },
    });
    p.sprites.push({
      id: spriteId,
      name,
      castId,
      opacity: 1,
      transform: { xPx: 90, yPx: 65 + index * 110, widthPx: 64, heightPx: 64, rotationRad: 0 },
    });
    p.channels.push({ id: channelId, name, sceneId });
    p.spans.push({
      id: crypto.randomUUID(),
      spriteId,
      channelId,
      firstFrame: 0,
      endFrame: 4 + index,
    });
  }
  graph.diagram.settings.studio = p;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'motion.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const title = page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 });
  await expect(title).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const blue = button(stage, 'Select sprite Blue');
  const red = button(stage, 'Select sprite Red');
  const record = page.getByRole('dialog', { name: 'Record motion', exact: true });
  const motion = page.getByRole('menuitem', { name: 'Record motion…', exact: true });
  const handles = [button(record, 'Record Blue'), button(record, 'Record Red')];
  return {
    password,
    title,
    stage,
    score,
    controls,
    blue,
    red,
    record,
    motion,
    handles,
    sceneId,
    project: p,
  };
}

async function startDrag(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return (dx: number, dy: number) => page.mouse.move(x + dx, y + dy, { steps: 4 });
}

test('step recording extends two spans, reviews, retries after an encrypted abort and undoes both tracks', async ({
  page,
}) => {
  const { blue, red, record, motion, handles, project, stage } = await open(page);
  const original = authored(await exportStudio(page));
  await blue.click();
  await red.click({ modifiers: ['Shift'] });
  await red.click({ button: 'right' });
  await motion.click();
  await expect(record.getByLabel('Recording frame', { exact: true })).toHaveText('Frame 0');
  await record.getByLabel('Last frame (inclusive)').fill('10');
  await button(record, 'Step forward').click();
  await handles[0].press('Shift+ArrowRight');
  await handles[1].press('ArrowUp');
  await handles[1].press('Numpad3');
  await expect(record.getByLabel('Recording frame', { exact: true })).toHaveText('Frame 2');
  const move = await startDrag(page, handles[0]);
  await move(70, 30);
  await page.mouse.up();
  for (let i = 2; i < 10; i++) await button(record, 'Step forward').press('Enter');
  await expect(button(record, 'Step forward')).toBeDisabled();
  await handles[1].press('ArrowDown');
  await button(record, 'Review take').click();
  await expect(record.getByText('Frames 0–10', { exact: true })).toBeVisible();
  await button(record, 'Edit frames').click();
  await button(record, 'Step forward').click();
  await handles[1].press('Shift+ArrowLeft');
  await button(record, 'Review take').click();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await button(record, 'Save motion').click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(record.getByRole('alert')).toContainText('aborted');
  await expect(stage.locator('[data-sprite-id]').first()).toHaveCSS('left', '90px');
  await button(record, 'Save motion').click();
  await expect(record).toBeHidden();
  const saved = authored(await exportStudio(page));
  expect(saved.scenes[0].frameCount).toBe(11);
  expect(saved.spans.map((s) => s.endFrame)).toEqual([11, 11]);
  expect(saved.sprites).toEqual(project.sprites);
  const track = (i: number) =>
    saved.tracks!.find((t) => t.spanId === project.spans[i].id)!.keyframes;
  expect(track(0)).toHaveLength(11);
  expect(track(0)[1].value).toEqual({ xPx: 100, yPx: 65 });
  expect(track(0)[2].value).toMatchObject({ xPx: expect.any(Number) });
  expect(track(0)[2].value).not.toEqual(track(0)[1].value);
  expect(track(1)[1].value).toEqual({ xPx: 80, yPx: 174 });
  expect(track(1)[10].value).toEqual({ xPx: 90, yPx: 175 });
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(original);
  await button(page, 'Redo').click();
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('one continuous drag creates a timed path with adjustable spacing, curved segments, replay and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const {
    blue,
    record,
    motion,
    score,
    stage,
    handles,
    password,
    title,
    controls,
    sceneId,
    project,
  } = await open(page);
  await blue.click();
  await button(score, 'Edit Score').press('Enter');
  await motion.press('Enter');
  await record.getByLabel('Recording mode').selectOption('live');
  await record.getByLabel('Recording speed').selectOption('0.5');
  await record.getByLabel('Last frame (inclusive)').fill('36');
  const frame = record.getByLabel('Recording frame', { exact: true });
  const move = await startDrag(page, handles[0]);
  await expect(frame).toHaveText('Frame 0');
  await move(45, 0);
  await expect(frame).toHaveText(/Frame ([4-9]|1\d)$/);
  await move(88, 64);
  await expect(frame).toHaveText(/Frame (1[2-9]|2\d)$/);
  await move(160, 5);
  await expect(frame).toHaveText(/Frame (2[1-9]|3[0-5])$/);
  await move(200, 88);
  await page.mouse.up();
  await record.getByLabel('Key spacing (frames)').fill('6');
  const path = record.locator('.motion-take-paths polyline');
  await expect(path).toHaveCount(1);
  await button(record, 'Show motion path').click();
  await expect(path).toHaveCount(0);
  await button(record, 'Play take').click();
  await expect(frame).not.toHaveText('Frame 0');
  await expect(button(record, 'Save motion')).toBeEnabled();
  await button(record, 'Save motion').click();
  await expect(record).toBeHidden();
  const before = authored(await exportStudio(page));
  const track = before.tracks![0];
  const keys = track.keyframes;
  expect(keys.map((k) => k.frame).slice(0, 4)).toEqual([0, 6, 12, 18]);
  expect(keys.at(-1)!.frame).toBe(before.spans[0].endFrame - 1);
  expect(before.spans[1]).toEqual(project.spans[1]);
  await button(score, 'Edit Score').press('Enter');
  await page.getByRole('menuitem', { name: 'Tweening…', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Sprite Tweening', exact: true });
  await dialog.getByLabel('Curvature', { exact: true }).fill('1');
  await dialog.getByLabel('Smooth changes', { exact: true }).check();
  await dialog.getByRole('combobox', { name: 'Segment', exact: true }).selectOption(keys[1].id);
  await dialog.getByLabel('Override curvature', { exact: true }).check();
  await dialog.getByLabel('Segment curvature', { exact: true }).fill('1.5');
  await button(dialog, 'Apply tweening').click();
  await expect(dialog).toBeHidden();
  const saved = authored(await exportStudio(page));
  expect(saved.tracks![0].positionTween).toMatchObject({ curvature: 1, smoothChanges: true });
  expect(saved.tracks![0].keyframes[1].curvature).toBe(1.5);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(before);
  await button(page, 'Redo').click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(saved);
  const id = project.sprites[0].id;
  const at = (frame: number) => projectStudioKeyframes(saved, { sceneId, frame }).get(id)!.position;
  const actor = (view: Locator) => view.locator('[data-sprite-id="' + id + '"]');
  await controls.getByLabel('Preview frame', { exact: true }).fill('9');
  await button(controls, 'Preview').click();
  await expect
    .poll(() => actor(stage).evaluate((e) => parseFloat((e as HTMLElement).style.left)))
    .toBeCloseTo(at(9).xPx, 2);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect(controls.getByText('Completed', { exact: true })).toBeVisible({ timeout: 18000 });
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, async (view) => {
    await expect
      .poll(() => actor(view).evaluate((e) => parseFloat((e as HTMLElement).style.left)))
      .toBeCloseTo(at(keys.at(-1)!.frame).xPx, 2);
  });
});

test('cancel and start over discard motion drafts opened from a Stage keyframe', async ({
  page,
}) => {
  const { blue, stage, record, handles } = await open(page);
  const original = authored(await exportStudio(page));
  await blue.click();
  await button(stage, 'Edit Stage keyframes').click();
  const editor = page.getByRole('dialog', { name: 'Edit Stage keyframes', exact: true });
  await button(editor, 'Record motion…').click();
  await button(record, 'Step forward').click();
  await handles[0].press('ArrowRight');
  await button(record, 'Start over').click();
  await expect(button(record, 'Review take')).toBeDisabled();
  await handles[0].press('ArrowRight');
  await button(record, 'Review take').click();
  await button(record, 'Cancel').click();
  expect(authored(await exportStudio(page))).toEqual(original);
});

test('real-time recording stops a group together at the inclusive limit and trims both tracks', async ({
  page,
}) => {
  const { blue, red, record, motion, handles } = await open(page);
  await blue.click();
  await red.click({ modifiers: ['Shift'] });
  await red.click({ button: 'right' });
  await motion.click();
  await record.getByLabel('Recording mode').selectOption('live');
  await record.getByLabel('Last frame (inclusive)').fill('7');
  const move = await startDrag(page, handles[1]);
  await move(80, 30);
  await expect(record.getByText('Frames 0–7', { exact: true })).toBeVisible();
  await page.mouse.up();
  await expect(record.locator('.motion-take-paths polyline')).toHaveCount(2);
  await record.getByLabel('Take frame').fill('5');
  await button(record, 'Trim after current frame').click();
  await expect(record.getByText('Frames 0–5', { exact: true })).toBeVisible();
  await button(record, 'Save motion').click();
  await expect(record).toBeHidden();
  const saved = authored(await exportStudio(page));
  const [a, b] = saved.spans.map((s) => saved.tracks!.find((t) => t.spanId === s.id)!.keyframes);
  expect(a).toHaveLength(6);
  expect(b).toHaveLength(6);
  expect(a[5].value).not.toEqual(a[0].value);
  for (const [i, key] of a.entries()) {
    const first = key.value,
      second = b[i].value;
    if (typeof first !== 'object' || typeof second !== 'object')
      throw new Error('Expected positions.');
    expect(second.xPx).toBeCloseTo(first.xPx);
    expect(second.yPx - first.yPx).toBeCloseTo(110);
  }
  expect(saved.spans.map((s) => s.endFrame)).toEqual([6, 6]);
  expect(saved.scenes[0].frameCount).toBe(8);
});

test('a take can end at its exact starting position to join the curve across the seam', async ({
  page,
}) => {
  const { blue, record, motion, handles, score } = await open(page);
  await blue.click();
  await blue.press('Shift+F10');
  await motion.click();
  for (const key of ['Shift+ArrowUp', 'Shift+ArrowRight', 'Shift+ArrowDown', 'ArrowUp']) {
    await button(record, 'Step forward').click();
    await handles[0].press(key);
  }
  await button(record, 'Review take').click();
  await record.getByLabel('End at starting position').check();
  await button(record, 'Save motion').click();
  await expect(record).toBeHidden();
  await button(score, 'Edit Score').press('Enter');
  await page.getByRole('menuitem', { name: 'Tweening…', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Sprite Tweening', exact: true });
  await dialog.getByLabel('Curvature', { exact: true }).fill('1');
  await dialog.getByLabel('Continuous at endpoints').check();
  await button(dialog, 'Apply tweening').click();
  await expect(dialog).toBeHidden();
  const track = authored(await exportStudio(page)).tracks![0];
  expect(track.keyframes.at(-1)!.value).toEqual(track.keyframes[0].value);
  expect(track.positionTween).toMatchObject({ curvature: 1, continuous: true });
});
