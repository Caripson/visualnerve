import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { openWorkspace } from './fixtures';
import { button, windowMenu } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

async function openMessageExample(
  page: Page,
  graph: StudioEnvelope['graph'],
  definitions: { name: string; source: string }[],
) {
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'message.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const panel = (name: string) => page.getByRole('region', { name: name + ' panel', exact: true });
  const cast = panel('Cast');
  const code = panel('Code');
  for (const { name, source } of definitions) {
    if (!(await cast.getByRole('list', { name: 'Behavior definitions' }).isVisible()))
      await cast.getByText(`Behaviors (${definitions.length})`, { exact: true }).click();
    await button(cast, 'Open in Code · ' + name).click();
    await button(code, 'Review saved source').click();
    const review = code.getByRole('group', { name: 'Review ' + name, exact: true });
    expect(await review.locator('code').textContent()).toBe(source);
    await button(review, 'Allow saved source').click();
    await expect(button(code, 'Revoke execution trust')).toBeVisible();
    await button(code, 'Close Code panel').click();
  }
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const message = panel('Message');
  return { controls, message };
}

test('shows put output from movie and frame scripts in Message after playback starts', async ({
  page,
}) => {
  const { graph, studio } = interactiveExample('Message example', 'Opening', {
    widthPx: 420,
    heightPx: 240,
    background: '#f7f6ec',
  });
  const sceneId = studio.scenes[0].id;
  const movie = {
    id: randomUUID(),
    name: 'Movie welcome',
    version: 4,
    source: `on startMovie
  put "Hej"
  put the floatPrecision
  put 7 / 2
  put float(7) / 2
  put float("7") / 2
  the floatPrecision = -3
  put floatP(float(7))
  put integer(-2.5)
  put the timer
  put (7).float + 0.5
  put sin(PI / 2)
  put 7 mod 4
  put floatP(sqrt(3.0))
  the randomSeed = 42
  put random(6)
  put the long date
  put the long time
end`,
  };
  const frame = {
    id: randomUUID(),
    name: 'Frame greeting',
    version: 4,
    source: `on frameEntered
  put event.frame
  put concat("Score ", string(the frame))
  put "Välkommen"
  put the randomSeed
  put the floatPrecision
  put sqrt(3.0)
  set the floatPrecision to 0
  put sqrt(3.0)
  the floatPrecision = -3
end`,
  };
  const definitions = [movie, frame];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: movie.id, enabled: true, parameters: {} },
  ];
  studio.frameBehaviors = [
    { id: randomUUID(), definitionId: frame.id, enabled: true, parameters: {}, sceneId, frame: 10 },
  ];
  studio.cues = [
    { id: randomUUID(), sceneId, frame: 10, action: { kind: 'wait', signal: 'finish' } },
  ];
  graph.diagram.settings.studio = studio;
  const { controls, message } = await openMessageExample(page, graph, definitions);
  await expect(message).toBeHidden();
  const beforePlay = await page.evaluate(() => Date.now());
  await button(controls, 'Play').click();
  await expect(controls.getByText('Waiting for finish', { exact: true })).toBeVisible();
  await button(controls, 'Pause').click();
  // Match a single local instant, including when playback starts across midnight.
  const openings = await page.evaluate((start) => {
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
    const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
    const end = Date.now();
    const pairs = [];
    for (let ms = Math.floor(start / 1000) * 1000; ms <= end; ms += 1000)
      pairs.push([date.format(ms), time.format(ms)]);
    return pairs;
  }, beforePlay);
  await windowMenu(page).click();
  await button(page, 'Open Message').click();

  const log = message.getByRole('log', { name: 'Message output', exact: true });
  const values = log.locator('pre');
  const greeting = ['10', 'Score 10', 'Välkommen', '2469239359', '-3', '1.732', '2'];
  const opening = [
    'Hej',
    '4',
    '3.5000',
    '3.5000',
    '3.5000',
    'true',
    '-3',
    '0',
    '7.5',
    '1',
    '3',
    'true',
    '4',
  ];
  await expect(values).toHaveCount(opening.length + 2 + greeting.length);
  const clock = (await values.allTextContents()).slice(opening.length, opening.length + 2);
  expect(openings).toContainEqual(clock);
  const expected = [...opening, ...clock, ...greeting];
  await expect(values).toHaveText(expected);
  await expect(log).toContainText(movie.name);
  await expect(log).toContainText(frame.name);
  await expect(log).toContainText('Frame 10');
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(values).toHaveText(expected);

  const downloading = page.waitForEvent('download');
  await button(message, 'Save message log').click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/\.txt$/);
  const text = await readFile((await file.path())!, 'utf8');
  expect(text.split(/\r?\n/).filter((_, index) => index % 2)).toEqual(expected);

  // Compare both exports without overwriting the host's clipboard.
  const copied = await page.evaluateHandle(() => {
    let value = '';
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          value = text;
        },
      },
    });
    return () => value;
  });
  await button(message, 'Copy messages').click();
  await expect(message.getByRole('status')).toContainText('Copied.');
  expect(await copied.evaluate((read) => read())).toBe(text);

  await button(message, 'Clear messages').click();
  await expect(values).toHaveCount(0);
  await expect(button(message, 'Save message log')).toBeDisabled();
  // Clearing affects the view only. Revisiting the same frame produces new entries.
  await button(controls, 'Step forward').click();
  await expect(controls.getByText('Live frame 11', { exact: true })).toBeVisible();
  await button(controls, 'Step backward').click();
  await expect(values).toHaveText(greeting);
});

