import type { CastContent, StudioEnvelope, StudioVector } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioMediaAssetV1 } from '../../src/studio/media-definition';

// The global script draws the route. Frame scripts light each stop. The
// crossing uses a Score soundtrack, the film has independent transport.
export function scoreEffectsMovie(media: StudioMediaAssetV1[]): StudioEnvelope {
  const video = media.find((item) => item.kind === 'video')!;
  const music = media.find((item) => item.kind === 'audio' && item.durationMs === 6000)!;
  const id = () => crypto.randomUUID();
  const { studio, graph, add, place, block } = interactiveExample('Mot fyren', 'Vid kajen', {
    widthPx: 624,
    heightPx: 408,
    background: '#102E42',
  });
  const [port] = studio.scenes;
  const route = { id: id(), name: 'Sjökort', frameCount: 90 };
  const arrival = { id: id(), name: 'På sundet', frameCount: 1800 };
  studio.scenes.push(route, arrival);
  studio.mediaAssets = [video, music];
  const musicId = id();
  studio.cast.push({
    id: musicId,
    name: 'Skymning',
    content: { kind: 'media', assetId: music.id },
  });
  studio.markers = studio.scenes.map(({ id: sceneId, name }) => ({
    id: id(),
    sceneId,
    name,
    frame: 0,
  }));
  const [home, map, film] = studio.markers;
  studio.cues = [
    { id: id(), sceneId: port.id, frame: 0, action: { kind: 'wait', signal: 'depart' } },
    { id: id(), sceneId: route.id, frame: 89, action: { kind: 'goto', markerId: film.id } },
    { id: id(), sceneId: arrival.id, frame: 0, action: { kind: 'wait', signal: 'return' } },
  ];
  studio.transitionPoints = [
    { id: id(), sceneId: route.id, kind: 'fadeIn', frame: 0, durationFrames: 15 },
  ];
  studio.tempoPoints = [{ id: id(), sceneId: route.id, frame: 0, rate: 1.25 }];
  studio.audioClips = [
    {
      id: id(),
      sceneId: route.id,
      name: 'Sjökortets musik',
      castId: musicId,
      firstFrame: 0,
      endFrame: 90,
      volume: 0.65,
    },
  ];
  const cream = '#FFF1D1',
    coral = '#FF9368',
    sea = '#247583',
    mint = '#99DAD0',
    navy = '#102E42';
  function title(text: string, fontSizePx = 18, color = cream): CastContent {
    return {
      kind: 'text',
      text,
      style: {
        color,
        fontSizePx,
        background: 'transparent',
        fontWeight: 'bold',
        textAlign: 'left',
      },
    };
  }
  function circle(name: string, x: number, y: number, d: number, fill: string) {
    return add(
      name,
      { kind: 'shape', shape: 'ellipse', style: { fill, stroke: fill, strokeWidthPx: 0 } },
      x,
      y,
      d,
      d,
    );
  }
  function solid(
    points: number[][],
    color: string,
    widthPx: number,
    heightPx: number,
  ): StudioVector {
    return {
      kind: 'vector',
      intrinsicSize: { widthPx, heightPx },
      fill: { kind: 'solid', color },
      stroke: color,
      strokeWidthPx: 0,
      paths: [{ closed: true, vertices: points.map(([x, y]) => ({ x, y })) }],
    };
  }
  const go = (text: string, markerId: string, x: number, w: number) =>
    add(text, { kind: 'button', text, action: { kind: 'goto', markerId } }, x, 339, w, 42);
  const reuse = (name: string, original: string, x: number, y: number, w: number, h: number) =>
    place(name, studio.sprites.find((s) => s.id === original)!.castId, x, y, w, h);
  const series = add(
    'Serie',
    title('S K Ä R G Å R D S B I O    /    0 7', 13, coral),
    14,
    11,
    330,
    43,
  );
  const stops = ['KAJ', 'RUTT', 'FILM'].map((name, i) =>
    add(
      name,
      {
        kind: 'text',
        text: name,
        style: {
          fontSizePx: 13,
          fontWeight: 'bold',
          background: 'transparent',
          color: mint,
          textAlign: 'center',
        },
      },
      [5, 69, 135][i],
      348,
      64,
      51,
    ),
  );
  add('Omslag', title('Mot fyren', 48), 14, 79, 320, 93);
  add('Ingress', title('En kvällstur över sundet', 20, mint), 14, 158, 326, 52);
  circle('Sol', 356, 54, 208, coral);
  block('Hav', sea, 24, 235, 576, 69);
  for (const [x, y, w] of [
    [333, 245, 174],
    [392, 256, 147],
    [362, 268, 131],
    [401, 280, 104],
    [418, 292, 64],
    [56, 257, 65],
    [227, 278, 70],
  ])
    block('Glitter ' + y, mint, x, y, w, 2);
  const tower = add(
    'Fyr',
    solid(
      [
        [0, 132],
        [15, 20],
        [9, 20],
        [42, 0],
        [75, 20],
        [69, 20],
        [84, 132],
      ],
      cream,
      84,
      132,
    ),
    420,
    105,
    84,
    132,
  );
  block('Lanternin', navy, 431, 125, 62, 24);
  block('Sken', '#FFE16B', 449, 128, 26, 17);
  block('Dörr', navy, 451, 208, 18, 29);
  const roof = add(
    'Fyrtak',
    solid(
      [
        [0, 26],
        [46, 0],
        [92, 26],
      ],
      navy,
      92,
      26,
    ),
    416,
    99,
    92,
    26,
  );
  go('Se rutten', map.id, 435, 165);
  const firstRoute = studio.channels.length;
  reuse('Serie på sjökortet', series, 14, 11, 330, 43);
  stops.forEach((s, i) => reuse('Rutt ' + i, s, [5, 69, 135][i], 348, 64, 51));
  add('Rutt', title('Från kajen till fyren', 29), 14, 51, 490, 62);
  block('Farled', sea, 24, 119, 576, 185);
  block('Led', mint, 69, 219, 480, 3);
  for (let i = 0; i < 5; i++) circle('Prick ' + i, 63 + 120 * i, 214, 13, cream);
  reuse('Fyr på kartan', tower, 530, 142, 38, 60);
  reuse('Tak på kartan', roof, 528, 139, 42, 12);
  add('Kaj', title('Kaj 4', 15), 36, 236, 108, 44);
  add('Ö', title('Fyrön', 15), 506, 236, 94, 44);
  const craft = add(
    'Färja',
    solid(
      [
        [0, 19],
        [15, 19],
        [15, 9],
        [24, 9],
        [24, 0],
        [32, 0],
        [32, 9],
        [46, 9],
        [46, 19],
        [63, 19],
        [54, 34],
        [12, 34],
      ],
      coral,
      63,
      34,
    ),
    38,
    180,
    63,
    34,
  );
  const span = studio.spans.find((s) => s.spriteId === craft)!;
  studio.tracks = [
    {
      id: id(),
      spanId: span.id,
      property: 'position',
      keyframes: [
        { id: id(), frame: 0, value: { xPx: 38, yPx: 180 } },
        { id: id(), frame: 86, value: { xPx: 518, yPx: 180 } },
      ],
    },
  ];
  go('Visa filmen', film.id, 435, 165);
  const firstFilm = studio.channels.length;
  reuse('Filmserie', series, 14, 11, 330, 43);
  stops.forEach((s, i) => reuse('Film ' + i, s, [5, 69, 135][i], 348, 64, 51));
  const screen = add('Sundet', { kind: 'media', assetId: video.id }, 24, 65, 576, 240);
  const lights = {
    id: id(),
    name: 'Farled',
    version: 4,
    source: `on startMovie
  draw line "Linje" from 37, 345 to 167, 345 width 2 color "#99DAD0"
  draw ellipse "Kaj" at 31, 339 size 12, 12 color "#99DAD0"
  draw ellipse "Rutt" at 95, 339 size 12, 12 color "#99DAD0"
  draw ellipse "Film" at 161, 339 size 12, 12 color "#99DAD0"
end`,
  };
  const lamp = {
    id: id(),
    name: 'Etapp',
    version: 4,
    source: `parameter x as number
on frameEntered
  draw ellipse "Här" at x, 335 size 20, 20 color "#FF9368"
end`,
  };
  const transport = {
    id: id(),
    name: 'Filmreglage',
    version: 4,
    source: `parameter screen as text
parameter choice as text
on spriteEntered
  if choice == "Spela" then
    set movieRate of sprite screen to 1
    play sound 1 member "Skymning"
  end if
end
on spriteActivated
  if choice == "Paus" then
    set movieRate of sprite screen to 0
    pause sound 1
  end if
  if choice == "Spela" then
    set movieRate of sprite screen to 1
    resume sound 1
  end if
  if choice == "Till start" then
    set movieTime of sprite screen to 0
    set movieRate of sprite screen to 1
    play sound 1 member "Skymning"
  end if
end
on spriteExited
  if choice == "Spela" then
    stop sound 1
  end if
end`,
  };
  studio.movieBehaviors = [{ id: id(), definitionId: lights.id, enabled: true, parameters: {} }];
  studio.frameBehaviors = studio.scenes.map(({ id: sceneId }, i) => ({
    id: id(),
    sceneId,
    frame: 0,
    definitionId: lamp.id,
    enabled: true,
    parameters: { x: [27, 91, 157][i] },
  }));
  studio.behaviorInstances = ['Spela', 'Paus', 'Till start'].map((text, i) => ({
    id: id(),
    definitionId: transport.id,
    enabled: true,
    spriteId: add(text, { kind: 'button', text }, 212 + i * 96, 339, 90, 42),
    parameters: { screen, choice: text },
  }));
  go('Till kajen', home.id, 500, 100);
  for (const [index, channel] of studio.channels.entries()) {
    const scene = index < firstRoute ? port : index < firstFilm ? route : arrival;
    channel.sceneId = scene.id;
    studio.spans[index].endFrame = scene.frameCount;
  }
  graph.diagram.settings.behaviors = { definitions: [lights, lamp, transport], bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
