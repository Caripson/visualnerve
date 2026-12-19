import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

const quizFile = fileURLToPath(
  new URL('../../src/studio/template-fixtures/quiz.json', import.meta.url),
);

async function playQuiz(stage: Locator, controls: Locator, resultId: string) {
  const bar = stage.locator(`[data-sprite-id="${resultId}"] .studio-stage-shape`);
  const initial = 'rgb(206, 216, 214)';
  await expect(bar).toHaveCSS('background-color', initial);
  await button(controls, 'Play').click();
  await button(stage, '42').click();
  await expect(bar).toHaveCSS('background-color', 'rgb(22, 112, 72)');
  await button(stage, '48').press('Enter');
  await expect(bar).toHaveCSS('background-color', 'rgb(179, 49, 44)');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(bar).toHaveCSS('background-color', 'rgb(179, 49, 44)');
  await button(controls, 'Reset').click();
  await expect(bar).toHaveCSS('background-color', initial);
}

async function playStudioQuiz(page: Page, quiz: StudioEnvelope) {
  const project = authored(quiz);
  const definitions = quiz.graph.diagram.settings.behaviors!.definitions;
  const resultId = project.sprites.find(({ name }) => name === 'Result')!.id;
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(score, 'Play').click();
  await expect(
    score.getByText('Review and allow the saved Behavior source before running this simulation.'),
  ).toBeVisible();
  for (const { definitionId, spriteId } of project.behaviorInstances!) {
    const definition = definitions.find(({ id }) => id === definitionId)!;
    const sprite = project.sprites.find(({ id }) => id === spriteId)!;
    await approveScriptedStageSource(page, { spriteId, definition }, sprite.name);
  }
  const stage = page.locator('.studio-dock-stage');
  await button(stage, 'Preview Stage').click();
  await playQuiz(stage, score, resultId);
  await button(score, 'Stop run').click();
  return { definitions, resultId };
}

test('creates a Multiplication quiz from Studio templates and reviews each script before scoring', async ({
  page,
}) => {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await dialog.getByLabel('Template collection', { exact: true }).selectOption('studio');
  await dialog.getByRole('button', { name: /^Multiplication quiz\b/ }).click();
  const title = 'Practice six times seven';
  await dialog.getByLabel('New diagram name', { exact: true }).fill(title);
  await button(dialog, 'Create diagram').click();
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const quiz = await exportStudio(page);
  expect(quiz.graph.diagram.metadata.studioTemplate).toBe('studio-quiz');
  await playStudioQuiz(page, quiz);
});

test('scores the same quiz in Studio and the reviewed offline Player ZIP', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const quiz = JSON.parse(await readFile(quizFile, 'utf8')) as StudioEnvelope;
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(quizFile);
  await expect(
    page.getByRole('heading', { name: quiz.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const { definitions, resultId } = await playStudioQuiz(page, quiz);
  const dialog = await openExport(page);
  await review(dialog);
  const download = page.waitForEvent('download');
  await button(dialog, 'Download Player package').click();
  const archive = await download;
  const buffer = await readFile(await archive.path());
  const hosting = await servePackage(unzipSync(buffer), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    // Keep local file reads available in WebKit while cutting off all HTTP traffic.
    const requests: string[] = [];
    await viewer.route(/^https?:/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await open.setInputFiles({
      name: archive.suggestedFilename(),
      mimeType: 'application/zip',
      buffer,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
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
    await playQuiz(player.getByRole('region', { name: 'Stage', exact: true }), player, resultId);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});
