import { expect, type Browser, type Page, type Locator } from '@playwright/test';
import { exportStudio, openWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePackage } from './offline-playback';

export async function openMovieExample(
  page: Page,
  template: string,
  title: string,
  movieName: string,
) {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: new RegExp('^' + template + '\\b') }).click();
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  const envelope = await exportStudio(page);
  const definitions = envelope.graph.diagram.settings.behaviors!.definitions;
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByText('Layout sets', { exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Layout', exact: true })
    .selectOption({ label: 'Movie scripting' });
  await page.getByRole('button', { name: 'Apply layout', exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  const movie = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
  await expect(code.getByRole('combobox', { name: 'Code scope', exact: true })).toHaveValue(
    'movie',
  );
  await expect(
    movie.getByRole('combobox', { name: 'Saved Behavior', exact: true }).locator('option:checked'),
  ).toHaveText(movieName);
  await button(movie, 'Review saved source').click();
  await button(
    movie.getByRole('group', { name: 'Review ' + movieName, exact: true }),
    'Allow saved source',
  ).click();
  await expect(code).toBeVisible();

  return {
    envelope,
    playOffline: async (
      browser: Browser,
      check: (player: Locator, stage: Locator) => Promise<void>,
    ) =>
      offlinePackage(page, browser, async (player) => {
        const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
        for (const { name, version, source } of definitions) {
          await expect(button(player, 'Play')).toBeDisabled();
          await sources.getByText(`${name} · v${version}`, { exact: true }).click();
          await expect(sources.getByLabel(`Source for ${name}`, { exact: true })).toHaveJSProperty(
            'textContent',
            source,
          );
          await button(sources, `Allow ${name}`).click();
        }

        await check(player, player.getByRole('region', { name: 'Stage', exact: true }));
      }),
  };
}
