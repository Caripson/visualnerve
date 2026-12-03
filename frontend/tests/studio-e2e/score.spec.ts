import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

test('one sprite identity follows Stage, Score and Inspector through editing, undo and reload', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const initialFile = await exportStudio(page);
  const initial = authored(initialFile);
  const [first, second] = initial.sprites;
  const [, secondSpan] = initial.spans;
  const inspector = page.getByRole('complementary', { name: 'Sprite Inspector', exact: true });
  const score = page.getByRole('region', { name: 'Score', exact: true });
  await expect(score).toBeVisible();
  const front = score.getByRole('button', { name: /^Intake front,/ });
  const detail = score.getByRole('button', { name: /^Intake detail,/ });

  await front.focus();
  await front.press('Enter');
  await expect(front).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector.getByLabel('Sprite name')).toHaveValue(first.name);
  await expect(page.locator(`[data-sprite-id="${first.id}"]`)).toHaveAttribute(
    'data-selected',
    'true',
  );
  const x = inspector.getByLabel('X (px)', { exact: true });
  await x.fill('145');
  await x.press('Enter');
  await expect(page.locator(`[data-sprite-id="${first.id}"]`)).toHaveCSS('left', '145px');
  const moved = authored(await exportStudio(page));
  expect(moved.sprites[0].transform.xPx).toBe(145);
  expect(moved.sprites[1]).toEqual(second);
  expect(moved.spans).toEqual(initial.spans);

  const stageSprite = page.getByRole('button', {
    name: 'Select sprite Intake detail',
    exact: true,
  });
  await stageSprite.focus();
  await stageSprite.press('Enter');
  await expect(detail).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector.getByLabel('Sprite name')).toHaveValue(second.name);

  const range = score.getByRole('form', { name: 'Selected Score span' });
  await range.getByLabel('First frame').fill('35');
  await range.getByLabel('End frame (exclusive)').fill('52');
  await range.getByRole('button', { name: 'Apply range', exact: true }).click();
  await expect(detail).toHaveAccessibleName('Intake detail, Intake, frames 35 through 51');
  const rescored = authored(await exportStudio(page));
  expect(rescored.spans[0]).toEqual(moved.spans[0]);
  expect(rescored.spans[1]).toEqual({ ...secondSpan, firstFrame: 35, endFrame: 52 });
  expect(rescored.sprites).toEqual(moved.sprites);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(detail).toHaveAccessibleName('Intake detail, Intake, frames 30 through 59');
  await expect(detail).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(inspector.getByLabel('Sprite name')).toHaveValue(second.name);
  await expect(detail).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Close Score', exact: true }).click();
  await expect(score).toBeHidden();
  await page.getByRole('button', { name: 'Add node', exact: true }).click();
  const finalFile = await exportStudio(page);
  expect(finalFile.graph.nodes).toHaveLength(initialFile.graph.nodes.length + 1);
  expect(authored(finalFile)).toEqual(moved);
});
