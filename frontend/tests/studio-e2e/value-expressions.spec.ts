import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { coastGame } from '../fixtures/studio/coast-game';
import { wordGame } from '../fixtures/studio/word-game';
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

async function calculate(stage: Locator) {
  const formula = stage.getByRole('textbox', { name: 'Formula', exact: true });
  const result = stage.locator('[data-sprite-id]').filter({
    has: button(stage.page(), 'Activate Result'),
  });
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
}

function linkedCaption() {
  const { graph, studio, add, place } = interactiveExample('Map caption', 'Guide', {
    widthPx: 520,
    heightPx: 130,
    background: '#f3f5f2',
  });
  const spriteId = add(
    'Caption',
    {
      kind: 'text',
      text: 'Visit old map',
      editable: false,
      style: { textAlign: 'center', fontSizePx: 20 },
      runs: [
        { start: 0, end: 5, fontWeight: 'bold' },
        { start: 10, end: 13, fontStyle: 'italic', color: '#006666', link: 'Guide' },
      ],
    },
    10,
    35,
    240,
    60,
  );
  place('Original', studio.cast[0].id, 270, 35, 240, 60);
  const definition = {
    id: randomUUID(),
    name: 'Change caption',
    version: 4,
    source: `on spriteActivated
  if fieldText(event.spriteId) == "Visit old map" then
    delete word 2 of fieldText(event.spriteId)
    put "guide" into fieldText(event.spriteId).word[2]
  else
    if pointToLink(event.spriteId,point(155,65)) == "Guide" then
      put "Read" into word 1 of fieldText(event.spriteId)
    end if
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.behaviorInstances = [
    { id: randomUUID(), spriteId, definitionId: definition.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definition, spriteId };
}

async function editCaption(stage: Locator) {
  const activate = button(stage, 'Activate Caption');
  const current = stage
    .locator('[data-sprite-id]')
    .filter({ has: button(stage.page(), 'Activate Caption') });
  const original = stage.getByText('map', { exact: true });
  await expect(stage.getByText('map', { exact: true })).toHaveCount(2);
  await activate.click();
  await expect(current).toHaveText('Visit guide');
  const guide = current.getByText('guide', { exact: true });
  await expect(guide).toHaveCSS('font-style', 'italic');
  await expect(guide).toHaveCSS('color', 'rgb(0, 102, 102)');
  await expect(guide).toHaveCSS('text-decoration-line', 'underline');
  await activate.click();
  await expect(current).toHaveText('Read guide');
  await expect(current.getByText('Read', { exact: true })).toHaveCSS('font-weight', '700');
  await expect(original).toHaveCount(1);
  await expect(original).toHaveCSS('text-decoration-line', 'underline');
  await expect(
    stage
      .locator('[data-sprite-id]')
      .filter({ has: stage.page().getByText('map', { exact: true }) }),
  ).toHaveText('Visit old map');
}

async function playGuesses(stage: Locator, initial: string, steps: string[][]) {
  const input = stage.getByRole('textbox', { name: 'Svar', exact: true });
  const result = stage
    .locator('[data-sprite-id]')
    .filter({ has: button(stage.page(), 'Activate Resultat') });
  await expect(input).toBeEditable();
  await expect(result).toHaveText(initial);
  for (const [guess, display] of steps) {
    if (guess) {
      await input.click();
      await input.selectText();
      await input.pressSequentially(guess);
      await expect(input).toHaveValue(guess);
    }
    await button(stage, 'Activate Resultat').click();
    await expect(result).toHaveText(display);
  }
}

async function playWords(stage: Locator) {
  await playGuesses(stage, 'Kontrollera ordet', [
    ['sol', 'SOL'],
    ['SOL', 'Redan hittat'],
    ['x-y', 'Försök igen'],
    ['sko', 'SKO · SOL'],
    ['lok', 'Alla rätt! LOK · SKO · SOL'],
    ['', 'Spela igen'],
    ['sol', 'SOL'],
  ]);
}

for (const scenario of [
  {
    name: 'keeps nested game state across guesses and replay in Studio and the offline HTML Player',
    build: coastGame,
    run: (stage: Locator) =>
      playGuesses(stage, '0 p · Jag lyser för fartyg i mörkret.', [
        ['hus', 'Igen! 0 p · Jag lyser för fartyg i mörkret.'],
        ['fyr', '10 p · Jag fångar vinden på båten.'],
        ['fyr', 'Igen! 10 p · Jag fångar vinden på båten.'],
        ['segel', '20 p · Jag håller båten på plats.'],
        ['ANKARE', 'Alla rätt! 30 p · Spela igen'],
        ['', '0 p · Jag lyser för fartyg i mörkret.'],
        ['FYR', '10 p · Jag fångar vinden på båten.'],
      ]),
    sprite: 'Resultat',
  },
  {
    name: 'sorts collected words across guesses and replay in Studio and the offline HTML Player',
    build: wordGame,
    run: playWords,
    sprite: 'Resultat',
  },
  {
    name: 'evaluates typed Stage expressions and recovers after invalid input in Studio and the offline HTML Player',
    build: calculator,
    run: calculate,
    sprite: 'Result',
  },
  {
    name: 'edits linked chunks without changing the second placement in Studio and offline HTML',
    build: linkedCaption,
    run: editCaption,
    sprite: 'Caption',
  },
]) {
  test(scenario.name, async ({ page, browser, browserName }, testInfo) => {
    test.setTimeout(110_000);
    const fixture = scenario.build();
    async function verify(stage: Locator, controls: Locator) {
      await button(controls, 'Play').click();
      await scenario.run(stage);
      await button(controls, 'Pause').click();
      await button(controls, 'Verify replay').click();
      await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    }
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'movie.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(fixture.envelope)),
    });
    await expect(
      page.getByRole('heading', {
        name: fixture.envelope.graph.diagram.name,
        level: 1,
        exact: true,
      }),
    ).toBeVisible();
    await approveScriptedStageSource(page, fixture, scenario.sprite);
    const stage = page.locator('.studio-dock-stage');
    const controls = page.getByRole('region', { name: 'Score controls', exact: true });
    await button(stage, 'Preview Stage').click();
    await verify(stage, controls);
    await button(controls, 'Stop run').click();

    const dialog = await openExport(page);
    await review(dialog);
    const pending = page.waitForEvent('download');
    await button(dialog, 'Download HTML').click();
    const file = await pending;
    expect(file.suggestedFilename()).toMatch(/-player\.html$/);
    const path = testInfo.outputPath('movie.html');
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
      await verify(player.getByRole('region', { name: 'Stage', exact: true }), player);
      expect(requests).toEqual([]);
    } finally {
      await viewer.close();
    }
  });
}
