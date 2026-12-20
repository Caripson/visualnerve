import { randomUUID } from 'node:crypto';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

const text =
  'This long opening sentence wraps onto several visual lines before its first explicit break.\n\n' +
  Array.from({ length: 10 }, (_, i) => 'Island ' + (i + 1)).join('\n');
function fixture(): StudioEnvelope {
  const { graph, studio, add } = interactiveExample('Travel notes', 'Route', {
    widthPx: 620,
    heightPx: 260,
    background: '#f3f5f2',
  });
  const field = {
    kind: 'text',
    editable: true,
    text,
    style: { fontSizePx: 20, textAlign: 'left' },
  } as const;
  const first = add('Column', field, 24, 90, 196, 115);
  add(
    'Feature',
    { ...field, runs: [{ start: 0, end: 4, fontSizePx: 30, fontWeight: 'bold' }] },
    244,
    90,
    350,
    115,
  );
  studio.cast.push({ id: randomUUID(), name: 'Status', content: { kind: 'text', text: 'Ready' } });
  const definition = {
    id: randomUUID(),
    name: 'Reading controls',
    version: 4,
    source: `on startMovie
  place sprite 1 from member "Status" at 24, 18 size 300, 58
  set scrollTop of "${first}" to 7
end

on primaryKey
  if event.phase == "down" then
    if event.key == "z" then
      pass
    end if
    if event.key == "m" then
      local id as text = event.spriteId
      local rows as number = lineCount(id)
      local y as number = linePosToLocV(id, 2)
      local report as text = concat(asText(rows), concat("/", asText(pageHeight(id))))
      set report to concat(report, concat("/", asText(lineHeight(id, 1))))
      set report to concat(report, concat("/", asText(lineHeight(id, rows))))
      set report to concat(report, concat("/", asText(y)))
      set text of sprite 1 to concat(report, concat("/", asText(locVToLinePos(id, y))))
    end if
    if event.key == "i" then
      set text of sprite 1 to concat("Top ", asText(scrollTop(event.spriteId)))
    end if
    if event.key == "j" then
      scrollByLine event.spriteId, 1
    end if
    if event.key == "k" then
      scrollByLine event.spriteId, -1
    end if
    if event.key == "d" then
      scrollByPage event.spriteId, 1
    end if
    if event.key == "u" then
      scrollByPage event.spriteId, -1
    end if
    if event.key == "h" then
      set scrollTop of event.spriteId to -10
    end if
    if event.key == "e" then
      set scrollTop of event.spriteId to 8000000
    end if
    if event.key == "p" then
      set scrollTop of event.spriteId to 53
    end if
  end if
  stopEvent
end

on moviePointer
  if event.phase == "up" and mouseChar() > 0 then
    set text of sprite 1 to concat("Line ",asText(mouseLine()))
    select mouseWord
  end if
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}

const top = (field: Locator) => field.evaluate((el) => Math.round(el.scrollTop));
const selected = (field: Locator) =>
  field.evaluate((el) =>
    el instanceof HTMLTextAreaElement
      ? el.value.slice(el.selectionStart, el.selectionEnd)
      : el.ownerDocument.getSelection()?.toString(),
  );
async function exercise(stage: Locator, controls: Locator) {
  const first = stage.getByRole('textbox', { name: 'Column', exact: true });
  const second = stage.getByRole('textbox', { name: 'Feature', exact: true });
  const status = stage.locator('[data-runtime-channel="1"]');
  await button(controls, 'Play').click();
  await expect.poll(() => top(first)).toBe(7);
  const maxima = [];
  const metrics = async (field: Locator) => {
    await field.press('m');
    return status.textContent();
  };
  for (const field of [first, second]) {
    await field.focus();
    await field.press('h');
    await expect.poll(() => top(field)).toBe(0);
    const max = await field.evaluate((el) => el.scrollHeight - el.clientHeight);
    maxima.push(max);
    const line = field === first ? 28 : 42;
    await field.press('j');
    await expect.poll(() => top(field)).toBeCloseTo(line, -1);
    const one = await top(field);
    const usable = await field.evaluate((el) => {
      const css = getComputedStyle(el);
      return Math.round(
        el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom),
      );
    });
    const rows = 1 + Math.round((max + usable - one) / 28);
    expect(rows).toBeGreaterThan(text.split('\n').length);
    const expected = [rows, usable, one, 28, one, 2].join('/');
    await expect.poll(() => metrics(field)).toBe(expected);
    await field.press('k');
    await expect.poll(() => top(field)).toBe(0);
    await field.press('d');
    // 101 px of usable height fits three rows (28+28+28 or 42+28+28).
    await expect.poll(() => top(field)).toBeCloseTo(one + 56, -1);
    await field.press('u');
    await expect.poll(() => top(field)).toBe(0);
    await field.press('p');
    await expect.poll(() => top(field)).toBe(53);
    await field.hover();
    await field.page().mouse.wheel(0, 63);
    await expect.poll(() => top(field)).toBeGreaterThan(53);
    await expect
      .poll(async () => {
        await field.press('i');
        return (await status.textContent()) === 'Top ' + (await top(field));
      })
      .toBe(true);
    await field.press('e');
    await expect.poll(() => top(field)).toBe(max);
    // Pixel positions are relative to the whole text, even at the bottom.
    await field.press('i');
    await expect(status).toHaveText('Top ' + max);
    await expect.poll(() => metrics(field)).toBe(expected);
    const point = await field.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const scale = rect.width / (el as HTMLElement).offsetWidth;
      return { x: rect.left + 22 * scale, y: rect.bottom - 20 * scale };
    });
    await field.page().mouse.click(point.x, point.y);
    await expect(status).toHaveText('Line 12');
    await expect.poll(() => selected(field)).toBe('Island');
    await field.press('u');
    await expect.poll(() => top(field)).toBeLessThan(max);
    await field.press('h');
    await expect.poll(() => top(field)).toBe(0);
    expect(await selected(field)).toBe('Island');
    await field.press('p');
    await expect.poll(() => top(field)).toBe(53);
  }
  expect(maxima[0]).toBeGreaterThan(maxima[1]);
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Play').click();
  for (const field of [first, second]) {
    await expect.poll(() => top(field)).toBe(53);
    // Replace all the text, then scroll before the field has necessarily reflowed.
    await field.focus();
    await field.selectText();
    await field.press('z');
    await field.press('e');
    await expect
      .poll(() =>
        field.evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : el.textContent)),
      )
      .toBe('z');
    await expect.poll(() => top(field)).toBe(0);
    await expect
      .poll(async () => {
        await field.press('i');
        return status.textContent();
      })
      .toBe('Top 0');
    // A single short line occupies less than the available page.
    await expect.poll(() => metrics(field)).toMatch(/^1\/101\/(28|42)\/\1\/-1\/0$/);
  }
  await button(controls, 'Pause').click();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  await expect.poll(() => top(first)).toBe(7);
  await expect.poll(() => top(second)).toBe(0);
  await button(controls, 'Pause').click();
}
test('scrolls soft lines, visible pages and pixels without moving the selected word in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await checkImportedMovie(page, browser, fixture(), exercise);
});
