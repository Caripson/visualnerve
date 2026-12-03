import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const queue = fileURLToPath(new URL('../fixtures/studio/queue-behaviors.json', import.meta.url));

for (const compact of [false, true]) {
  test(`opens a native Behavior from Cast in the ${compact ? 'compact' : 'regular'} toolbar`, async ({
    page,
  }) => {
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
    await expect(
      page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
    ).toBeVisible();
    const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
    if (compact) {
      await page.setViewportSize({ width: 650, height: 850 });
      await page.getByRole('button', { name: 'Window', exact: true }).click();
      await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
    }

    await expect(page.getByRole('button', { name: 'Behavior library', exact: true })).toBeHidden();
    await cast.getByText('Behaviors (1)', { exact: true }).click();
    const open = cast.getByRole('button', {
      name: 'Open in Behavior library · Label intake review',
      exact: true,
    });
    const dialog = page.getByRole('dialog', { name: 'Behavior library menu', exact: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      await open.click();
      await expect(dialog.getByLabel('Behavior name', { exact: true })).toHaveValue(
        'Label intake review',
      );
      await expect(dialog.getByLabel('Behavior source', { exact: true })).toHaveValue(
        /on connectionAdded/,
      );
      await expect(dialog.getByLabel('Behavior name', { exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}

test('Cast opens the exact saved Studio sprite, frame and model source', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(queue);
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await cast.getByText('Behaviors (4)', { exact: true }).click();
  await cast.getByRole('button', { name: 'Open in Code · Present the rush', exact: true }).click();
  const frame = page.getByRole('region', { name: 'Frame Behaviors for Checkout · Frame 60' });
  await expect(
    frame.getByRole('combobox', { name: 'Saved Behavior' }).locator('option:checked'),
  ).toHaveText('Present the rush');
  await expect(
    frame.getByRole('button', { name: 'Review saved source', exact: true }),
  ).toBeVisible();

  await cast
    .getByRole('button', { name: 'Open in Inspector · Checkout staff opacity', exact: true })
    .click();
  const sprite = page.getByRole('region', { name: /^Sprite Behaviors for Checkout staff/ });
  await expect(
    sprite.getByRole('combobox', { name: 'Saved Behavior' }).locator('option:checked'),
  ).toHaveText('Checkout staff opacity');

  await cast
    .getByRole('button', { name: 'Review in Score · Watch checkout queue', exact: true })
    .click();
  await expect(page.getByLabel('Saved source for Watch checkout queue')).toContainText(
    'queue.length',
  );
  await expect(
    page.getByRole('button', { name: 'Allow Watch checkout queue', exact: true }),
  ).toBeVisible();
});
