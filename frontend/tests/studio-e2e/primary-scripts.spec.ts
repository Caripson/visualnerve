import { randomUUID } from 'node:crypto';
import { expect, test, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';
import { stageMouse } from './stage-mouse';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10_000 });

// The startup script selects callbacks from a separate reviewed movie script.
const scripts = [
  {
    name: 'Setup',
    source: `on startMovie
  place sprite 1 from member "Label" at 30, 180 size 360, 40
  place sprite 2 from member "Label" at 30, 230 size 360, 40
  set mouseDownScript to "tap"
  set keyDownScript to "capture"
  set keyUpScript to "report"
end
on primaryPointer "tap"
  set mouseDownScript to "grab"
  set mouseUpScript to "drop"
end`,
  },
  {
    name: 'Routes',
    source: `property prefix as text = ""
on primaryPointer "grab"
  set prefix to concat(event.handler, " > ")
  set mouseDownScript to "lock"
  pass
end
on primaryPointer "lock"
  set text of sprite 1 to event.handler
  set mouseDownScript to "primaryPointer"
end
on primaryPointer "drop"
  set text of sprite 1 to concat(event.handler, event.phase)
  if event.phase == "upOutside" then
    set mouseUpScript to ""
  end if
end
on primaryPointer
  if event.phase == "down" then
    set text of sprite 1 to "Default down"
  end if
  if event.phase == "upOutside" then
    set text of sprite 1 to "Default up"
  end if
end
on moviePointer
  if event.phase == "down" then
    set text of sprite 1 to concat(prefix, "movie")
  end if
  if event.phase == "upOutside" then
    set text of sprite 1 to "Movie up"
  end if
end
on primaryKey "capture"
  set text of sprite 2 to concat(event.handler, event.code)
  set keyDownScript to ""
end
on primaryKey "report"
  set prefix to concat(event.handler, " > ")
  pass
end
on primaryKey
  if event.phase == "down" then
    set text of sprite 2 to "Default key"
  end if
end
on movieKey
  if event.phase == "down" then
    set text of sprite 2 to concat("Movie ", event.code)
  end if
  if event.phase == "up" then
    set text of sprite 2 to concat(prefix, event.code)
  end if
end`,
  },
];

function fixture(): StudioEnvelope {
  const { graph, studio, block } = interactiveExample('Input routes', 'Board', {
    widthPx: 420,
    heightPx: 300,
    background: '#fffff0',
  });
  block('A', '#e89824', 40, 35, 115, 115);
  block('B', '#137455', 205, 35, 115, 115);
  studio.cast.push({ id: randomUUID(), name: 'Label', content: { kind: 'text', text: 'Ready' } });
  const definitions = scripts.map((script) => ({ ...script, id: randomUUID(), version: 4 }));
  studio.movieBehaviors = definitions.map(({ id }) => ({
    id: randomUUID(),
    definitionId: id,
    enabled: true,
    parameters: {},
  }));
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}

async function exercise(stage: Locator, controls: Locator) {
  const page = stage.page();
  const pointer = stage.locator('[data-runtime-channel="1"]');
  const key = stage.locator('[data-runtime-channel="2"]');
  await button(controls, 'Play').click();
  await expect(pointer).toHaveText('Ready');
  const move = await stageMouse(page, stage, 420, 300);
  await move(90, 90);
  // The press arms "drop" in another script. Do not wait for a new snapshot
  // before releasing. No unnamed handler subscribes to an inside release.
  await page.mouse.down();
  await page.mouse.up();
  await expect(pointer).toHaveText('dropup');
  await page.mouse.down();
  await expect(pointer).toHaveText('grab > movie');
  await move(260, 100);
  await page.mouse.up();
  await expect(pointer).toHaveText('dropupOutside');

  // The press switched its own handler. The release detached only its slot.
  await page.mouse.down();
  await expect(pointer).toHaveText('lock');
  await move(90, 90);
  await page.mouse.up();
  await expect(pointer).toHaveText('Movie up');

  // Keep the Stage key held through a click on a pointer-only sprite.
  await expect(page.locator('[data-stage-key-target=""]')).toBeFocused();
  await page.keyboard.down('j');
  await expect(key).toHaveText('captureKeyJ');
  await page.mouse.down();
  await expect(pointer).toHaveText('Default down');
  await move(260, 100);
  await page.mouse.up();
  await expect(pointer).toHaveText('Movie up');
  await page.keyboard.up('j');
  await expect(key).toHaveText('report > KeyJ');

  // A disconnected key down reaches the movie even with a default primary.
  // Key up remains routed through the named primary on both presses.
  await page.keyboard.down('k');
  await expect(key).toHaveText('Movie KeyK');
  await page.keyboard.up('k');
  await expect(key).toHaveText('report > KeyK');
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await expect(pointer).toHaveText('Movie up');
  await expect(key).toHaveText('report > KeyK');
}

test('switches primary mouse and key handlers independently in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  await checkImportedMovie(page, browser, fixture(), exercise);
});
