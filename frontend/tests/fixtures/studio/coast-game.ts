import { randomUUID } from 'node:crypto';
import type { StudioEnvelope } from '../../../src/studio/document';
import { interactiveExample } from '../../../src/studio/interactive-example';
import { artwork, oval, path } from '../../../src/studio/example-vector';

export function coastGame() {
  const ink = '#102E41',
    paper = '#FFFDF5',
    mint = '#BEE2D7';
  const { graph, studio, add, block } = interactiveExample('Kustjakten', 'Tre gåtor', {
    widthPx: 900,
    heightPx: 506,
    background: paper,
  });
  function label(
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    height: number,
    fontSizePx: number,
    color = ink,
    bold = false,
  ) {
    add(
      name,
      {
        kind: 'text',
        text,
        style: {
          background: 'transparent',
          color,
          fontSizePx,
          fontWeight: bold ? 'bold' : 'normal',
          textAlign: 'left',
        },
      },
      x,
      y,
      width,
      height,
    );
  }
  // Each layer can be opened as an editable vector in Cast.
  function layer(name: string, fill: string, ...paths: ReturnType<typeof path>[]) {
    add(name, artwork(paths, fill, 0, fill, 900, 307), 0, 0, 900, 307);
  }
  block('Sky', '#F6E8C9', 0, 0, 900, 307);
  layer('Solen', '#F4B643', oval(692, 126, 87));
  layer('Ljus', '#FFF9E8', path(true, [664, 81], [358, 39], [355, 117], [664, 97]));
  layer(
    'Öar',
    '#80B6AF',
    path(
      true,
      [0, 226],
      [30, 206],
      [106, 190],
      [155, 201],
      [202, 197],
      [245, 213],
      [343, 211],
      [403, 189],
      [458, 191],
      [506, 178],
      [613, 207],
      [735, 197],
      [829, 172],
      [900, 189],
      [900, 269],
      [0, 269],
    ),
  );
  block('Hav', '#458F97', 0, 221, 900, 86);
  layer(
    'Klippor',
    ink,
    path(
      true,
      [470, 269],
      [505, 252],
      [548, 246],
      [573, 226],
      [609, 208],
      [650, 202],
      [739, 198],
      [767, 226],
      [798, 232],
      [834, 253],
      [900, 262],
      [900, 281],
    ),
  );
  layer('Fyrtorn', paper, path(true, [651, 104], [694, 104], [706, 219], [639, 219]));
  layer(
    'Bårder',
    '#CC4B2D',
    path(true, [649, 125], [696, 125], [699, 152], [646, 152]),
    path(true, [644, 176], [701, 176], [704, 202], [641, 202]),
  );
  layer(
    'Lanternin',
    ink,
    path(true, [643, 77], [672, 54], [702, 77]),
    path(true, [642, 101], [703, 101], [703, 109], [642, 109]),
  );
  block('Lykta', paper, 653, 77, 39, 24);
  for (const x of [651, 670, 690]) block('Spröjs ' + x, ink, x, 77, 4, 24);
  block('Fönster', ink, 670, 135, 6, 9);
  block('Dörr', ink, 665, 189, 14, 30);
  layer(
    'Segel',
    paper,
    path(true, [366, 222], [408, 160], [408, 222]),
    path(true, [416, 179], [448, 222], [416, 222]),
  );
  layer('Skrov', ink, path(true, [355, 228], [457, 228], [440, 242], [370, 242]));
  layer(
    'Dyning',
    '#1C6677',
    path(
      true,
      [0, 258],
      [109, 246, 41, 0],
      [263, 266, 48, 0],
      [507, 258, 64, 0],
      [766, 271, 84, 0],
      [900, 254],
      [900, 307],
      [0, 307],
    ),
  );
  layer(
    'Skum',
    '#BEE2D7',
    path(true, [61, 272], [190, 271], [127, 275]),
    path(true, [256, 235], [354, 235], [292, 239]),
    path(true, [411, 283], [563, 284], [498, 288]),
    path(true, [775, 278], [871, 277], [806, 281]),
  );
  for (const [x, y, w] of [
    [491, 97, 19],
    [529, 70, 14],
    [824, 122, 16],
  ]) {
    layer('Mås ' + x, ink, path(true, [x - w, y - 5], [x, y + 1], [x + w, y - 8], [x, y + 6]));
  }
  label('Eyebrow', 'TRE GÅTOR    /    10 POÄNG PER SVAR', 32, 24, 433, 40, 16, '#97501C', true);
  label('Titel', 'Kustjakten', 29, 57, 427, 89, 61, ink, true);
  label('Undertext', 'Läs gåtan och skriv ett ord.', 33, 137, 436, 47, 22);
  block('Svarspanel', ink, 0, 307, 900, 199);
  label('Prompt', '1    SKRIV DITT SVAR', 28, 317, 242, 38, 16, mint, true);
  label('Submit', '2    KLICKA PÅ GÅTAN FÖR ATT SVARA', 259, 317, 593, 38, 16, mint, true);
  const answer = add(
    'Svar',
    {
      kind: 'text',
      text: '',
      editable: true,
      style: {
        fontSizePx: 28,
        color: ink,
        background: paper,
        fontWeight: 'bold',
        textAlign: 'center',
      },
    },
    36,
    364,
    211,
    74,
  );
  const spriteId = add(
    'Resultat',
    {
      kind: 'text',
      text: '0 p    ·    Jag lyser för fartyg i mörkret.',
      editable: false,
      style: {
        fontSizePx: 22,
        color: ink,
        background: '#FAC35C',
        fontWeight: 'bold',
        textAlign: 'center',
      },
    },
    266,
    364,
    598,
    74,
  );
  label(
    'Reset',
    'Markera ditt förra svar och skriv ett nytt. Efter tre rätt kan du spela igen.',
    28,
    448,
    850,
    42,
    18,
    paper,
  );

  const definition = {
    id: randomUUID(),
    name: 'Loggbok',
    version: 4,
    source: `parameter answer as text
property game as propList = [#turn:1,#points:0,#bag:[],#stops:[[#hint:"Jag lyser för fartyg i mörkret.",#word:"FYR"],[#hint:"Jag fångar vinden på båten.",#word:"SEGEL"],[#hint:"Jag håller båten på plats.",#word:"ANKARE"]]]

on spriteActivated
  local status as text = ""
  if game.turn > game.stops.count then
    game.turn = 1
    game.points = 0
    game.bag = []
  else
    local guess as text = upper(fieldText(answer))
    if guess == game.stops[game.turn].word then
      game.bag.append(symbol(guess))
      game.points = game.points + 10
      game.turn = game.turn + 1
    else
      status = "Igen!    "
    end if
  end if
  if game.turn > game.stops.count then
    put "Alla rätt!    " & game.points & " p    ·    Spela igen" into fieldText(event.spriteId)
  else
    put status & game.points & " p    ·    " & game.stops[game.turn].hint into fieldText(event.spriteId)
  end if
  put game.bag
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
