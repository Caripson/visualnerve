import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const intakeNodeId = 'dad00001-0000-4000-8000-000000000001';
const reviewNodeId = 'dad00001-0000-4000-8000-000000000002';
const secondSpriteId = 'dad10000-0000-4000-8000-000000000003';

test.use({ hasTouch: true });

test('a saved Chart click action selects in Build and activates Studio Score by mouse, touch and keyboard', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByText('Markers and cues', { exact: true }).click();
  const marker = score.getByRole('form', { name: 'Add Score marker' });
  await marker.getByLabel('Marker name').fill('Review complete');
  await marker.getByLabel('Marker frame').fill('30');
  await marker.getByRole('button', { name: 'Add marker' }).click();
  const cue = score.getByRole('form', { name: 'Add Score cue' });
  await cue.getByLabel('Cue frame').fill('30');
  await cue.getByLabel('Signal name').fill('continue-review');
  await cue.getByRole('button', { name: 'Add cue' }).click();

  const charts = page.locator('.studio-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  const review = charts.locator(`.react-flow__node[data-id="${reviewNodeId}"]`);
  await review.click();
  const selector = page
    .getByRole('region', { name: 'Behaviors for Review' })
    .getByRole('combobox', { name: 'Go to marker' });
  await selector.selectOption({ label: 'Go to Review complete' });
  const saved = authored(await exportStudio(page));
  const savedMarker = saved.markers!.find(({ name }) => name === 'Review complete')!;
  expect(saved.chartBindings).toEqual([
    {
      id: expect.any(String),
      nodeId: reviewNodeId,
      trigger: 'activate',
      action: { kind: 'goto', markerId: savedMarker.id },
    },
  ]);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await review.click();
  await expect(selector).toHaveValue('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await review.click();
  await expect(selector).toHaveValue(savedMarker.id);
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  await score.getByRole('button', { name: 'Remove marker Review complete', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Score panel', exact: true }).getByRole('alert'),
  ).toContainText(/Review complete.*Review/);
  await expect(selector).toHaveValue(savedMarker.id);

  const preview = page.getByRole('button', { name: 'Preview interactions', exact: true });
  const presented = page.locator(`.studio-stage [data-sprite-id="${secondSpriteId}"]`);
  await expect(preview).toHaveAttribute('title', 'Preview interactions');
  await expect(preview).toHaveText('');
  await expect(preview.locator('svg[aria-hidden="true"]')).toBeVisible();
  await preview.press('Enter');
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(review).toHaveAttribute('role', 'button');
  for (const activate of [() => review.click(), () => review.tap(), () => review.press('Enter')]) {
    await activate();
    await expect(score.getByText('Waiting for continue-review', { exact: true })).toBeVisible();
    await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(presented).toBeVisible();
    await score.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await review.click();
  await expect(review).toHaveClass(/selected/);
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();

  const stageSprite = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  await stageSprite.selectOption(secondSpriteId);
  const locate = page.getByRole('button', { name: 'Locate node', exact: true });
  await expect(locate).toHaveAttribute('title', 'Locate node');
  await expect(locate).toHaveText('');
  await expect(locate.locator('svg[aria-hidden="true"]')).toBeVisible();
  await locate.tap();
  await expect(charts.locator(`.react-flow__node[data-id="${intakeNodeId}"]`)).toHaveClass(
    /selected/,
  );

  const find = page.getByRole('button', { name: 'Find sprite for node', exact: true });
  await expect(find).toHaveAttribute('title', 'Find sprite for node');
  await expect(find).toHaveText('');
  await expect(find.locator('svg[aria-hidden="true"]')).toBeVisible();
  await find.press('Enter');
  await expect(stageSprite.locator('option:checked')).toHaveText('Intake front');
  expect(authored(await exportStudio(page))).toEqual(saved);
});
