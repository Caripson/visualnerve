import { randomUUID } from 'node:crypto';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

const text =
  'One|Two|😀\nThis long line should wrap at different places in these two fields.\n\nBlue sky\nRed sea\nNorth pier';
function fixture(): StudioEnvelope {
  const { graph, studio, add } = interactiveExample('Reading room', 'Notes', {
    widthPx: 620,
    heightPx: 270,
    background: '#f3f5f2',
  });
  const field = {
    kind: 'text',
    editable: true,
    text,
    style: { fontSizePx: 20, color: '#163e44', textAlign: 'left' },
  } as const;
  add('Plain', field, 24, 94, 212, 125);
  add(
    'Formatted',
    {
      ...field,
      runs: [
        {
          start: text.indexOf('ort'),
          end: text.indexOf('h pier'),
          fontSizePx: 28,
          fontWeight: 'bold',
          color: '#19786c',
        },
      ],
    },
    260,
    94,
    330,
    125,
  );
  studio.cast.push({
    id: randomUUID(),
    name: 'Status',
    content: { kind: 'text', text: 'Ready' },
  });
  const definition = {
    id: randomUUID(),
    name: 'Read',
    version: 4,
    source: `property hits as number = 0
on startMovie
  set itemDelimiter to "|"
  place sprite 1 from member "Status" at 24, 18 size 300, 58
end

on moviePointer
  if event.phase == "up" then
    set hits to hits + 1
    set text of sprite 1 to concat(asText(hits), concat(" ", concat(asText(mouseLine()), concat("/", asText(mouseItem())))))
    if mouseChar() > 0 then
      select mouseWord
    end if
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

const top = (field: Locator) => field.evaluate((el) => el.scrollTop);
const selected = (field: Locator) =>
  field.evaluate((el) =>
    el instanceof HTMLTextAreaElement
      ? el.value.slice(el.selectionStart, el.selectionEnd)
      : el.ownerDocument.getSelection()?.toString(),
  );

async function exercise(stage: Locator, controls: Locator) {
  const first = stage.getByRole('textbox', { name: 'Plain', exact: true });
  const second = stage.getByRole('textbox', { name: 'Formatted', exact: true });
  const status = stage.locator('[data-runtime-channel="1"]');
  await button(controls, 'Play').click();
  await expect(status).toHaveText('Ready');
  let hits = 0;
  const offsets = [];
  for (const field of [first, second]) {
    await expect(field).toBeEditable();
    await field.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => top(field)).toBeGreaterThan(30);
    const target = await field.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const left = parseFloat(style.paddingLeft);
      const bottom = parseFloat(style.paddingBottom);
      const scale = box.height / (el as HTMLElement).offsetHeight;
      return {
        x: box.left + (left + 22) * scale,
        y: box.bottom - (bottom + 15) * scale,
        blank: box.left + (left + 154) * scale,
      };
    });
    const mouse = field.page().mouse;
    await mouse.click(target.blank, target.y);
    await expect(status).toHaveText(++hits + ' 0/0');
    // Clicking an already selected word must leave the script in control.
    for (let click = 0; click < 2; click++) {
      await mouse.click(target.x, target.y);
      await expect(status).toHaveText(++hits + ' 6/3');
      await expect.poll(() => selected(field)).toBe('North');
    }
    offsets.push(await top(field));
  }
  expect(offsets[0]).toBeGreaterThan(offsets[1]);
  await button(controls, 'Pause').click();
  const previews = stage.locator('[data-stage-field-preview]');
  await expect(previews).toHaveCount(2);
  for (const [i, offset] of offsets.entries())
    await expect.poll(() => top(previews.nth(i))).toBeCloseTo(offset, -1);
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Play').click();
  for (const [i, field] of [first, second].entries()) {
    await expect.poll(() => top(field)).toBe(offsets[i]);
    await field.press('x');
    await expect
      .poll(() =>
        field.evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : el.textContent)),
      )
      .toBe(text.replace('North', 'x'));
  }
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Reset').click();
  await button(controls, 'Play').click();
  for (const field of [first, second]) await expect.poll(() => top(field)).toBe(0);
  await button(controls, 'Pause').click();
}

test('selects the same scrolled words in plain and formatted fields in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await checkImportedMovie(page, browser, fixture(), exercise);
});