test('Message separates traced statements from put, saves named logs and preserves frame visits on replay', async ({
  page,
}) => {
  const { graph, studio, block } = interactiveExample('Message trace', 'Opening', {
    widthPx: 420,
    heightPx: 240,
    background: '#f7f6ec',
  });
  block('Title card', '#1a735a', 10, 10, 250, 50);
  const sceneId = studio.scenes[0].id;
  const movie = {
    id: randomUUID(),
    name: 'Watch Cast',
    version: 4,
    source: `on startMovie
  the traceLoad = 1
end`,
  };
  const frame = {
    id: randomUUID(),
    name: 'Repeat title',
    version: 4,
    source: `on frameEntered
  the traceLogFile = "Run.txt"
  the trace = TRUE
  put event.arrivalOrdinal
  the trace = FALSE
  the traceLogFile = EMPTY
  put "Outside the log"
end
on exitFrame
  if event.arrivalOrdinal < 3 then
    go to the frame
  end if
end`,
  };
  const definitions = [movie, frame];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: movie.id, enabled: true, parameters: {} },
  ];
  studio.frameBehaviors = [
    { id: randomUUID(), definitionId: frame.id, enabled: true, parameters: {}, sceneId, frame: 0 },
  ];
  studio.cues = [
    { id: randomUUID(), sceneId, frame: 1, action: { kind: 'wait', signal: 'finish' } },
  ];
  graph.diagram.settings.studio = studio;
  const { controls, message } = await openMessageExample(page, graph, definitions);
  const downloads: string[] = [];
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  await button(controls, 'Play').click();
  await expect(controls.getByText('Waiting for finish', { exact: true })).toBeVisible();
  await button(controls, 'Pause').click();
  await windowMenu(page).click();
  await button(page, 'Open Message').click();
  const log = message.getByRole('log', { name: 'Message output' });
  await expect(log.getByText('Cast load', { exact: true })).toHaveCount(1);
  await expect(log.locator('pre').filter({ hasText: 'Title card' })).toHaveCount(1);
  await expect(log.getByText('Trace', { exact: true })).toHaveCount(6);
  await expect(log.getByText('Put', { exact: true })).toHaveCount(6);
  for (const visit of [1, 2, 3]) {
    const rows = log
      .locator(':scope > div')
      .filter({ hasText: `frameEntered · Frame 0 · Visit ${visit} · Tick` });
    await expect(rows.locator('pre')).toHaveText([
      'put event.arrivalOrdinal',
      String(visit),
      'the trace = FALSE',
      'Outside the log',
    ]);
  }
  const before = await log.textContent();
  await button(message, 'Save trace log').press('F4');
  await expect(message).toBeHidden();
  await page.keyboard.press('F4');
  await expect(log).toBeVisible();
  expect(await log.textContent()).toBe(before);
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  expect(await log.textContent()).toBe(before);
  await expect(message.getByRole('combobox', { name: 'Trace log file' })).toHaveValue('Run.txt');
  expect(downloads).toEqual([]);
  const downloading = page.waitForEvent('download');
  await button(message, 'Save trace log').click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe('Run.txt');
  const text = await readFile((await file.path())!, 'utf8');
  expect(text.split(/\r?\n/).filter((_, index) => index % 2)).toEqual(
    [1, 2, 3].flatMap((visit) => ['put event.arrivalOrdinal', String(visit), 'the trace = FALSE']),
  );
  expect(text).not.toContain('Outside the log');
  await button(controls, 'Stop run').click();
  await expect(message.getByText(/^Last run · /)).toBeVisible();
  await expect(button(message, 'Save trace log')).toBeEnabled();
});

