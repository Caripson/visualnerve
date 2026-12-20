import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import { toneWav } from './media-clip-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

async function loadProject(page: Page, file: string, name: string) {
  const password = await openWorkspace(page);
  const project = fileURLToPath(new URL(`../fixtures/studio/${file}.json`, import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  return password;
}

const recoveryTitle = 'Studio · Normalday and Rush';

async function expectScoreWriteAborted(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
}

const spanProjectTitle = 'Studio · Shared Cast and two sprites';

test('preserves the Score range draft and saved span when an encrypted write aborts', async ({
  page,
}) => {
  const password = await loadProject(page, 'project', spanProjectTitle);
  const initial = authored(await exportStudio(page));
  const [span] = initial.spans;
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const button = score.locator(`[data-span-id="${span.id}"] > button`);
  await button.press('Enter');
  const form = score.getByRole('form', { name: 'Selected Score span', exact: true });
  const end = form.getByLabel('End frame (exclusive)', { exact: true });
  const apply = form.getByRole('button', { name: 'Apply range', exact: true });
  await end.fill('24');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await apply.press('Enter');
  await expectScoreWriteAborted(page);
  await expect(form.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(end).toHaveValue('24');
  await expect(button).toHaveAccessibleName(/frames 0 through 29$/);
  expect(authored(await exportStudio(page))).toEqual(initial);

  await apply.press('Enter');
  await expect(button).toHaveAccessibleName(/frames 0 through 23$/);
  const saved = authored(await exportStudio(page));
  expect(saved).toEqual({
    ...initial,
    spans: [{ ...span, endFrame: 24 }, ...initial.spans.slice(1)],
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('retries the same grouped Score span move with focus after a quota failure', async ({
  page,
}) => {
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/project.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const initial = authored(envelope);
  const secondary = { ...initial.channels[0], id: randomUUID(), name: 'Another layer' };
  initial.channels.push(secondary);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'group-span-write.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const [first, second] = initial.spans.map(({ id }) =>
    score.locator(`[data-span-id="${id}"] > button`),
  );
  await first.press('Enter');
  await second.press('Shift+Enter');
  const before = authored(await exportStudio(page));
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await second.press('ArrowDown');
  await expectScoreWriteAborted(page);
  const retry = score.getByRole('button', { name: 'Retry span move', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  expect(authored(await exportStudio(page))).toEqual(before);

  await retry.press('Enter');
  await expect(first).toHaveAccessibleName(/Another layer, frames 0 through 29$/);
  await expect(second).toHaveAccessibleName(/Another layer, frames 30 through 59$/);
  await expect(second).toBeFocused();
  const saved = authored(await exportStudio(page));
  expect(saved).toEqual({
    ...before,
    spans: before.spans.map((span) => ({ ...span, channelId: secondary.id })),
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);
});

test('preserves a newer Score span range when another tab submits an old draft', async ({
  context,
  page,
}) => {
  const password = await loadProject(page, 'project', spanProjectTitle);
  const initial = authored(await exportStudio(page));
  const [span] = initial.spans;
  const selector = `[data-span-id="${span.id}"] > button`;
  await page.locator(selector).press('Enter');
  const form = page.getByRole('form', { name: 'Selected Score span', exact: true });
  const end = form.getByLabel('End frame (exclusive)', { exact: true });
  await end.fill('24');
  const sibling = await context.newPage();
  try {
    await sibling.addInitScript(() => {
      const postMessage = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function (message: unknown) {
        // Simulate a workspace notification missed while the other tab is inactive.
        if (this.name.startsWith('visualnerve-workspace-changes:')) return;
        postMessage.call(this, message);
      };
    });
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.locator(selector).press('Enter');
    const newForm = sibling.getByRole('form', { name: 'Selected Score span', exact: true });
    await newForm.getByLabel('End frame (exclusive)', { exact: true }).fill('27');
    await newForm.getByRole('button', { name: 'Apply range', exact: true }).press('Enter');
    await expect(sibling.locator(selector)).toHaveAccessibleName(/frames 0 through 26$/);
    const saved = authored(await exportStudio(sibling));

    await page.bringToFront();
    // Headless tabs can stay visible without emitting a window focus event.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator(selector)).toHaveAccessibleName(/frames 0 through 26$/);
    await expect(end).toHaveValue('24');
    await form.getByRole('button', { name: 'Apply range', exact: true }).press('Enter');
    await expect(form.getByRole('alert')).toContainText('A selected Score span changed');
    await expect(end).toHaveValue('24');
    expect(authored(await exportStudio(page))).toEqual(saved);
    const discard = form.getByRole('button', { name: 'Discard span draft', exact: true });
    await expect(discard).toHaveAttribute('title', 'Discard span draft');
    await expect(discard.locator('svg[aria-hidden="true"]')).toBeVisible();
    await discard.press('Enter');
    await expect(end).toHaveValue('27');
  } finally {
    await sibling.close();
  }
});

test('keeps grouped trim and animation scaling distinct after an encrypted save fails', async ({
  page,
}) => {
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/project.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const project = authored(envelope);
  project.tracks = project.spans.map(({ id }) => ({
    id: randomUUID(),
    spanId: id,
    property: 'opacity',
    keyframes: [
      { id: randomUUID(), frame: 0, value: 1 },
      { id: randomUUID(), frame: 20, value: 0.5, easing: 'ease-out' },
    ],
  }));
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'group-span-scale.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const [first, second] = project.spans.map(({ id }) =>
    score.locator(`[data-span-id="${id}"] > button`),
  );
  await first.press('Enter');
  await second.press('Shift+Enter');
  const initial = authored(await exportStudio(page));
  const group = score.getByRole('group', { name: 'Selected Score spans', exact: true });
  const shortened = initial.spans.map((span) => ({ ...span, endFrame: span.endFrame - 5 }));
  const undo = page.getByRole('button', { name: 'Undo', exact: true });

  await group.getByRole('combobox', { name: 'Trim edge', exact: true }).selectOption('end');
  await group.getByLabel('Trim by frames', { exact: true }).fill('-5');
  await group.getByRole('button', { name: 'Apply trim', exact: true }).press('Enter');
  await expect(first).toHaveAccessibleName(/frames 0 through 24$/);
  expect(authored(await exportStudio(page))).toEqual({ ...initial, spans: shortened });
  await undo.click();
  await expect(first).toHaveAccessibleName(/frames 0 through 29$/);
  expect(authored(await exportStudio(page))).toEqual(initial);

  const scaleFrames = group.getByLabel('Scale by frames', { exact: true });
  const scale = group.getByRole('button', { name: 'Apply scale', exact: true });
  await group.getByRole('combobox', { name: 'Scale edge', exact: true }).selectOption('end');
  await scaleFrames.fill('-5');
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await scale.press('Enter');
  await expectScoreWriteAborted(page);
  await expect(group.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(scaleFrames).toHaveValue('-5');
  expect(authored(await exportStudio(page))).toEqual(initial);
  await scale.press('Enter');
  await expect(second).toHaveAccessibleName(/frames 30 through 54$/);
  expect(authored(await exportStudio(page))).toEqual({
    ...initial,
    spans: shortened,
    tracks: initial.tracks?.map(({ keyframes: [start, end], ...track }) => ({
      ...track,
      keyframes: [start, { ...end, frame: 17 }],
    })),
  });
  await undo.click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('keeps a timeline marker draft after its encrypted save fails', async ({ page }) => {
  const password = await loadProject(page, 'queue-score', recoveryTitle);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const add = score.getByRole('button', { name: 'Add marker on timeline', exact: true });
  await add.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Add marker', exact: true });
  const name = dialog.getByLabel('Marker name', { exact: true });
  const frame = dialog.getByLabel('Marker frame', { exact: true });
  const save = dialog.getByRole('button', { name: 'Add marker', exact: true });
  const point = score.getByRole('button', { name: 'Marker Checkpoint at frame 12', exact: true });
  await name.fill('Checkpoint');
  await frame.fill('12');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.click();
  await expectScoreWriteAborted(page);
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(name).toHaveValue('Checkpoint');
  await expect(frame).toHaveValue('12');
  await expect(point).toHaveCount(0);

  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();
  await expect(point).toHaveAttribute('aria-pressed', 'true');
  const saved = authored(await exportStudio(page));
  expect(saved.markers?.filter(({ name }) => name === 'Checkpoint')).toHaveLength(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('keeps a Score controls cue edit and removal available after a failed write', async ({
  page,
}) => {
  await loadProject(page, 'queue-score', recoveryTitle);
  const initial = authored(await exportStudio(page));
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByText('Markers and cues', { exact: true }).click();
  await controls
    .getByRole('button', {
      name: 'Edit cue at frame 0, Wait for rush, then go to Rush',
      exact: true,
    })
    .click();
  const cueForm = controls.getByRole('form', { name: 'Edit Score cue', exact: true });
  const signal = cueForm.getByLabel('Signal name', { exact: true });
  const frame = cueForm.getByLabel('Cue frame', { exact: true });
  const save = cueForm.getByRole('button', { name: 'Save cue', exact: true });
  const remove = controls.getByRole('button', {
    name: 'Remove cue at frame 14, Wait for inspection, then go to Rush',
    exact: true,
  });
  await frame.fill('14');
  await signal.fill('inspection');
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await save.click();
  await expectScoreWriteAborted(page);
  await expect(cueForm.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(signal).toHaveValue('inspection');
  await expect(frame).toHaveValue('14');
  await expect(remove).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(initial);

  await save.press('Enter');
  await expect(remove).toBeVisible();
  const saved = authored(await exportStudio(page));
  const [original, ...otherCues] = initial.cues!;
  expect(saved).toEqual({
    ...initial,
    cues: [
      { ...original, frame: 14, action: { ...original.action, signal: 'inspection' } },
      ...otherCues,
    ],
  });

  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await remove.click();
  await expectScoreWriteAborted(page);
  await expect(controls.getByRole('alert')).toBeVisible();
  await expect(remove).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(saved);
  await remove.press('Enter');
  await expect(remove).toHaveCount(0);
  await expect(controls.getByText('Markers and cues', { exact: true })).toBeFocused();
  expect(authored(await exportStudio(page)).cues).toEqual(otherCues);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('shows Saving and starts Play with the new cue after its encrypted edit commits', async ({
  page,
}) => {
  await loadProject(page, 'project', spanProjectTitle);
  const before = await exportStudio(page);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByText('Markers and cues', { exact: true }).click();
  const cue = controls.getByRole('form', { name: 'Add Score cue', exact: true });
  await cue.getByLabel('Cue frame', { exact: true }).fill('0');
  await cue.getByLabel('Signal name', { exact: true }).fill('pending-review');

  const encryption = await page.evaluateHandle(() => {
    const subtle = crypto.subtle;
    const encrypt = subtle.encrypt;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    subtle.encrypt = async function (algorithm, key, data) {
      const context =
        typeof algorithm === 'object' && 'additionalData' in algorithm
          ? new TextDecoder().decode((algorithm as AesGcmParams).additionalData)
          : '';
      if (context.includes('"visualnerve-record"') && context.includes('"diagrams"')) {
        subtle.encrypt = encrypt;
        held = true;
        await gate;
      }
      return encrypt.call(this, algorithm, key, data);
    };
    return { held: () => held, release };
  });
  const status = page.locator('.save-status[role="status"]');
  const play = controls.getByRole('button', { name: 'Play', exact: true });
  const save = cue.getByRole('button', { name: 'Add cue', exact: true });
  const savedCue = controls.getByRole('button', {
    name: 'Edit cue at frame 0, Wait for pending-review',
    exact: true,
  });
  await expect(status).toHaveText('Saved');
  try {
    const playButton = (await play.elementHandle())!;
    await save.evaluate((add, start) => {
      (add as HTMLButtonElement).click();
      (start as HTMLButtonElement).click();
    }, playButton);
    await expect.poll(() => encryption.evaluate(({ held }) => held())).toBe(true);
    await expect(status).toHaveText('Saving…');
    await expect(savedCue).toHaveCount(0);
    await expect(controls.getByRole('button', { name: 'Stop run', exact: true })).toHaveCount(0);
  } finally {
    await encryption.evaluate(({ release }) => release());
    await encryption.dispose();
  }
  await expect(savedCue).toBeVisible();
  await expect(status).toHaveText('Saved');
  await expect(controls.getByText('Waiting for pending-review', { exact: true })).toBeVisible();
  const committed = await exportStudio(page);
  expect(committed.graph.diagram.version).toBe(before.graph.diagram.version + 1);
  expect(authored(committed).cues).toMatchObject([
    { frame: 0, action: { kind: 'wait', signal: 'pending-review' } },
  ]);
});

test('retries a failed keyboard move at its original Score frame', async ({ page }) => {
  await loadProject(page, 'queue-score', recoveryTitle);
  const before = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const from = score.getByRole('button', { name: 'Marker Rush at frame 30', exact: true });
  const moved = score.getByRole('button', { name: 'Marker Rush at frame 31', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await from.press('ArrowRight');
  await expectScoreWriteAborted(page);
  const retry = score.getByRole('button', { name: 'Retry move', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(from).toHaveCount(1);
  await expect(moved).toHaveCount(0);
  await score.getByRole('slider', { name: 'Score playhead', exact: true }).press('End');
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(moved).toHaveAttribute('aria-pressed', 'true');
  await expect(moved).toBeFocused();
  expect(authored(await exportStudio(page)).markers).toEqual(
    before.markers?.map((marker) => (marker.name === 'Rush' ? { ...marker, frame: 31 } : marker)),
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);
});

test('preserves a newer saved marker when the timeline submits an older draft', async ({
  context,
  page,
}) => {
  const password = await loadProject(page, 'queue-score', recoveryTitle);
  await page.getByRole('button', { name: 'Marker Rush at frame 30', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit marker', exact: true });
  const frame = dialog.getByLabel('Marker frame', { exact: true });
  await frame.fill('34');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const controls = sibling.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByText('Markers and cues', { exact: true }).click();
    await controls.getByRole('button', { name: 'Edit marker Rush', exact: true }).click();
    const edit = controls.getByRole('form', { name: 'Edit Score marker', exact: true });
    await edit.getByLabel('Marker name', { exact: true }).fill('Morning peak');
    await edit.getByRole('button', { name: 'Save marker', exact: true }).click();
    await expect(
      controls.getByRole('button', { name: 'Edit marker Morning peak', exact: true }),
    ).toBeVisible();
    const saved = authored(await exportStudio(sibling));

    await page.bringToFront();
    const current = page.getByRole('button', {
      name: 'Marker Morning peak at frame 30',
      exact: true,
    });
    await expect(current).toHaveCount(1);
    await expect(frame).toHaveValue('34');
    await dialog.getByRole('button', { name: 'Save marker', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('This Score point changed');
    await expect(frame).toHaveValue('34');
    await frame.press('Escape');
    expect(authored(await exportStudio(page))).toEqual(saved);
    await current.press('Enter');
    await expect(frame).toHaveValue('30');
    await expect(dialog.getByLabel('Marker name', { exact: true })).toHaveValue('Morning peak');
  } finally {
    await sibling.close();
  }
});

async function openScoreRecovery(page: Page) {
  const password = await loadProject(page, 'queue-score', recoveryTitle);
  const original = await exportStudio(page);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const heading = page.locator('.document-title h1');
  await heading.getByRole('button').click();
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Working Score timeline');
  await name.press('Enter');
  await expect(heading).toHaveText('Working Score timeline');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  return {
    original,
    score: page.getByRole('region', { name: 'Score panel', exact: true }),
    async restore() {
      const sibling = await page.context().newPage();
      try {
        await sibling.goto(page.url());
        await unlockStudioWorkspace(sibling, password);
        await replaceEncryptedWorkspaceBackup(sibling, backup, password);
        await expect(heading).toHaveText(recoveryTitle);
      } finally {
        await sibling.close();
      }
    },
  };
}

test('discards an unsaved Score transition after restoring the same project', async ({ page }) => {
  const { original, score, restore } = await openScoreRecovery(page);
  const add = score.getByRole('button', { name: 'Add transition on timeline', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Add transition', exact: true });
  const frame = dialog.getByRole('spinbutton', { name: 'Transition frame', exact: true });
  const save = dialog.getByRole('button', { name: 'Save transition point', exact: true });
  await score.getByRole('combobox', { name: 'Score zoom', exact: true }).selectOption('150');
  await add.press('Enter');
  await frame.fill('14');
  await expect(save).toBeEnabled();

  await restore();
  if (await dialog.isVisible()) await save.click();
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.id).toBe(original.graph.diagram.id);
  expect(authored(saved)).toEqual(authored(original));
  await expect(dialog).toBeHidden();
  await expect(score.getByRole('combobox', { name: 'Score zoom', exact: true })).toHaveValue('150');

  await add.press('Enter');
  await frame.fill('18');
  await save.click();
  expect(authored(await exportStudio(page)).transitionPoints).toMatchObject([{ frame: 18 }]);
});

for (const kind of ['transition', 'tempo point'] as const) {
  test(`keeps a Score ${kind} draft open until its encrypted save commits`, async ({ page }) => {
    const tempo = kind === 'tempo point';
    const password = await loadProject(page, 'queue-score', recoveryTitle);
    const before = await exportStudio(page);
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const add = score.getByRole('button', { name: `Add ${kind} on timeline`, exact: true });
    const dialog = page.getByRole('dialog', { name: `Add ${kind}`, exact: true });
    const frame = dialog.getByLabel(tempo ? 'Tempo frame' : 'Transition frame', { exact: true });
    const option = dialog.getByRole('combobox', {
      name: tempo ? 'Tempo rate' : 'Transition kind',
      exact: true,
    });
    const value = tempo ? '2' : 'fadeOut';
    const save = dialog.getByRole('button', {
      name: `Save ${tempo ? kind : 'transition point'}`,
      exact: true,
    });
    const point = score.getByRole('button', {
      name: tempo ? 'Tempo 2× at frame 12' : 'Fade out at frame 12, 4 frames',
      exact: true,
    });
    await add.press('Enter');
    await frame.fill('12');
    await option.selectOption(value);
    if (!tempo) await dialog.getByLabel('Transition duration (frames)').fill('4');
    await injectStudioWriteFault(page, tempo ? 'quota' : 'abort', 'diagrams');
    await save.click();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false });
    await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
    await expect(frame).toHaveValue('12');
    await expect(option).toHaveValue(value);
    if (!tempo) await expect(dialog.getByLabel('Transition duration (frames)')).toHaveValue('4');
    await expect(point).toHaveCount(0);

    await save.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();
    await expect(point).toHaveAttribute('aria-pressed', 'true');
    const placed = await exportStudio(page);
    expect(tempo ? authored(placed).tempoPoints : authored(placed).transitionPoints).toEqual([
      expect.objectContaining({
        frame: 12,
        ...(tempo ? { rate: 2 } : { kind: 'fadeOut', durationFrames: 4 }),
      }),
    ]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(point).toHaveCount(0);
    expect(authored(await exportStudio(page))).toEqual(authored(before));
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(point).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
    await page.reload();
    await unlockStudioWorkspace(page, password);
    expect(authored(await exportStudio(page))).toEqual(authored(placed));

    await point.press('Enter');
    const edit = page.getByRole('dialog', { name: `Edit ${kind}`, exact: true });
    const remove = edit.getByRole('button', {
      name: `Remove ${tempo ? kind : 'transition point'}`,
      exact: true,
    });
    await injectStudioWriteFault(page, tempo ? 'abort' : 'quota', 'diagrams');
    await remove.click();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false });
    await expect(edit.getByRole('alert')).toBeVisible();
    await expect(point).toHaveAttribute('aria-pressed', 'true');
    await remove.press('Enter');
    await expect(edit).toBeHidden();
    await expect(point).toHaveCount(0);
    await expect(
      tempo ? score.getByRole('button', { name: 'Add tempo point at playhead' }) : add,
    ).toBeFocused();
    expect(authored(await exportStudio(page))).toEqual(authored(before));
  });
}

test('preserves a newer saved Score transition when another tab submits an old draft', async ({
  context,
  page,
}) => {
  const password = await loadProject(page, 'queue-score', recoveryTitle);
  const add = page.getByRole('button', { name: 'Add transition on timeline', exact: true });
  await add.press('Home');
  await add.press('Enter');
  await page.getByRole('button', { name: 'Save transition point', exact: true }).click();
  const pointName = 'Fade in at frame 0, 1 frame';
  await page.getByRole('button', { name: pointName, exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit transition', exact: true });
  const duration = dialog.getByLabel('Transition duration (frames)', { exact: true });
  await duration.fill('3');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.getByRole('button', { name: pointName, exact: true }).press('Enter');
    await sibling.getByLabel('Transition frame', { exact: true }).fill('15');
    await sibling.getByRole('button', { name: 'Save transition point', exact: true }).click();
    await expect(sibling.getByRole('dialog', { name: 'Edit transition' })).toBeHidden();
    const latest = authored(await exportStudio(sibling));
    expect(latest.transitionPoints).toMatchObject([{ frame: 15, durationFrames: 1 }]);

    await page.bringToFront();
    await expect(page.getByRole('button', { name: 'Fade in at frame 15, 1 frame' })).toHaveCount(1);
    await expect(duration).toHaveValue('3');
    await dialog.getByRole('button', { name: 'Save transition point', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('This Score point changed');
    await expect(duration).toHaveValue('3');
    await duration.press('Escape');
    expect(authored(await exportStudio(page))).toEqual(latest);
    await page.getByRole('button', { name: 'Fade in at frame 15, 1 frame' }).press('Enter');
    await expect(duration).toHaveValue('1');
    await expect(dialog.getByLabel('Transition frame', { exact: true })).toHaveValue('15');
  } finally {
    await sibling.close();
  }
});

test('discards a draft from a selected cue frame after restoring the same project', async ({
  page,
}) => {
  const { original, score, restore } = await openScoreRecovery(page);
  const lane = score.getByRole('button', { name: 'Add cue on timeline', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Add cue', exact: true });
  const signal = dialog.getByLabel('Signal name', { exact: true });
  await lane.press('End');
  await lane.press('Enter');
  await signal.fill('Unsaved cue');

  await restore();
  await expect(dialog).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual(authored(original));

  await lane.press('Home');
  await lane.press('ArrowRight');
  await lane.press('Enter');
  await expect(dialog.getByLabel('Cue frame', { exact: true })).toHaveValue('1');
  await expect(signal).toHaveValue('');
  await signal.fill('New cue');
  await dialog.getByRole('button', { name: 'Add cue', exact: true }).click();
  const saved = authored(await exportStudio(page));
  expect(saved.cues).toContainEqual(
    expect.objectContaining({ frame: 1, action: { kind: 'wait', signal: 'New cue' } }),
  );
});

test('discards an unsaved Score channel name after restoring the same project', async ({
  page,
}) => {
  const { original, score, restore } = await openScoreRecovery(page);
  const [channel] = authored(original).channels;
  const select = score.getByRole('button', { name: `Select channel ${channel.name}`, exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const rename = page.getByRole('menuitem', { name: 'Rename Channel', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Rename Score channel', exact: true });
  const name = dialog.getByRole('textbox', { name: 'Channel name', exact: true });
  const save = dialog.getByRole('button', { name: 'Save name', exact: true });
  const openRename = async () => {
    await select.click();
    await edit.press('Enter');
    await rename.press('Enter');
    await expect(name).toHaveValue(channel.name);
  };
  await openRename();
  await name.fill('Unsubmitted layer name');

  await restore();
  if (await dialog.isVisible()) await save.click();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await expect(dialog).toBeHidden();

  await openRename();
  await name.fill('Layer chosen after recovery');
  await save.click();
  expect(authored(await exportStudio(page)).channels[0]).toEqual({
    ...channel,
    name: 'Layer chosen after recovery',
  });
});

test('discards an unsaved Score span range after restoring the same project', async ({ page }) => {
  const { original, score, restore } = await openScoreRecovery(page);
  const [span] = authored(original).spans;
  const select = score.locator(`[data-span-id="${span.id}"] > button`);
  const form = score.getByRole('form', { name: 'Selected Score span', exact: true });
  const end = form.getByRole('spinbutton', { name: 'End frame (exclusive)', exact: true });
  const apply = form.getByRole('button', { name: 'Apply range', exact: true });
  await select.press('Enter');
  await expect(end).toHaveValue(String(span.endFrame));
  await end.fill(String(span.endFrame - 1));
  await expect(apply).toBeEnabled();

  await restore();
  if (await apply.isEnabled()) await apply.click();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await expect(end).toHaveValue(String(span.endFrame));
  await expect(apply).toBeDisabled();

  await end.fill(String(span.endFrame - 2));
  await apply.click();
  expect(authored(await exportStudio(page)).spans[0]).toEqual({
    ...span,
    endFrame: span.endFrame - 2,
  });
});

test('discards an unsaved Score toolbar cue after restoring the same project', async ({ page }) => {
  const { original, restore } = await openScoreRecovery(page);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const authoring = controls.getByText('Markers and cues', { exact: true });
  const cueLabel = 'cue at frame 0, Wait for rush, then go to Rush';
  const edit = controls.getByRole('button', { name: `Edit ${cueLabel}`, exact: true });
  const form = controls.getByRole('form', { name: 'Edit Score cue', exact: true });
  const signal = form.getByRole('textbox', { name: 'Signal name', exact: true });
  const save = form.getByRole('button', { name: 'Save cue', exact: true });

  await authoring.click();
  for (const action of ['Edit', 'Remove']) {
    const name = `${action} ${cueLabel}`;
    const button = controls.getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('title', name);
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(button).toHaveText('');
  }
  await edit.press('Enter');
  await expect(signal).toHaveValue('rush');
  await signal.fill('Unsaved signal');
  await expect(save).toBeEnabled();

  await restore();
  if (await form.isVisible()) await save.click();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await expect(form).toBeHidden();

  await authoring.click();
  await edit.press('Enter');
  await expect(signal).toHaveValue('rush');
  await signal.fill('New signal');
  await save.click();
  expect(authored(await exportStudio(page)).cues?.[0].action).toMatchObject({
    signal: 'New signal',
  });
});

test('discards unsaved Scene settings after restoring the same project', async ({ page }) => {
  const { original, score, restore } = await openScoreRecovery(page);
  const [scene] = authored(original).scenes;
  const settings = score.getByLabel('Scene settings', { exact: true });
  const name = score.getByRole('textbox', { name: 'Scene name', exact: true });
  const save = score.getByRole('button', { name: 'Save scene', exact: true });

  await settings.click();
  await expect(name).toHaveValue(scene.name);
  await name.fill('Unsubmitted scene name');

  await restore();
  if (await name.isVisible()) await save.click();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await expect(name).toBeHidden();

  await settings.click();
  await expect(name).toHaveValue(scene.name);
  await name.fill('Scene named after recovery');
  await save.click();
  expect(authored(await exportStudio(page)).scenes[0]).toEqual({
    ...scene,
    name: 'Scene named after recovery',
  });
});

test('collapses Score effects as a workspace view while preserving playback and Cast audio links', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const source = new URL('../fixtures/studio/queue-score.json', import.meta.url);
  const fixture = JSON.parse(await readFile(source, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  const { id: sceneId, name: sceneName } = project.scenes[0];
  const { id: spanId } = project.spans[0];
  const title = 'Score effects visibility';
  fixture.graph.diagram.name = title;
  project.cues = [
    { id: randomUUID(), sceneId, frame: 6, action: { kind: 'wait', signal: 'effect-lanes' } },
  ];
  project.transitionPoints = [
    { id: randomUUID(), sceneId, frame: 0, durationFrames: 3, kind: 'fadeIn' },
  ];
  const { buffer } = toneWav();
  const assetId = randomUUID();
  const castId = randomUUID();
  const audioName = 'Effects tone';
  project.mediaAssets = [
    {
      id: assetId,
      kind: 'audio',
      formatVersion: 1,
      mime: 'audio/wav',
      encoding: 'base64',
      data: buffer.toString('base64'),
      sha256: createHash('sha256').update(buffer).digest('hex'),
      byteLength: buffer.length,
      durationMs: 1000,
    },
  ];
  project.cast.push({ id: castId, name: audioName, content: { kind: 'media', assetId } });
  project.audioClips = [
    { id: randomUUID(), name: audioName, sceneId, castId, firstFrame: 0, endFrame: 30, volume: 0 },
  ];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-effects-visibility.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
  await expect(heading).toBeVisible();
  const saved = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const markers = score.getByRole('group', { name: 'Score markers', exact: true });
  const sideLanes = ['Score cues', 'Score frame code', 'Score tempo', 'Score transitions'].map(
    (name) => score.getByRole('group', { name, exact: true }),
  );
  const sprite = score.locator(`[data-span-id="${spanId}"] > button`).first();
  const audio = score.getByRole('button', {
    name: `Audio clip ${audioName}, frames 0 to 30`,
    exact: true,
  });
  for (const lane of [...sideLanes, audio]) await expect(lane).toBeVisible();
  const toggle = score.getByRole('button', { name: /^Channels · (Hide|Show) Effects Lanes$/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  for (const lane of [...sideLanes, audio]) await expect(lane).toHaveCount(0);
  await expect(sprite).toBeVisible();
  await expect(markers).toBeVisible();
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (const lane of [...sideLanes, audio]) await expect(lane).toBeVisible();
  await sprite.press('Enter');

  await edit.press('Enter');
  await page.getByRole('menuitem', { name: 'Hide Effects Lanes', exact: true }).press('Enter');
  await expect(edit).toBeFocused();
  for (const lane of [...sideLanes, audio]) await expect(lane).toHaveCount(0);
  await expect(markers).toBeVisible();
  await expect(ruler).toBeVisible();
  await expect(sprite).toHaveAttribute('aria-pressed', 'true');
  expect(authored(await exportStudio(page))).toEqual(saved);

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Waiting for effect-lanes', { exact: true })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(edit).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(audio).toHaveCount(0);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: audioName, exact: true }).click();
  await cast.getByText('Used by 1 Score clip', { exact: true }).press('Enter');
  await cast
    .getByRole('button', {
      name: `Show ${audioName} in Score, ${sceneName}, frames 0 through 29`,
      exact: true,
    })
    .press('Enter');
  await expect(audio).toBeFocused();
  for (const lane of sideLanes) await expect(lane).toHaveCount(0);

  await edit.press('Enter');
  await page.getByRole('menuitem', { name: 'Show Effects Lanes', exact: true }).press('Enter');
  await expect(edit).toBeFocused();
  for (const lane of [...sideLanes, audio]) await expect(lane).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('scrubs while Studio plays and preserves the paused model clock and queue', async ({
  page,
}) => {
  await loadProject(page, 'queue-score', 'Studio · Normalday and Rush');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead' });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await ruler.press('Home');
  await expect(controls.getByText('Previewing Checkout, frame 0')).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled();
  const liveFrame = controls.getByText(/^Live frame /);
  const clock = controls.getByText(/^Simulation /);
  const queue = page.getByLabel('Studio queue length');
  const before = await Promise.all([liveFrame, clock, queue].map((item) => item.textContent()));

  await score.getByRole('combobox', { name: 'Score zoom' }).selectOption('200');
  await ruler.scrollIntoViewIfNeeded();
  await score.getByRole('region', { name: 'Score channels and frames' }).evaluate((element) => {
    element.scrollLeft = 0;
  });
  const rect = (await ruler.boundingBox())!;
  const pixelsPerFrame = rect.width / 120;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(rect.x + 2.5 * pixelsPerFrame, y);
  await page.mouse.down();
  await page.mouse.move(rect.x + 7.5 * pixelsPerFrame, y, { steps: 6 });
  await page.mouse.up();
  await expect(controls.getByText('Previewing Checkout, frame 7')).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '7');
  await expect(controls.getByLabel('Preview frame', { exact: true })).toHaveValue('7');
  await expect(liveFrame).toHaveText(before[0]!);
  await expect(clock).toHaveText(before[1]!);
  await expect(queue).toHaveText(before[2]!);

  await controls.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  await expect(liveFrame).toHaveText(before[0]!);
  await expect(clock).toHaveText(before[1]!);
  await expect(queue).toHaveText(before[2]!);
});

test('keeps the selected Score row, span and keyframe mounted and focused during playback', async ({
  page,
}) => {
  await openWorkspace(page);
  const projectFile = new URL('../fixtures/studio/queue-score.json', import.meta.url);
  const fixture = JSON.parse(await readFile(projectFile, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  const [channel] = project.channels;
  const [span] = project.spans;
  const [keyframe] = project.tracks!.find(({ spanId }) => spanId === span.id)!.keyframes;
  project.cues = [];
  project.scenes[0].frameCount = 300;
  span.firstFrame = 2;
  span.endFrame = 24;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'uninterrupted-score.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(
    page.getByRole('heading', { name: fixture.graph.diagram.name, level: 1 }),
  ).toBeVisible();

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const playhead = score.locator('[data-playhead-frame]');
  const channelButton = score.getByRole('button', { name: `Select channel ${channel.name}` });
  const spanButton = score.locator(`[data-span-id="${span.id}"]`).getByRole('button');
  const marker = score.locator(`[data-keyframe-id="${keyframe.id}"]`);
  await spanButton.press('Enter');
  await marker.press('Enter');
  const editor = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  await expect(editor).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await expect(channelButton).toHaveAttribute('aria-pressed', 'true');
  await expect(spanButton).toHaveAttribute('aria-pressed', 'true');
  await expect(marker).toHaveAttribute('aria-pressed', 'true');

  const original = await score.evaluateHandle(
    (root, selectors) => ({
      root,
      selectors,
      elements: selectors.map((selector) => root.querySelector(selector)),
    }),
    [
      '.studio-score-channels',
      `.studio-score-row:has(> [data-channel-id="${channel.id}"])`,
      `[data-span-id="${span.id}"]`,
      `[data-keyframe-id="${keyframe.id}"]`,
    ],
  );
  try {
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(playhead).toHaveAttribute('data-playhead-frame', /^\d+$/);
    await marker.focus();
    const firstFrame = Number(await playhead.getAttribute('data-playhead-frame'));
    await expect
      .poll(async () => Number(await playhead.getAttribute('data-playhead-frame')))
      .toBeGreaterThanOrEqual(firstFrame + 8);
    await expect(controls.getByRole('status')).toHaveText('Playing');
    await expect(marker).toBeFocused();
    await expect(channelButton).toHaveAttribute('aria-pressed', 'true');
    await expect(marker).toHaveAttribute('aria-pressed', 'true');
    expect(
      await original.evaluate(({ root, selectors, elements }) =>
        elements.every((element, index) =>
          Boolean(element?.isConnected && element === root.querySelector(selectors[index])),
        ),
      ),
    ).toBe(true);
  } finally {
    await original.dispose();
  }

  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByRole('status')).toHaveText('Paused');
  await spanButton.press('ArrowRight');
  await expect(spanButton).toHaveAccessibleName(/frames 3 through 24$/);
  await expect(spanButton).toHaveAttribute('aria-pressed', 'true');
  await expect(marker).toHaveAttribute('data-score-frame', '3');
});

test('opens the saved frame code from its timeline position with the keyboard', async ({
  page,
}) => {
  await loadProject(page, 'queue-behaviors', 'Studio · Checkout Behaviors');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const point = score.getByRole('button', { name: 'Frame code at frame 60', exact: true });
  await point.focus();
  await page.keyboard.press('Enter');
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const frame = code.getByLabel('Frame for code', { exact: true });
  await expect(code).toBeVisible();
  await expect(frame).toHaveValue('60');
  await expect(point).toHaveAttribute('aria-pressed', 'true');

  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('Home');
  const usePlayhead = code.getByRole('button', { name: 'Use playhead', exact: true });
  await expect(usePlayhead).toHaveAttribute('title', 'Use playhead');
  await expect(usePlayhead.locator('svg[aria-hidden="true"]')).toBeVisible();
  await usePlayhead.press('Enter');
  await expect(frame).toHaveValue('0');
});

test('keeps keyboard transition and frame code selections visible while Score resizes', async ({
  page,
}) => {
  await loadProject(page, 'queue-behaviors', 'Studio · Checkout Behaviors');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const scrollport = score.getByRole('region', { name: 'Score channels and frames', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const transition = score.getByRole('button', { name: 'Add transition on timeline', exact: true });
  const marker = (lane: Locator) => lane.locator('.studio-score-frame-selection-preview');
  const clipping = (lane: Locator) =>
    marker(lane).evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const port = element.closest('.studio-score-scroll')!;
      const label = element
        .closest('.studio-score-row')!
        .querySelector('.studio-score-track-label')!;
      const left = label.getBoundingClientRect().right;
      const right = port.getBoundingClientRect().left + port.clientLeft + port.clientWidth;
      return Math.max(left - bounds.left, bounds.right - right, 0);
    });
  const scrollLeft = () => scrollport.evaluate((element) => element.scrollLeft);

  await ruler.press('End');
  const lastFrame = Number(await ruler.getAttribute('aria-valuemax'));
  await expect(ruler).toHaveAttribute('aria-valuenow', String(lastFrame));
  await transition.press('ArrowLeft');
  await expect(transition).toBeFocused();
  await expect.poll(() => clipping(transition)).toBeLessThan(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
  await expect(transition).toBeFocused();
  await expect.poll(() => clipping(transition)).toBeLessThan(1);

  const selectedPosition = await scrollLeft();
  const port = (await scrollport.boundingBox())!;
  const lane = (await transition.boundingBox())!;
  await page.mouse.move(port.x + port.width * 0.65, lane.y + lane.height / 2);
  expect(await scrollLeft()).toBe(selectedPosition);
  await expect(transition).toBeFocused();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('dialog', { name: 'Add transition', exact: true });
  await expect(edit.getByRole('spinbutton', { name: 'Transition frame', exact: true })).toHaveValue(
    String(lastFrame - 2),
  );
  await edit.getByRole('button', { name: 'Cancel transition edit', exact: true }).press('Enter');
  await expect(transition).toBeFocused();

  await page.keyboard.press('Home');
  await expect.poll(() => clipping(transition)).toBeLessThan(1);
  await page.keyboard.press('End');
  await expect.poll(() => clipping(transition)).toBeLessThan(1);
  await page.keyboard.press('Home');
  await expect.poll(scrollLeft).toBe(0);

  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.focus();
  await expect(marker(transition)).toHaveCount(0);
  await page.setViewportSize({ width: 520, height: 844 });
  await expect(window).toBeFocused();
  await expect.poll(scrollLeft).toBe(0);

  const frameCode = score.getByRole('button', { name: 'Open frame code on timeline', exact: true });
  await frameCode.press('End');
  await expect(frameCode).toBeFocused();
  await expect.poll(() => clipping(frameCode)).toBeLessThan(1);
  await page.keyboard.press('Enter');
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue(String(lastFrame));
});

async function doubleClickScoreFrame(score: Locator, frame: number) {
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const lane = score.getByRole('button', { name: 'Open frame code on timeline', exact: true });
  const frameCount = Number(await ruler.getAttribute('aria-valuemax')) + 1;
  const ratio = (frame + 0.5) / frameCount;
  // After unlock, restoring the dock layout can move the lane or reset its scroll
  // position. Check the actual frame, which can be hidden behind the sticky headers.
  let point: { x: number; y: number } | null = null;
  await expect
    .poll(async () => {
      point = await lane.evaluate(async (element, ratio) => {
        const port = element.closest('.studio-score-scroll')!;
        element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        const area = port.getBoundingClientRect();
        const row = element.getBoundingClientRect();
        port.scrollLeft += row.x + ratio * row.width - area.x - area.width * 0.6;
        await new Promise(requestAnimationFrame);
        const bounds = element.getBoundingClientRect();
        const x = bounds.x + ratio * bounds.width;
        const y = bounds.y + bounds.height / 2;
        return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      }, ratio);
      return point;
    })
    .not.toBeNull();
  await score.page().mouse.dblclick(point!.x, point!.y, { delay: 100 });
}

test('double-click opens a frame script for direct editing in Score', async ({ page }) => {
  await loadProject(page, 'queue-behaviors', 'Studio · Checkout Behaviors');
  const before = await exportStudio(page);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const frame = 50;
  const point = score.getByRole('button', { name: `Frame code at frame ${frame}`, exact: true });
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const target = code.getByRole('region', {
    name: `Frame Behaviors for Checkout · Frame ${frame}`,
    exact: true,
  });
  const form = target.getByRole('form', { name: 'Edit Studio Behavior source', exact: true });
  const name = form.getByRole('textbox', { name: 'Name', exact: true });
  const source = form.getByRole('textbox', { name: /Visual Nerve Script/ });
  await expect(code).toBeHidden();
  await expect(point).toHaveCount(0);
  await doubleClickScoreFrame(score, frame);
  await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue(String(frame));
  await expect(source).toHaveValue('on frameEntered\nend');
  await expect(source).toBeFocused();
  await expect(point).toHaveCount(0);

  const title = 'Frame script from the timeline';
  const script = 'on frameEntered\n  signal score "opening"\nend';
  await name.fill(title);
  await source.fill(script);
  await doubleClickScoreFrame(score, frame);
  await expect(name).toHaveValue(title);
  await expect(source).toHaveValue(script);
  const save = form.getByRole('button', { name: 'Save and attach', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await save.click();
  await expect(target.getByRole('alert')).toHaveText('Injected Studio write quota failure.');
  await expect(source).toHaveValue(script);
  await expect(point).toHaveCount(0);
  expect(await exportStudio(page)).toEqual(before);
  await save.click();
  await expect(point).toBeVisible();
  const enabled = target
    .getByRole('group', { name: title, exact: true })
    .getByRole('checkbox', { name: 'Enabled' });
  await expect(enabled).toBeDisabled();
  await expect(enabled).not.toBeChecked();
  const saved = await exportStudio(page);
  const definition = saved.graph.diagram.settings.behaviors?.definitions.find(
    ({ name }) => name === title,
  );
  expect(definition).toMatchObject({ name: title, source: script });
  expect(authored(saved).frameBehaviors).toContainEqual(
    expect.objectContaining({ frame, definitionId: definition?.id, enabled: false }),
  );
  expect(saved.graph.diagram.version).toBe(before.graph.diagram.version + 1);

  await target.getByRole('button', { name: 'New Behavior', exact: true }).click();
  await expect(name).toHaveValue('');
  await expect(source).toHaveValue('on frameEntered\nend');
  await point.dblclick();
  await expect(source).toHaveValue(script);
  await expect(source).toBeFocused();
  await expect(name).toHaveValue(title);

  await page.setViewportSize({ width: 650, height: 850 });
  if (!(await score.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Score', exact: true }).click();
  }
  await expect(code).toBeHidden();
  await point.dblclick({ delay: 100 });
  await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue(String(frame));
  await expect(source).toHaveValue(script);
  await expect(source).toBeFocused();
  await expect(score).toBeHidden();
});

test('keeps unsaved Code drafts separate when switching Score frames', async ({ page }) => {
  const title = 'Studio · Checkout Behaviors';
  const password = await loadProject(page, 'queue-behaviors', title);
  const before = await exportStudio(page);
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const draft = code.getByRole('form', { name: 'Edit Studio Behavior source', exact: true });
  const name = draft.getByRole('textbox', { name: 'Name', exact: true });
  const source = draft.getByRole('textbox', { name: /Visual Nerve Script/ });
  const first = { name: 'Opening draft', source: 'on frameEntered\n  signal score "opening"\nend' };
  const second = { name: 'Later draft', source: 'on frameEntered\n  signal score "later"\nend' };
  const openFrame = async (frame: number) => {
    await doubleClickScoreFrame(score, frame);
    await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue(String(frame));
    await expect(source).toBeFocused();
  };

  await openFrame(50);
  await expect(stage).toBeVisible();
  await expect(score).toBeVisible();
  await name.fill(first.name);
  await source.fill(first.source);
  await openFrame(54);
  await expect(name).toHaveValue('');
  await name.fill(second.name);
  await source.fill(second.source);

  await openFrame(50);
  await expect(name).toHaveValue(first.name);
  await expect(source).toHaveValue(first.source);
  await openFrame(54);
  await expect(name).toHaveValue(second.name);
  await expect(source).toHaveValue(second.source);
  const untouched = await exportStudio(page);
  expect(authored(untouched)).toEqual(authored(before));
  expect(untouched.graph.diagram.settings.behaviors).toEqual(
    before.graph.diagram.settings.behaviors,
  );

  await draft.getByRole('button', { name: 'Cancel editing', exact: true }).press('Enter');
  await expect(draft).toBeHidden();
  await openFrame(50);
  await expect(name).toHaveValue(first.name);
  await draft.getByRole('button', { name: 'Save source', exact: true }).press('Enter');
  await expect(draft).toBeHidden();
  const saved = await exportStudio(page);
  expect(authored(saved)).toEqual(authored(before));
  expect(saved.graph.diagram.settings.behaviors?.definitions).toContainEqual(
    expect.objectContaining(first),
  );

  for (const frame of [54, 50]) {
    await openFrame(frame);
    await expect(name).toHaveValue('');
    await expect(source).toHaveValue('on frameEntered\nend');
  }

  await name.fill('Session-only draft');
  await source.fill(second.source);
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByRole('button', { name: 'Lock now', exact: true }).click();
  await unlockStudioWorkspace(page, password);
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  await openFrame(50);
  await expect(name).toHaveValue('');
  await expect(source).toHaveValue('on frameEntered\nend');
});

test('writes frame code at an empty Score cell and reuses it at another frame', async ({
  page,
}) => {
  await loadProject(page, 'queue-behaviors', 'Studio · Checkout Behaviors');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const lane = score.getByRole('button', { name: 'Open frame code on timeline', exact: true });
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const frameCode = (frame: number) =>
    score.getByRole('button', { name: `Frame code at frame ${frame}`, exact: true });
  const selectEmptyFrame = async (frame: number) => {
    await expect(frameCode(frame)).toHaveCount(0);
    await lane.scrollIntoViewIfNeeded();
    await score.getByRole('region', { name: 'Score channels and frames' }).evaluate((element) => {
      element.scrollLeft = 0;
    });
    const bounds = (await lane.boundingBox())!;
    const frameCount = Number(await ruler.getAttribute('aria-valuemax')) + 1;
    await page.mouse.click(
      bounds.x + ((frame + 0.5) * bounds.width) / frameCount,
      bounds.y + bounds.height / 2,
    );
    const target = code.getByRole('region', {
      name: `Frame Behaviors for Checkout · Frame ${frame}`,
      exact: true,
    });
    await expect(target).toBeVisible();
    await expect(code.getByLabel('Frame for code', { exact: true })).toHaveValue(String(frame));
    return target;
  };

  const target = await selectEmptyFrame(17);
  const name = 'Signal at authored frame';
  const source = 'on frameEntered\n  signal score "authored-at-frame"\nend';
  await target.getByRole('button', { name: 'New Behavior', exact: true }).click();
  const form = target.getByRole('form', { name: 'Edit Studio Behavior source', exact: true });
  const nameInput = form.getByRole('textbox', { name: 'Name', exact: true });
  const script = form.getByRole('textbox', { name: /Visual Nerve Script/ });
  await expect(script).toHaveValue(/^on frameEntered/);
  await nameInput.fill(name);
  await script.fill(source);
  await expect(form.getByRole('button', { name: 'Save and attach', exact: true })).toBeEnabled();
  await nameInput.press('Enter');
  await expect(frameCode(17)).toBeVisible();
  const savedOption = target.getByRole('option', { name, exact: true });
  await expect(savedOption).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(frameCode(17)).toHaveCount(0);
  await expect(savedOption).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(frameCode(17)).toBeVisible();

  const binding = target.getByRole('group', { name, exact: true });
  const enabled = binding.getByRole('checkbox', { name: 'Enabled', exact: true });
  await expect(enabled).toBeDisabled();
  await expect(enabled).not.toBeChecked();
  await target.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const review = target.getByRole('group', { name: `Review ${name}`, exact: true });
  await expect(review.locator('code')).toHaveJSProperty('textContent', source);
  await review.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(enabled).toBeEnabled();
  await enabled.click();
  await expect(enabled).toBeChecked();

  const next = await selectEmptyFrame(21);
  const savedBehavior = next.getByRole('combobox', { name: 'Saved Behavior', exact: true });
  await savedBehavior.selectOption({ label: name });
  await next.getByRole('button', { name: 'Attach Behavior', exact: true }).click();
  await expect(frameCode(21)).toBeVisible();
  const definitionId = await savedBehavior.inputValue();
  const exported = await exportStudio(page);
  expect(exported.graph.diagram.settings.behaviors?.definitions).toContainEqual({
    id: definitionId,
    name,
    source,
    version: 4,
  });
  const project = authored(exported);
  expect(
    project.frameBehaviors?.filter((binding) => binding.definitionId === definitionId),
  ).toEqual([
    expect.objectContaining({ sceneId: project.scenes[0].id, frame: 17, enabled: true }),
    expect.objectContaining({ sceneId: project.scenes[0].id, frame: 21, enabled: true }),
  ]);
});

test('authors and moves Score markers and cues in the timeline without changing a paused run', async ({
  page,
}) => {
  const password = await loadProject(page, 'queue-score', 'Studio · Normalday and Rush');
  const original = await exportStudio(page);
  const project = authored(original);
  const scene = project.scenes[0];
  const rush = project.markers!.find(({ name }) => name === 'Rush')!;
  const renamedRush = 'Peak';
  const wait = project.cues![0];
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const markers = score.getByRole('group', { name: 'Score markers', exact: true });
  const cues = score.getByRole('group', { name: 'Score cues', exact: true });
  const marker = (name: string, frame: number) =>
    markers.getByRole('button', { name: `Marker ${name} at frame ${frame}`, exact: true });
  const cue = (frame: number, description = `Wait for rush, then go to ${renamedRush}`) =>
    cues.getByRole('button', { name: `Cue at frame ${frame}, ${description}`, exact: true });
  const undo = page.getByRole('button', { name: 'Undo', exact: true });

  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Live frame 30', { exact: true })).toBeVisible();
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  const snapshot = [
    controls.getByText(/^Live frame /),
    controls.getByText(/^Simulation /),
    page.getByLabel('Studio queue length'),
  ];
  const paused = await Promise.all(snapshot.map((value) => value.textContent()));

  await marker(rush.name, rush.frame).click();
  const markerEditor = page.getByRole('dialog', { name: 'Edit marker', exact: true });
  await expect(markerEditor.getByLabel('Marker name', { exact: true })).toHaveValue(rush.name);
  await expect(markerEditor.getByLabel('Marker name', { exact: true })).toBeFocused();
  await expect(markerEditor.getByLabel('Marker frame', { exact: true })).toHaveValue('30');
  await expect(controls.getByText('Previewing Checkout, frame 30', { exact: true })).toBeVisible();
  await markerEditor.getByRole('button', { name: 'Remove marker', exact: true }).click();
  await expect(markerEditor.getByRole('alert')).toContainText(/Rush.*used by.*cue/i);
  await markerEditor.getByLabel('Marker name', { exact: true }).fill(renamedRush);
  await markerEditor.getByRole('button', { name: 'Save marker', exact: true }).click();
  await expect(markerEditor).toBeHidden();
  await expect(marker(renamedRush, 30)).toBeFocused();
  await cue(wait.frame).press('Enter');
  const cueEditor = page.getByRole('dialog', { name: 'Edit cue', exact: true });
  await expect(cueEditor.getByLabel('Cue frame', { exact: true })).toHaveValue('0');
  await expect(
    cueEditor.getByRole('combobox', { name: 'Cue destination', exact: true }),
  ).toHaveValue(rush.id);
  await expect(controls.getByText('Previewing Checkout, frame 0', { exact: true })).toBeVisible();
  await cueEditor.getByRole('button', { name: 'Cancel', exact: true }).click();

  await marker(renamedRush, 30).press('ArrowRight');
  await expect(marker(renamedRush, 31)).toBeVisible();
  await undo.click();
  await expect(marker(renamedRush, 30)).toBeVisible();

  async function dragPoint(point: Locator, frames: number, cancel = false) {
    await point.scrollIntoViewIfNeeded();
    await point.focus();
    const [bounds, timeline] = await Promise.all([point.boundingBox(), ruler.boundingBox()]);
    const x = bounds!.x + bounds!.width / 2;
    const y = bounds!.y + bounds!.height / 2;
    const pixelsPerFrame = timeline!.width / scene.frameCount;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x + frames * pixelsPerFrame, y, { steps: 6 });
      if (cancel) await page.keyboard.press('Escape');
    } finally {
      await page.mouse.up();
    }
  }

  await dragPoint(marker(renamedRush, 30), 7);
  await expect(marker(renamedRush, 37)).toBeVisible();
  await dragPoint(cue(0), 8, true);
  await expect(cue(0)).toBeVisible();
  await expect(cue(8)).toHaveCount(0);
  await undo.click();
  await expect(marker(renamedRush, 30)).toBeVisible();
  await dragPoint(marker(renamedRush, 30), 7);
  await expect(marker(renamedRush, 37)).toBeVisible();
  await cue(0).press('Shift+ArrowRight');
  await expect(cue(10)).toBeVisible();

  await ruler.press('Home');
  await ruler.press('PageUp');
  await ruler.press('PageUp');
  await ruler.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', '21');
  const addMarkerButton = markers.getByRole('button', {
    name: 'Add marker at playhead',
    exact: true,
  });
  await addMarkerButton.click();
  const addMarker = page.getByRole('dialog', { name: 'Add marker', exact: true });
  await expect(addMarker.getByLabel('Marker frame', { exact: true })).toHaveValue('21');
  await addMarker.getByLabel('Marker name', { exact: true }).fill('Inspection');
  await addMarker.getByRole('button', { name: 'Add marker', exact: true }).click();
  await expect(marker('Inspection', 21)).toBeVisible();
  await expect(addMarkerButton).toBeFocused();

  await cues.getByRole('button', { name: 'Add cue at playhead', exact: true }).click();
  const addCue = page.getByRole('dialog', { name: 'Add cue', exact: true });
  await expect(addCue.getByLabel('Cue frame', { exact: true })).toHaveValue('21');
  await addCue.getByRole('combobox', { name: 'Cue action', exact: true }).selectOption('goto');
  await addCue
    .getByRole('combobox', { name: 'Cue destination', exact: true })
    .selectOption({ label: 'Inspection · frame 21' });
  await addCue.getByRole('button', { name: 'Add cue', exact: true }).click();
  await expect(cue(21, 'Go to Inspection')).toBeVisible();

  for (const [index, value] of snapshot.entries()) await expect(value).toHaveText(paused[index]!);
  const exported = await exportStudio(page);
  const saved = authored(exported);
  const inspection = saved.markers!.find(({ name }) => name === 'Inspection')!;
  expect(saved.markers).toContainEqual({ ...rush, name: renamedRush, frame: 37 });
  expect(saved.cues).toContainEqual({ ...wait, frame: 10 });
  expect(saved.cues).toContainEqual(
    expect.objectContaining({
      sceneId: scene.id,
      frame: 21,
      action: { kind: 'goto', markerId: inspection.id },
    }),
  );
  expect(exported.graph.simulation).toEqual(original.graph.simulation);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(marker(renamedRush, 37)).toBeVisible();
  await expect(cue(10)).toBeVisible();
  await expect(marker('Inspection', 21)).toBeVisible();
  await expect(cue(21, 'Go to Inspection')).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test.describe('Score point touch editing', () => {
  test.use({ hasTouch: true });

  test('opens marker and cue dialogs at the selected Score frames on touch and keyboard', async ({
    page,
  }) => {
    await loadProject(page, 'queue-score', 'Studio · Normalday and Rush');
    const original = authored(await exportStudio(page));
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    if (!(await score.isVisible())) {
      await page.getByRole('button', { name: 'Window', exact: true }).tap();
      await page.getByRole('button', { name: 'Open Score', exact: true }).tap();
    }
    const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
    await ruler.press('Home');
    const lane = score.getByRole('button', { name: 'Add marker on timeline', exact: true });
    await expect(lane).toBeVisible();
    await lane.scrollIntoViewIfNeeded();
    await lane.press('Home');
    const markerFrame = 9;
    const bounds = (await lane.boundingBox())!;
    const x = bounds.x + (bounds.width * (markerFrame + 0.5)) / original.scenes[0].frameCount;
    const y = bounds.y + bounds.height / 2;
    const addMarker = page.getByRole('dialog', { name: 'Add marker', exact: true });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 24, y, { steps: 4 });
    await page.mouse.up();
    await expect(addMarker).toBeHidden();
    await page.touchscreen.tap(x, y);
    await expect(addMarker.getByLabel('Marker frame', { exact: true })).toHaveValue('9');
    const name = addMarker.getByLabel('Marker name', { exact: true });
    await expect(name).toBeFocused();
    await name.fill('Touch inspection');
    await addMarker.getByRole('button', { name: 'Add marker', exact: true }).tap();
    await expect(addMarker).toBeHidden();
    await expect(lane).toBeFocused();
    const added = score.getByRole('button', {
      name: 'Marker Touch inspection at frame 9',
      exact: true,
    });
    await expect(added).toBeVisible();
    await added.tap();
    const edit = page.getByRole('dialog', { name: 'Edit marker', exact: true });
    const editName = edit.getByLabel('Marker name', { exact: true });
    await expect(editName).toHaveValue('Touch inspection');
    await expect(editName).toBeFocused();
    await editName.press('Escape');
    await expect(edit).toBeHidden();
    await expect(added).toBeFocused();
    await ruler.press('Home');

    const addCue = page.getByRole('dialog', { name: 'Add cue', exact: true });
    const cueLane = score.getByRole('button', { name: 'Add cue on timeline', exact: true });
    const lastFrame = original.scenes[0].frameCount - 1;
    await cueLane.press('End');
    await page.keyboard.press('Enter');
    const frame = addCue.getByLabel('Cue frame', { exact: true });
    await expect(frame).toHaveValue(String(lastFrame));
    await expect(frame).toBeFocused();
    await frame.press('Escape');
    await expect(addCue).toBeHidden();
    await expect(cueLane).toBeFocused();
    await expect(score.getByRole('button', { name: /^Cue at frame / })).toHaveCount(
      original.cues!.length,
    );

    await cueLane.press('End');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(frame).toHaveValue(String(lastFrame - 1));
    await addCue.getByRole('combobox', { name: 'Cue action', exact: true }).selectOption('goto');
    await addCue
      .getByRole('combobox', { name: 'Cue destination', exact: true })
      .selectOption({ label: 'Touch inspection · frame 9' });
    await addCue.getByRole('button', { name: 'Add cue', exact: true }).press('Enter');
    await expect(addCue).toBeHidden();
    await expect(cueLane).toBeFocused();
    await expect(ruler).toHaveAttribute('aria-valuenow', '0');
    await page.setViewportSize({ width: 1440, height: 900 });
    const saved = authored(await exportStudio(page));
    const marker = saved.markers!.find(({ name }) => name === 'Touch inspection');
    expect(marker).toMatchObject({ sceneId: original.scenes[0].id, frame: markerFrame });
    expect(saved.cues).toContainEqual(
      expect.objectContaining({
        frame: lastFrame - 1,
        action: { kind: 'goto', markerId: marker!.id },
      }),
    );
  });

  test('edits tempo directly on the Score timeline without changing a paused run', async ({
    page,
  }) => {
    await loadProject(page, 'queue-score', 'Studio · Normalday and Rush');
    const original = authored(await exportStudio(page));
    const { id: sceneId, frameCount } = original.scenes[0];
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const controls = score.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(controls.getByText('Live frame 30', { exact: true })).toBeVisible();
    await controls.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
    const clocks = [controls.getByText(/^Live frame /), controls.getByText(/^Simulation /)];
    const paused = await Promise.all(clocks.map((clock) => clock.innerText()));

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
    if (!(await score.isVisible())) {
      await page.getByRole('button', { name: 'Window', exact: true }).tap();
      await page.getByRole('button', { name: 'Open Score', exact: true }).tap();
    }
    await score.getByRole('slider', { name: 'Score playhead', exact: true }).press('Home');
    const tempo = score.getByRole('group', { name: 'Score tempo', exact: true });
    const track = tempo.getByRole('button', { name: 'Add tempo point on timeline', exact: true });
    const addAtPlayhead = tempo.getByRole('button', {
      name: 'Add tempo point at playhead',
      exact: true,
    });
    await expect(track).toBeVisible();
    await track.scrollIntoViewIfNeeded();
    await track.press('Home');
    const bounds = (await track.boundingBox())!;
    const x = bounds.x + (bounds.width * 9.5) / frameCount;
    const y = bounds.y + bounds.height / 2;
    const add = page.getByRole('dialog', { name: 'Add tempo point', exact: true });
    await page.touchscreen.tap(x, y);
    const frame = (dialog: Locator) => dialog.getByLabel('Tempo frame', { exact: true });
    const rate = (dialog: Locator) =>
      dialog.getByRole('combobox', { name: 'Tempo rate', exact: true });
    const save = (dialog: Locator) =>
      dialog.getByRole('button', { name: 'Save tempo point', exact: true });
    await expect(frame(add)).toHaveValue('9');
    await expect(frame(add)).toBeFocused();
    await rate(add).selectOption('2');
    await save(add).tap();
    await expect(add).toBeHidden();
    await expect(track).toBeFocused();

    await track.press('Home');
    await track.press('ArrowRight');
    await track.press('Enter');
    await expect(frame(add)).toHaveValue('1');
    await frame(add).press('Escape');
    await expect(add).toBeHidden();
    await expect(track).toBeFocused();

    await addAtPlayhead.press('Enter');
    await expect(frame(add)).toHaveValue('0');
    await frame(add).fill('9');
    await save(add).press('Enter');
    await expect(add.getByRole('alert')).toContainText('This frame already has a tempo point');
    await frame(add).fill('12');
    await rate(add).selectOption('0.5');
    await save(add).press('Enter');
    await expect(add).toBeHidden();
    await expect(addAtPlayhead).toBeFocused();

    const point = (multiplier: number, at: number) =>
      tempo.getByRole('button', { name: `Tempo ${multiplier}× at frame ${at}`, exact: true });
    const edit = page.getByRole('dialog', { name: 'Edit tempo point', exact: true });
    await point(2, 9).tap();
    await expect(frame(edit)).toHaveValue('9');
    await expect(rate(edit)).toHaveValue('2');
    await frame(edit).fill('10');
    await frame(edit).press('Escape');
    await expect(edit).toBeHidden();
    await expect(point(2, 9)).toBeFocused();
    await point(2, 9).press('Enter');
    await expect(frame(edit)).toHaveValue('9');
    await frame(edit).fill('10');
    await rate(edit).selectOption('4');
    await save(edit).press('Enter');
    await expect(edit).toBeHidden();
    await expect(point(4, 10)).toBeFocused();

    await point(0.5, 12).press('Enter');
    const remove = edit.getByRole('button', { name: 'Remove tempo point', exact: true });
    await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
    await remove.tap();
    await expect(edit).toBeHidden();
    await expect(point(0.5, 12)).toHaveCount(0);
    await expect(addAtPlayhead).toBeFocused();
    for (const [index, clock] of clocks.entries()) await expect(clock).toHaveText(paused[index]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('.studio-dock')).not.toHaveAttribute('data-studio-compact', 'true');
    const { tempoPoints, ...saved } = authored(await exportStudio(page));
    expect(saved).toEqual(original);
    expect(tempoPoints).toEqual([{ id: expect.any(String), sceneId, frame: 10, rate: 4 }]);
  });

  test('drags a marker on its track with touch', async ({ context, page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Touch dragging uses the Chromium DevTools protocol.');
    await loadProject(page, 'queue-score', 'Studio · Normalday and Rush');
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
    const point = score.getByRole('button', { name: 'Marker Normalday at frame 0', exact: true });
    await point.scrollIntoViewIfNeeded();
    const [handle, timeline] = await Promise.all([point.boundingBox(), ruler.boundingBox()]);
    expect(handle).not.toBeNull();
    expect(timeline).not.toBeNull();
    const x = handle!.x + handle!.width / 2;
    const y = handle!.y + handle!.height / 2;
    const client = await context.newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + (3 * timeline!.width) / 120, y }],
    });
    await expect(point).toHaveAttribute('data-point-moving', 'true');
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(
      score.getByRole('button', { name: 'Marker Normalday at frame 3', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Edit marker', exact: true })).toHaveCount(0);

    const lane = score.getByRole('button', { name: 'Add marker on timeline', exact: true });
    const scrollport = score.getByRole('region', {
      name: 'Score channels and frames',
      exact: true,
    });
    await lane.scrollIntoViewIfNeeded();
    await lane.press('Home');
    await expect.poll(() => scrollport.evaluate((port) => port.scrollLeft)).toBe(0);
    const track = (await lane.boundingBox())!;
    const start = { x: track.x + 240, y: track.y + track.height / 2 };
    expect(
      await lane.evaluate(
        (element, { x, y }) => document.elementFromPoint(x, y) === element,
        start,
      ),
    ).toBe(true);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    try {
      for (const distance of [25, 50, 75, 100, 125]) {
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: start.x - distance, y: start.y }],
        });
      }
    } finally {
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await client.detach();
    }
    await expect.poll(() => scrollport.evaluate((port) => port.scrollLeft)).toBeGreaterThan(0);
    await expect(page.getByRole('dialog', { name: 'Add marker', exact: true })).toHaveCount(0);
  });
});
