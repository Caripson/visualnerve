import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { authored, exportStudio, openWorkspace } from './fixtures';
import {
  button,
  openExport,
  preview,
  review as reviewPackage,
  windowMenu,
} from './player-preview-fixtures';

test.use({ actionTimeout: 10000 });

async function newScript(page: Page, cast: Locator, scope: 'module' | 'parent', name: string) {
  const add = button(cast, 'New Cast script');
  if (!(await add.isVisible())) await cast.locator('.studio-cast-behaviors > summary').click();
  await add.click();
  const dialog = page.getByRole('dialog', { name: 'New Cast script', exact: true });
  await dialog.getByLabel('Script scope').selectOption(scope);
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  return dialog;
}

test('links a Cast module through inherited counters, inspects globals and reviews the chain in Player', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await openWorkspace(page);
  await page
    .getByLabel('Import file', { exact: true })
    .setInputFiles(
      fileURLToPath(new URL('../../src/studio/template-fixtures/countdown.json', import.meta.url)),
    );
  await expect(page.getByRole('heading', { name: 'Studio · Countdown', level: 1 })).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  await expect(cast).toBeVisible();
  const math = await newScript(page, cast, 'module', 'Math Lib');
  await button(math, 'Save source').click();
  await expect(math).toBeHidden();
  await expect(button(cast, 'Attach Behavior · Math Lib')).toHaveCount(0);

  const counter = await newScript(page, cast, 'parent', 'Counter');
  await counter.getByRole('textbox', { name: /Visual Nerve Script/ }).fill(`parent
property total as number = 0
function bump(amount as number) as number
  set total to total + MathLib.double(amount)
  return total
end function`);
  await counter
    .getByRole('combobox', { name: 'Shared script', exact: true })
    .selectOption({ label: 'Math Lib · Shared module' });
  await expect(counter.getByLabel('Module alias')).toHaveValue('MathLib');
  await button(counter, 'Insert reference').click();
  await button(counter, 'Save source').click();
  await expect(counter).toBeHidden();

  const tracked = await newScript(page, cast, 'parent', 'Tracked');
  await tracked.getByRole('textbox', { name: /Visual Nerve Script/ }).fill(`parent
global hits as number = 0
function bump(amount as number) as number
  set hits to hits + 1
  return ancestor.bump(amount)
end function`);
  await tracked
    .getByRole('combobox', { name: 'Base parent', exact: true })
    .selectOption({ label: 'Counter' });
  await button(tracked, 'Save source').click();
  await expect(tracked).toBeHidden();

  await windowMenu(page).click();
  await page.getByRole('button', { name: 'Open Code', exact: true }).click();
  const code = page.getByRole('region', { name: 'Code panel', exact: true });
  await code.getByRole('combobox', { name: 'Code scope', exact: true }).selectOption('movie');
  const movie = code.getByRole('region', { name: 'Movie Behaviors', exact: true });
  await button(movie, 'New Behavior').click();
  const form = movie.getByRole('form', { name: 'Edit Studio Behavior source' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Use counters');
  await form.getByRole('textbox', { name: /Visual Nerve Script/ })
    .fill(`property result as number = 0
on movieStarted
  call "bump", [left, right], 1
  callAncestor "bump", left, 1
  set result to left.bump(1) + right.bump(1)
end`);
  for (const name of ['left', 'right']) {
    await form
      .getByRole('combobox', { name: 'Shared script', exact: true })
      .selectOption({ label: 'Tracked · Parent script' });
    await form.getByLabel('Instance name').fill(name);
    await button(form, 'Insert reference').click();
  }
  await button(form, 'Save and attach').click();
  const enabled = movie
    .getByRole('group', { name: 'Use counters', exact: true })
    .getByRole('checkbox', { name: 'Enabled' });
  await expect(enabled).toBeDisabled();
  await button(movie, 'Review saved source').click();
  const review = movie.getByRole('group', { name: 'Review Use counters', exact: true });
  await expect(review.getByRole('group', { name: 'Shared script · Math Lib' })).toContainText(
    'return value * 2',
  );
  await expect(review.getByRole('group', { name: 'Shared script · Counter' })).toContainText(
    'MathLib.double(amount)',
  );
  await expect(review.getByRole('group', { name: 'Shared script · Tracked' })).toContainText(
    'ancestor.bump(amount)',
  );
  await button(review, 'Allow reviewed sources').click();
  await enabled.click();
  await expect(enabled).toBeChecked();
  expect(authored(await exportStudio(page)).movieBehaviors).toMatchObject([{ enabled: true }]);
  await button(code, 'Close Code panel').click();

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(controls, 'Play').click();
  await button(controls, 'Pause').click();
  await expect(page.getByRole('region', { name: 'Behavior fault' })).toHaveCount(0);
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await windowMenu(page).click();
  await page.getByRole('button', { name: 'Open Behavior diagnostics', exact: true }).click();
  const diagnostics = page.getByRole('region', { name: 'Behavior diagnostics panel', exact: true });
  const start = diagnostics.locator('[data-event="movieStarted"][data-outcome="handled"]');
  await button(start, 'Use event in trial').click();
  await button(diagnostics, 'Run isolated trial').click();
  const result = diagnostics.getByRole('region', { name: 'Trial result', exact: true });
  await expect(result).toContainText('"result": 10');
  await expect(result).toContainText('"left.total": 6');
  await expect(result).toContainText('"right.total": 4');
  await expect(diagnostics.getByText('Shared script · Math Lib', { exact: true })).toBeVisible();
  await expect(result).toContainText('"hits": 0');
  await expect(result).toContainText('"hits": 4');
  await button(diagnostics, 'Globals').click();
  const globals = diagnostics.getByRole('region', { name: 'Global variables' });
  await globals.getByRole('searchbox', { name: 'Search globals' }).fill('hits');
  const values = globals.getByRole('table', { name: 'Global values' });
  await expect(values.getByRole('rowheader', { name: 'hits' })).toBeVisible();
  await expect(values.getByRole('cell', { name: '4', exact: true })).toBeVisible();
  await button(diagnostics, 'Close Behavior diagnostics panel').click();
  await button(controls, 'Stop run').click();
  const dialog = await openExport(page);
  const summary = await reviewPackage(dialog);
  await summary.getByText('Included Behavior sources', { exact: true }).click();
  await summary.getByText('Use counters · Version 4', { exact: true }).click();
  await expect(summary.getByText(/^left → Tracked/)).toBeVisible();
  await summary.getByText('Movie', { exact: true }).click();
  await expect(summary.getByText('Events · Movie started', { exact: true })).toBeVisible();
  const { tab, player } = await preview(context, dialog, 'Studio · Countdown');
  const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
  for (const name of ['Use counters', 'Tracked', 'Counter', 'Math Lib']) {
    await expect(button(player, 'Play')).toBeDisabled();
    await sources.getByText(name + ' · v4', { exact: true }).click();
    await button(sources, 'Allow ' + name).click();
  }
  await button(player, 'Play').click();
  await button(player, 'Pause').click();
  await button(player, 'Verify replay').click();
  await expect(player.getByText(/^Replay verified at /)).toBeVisible();
  await tab.close();
});