test('Message evaluates a local command against paused movie globals and keeps playback intact', async ({
  page,
}) => {
  const { graph, studio } = interactiveExample('Console example', 'Opening', {
    widthPx: 420,
    heightPx: 240,
    background: '#ffffff',
  });
  const movie = {
    id: randomUUID(),
    name: 'Scoreboard',
    version: 4,
    source: `global points as number = 0
function score(n as number) as number
  local bonus as number = n + 4
  showLocals
  return bonus
end function
on startMovie
  points = score(7)
  showGlobals
  put the time
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [movie], bindings: [] };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: movie.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  const { controls, message } = await openMessageExample(page, graph, [movie]);
  await windowMenu(page).click();
  await button(page, 'Open Message').click();
  const prompt = message.getByRole('textbox', { name: 'Message command' });
  const consoleLog = message.getByRole('log', { name: 'Console output' });
  const runLog = message.getByRole('log', { name: 'Message output' });
  const values = consoleLog.locator('pre');
  const submit = async (code: string, key = 'Enter') => {
    await prompt.fill(code);
    await prompt.press(key);
  };
  await submit('set points to 99');
  await prompt.fill('total = 1');
  await prompt.press('End');
  await prompt.press('Shift+Enter');
  await prompt.pressSequentially('put total + 2');
  await prompt.press('Control+Enter');
  await expect(values).toHaveText(['3']);
  await prompt.fill('put total');
  await prompt.press('F4');
  await expect(message).toBeHidden();
  await page.keyboard.press('F4');
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue('put total');
  await prompt.press('ArrowUp');
  await expect(prompt).toHaveValue('set points to 99');
  await prompt.press('ArrowDown');
  await expect(prompt).toHaveValue('put total');
  await prompt.press('Enter');
  await expect(values).toHaveText(['3', '1']);
  await button(controls, 'Play').click();
  await expect(controls.getByText('Waiting for finish', { exact: true })).toBeVisible();
  await button(controls, 'Pause').click();
  await button(message, 'Run log').click();
  await expect(runLog.locator('pre')).toHaveCount(4);
  const rows = await runLog.locator('pre').allTextContents();
  expect(rows.slice(0, 3)).toEqual(['n = 7', 'bonus = 11', 'points = 11']);
  await button(message, 'Console').click();
  await submit('showGlobals\nput the time\nput the frame');
  await expect(values).toHaveText(['3', '1', 'points = 11', 'total = 1', rows[3], '0']);
  await submit('points = 22');
  await expect(consoleLog).toContainText('read-only');
  await submit('total = points\nput 1 / 0');
  await expect(consoleLog).toContainText('Line 2:9');
  await expect(prompt).toHaveValue('total = points\nput 1 / 0');
  await submit('points + total');
  await expect(values.last()).toHaveText('12');
  await button(message, 'Clear console history').click();
  await submit('showGlobals');
  await expect(values).toHaveText(['points = 11', 'total = 1']);
  await submit('draw ellipse "Test" at 0, 0 size 40, 40 color "#222222"');
  await expect(consoleLog).toContainText('Preview only');
  await button(message, 'Run log').click();
  await expect(runLog.locator('pre')).toHaveText(rows);
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(runLog.locator('pre')).toHaveText(rows);
  await button(controls, 'Stop run').click();
  await button(message, 'Console').click();
  await submit('points');
  await expect(values.last()).toHaveText('99');
  await button(message, 'Reset console').click();
  await submit('showGlobals');
  await expect(values).toHaveCount(0);
  await expect(consoleLog).toContainText('OK');
});
