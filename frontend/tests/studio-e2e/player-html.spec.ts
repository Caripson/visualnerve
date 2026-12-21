import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { openWorkspace } from './fixtures';
import { button, openExport, review } from './player-preview-fixtures';

test('opens a reviewed HTML Player from a local file and plays it offline', async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  // Closing tags in user content must arrive as text in the Player, never as HTML.
  const title = 'Resa </script></title><span id="from-title">Åland</span>';
  const { graph, studio, add } = interactiveExample(title, 'Departure', {
    widthPx: 360,
    heightPx: 200,
    background: '#f7f6ec',
  });
  const sceneId = studio.scenes[0].id;
  const markerId = randomUUID();
  studio.markers = [{ id: markerId, sceneId, frame: 10, name: 'Arrival' }];
  studio.cues = [0, 10].map((frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: 'stay' },
  }));
  add(
    'Board',
    { kind: 'button', text: 'Board', action: { kind: 'goto', markerId } },
    80,
    72,
    200,
    56,
  );
  const clock = add(
    'Departure time',
    { kind: 'text', text: 'Ready', editable: true },
    12,
    12,
    330,
    42,
  );
  const definition = {
    id: randomUUID(),
    name: 'Local departure',
    version: 4,
    source: `global lastGate as number = 0

function ticket(gate as number) as text
  set amount to float(gate) * 2.5
  showLocals
  return string(amount)
end function

on spriteEntered
  startTimer
  if float(the timer) / 60 == 0.0 then
    set the randomSeed to 0
    local gate as number = random(6) + sqrt(3)
    the floatPrecision = 2
    lastGate = gate
    local fare as text = ticket(gate)
    showGlobals
    showLocals
    departure = the systemDate
    arrival = departure + 90
    duration = date(2024, 3, 1) - date("20240228")
    set fieldText of sprite to "Departure" && the long time && "Gate" && gate && "Fare" && fare && "Return" && (arrival - departure) && duration && departure.ilk
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.behaviorInstances = [
    {
      id: randomUUID(),
      spriteId: clock,
      definitionId: definition.id,
      enabled: true,
      parameters: {},
    },
  ];
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'trip.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();

  const dialog = await openExport(page);
  const html = button(dialog, 'Download HTML');
  await expect(html).toHaveCount(0);
  await review(dialog);
  await expect(button(dialog, 'Download Player package')).toBeEnabled();
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  // Cancel in the same task so authorization is still pending, even on a fast machine.
  await html.evaluate(
    (start, cancel) => {
      (start as HTMLButtonElement).click();
      (cancel as HTMLButtonElement).click();
    },
    await button(dialog, 'Cancel').elementHandle(),
  );
  await expect(dialog).toBeHidden();
  await review(await openExport(page));
  expect(downloads).toEqual([]);
  const downloading = page.waitForEvent('download');
  await html.press('Enter');
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/-player\.html$/);
  const path = testInfo.outputPath('local movie.html');
  await file.saveAs(path);
  await expect(dialog).toBeHidden();

  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const requests: string[] = [];
    const url = pathToFileURL(path).href;
    viewer.on('request', (request) => {
      if (/^(https?|file):/i.test(request.url()) && request.url() !== url)
        requests.push(request.url());
    });
    // WebKit's offline emulation also blocks reading local files.
    if (browserName === 'webkit') await viewer.route(/^https?:/, (route) => route.abort());
    else await viewer.setOffline(true);
    const offline = await viewer.newPage();
    await offline.goto(url);
    const player = offline.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
    await expect(offline.locator('#from-title')).toHaveCount(0);
    await expect(offline.getByLabel('Open Player package', { exact: true })).toHaveCount(0);
    const play = button(player, 'Play');
    await expect(play).toBeDisabled();
    const sources = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await sources.getByText(`${definition.name} · v4`, { exact: true }).click();
    await expect(
      sources.getByLabel(`Source for ${definition.name}`, { exact: true }),
    ).toHaveJSProperty('textContent', definition.source);
    await button(sources, `Allow ${definition.name}`).click();
    await play.click();
    await expect(player.getByText('Score waiting', { exact: true })).toBeVisible();
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    await expect(stage.getByRole('region', { name: 'Stage Explore readout' })).toHaveCount(0);
    const departure = stage.getByRole('textbox', { name: 'Departure time' });
    await expect(departure).toHaveValue(/^Departure .*\d.* Gate 3 Fare 7\.50 Return 90 2 #date$/);
    const firstTrip = await departure.inputValue();
    await expect(player.getByRole('log', { name: 'Message output' })).toHaveCount(0);
    await expect(player.getByRole('textbox', { name: 'Message command' })).toHaveCount(0);
    await expect(stage.getByText('lastGate = 3')).toHaveCount(0);
    await button(stage, 'Board').click();
    await expect(player.getByText('Live frame 10', { exact: true })).toBeVisible();
    await button(player, 'Reset').click();
    await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
    await play.click();
    await expect(departure).toHaveValue(firstTrip);
    expect(requests).toEqual([]);
    expect(downloads).toEqual([file.suggestedFilename()]);
  } finally {
    await viewer.close();
  }
});
