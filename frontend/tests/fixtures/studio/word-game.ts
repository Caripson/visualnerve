import { randomUUID } from 'node:crypto';
import type { StudioEnvelope } from '../../../src/studio/document';
import { interactiveExample } from '../../../src/studio/interactive-example';

// One Cast field accepts guesses. The other reacts to clicks and owns the sorted list.
export function wordGame() {
  const { graph, studio, add, block } = interactiveExample('Ordjakten', 'Tre ord', {
    widthPx: 900,
    heightPx: 506,
    background: '#F6F1E4',
  });
  const ink = '#152C45',
    paper = '#FFFDF7',
    green = '#006555',
    mint = '#C4EDDA',
    gold = '#FBC456';
  function label(
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    height: number,
    size: number,
    color = ink,
    bold = false,
    center = false,
  ) {
    return add(
      name,
      {
        kind: 'text',
        text,
        style: {
          background: 'transparent',
          color,
          fontSizePx: size,
          fontWeight: bold ? 'bold' : 'normal',
          textAlign: center ? 'center' : 'left',
        },
      },
      x,
      y,
      width,
      height,
    );
  }
  block('Masthead', ink, 0, 0, 900, 78);
  label('Title', 'Ordjakten', 32, 9, 408, 60, 37, paper, true);
  label('Goal', '3 ORD   /   3 BOKSTÄVER', 571, 17, 309, 42, 18, mint, true, true);
  label('Letters', 'BOKSTÄVER', 33, 99, 336, 38, 16, green, true);
  for (const [i, letter] of [...'KLOS'].entries()) {
    const x = 42 + i * 100;
    block('Shadow ' + letter, ink, x + 4, 152, 86, 94);
    block('Tile ' + letter, gold, x, 147, 86, 94);
    label('Letter ' + letter, letter, x, 149, 86, 86, 48, ink, true, true);
  }
  block('Divider', '#C9C5B9', 466, 112, 2, 146);
  label('Hints', 'LEDTRÅDAR', 498, 99, 350, 38, 16, green, true);
  for (const [i, hint] of ['Lyser på himlen', 'Sitter på foten', 'Drar ett tåg'].entries()) {
    const y = 141 + i * 39;
    label('Number ' + i, '0' + (i + 1), 497, y, 55, 39, 16, green, true);
    label('Clue ' + i, hint, 550, y, 320, 39, 22);
  }
  block('Play area', ink, 0, 287, 900, 219);
  label('Prompt', '1    SKRIV ETT ORD', 33, 302, 290, 39, 16, mint, true);
  label('Submit', '2    KLICKA HÄR FÖR ATT SVARA', 321, 302, 525, 39, 16, mint, true);
  const answer = add(
    'Svar',
    {
      kind: 'text',
      text: '',
      editable: true,
      style: {
        fontSizePx: 30,
        color: ink,
        background: paper,
        fontWeight: 'bold',
        textAlign: 'center',
      },
    },
    41,
    351,
    257,
    82,
  );
  const spriteId = add(
    'Resultat',
    {
      kind: 'text',
      text: 'Kontrollera ordet',
      editable: false,
      style: {
        fontSizePx: 27,
        color: paper,
        background: green,
        fontWeight: 'bold',
        textAlign: 'center',
      },
    },
    327,
    351,
    532,
    82,
  );
  label(
    'Reset',
    'När du hittat alla tre orden kan du klicka på resultatet för en ny omgång.',
    33,
    446,
    834,
    43,
    19,
    paper,
  );
  const definition = {
    id: randomUUID(),
    name: 'Samla ord',
    version: 4,
    source: `parameter answer as text
property found as list of symbol = []

on spriteActivated
  if count(found) == 3 then
    found = []
    put "Spela igen" into fieldText(event.spriteId)
  else
    local guess as text = upper(fieldText(answer))
    local choices as list of text = ["SOL", "SKO", "LOK"]
    if getPos(choices, guess) == 0 then
      put "Försök igen" into fieldText(event.spriteId)
    else
      local token as symbol = symbol(guess)
      if found.getPos(token) > 0 then
        put "Redan hittat" into fieldText(event.spriteId)
      else
        if found.count == 0 then
          sort found
        end if
        add found, token
        local score as text = string(found[1])
        if found.count >= 2 then
          put "  ·  " & string(found[2]) after score
        end if
        if found.count == 3 then
          put "  ·  " & string(found[3]) after score
          put "Alla rätt!    " before score
        end if
        put score into fieldText(event.spriteId)
      end if
    end if
  end if
  put found
end`,
  };
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  studio.behaviorInstances = [
    {
      id: randomUUID(),
      definitionId: definition.id,
      enabled: true,
      spriteId,
      parameters: { answer },
    },
  ];
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definition, spriteId };
}
