import { randomUUID } from 'node:crypto';
import type { StudioEnvelope } from '../../../src/studio/document';
import { artwork, oval, path } from '../../../src/studio/example-vector';
import { interactiveExample } from '../../../src/studio/interactive-example';

/** Three runners share one Score frame. A handoff releases exactly one visit. */
export function lapTrace() {
  const ink = '#102F38',
    paper = '#FFF8E7',
    gold = '#FFD454',
    mint = '#A7E6D0',
    coral = '#F05231';
  const { graph, studio, add, block } = interactiveExample('Fjällstafetten', 'Tre varv', {
    widthPx: 900,
    heightPx: 506,
    background: '#FCE9C5',
  });
  const sceneId = studio.scenes[0].id;
  const start = randomUUID();
  graph.diagram.description =
    'Spring tre varv med Liv, Sam och Lo. Följ varven i Window → Message och spara Stafetten.txt.';
  function layer(name: string, fill: string, ...paths: ReturnType<typeof path>[]) {
    add(name, artwork(paths, fill, 0, fill, 900, 292), 0, 0, 900, 292);
  }
  function label(
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    height: number,
    size: number,
    color: string,
    field?: 'result' | 'button',
  ) {
    return add(
      name,
      {
        kind: 'text',
        text,
        ...(field && { editable: false }),
        style: {
          fontSizePx: size,
          fontWeight: 'bold',
          textAlign: field === 'button' ? 'center' : 'left',
          color,
          background: field === 'button' ? gold : 'transparent',
        },
      },
      x,
      y,
      width,
      height,
    );
  }

  // A cut-paper mountain poster, with editable silhouettes and a runner in mid-stride.
  layer('Solen', '#FFB341', oval(706, 119, 100));
  layer(
    'Vindstråk',
    paper,
    path(true, [468, 99], [572, 94], [649, 99]),
    path(true, [766, 62], [825, 57], [888, 62]),
    path(true, [378, 140], [505, 132], [565, 140]),
  );
  layer(
    'Fjäll',
    '#79B8B2',
    path(
      true,
      [0, 201],
      [117, 153],
      [190, 179],
      [317, 131],
      [395, 166],
      [542, 75],
      [699, 176],
      [762, 151],
      [817, 111],
      [900, 158],
      [900, 292],
      [0, 292],
    ),
  );
  layer(
    'Snöfält',
    paper,
    path(
      true,
      [455, 129],
      [542, 75],
      [626, 129],
      [558, 108],
      [541, 119],
      [531, 98],
      [503, 124],
      [493, 117],
    ),
    path(true, [774, 142], [817, 111], [871, 142], [816, 127], [803, 138], [805, 131]),
    path(true, [274, 147], [317, 131], [361, 151], [323, 143], [303, 150], [306, 142]),
  );
  layer(
    'Fjällsjön',
    '#3F9093',
    path(
      true,
      [0, 193],
      [146, 166],
      [282, 206],
      [483, 142],
      [657, 204],
      [795, 179],
      [900, 142],
      [900, 292],
      [0, 292],
    ),
  );
  layer(
    'Kvällsljus',
    '#A4DBCC',
    path(true, [0, 222], [401, 222], [125, 238], [271, 243], [42, 266], [0, 266]),
    path(true, [278, 232], [468, 229], [398, 234]),
    path(true, [570, 215], [849, 211], [731, 220]),
  );
  const pine = (x: number, h: number) =>
    path(true, [x, 275 - h], [x + 0.19 * h, 275], [x - 0.19 * h, 275]);
  layer(
    'Granar',
    '#195B60',
    pine(32, 115),
    pine(63, 79),
    pine(83, 90),
    pine(121, 48),
    pine(401, 65),
    pine(422, 48),
    pine(444, 80),
    pine(475, 46),
    pine(798, 68),
    pine(824, 110),
    pine(856, 83),
    pine(884, 147),
  );
  layer(
    'Stig',
    ink,
    path(
      true,
      [0, 243],
      [180, 267],
      [360, 244],
      [568, 230],
      [766, 249],
      [900, 236],
      [900, 292],
      [0, 292],
    ),
  );
  layer(
    'Streck i gruset',
    '#55968C',
    path(true, [412, 259], [633, 244], [544, 255]),
    path(true, [642, 271], [856, 253], [728, 270]),
  );
  layer(
    'Löparens bortre arm och ben',
    '#224959',
    path(true, [647, 89], [588, 108], [556, 149], [565, 157], [599, 126], [642, 118]),
    path(true, [640, 169], [567, 209], [490, 170], [496, 158], [562, 181], [610, 148]),
  );
  layer(
    'Löparens steg',
    ink,
    path(true, [611, 145], [647, 146], [709, 162], [739, 238], [724, 241], [684, 186], [600, 179]),
    path(
      true,
      [683, 73],
      [657, 98],
      [625, 100],
      [652, 76],
      [666, 50],
      [693, 34],
      [713, 45],
      [709, 65],
    ),
  );
  layer(
    'Ansikte och arm',
    '#B75229',
    path(
      true,
      [681, 65],
      [708, 57],
      [712, 67],
      [719, 72],
      [712, 74],
      [708, 85],
      [696, 83],
      [685, 103],
      [663, 92],
    ),
    path(true, [667, 95], [704, 131], [744, 98], [754, 107], [709, 155], [662, 128]),
  );
  layer(
    'Tröja och skor',
    coral,
    path(true, [594, 152], [641, 90], [670, 85], [691, 98], [678, 127], [658, 119], [650, 165]),
    path(true, [491, 152], [504, 162], [492, 179], [471, 193], [464, 189]),
    path(true, [721, 234], [739, 230], [766, 244], [767, 250], [720, 245]),
  );
  layer(
    'Pannband och nummerlapp',
    paper,
    path(true, [665, 50], [712, 47], [713, 57], [663, 58]),
    path(true, [636, 108], [678, 118], [663, 142], [622, 132]),
    path(true, [717, 244], [767, 249], [767, 253], [717, 249]),
  );
  layer('Stafettpinne', gold, path(true, [733, 74], [742, 70], [771, 128], [761, 131]));
  layer('Grepp', ink, oval(751, 103, 10, 9), oval(562, 152, 8, 7));
  label('Distans', '3 VARV    ×    3,5 KM', 30, 14, 380, 42, 18, '#12605D');
  label('Titel', 'Fjällstafetten', 26, 44, 483, 87, 56, ink);

  block('Resultattavla', ink, 0, 289, 900, 217);
  const firstResult = '0 av 3 varv    ·    0,0 km';
  const firstButton = 'Spring med Liv';
  const board = label('Lagets resultat', firstResult, 31, 293, 505, 63, 33, paper, 'result');
  block('Bana', '#517980', 55, 375, 450, 6);
  for (const [i, name] of ['Start', '3,5 km', '7,0 km', '10,5 km'].entries()) {
    const x = 55 + 150 * i;
    add(
      'Kontroll ' + i,
      { kind: 'shape', shape: 'ellipse', style: { fill: i ? mint : gold, strokeWidthPx: 0 } },
      x - 8,
      370,
      16,
      16,
    );
    label('Etapp ' + i, name, x - (i ? 40 : 26), 391, 102, 39, 17, mint);
  }
  block('Knappskugga', '#AC5930', 563, 322, 300, 78);
  const spriteId = label('Stafettpinne – växla', firstButton, 557, 316, 300, 78, 25, ink, 'button');
  block('Avdelare', '#396068', 39, 439, 822, 1);
  label('Instruktion', 'Klicka en gång för varje varv.', 31, 449, 485, 43, 19, paper);
  label('Laget', 'Liv    →    Sam    →    Lo', 646, 449, 245, 43, 18, mint);

  // Keep the frame waiting for a real activation, including on each return.
  studio.scenes[0].frameCount = 2;
  for (const span of studio.spans) span.endFrame = 2;
  studio.markers = [{ id: start, sceneId, name: 'Start', frame: 0 }];
  studio.cues = ['varv', 'mål'].map((signal, frame) => ({
    id: randomUUID(),
    sceneId,
    frame,
    action: { kind: 'wait', signal },
  }));
  const frameScript = {
    id: randomUUID(),
    version: 4,
    name: 'Varvloggen',
    source: `global varv as number = 0

on framePrepared
  the traceLoad = 1
  the floatPrecision = 1
end

on frameEntered
  the traceLogFile = "Stafetten.txt"
  put "Start för varv " & (varv + 1)
end

on exitFrame
  the trace = TRUE
  if varv < 3 then
    go to the frame
  end if
  the trace = FALSE
  if varv == 3 then
    put "Laget är i mål!"
    the traceLogFile = EMPTY
  end if
end`,
  };
  const relay = {
    id: randomUUID(),
    version: 4,
    name: 'Växlingen',
    source: `parameter tavla as text
parameter start as text
global varv as number = 0
property senaste as number = 0

on spriteActivated
  if event.frame == 1 then
    varv = 0
    erase drawing "Sträcka"
    erase drawing "Här"
    send "resultat" to sprite tavla with "${firstResult}"
    put "${firstButton}" into fieldText(event.spriteId)
    go to marker start
  else
    if senaste != event.arrivalOrdinal and varv < 3 then
      senaste = event.arrivalOrdinal
      the trace = TRUE
      varv = varv + 1
      km = varv * (float(7) / 2)
      put km into distans
      put "," into distans.char[distans.length - 1]
      rad = varv & " av 3 varv    ·    " & distans & " km"
      put rad
      the trace = FALSE
      send "resultat" to sprite tavla with rad
      val = ["Växla till Sam", "Växla till Lo", "Spring igen"]
      put val[varv] into fieldText(event.spriteId)
      x = 55 + 150 * varv
      draw line "Sträcka" from 55, 378 to x, 378 width 6 color "${gold}"
      draw ellipse "Här" at x - 12, 366 size 24, 24 color "${gold}"
      signal score "varv"
    end if
  end if
end`,
  };
  const display = {
    id: randomUUID(),
    version: 4,
    name: 'Resultattavlan',
    source: `on spriteMessage
  if event.message == "resultat" then
    put event.textValue into fieldText(event.spriteId)
  end if
end`,
  };
  const definitions = [frameScript, relay, display];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  studio.frameBehaviors = [
    {
      id: randomUUID(),
      sceneId,
      frame: 0,
      definitionId: frameScript.id,
      enabled: true,
      parameters: {},
    },
  ];
  studio.behaviorInstances = [
    {
      id: randomUUID(),
      spriteId,
      definitionId: relay.id,
      enabled: true,
      parameters: { tavla: board, start },
    },
    { id: randomUUID(), spriteId: board, definitionId: display.id, enabled: true, parameters: {} },
  ];
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definitions };
}
