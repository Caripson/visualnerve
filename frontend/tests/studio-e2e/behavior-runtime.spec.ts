import { fileURLToPath } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));

test.use({ actionTimeout: 10_000 });

async function review(editor: Locator, name: string, sourceExcerpt: string) {
  await editor
    .getByRole('combobox', { name: 'Saved Behavior', exact: true })
    .selectOption({ label: name });
  await editor.getByRole('button', { name: 'Review saved source', exact: true }).click();
  const preview = editor.getByRole('group', { name: `Review ${name}`, exact: true });
  await expect(preview.locator('code')).toContainText(sourceExcerpt);
  await preview.getByRole('button', { name: 'Allow saved source', exact: true }).click();
  await expect(
    editor.getByRole('button', { name: 'Revoke execution trust', exact: true }),
  ).toBeVisible();
}

test('reviewed sprite and frame scripts replay the same queue presentation with independent parameters', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Checkout Behaviors', level: 1 }),
  ).toBeVisible();
  const initial = authored(await exportStudio(page));
  const staff = initial.sprites.filter(({ name }) => name.startsWith('Checkout staff '));
  expect(staff).toHaveLength(2);
  expect(staff[0].castId).toBe(staff[1].castId);
  expect(staff[0].transform.xPx).not.toBe(staff[1].transform.xPx);
  const control = page.getByRole('region', { name: 'Score controls', exact: true });
  const stage = page.locator('.studio-stage');
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const play = control.getByRole('button', { name: 'Play', exact: true });

  await play.click();
  await expect(
    control.getByText('Review and allow the saved Behavior source before running this simulation.'),
  ).toBeVisible();
  const first = score.getByRole('button', { name: /^Checkout staff A,/ });
  await first.focus();
  await first.press('Enter');
  const firstEditor = page.getByRole('region', {
    name: 'Sprite Behaviors for Checkout staff A',
    exact: true,
  });
  await expect(firstEditor.getByLabel('opacity', { exact: true })).toHaveValue('25');
  await review(firstEditor, 'Checkout staff opacity', 'set opacity of sprite to opacity');

  const second = score.getByRole('button', { name: /^Checkout staff B,/ });
  await second.focus();
  await second.press('Enter');
  const secondEditor = page.getByRole('region', {
    name: 'Sprite Behaviors for Checkout staff B',
    exact: true,
  });
  const secondOpacity = secondEditor.getByLabel('opacity', { exact: true });
  await expect(secondOpacity).toHaveValue('75');
  await secondOpacity.fill('80');
  await secondOpacity.press('Enter');

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  await page.getByLabel('Frame for code', { exact: true }).fill('60');
  const frameEditor = page.getByRole('region', {
    name: 'Frame Behaviors for Checkout · Frame 60',
    exact: true,
  });
  await review(frameEditor, 'Present the rush', 'signal score presentation');
  await page.getByText('Model Behaviors', { exact: true }).click();
  for (const [name, excerpt] of [
    ['Watch checkout queue', 'queue.length > threshold'],
    ['Open reserve checkout', 'open reserve slot using resource staff'],
  ]) {
    await page.getByRole('button', { name: `Review ${name}`, exact: true }).click();
    await expect(page.getByLabel(`Saved source for ${name}`, { exact: true })).toContainText(
      excerpt,
    );
    await page.getByRole('button', { name: `Allow ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `Revoke ${name}`, exact: true })).toBeVisible();
  }
  await page.getByLabel('Run saved model Behaviors', { exact: true }).check();
  await page
    .getByRole('combobox', { name: 'Close reserve below the return threshold', exact: true })
    .selectOption({ label: 'Work' });

  const saved = authored(await exportStudio(page));
  expect(saved.behaviorInstances?.map(({ definitionId }) => definitionId)).toEqual([
    initial.behaviorInstances![0].definitionId,
    initial.behaviorInstances![0].definitionId,
  ]);
  expect(saved.behaviorInstances?.map(({ parameters }) => parameters.opacity)).toEqual([25, 80]);

  await play.click();
  await expect(control.getByText('Live frame 30', { exact: true })).toBeVisible();
  await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
  await expect(stage.locator(`[data-sprite-id="${staff[0].id}"]`)).toHaveCSS('opacity', '0.25');
  await expect(stage.locator(`[data-sprite-id="${staff[1].id}"]`)).toHaveCSS('opacity', '0.8');

  await page.getByText(/^Behavior trace \(\d+\)$/).click();
  const trace = page.getByRole('list', { name: 'Behavior trace', exact: true });
  const outcomes = trace.getByRole('listitem').filter({ hasText: /applied/ });
  await expect(outcomes).toHaveCount(3);
  await expect(outcomes.nth(0)).toContainText(
    /Present the rush · Frame · frameEntered at Checkout, frame 60, tick 0 · 3:3 .*Score signal: present-rush/,
  );
  await expect(outcomes.nth(1)).toContainText(
    /Checkout staff A · spriteEntered at Checkout, frame 30, tick 0 · 5:3/,
  );
  await expect(outcomes.nth(2)).toContainText(
    /Checkout staff B · spriteEntered at Checkout, frame 30, tick 0 · 5:3/,
  );
  await expect(outcomes.nth(1)).toContainText(saved.behaviorInstances![0].id);
  await expect(outcomes.nth(2)).toContainText(saved.behaviorInstances![1].id);

  await expect(control.getByText('Live frame 0', { exact: true })).toBeVisible();
  await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
  await expect(control.getByText('Completed', { exact: true })).toBeVisible();
  const reserve = page.getByRole('list', { name: 'Model reserve trace', exact: true });
  const firstModelTrace = await reserve.getByRole('listitem').allTextContents();
  expect(firstModelTrace).toEqual([
    expect.stringMatching(/^opened-and-allocated at /),
    expect.stringMatching(/^closing-after-current at /),
    expect.stringMatching(/^closed at /),
  ]);
  const firstTrace = await trace.getByRole('listitem').allTextContents();
  expect(firstTrace.length).toBeGreaterThan(3);
  await control.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(control.getByText('Ready', { exact: true })).toBeVisible();
  await play.click();
  await expect(control.getByText('Completed', { exact: true })).toBeVisible({ timeout: 18_000 });
  expect(await trace.getByRole('listitem').allTextContents()).toEqual(firstTrace);
  expect(await reserve.getByRole('listitem').allTextContents()).toEqual(firstModelTrace);
  expect(authored(await exportStudio(page))).toEqual(saved);
});
