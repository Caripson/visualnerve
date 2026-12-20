import { randomUUID } from 'node:crypto';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

function fixture(): StudioEnvelope {
  const { graph, studio, add } = interactiveExample('Copy desk', 'Notes', {
    widthPx: 600,
    heightPx: 260,
    background: '#f3f5f2',
  });
  const field = {
    kind: 'text',
    editable: true,
    text: 'North',
    style: { fontSizePx: 24, color: '#163e44' },
  } as const;
  add('Plain', field, 32, 104, 245, 84);
  add(
    'Formatted',
    { ...field, runs: [{ start: 0, end: 3, fontWeight: 'bold', color: '#19786c' }] },
    320,
    104,
    245,
    84,
  );
  studio.cast.push({
    id: randomUUID(),
    name: 'Status',
    content: { kind: 'text', text: 'Clipboard on' },
  });
  const definition = {
    id: randomUUID(),
    name: 'Clipboard',
    version: 4,
    source: `on startMovie
  place sprite 1 from member "Status" at 32, 24 size 300, 58
end

on primaryKey
  if event.key == "Enter" and event.shift then
    if event.phase == "down" and event.repeat == false then
      if editShortCutsEnabled() then
        set editShortCutsEnabled to false
        set text of sprite 1 to "Clipboard off"
      else
        set editShortCutsEnabled to true
        set text of sprite 1 to "Clipboard on"
      end if
    end if
    stopEvent
  else
    pass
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

// Native menu commands arrive as clipboard events with no preceding key.
// Use a private transfer object so tests never access the system clipboard.
async function command(field: Locator, kind: 'copy' | 'cut' | 'paste', physical = false) {
  return field.evaluate(
    (element, { kind, physical }) => {
      const data = new DataTransfer();
      data.setData('text/plain', 'Z');
      const event = new ClipboardEvent(kind, { bubbles: true, cancelable: true });
      let accessed = false;
      // React copies the clipboardData reference when it builds the synthetic
      // event. Observe reads and writes of the contents separately.
      const read = data.getData.bind(data);
      const write = data.setData.bind(data);
      data.getData = (format) => {
        accessed = true;
        return read(format);
      };
      data.setData = (format, value) => {
        accessed = true;
        write(format, value);
      };
      Object.defineProperty(event, 'clipboardData', { value: data });
      const code = kind[0].toUpperCase() + kind.slice(1);
      const key = { code, key: code, bubbles: true, cancelable: true };
      if (physical) element.dispatchEvent(new KeyboardEvent('keydown', key));
      element.dispatchEvent(event);
      if (physical) element.dispatchEvent(new KeyboardEvent('keyup', key));
      return { prevented: event.defaultPrevented, accessed, value: read('text/plain') };
    },
    { kind, physical },
  );
}

// An untrusted key event lets us check the browser's cancellation flag without
// actually running a system shortcut in the host desktop.
async function shortcuts(field: Locator, enabled: boolean) {
  const allowed = await field.evaluate((element) => {
    const outcome: boolean[] = [];
    for (const modifier of ['ctrlKey', 'metaKey']) {
      for (const key of ['x', 'c', 'v']) {
        const init = {
          key,
          code: 'Key' + key.toUpperCase(),
          [modifier]: true,
          bubbles: true,
          cancelable: true,
        };
        outcome.push(element.dispatchEvent(new KeyboardEvent('keydown', init)));
        element.dispatchEvent(new KeyboardEvent('keyup', init));
      }
    }
    return outcome;
  });
  expect(allowed).toEqual(Array(6).fill(enabled));
}

async function exercise(stage: Locator, controls: Locator) {
  const first = stage.getByRole('textbox', { name: 'Plain', exact: true });
  const second = stage.getByRole('textbox', { name: 'Formatted', exact: true });
  const status = stage.locator('[data-runtime-channel="1"]');
  const text = (field: Locator) =>
    field.evaluate((el) => (el instanceof HTMLTextAreaElement ? el.value : el.textContent));
  const selectLast = async (field: Locator) => {
    await field.click();
    await field.press('End');
    await field.press('Shift+ArrowLeft');
    await expect
      .poll(() =>
        field.evaluate((el) =>
          el instanceof HTMLTextAreaElement
            ? el.selectionEnd - el.selectionStart
            : window.getSelection()?.toString().length,
        ),
      )
      .toBe(1);
  };
  await button(controls, 'Play').click();
  await expect(first).toBeEditable();
  await expect(second).toBeEditable();
  await selectLast(first);
  // A handled copy supplies the selected plain value and optional formatting.
  expect(await command(first, 'copy')).toEqual({ prevented: true, accessed: true, value: 'h' });
  await first.press('Shift+Enter');
  await expect(status).toHaveText('Clipboard off');
  for (const field of [first, second]) {
    await selectLast(field);
    await shortcuts(field, false);
    for (const kind of ['copy', 'cut', 'paste'] as const) {
      expect(await command(field, kind)).toEqual({ prevented: true, accessed: false, value: 'Z' });
    }
    await expect.poll(() => text(field)).toBe('North');
    await field.press('k');
    await expect.poll(() => text(field)).toBe('Nortk');
  }
  await second.press('Shift+Enter');
  await expect(status).toHaveText('Clipboard on');
  for (const field of [first, second]) {
    await selectLast(field);
    await shortcuts(field, true);
    expect(await command(field, 'copy')).toEqual({ prevented: true, accessed: true, value: 'k' });
    expect((await command(field, 'cut', field === second)).value).toBe('k');
    await expect.poll(() => text(field)).toBe('Nort');
    await command(field, 'paste', field === second);
    await expect.poll(() => text(field)).toBe('NortZ');
  }
  await first.press('Shift+Enter');
  await expect(status).toHaveText('Clipboard off');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(status).toHaveText('Clipboard off');
  await button(controls, 'Play').click();
  for (const field of [first, second]) {
    await selectLast(field);
    expect((await command(field, 'cut')).accessed).toBe(false);
    await expect.poll(() => text(field)).toBe('NortZ');
  }
  await button(controls, 'Pause').click();
}

test('toggles cut, copy and paste across plain and formatted fields in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await checkImportedMovie(page, browser, fixture(), exercise);
});
