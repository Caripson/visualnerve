import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { openWorkspace } from './fixtures';
import { button, openExport, review } from './player-preview-fixtures';
import { approveScriptedStageSource } from './scripted-stage';

function calculator() {
  const { graph, studio, add } = interactiveExample('Stage calculator', 'Worksheet', {
    widthPx: 520,
    heightPx: 130,
    background: '#f3f5f2',
  });
  const formula = add('Formula', { kind: 'text', text: '', editable: true }, 20, 35, 285, 60);
  const spriteId = add(
    'Result',
    { kind: 'text', text: 'Click to calculate', editable: false },
    325,
    35,
    175,
    60,
  );
  const definition = {
    id: randomUUID(),
    name: 'Calculate expression',
    version: 4,
    source: `parameter formula as text
on spriteActivated
  the floatPrecision = 4
  put value(fieldText(formula)) into fieldText(event.spriteId)
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.behaviorInstances = [
    {
      id: randomUUID(),
      spriteId,
      definitionId: definition.id,
      enabled: true,
      parameters: { formula },
    },
  ];
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definition, spriteId };
}

async function calculate(stage: Locator, controls: Locator) {
  const formula = stage.getByRole('textbox', { name: 'Formula', exact: true });
  const result = stage.locator('[data-sprite-id]').filter({
    has: button(stage.page(), 'Activate Result'),
  });
  await button(controls, 'Play').click();
  await expect(formula).toBeEditable();
  await expect(formula).toHaveValue('');
  await expect(result).toHaveText('Click to calculate');
  for (const [expression, expected] of [
    ['3 + 2 * 4', '11'],
    ['penny', 'VOID'],
    ['the sqrt of 3.0', '1.7321'],
    ['word 2 of "hello world"', 'world'],
    ['"one,two,three".item[1..2]', 'one,two'],
    ['the number of chars in "Hej"', '3'],
  ]) {
    await formula.click();
    await formula.selectText();
    await formula.pressSequentially(expression);
    await expect(formula).toHaveValue(expression);
    await button(stage, 'Activate Result').click();
    await expect(result).toHaveText(expected);
    await expect(formula).toHaveValue(expression);
  }
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
}

test('evaluates typed Stage expressions and recovers after invalid input in Studio and the offline HTML Player', async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  test.setTimeout(110_000);
  const fixture = calculator();
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'calculator.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(
    page.getByRole('heading', { name: 'Stage calculator', level: 1, exact: true }),
  ).toBeVisible();
  await approveScriptedStageSource(page, fixture, 'Result');
  const stage = page.locator('.studio-dock-stage');
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await button(stage, 'Preview Stage').click();
  await calculate(stage, controls);
  await button(controls, 'Stop run').click();

  const dialog = await openExport(page);
  await review(dialog);
  const pending = page.waitForEvent('download');
  await button(dialog, 'Download HTML').click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/-player\.html$/);
  const path = testInfo.outputPath('calculator.html');
  await file.saveAs(path);

  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const requests: string[] = [];
    viewer.on('request', (request) => {
      if (/^https?:/i.test(request.url())) requests.push(request.url());
    });
    // WebKit's offline emulation also blocks the HTML file itself.
    if (browserName === 'webkit') await viewer.route(/^https?:/, (route) => route.abort());
    else await viewer.setOffline(true);
    const offline = await viewer.newPage();
    await offline.goto(pathToFileURL(path).href);
    const player = offline.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(button(player, 'Play')).toBeDisabled();
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    const { name, source } = fixture.definition;
    await sources.getByText(`${name} · v4`, { exact: true }).click();
    await expect(sources.getByLabel(`Source for ${name}`, { exact: true })).toHaveJSProperty(
      'textContent',
      source,
    );
    await button(sources, `Allow ${name}`).click();
    await calculate(player.getByRole('region', { name: 'Stage', exact: true }), player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
  }
});
