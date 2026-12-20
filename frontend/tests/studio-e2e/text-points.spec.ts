import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { interactiveExample } from '../../src/studio/interactive-example';
import { checkImportedMovie } from './movie-example';
import { button } from './player-preview-fixtures';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });
test('queries Cast links and letters at fixed points on a rotated scrolling field in Studio and Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  const { graph, studio, add } = interactiveExample('Harbour', 'Map', {
    widthPx: 520,
    heightPx: 290,
    background: '#f7f8f6',
  });
  const plain = add(
    'Caption',
    {
      kind: 'text',
      text: 'Map',
      style: { fontSizePx: 20, textAlign: 'center' },
      runs: [{ start: 0, end: 3, link: 'Guide' }],
    },
    30,
    60,
    160,
    40,
  );
  const field = add(
    'Stops',
    {
      kind: 'text',
      text: 'Wave\nSail\nLight\nMoon\nStar\nSea',
      style: { fontSizePx: 20, textAlign: 'left' },
      editable: true,
      runs: [{ start: 5, end: 9, link: 'Pier' }],
    },
    260,
    80,
    180,
    100,
  );
  studio.sprites[1].transform.rotationRad = Math.PI / 2;
  studio.cast.push({ id: randomUUID(), name: 'Status', content: { kind: 'text', text: 'Ready' } });
  const definition = {
    id: randomUUID(),
    name: 'Read a map',
    version: 4,
    source: `on startMovie
 place sprite 1 from member "Status" at 16, 236 size 480, 40
end

on primaryKey
 if event.phase == "down" then
  local id as text = "${field}"
  if event.key == "s" then
    scrollByLine id, 1
  end if
  if event.key == "p" then
    local p as point = point(380,54)
    local target as text = pointToLink("${plain}",point(110,80))
    local a as number = pointToChar(id,p)
    local b as number = locToCharPos(id,point(14,20))
    if locV(charPosToLoc(id,b)) <= scrollTop(id) then
      set b to -2
    end if
    local c as number = pointToChar(id,point(380,170))
    local row as number = pointToParagraph(id,p)
    local title as text = concat(target, concat("/",pointToLink(id,p)))
    set title to concat(title, concat("/",asText(a)))
    set title to concat(title, concat("/",asText(b)))
    set title to concat(title, concat("/",asText(c)))
    set text of sprite 1 to concat(title, concat("/",asText(row)))
  end if
 end if
 stopEvent
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: definition.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  await checkImportedMovie(
    page,
    browser,
    { format: 'visual-nerve-studio', formatVersion: 1, graph },
    async (stage, controls) => {
      await button(controls, 'Play').click();
      const field = stage.getByRole('textbox', { name: 'Stops', exact: true });
      const status = stage.locator('[data-runtime-channel="1"]');
      await expect(field).toBeEditable();
      await expect(stage.getByRole('textbox')).toHaveCount(1);
      await field.focus();
      await expect
        .poll(async () => {
          await field.press('p');
          return status.textContent();
        })
        .toBe('Guide//1/1/-1/1');
      await field.press('s');
      await expect.poll(() => field.evaluate((el) => Math.round(el.scrollTop))).toBe(28);
      await field.press('p');
      await expect(status).toHaveText('Guide/Pier/6/6/-1/2');
      await button(controls, 'Pause').click();
      await button(controls, 'Verify replay').click();
      await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
    },
  );
});
