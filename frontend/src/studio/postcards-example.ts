import { blankGraph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  emptyStudioProject,
  type CastContent,
  type Scene,
  type StudioVectorFill,
} from './document';

const source = `parameter target as text

on castPointer
  if event.phase == "up" and event.button == "primary" then
    go to marker target
  end if
end`;

const uuid = () => crypto.randomUUID();
const paper = '#fff8e9';
const ink = '#143a4a';
const coral = '#eb5538';
const cream = '#fff1be';

const gradient = (start: string, end: string): StudioVectorFill => ({
  kind: 'linear',
  start,
  end,
  angle: 90,
  spread: 100,
  cycles: 1,
  offsetX: 0,
  offsetY: 0,
});

export function createStudioPostcardsExample(name: string) {
  const graph = blankGraph(name, 'freeform');
  graph.diagram.description =
    'Release a button to turn the card. The two buttons use one Cast script with different destination markers.';
  const definitionId = uuid();
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, name: 'Turn card', version: 4, source }],
    bindings: [],
  };
  const studio = emptyStudioProject();
  const harbour = { id: uuid(), name: 'Harbour', frameCount: 900 };
  const headland = { id: uuid(), name: 'Headland', frameCount: 900 };
  studio.scenes.push(harbour, headland);
  studio.markers = studio.scenes.map(({ id, name }) => ({
    id: uuid(),
    name,
    sceneId: id,
    frame: 0,
  }));
  studio.stageFrame = { widthPx: 640, heightPx: 390, background: paper };
  studio.castBehaviors = [];

  function card(scene: Scene) {
    function place(
      label: string,
      content: CastContent,
      xPx: number,
      yPx: number,
      widthPx: number,
      heightPx: number,
    ) {
      const castId = uuid(),
        channelId = uuid(),
        spriteId = uuid();
      studio.cast.push({ id: castId, name: label, content });
      studio.sprites.push({
        id: spriteId,
        name: label,
        castId,
        opacity: 1,
        transform: { xPx, yPx, widthPx, heightPx, rotationRad: 0 },
      });
      studio.channels.push({ id: channelId, sceneId: scene.id, name: label });
      studio.spans.push({
        id: uuid(),
        channelId,
        spriteId,
        firstFrame: 0,
        endFrame: scene.frameCount,
      });
      return castId;
    }

    // Use tightly bounded Cast shapes so individual layers remain easy to edit.
    function layer(label: string, fill: StudioVectorFill | string, ...paths: number[][]) {
      const points = paths.flat();
      const xs = points.filter((_, i) => i % 2 === 0);
      const ys = points.filter((_, i) => i % 2 === 1);
      const x = Math.min(...xs),
        y = Math.min(...ys);
      const widthPx = Math.max(...xs) - x,
        heightPx = Math.max(...ys) - y;
      place(
        label,
        {
          kind: 'vector',
          intrinsicSize: { widthPx, heightPx },
          fill: typeof fill === 'string' ? { kind: 'solid', color: fill } : fill,
          stroke: ink,
          strokeWidthPx: 0,
          paths: paths.map((points) => ({
            closed: true,
            vertices: Array.from({ length: points.length / 2 }, (_, i) => ({
              x: points[i * 2] - x,
              y: points[i * 2 + 1] - y,
            })),
          })),
        },
        x,
        y,
        widthPx,
        heightPx,
      );
    }

    function caption(text: string, y: number, size: number, color: string) {
      place(
        text,
        {
          kind: 'text',
          text,
          style: {
            fontWeight: 'bold',
            fontSizePx: size,
            color,
            textAlign: 'left',
            background: 'transparent',
          },
        },
        20,
        y,
        400,
        size * 1.5 + 16,
      );
    }

    const morning = scene === harbour;
    const target = studio.markers![morning ? 1 : 0].id;
    const label = morning ? 'Visit headland' : 'Visit harbour';
    // Both buttons retain their native marker for keyboard activation.
    const castId = place(
      label,
      { kind: 'button', text: label, action: { kind: 'goto', markerId: target } },
      442,
      316,
      176,
      48,
    );
    studio.castBehaviors!.push({
      id: uuid(),
      castId,
      definitionId,
      enabled: true,
      parameters: { target },
    });
    if (morning) layer('Caption paper', paper, [16, 288, 426, 288, 426, 390, 16, 390]);
    caption(morning ? '01   /   MORNING' : '02   /   TWILIGHT', 291, 13, '#ae3b26');
    caption(scene.name, 322, 32, ink);
    layer(
      scene.name + ' sky',
      morning ? gradient('#67c8ca', '#ffe8af') : gradient('#423565', '#ef9180'),
      [16, 16, 624, 16, 624, 288, 16, 288],
    );
    place(
      morning ? 'Sun' : 'Moon',
      {
        kind: 'shape',
        shape: 'ellipse',
        style: { fill: morning ? coral : cream, stroke: ink, strokeWidthPx: 0 },
      },
      morning ? 426 : 142,
      49,
      88,
      88,
    );
    return layer;
  }

  const dawn = card(harbour);
  dawn(
    'Eastern isles',
    '#499e9f',
    [16, 122, 128, 165, 203, 145, 312, 196, 16, 196],
    [367, 193, 545, 124, 624, 147, 624, 195],
  );
  dawn(
    'Breakwater',
    '#216477',
    [16, 161, 142, 188, 270, 180, 312, 197, 16, 197],
    [392, 198, 528, 168, 624, 162, 624, 198],
  );
  dawn('Morning tide', gradient('#229b9d', '#12647b'), [16, 190, 624, 190, 624, 288, 16, 288]);
  dawn(
    'Sun glitter',
    '#ffdb91',
    [404, 198, 521, 198, 504, 202, 421, 202],
    [454, 213, 557, 213, 531, 217, 443, 217],
    [412, 232, 470, 232, 463, 236, 401, 236],
  );
  dawn(
    'Waves',
    '#68cdcb',
    [37, 215, 169, 215, 139, 220, 67, 220],
    [486, 261, 608, 261, 567, 266, 463, 266],
    [171, 259, 335, 259, 312, 264, 151, 264],
  );
  dawn(
    'Sailboat',
    ink,
    [191, 222, 412, 222, 381, 244, 216, 244],
    [303, 55, 308, 55, 308, 223, 303, 223],
  );
  dawn('Mainsail', paper, [297, 64, 297, 211, 197, 211]);
  dawn('Jib and pennant', coral, [315, 98, 390, 211, 315, 211], [308, 55, 354, 65, 308, 75]);
  dawn('Gulls', ink, [86, 67, 107, 75, 129, 67, 107, 81], [133, 49, 149, 55, 166, 49, 149, 60]);

  // Build initially shows all placements. Put the opening illustration on top.
  const front = studio.sprites.splice(0);
  const dusk = card(headland);
  dusk(
    'Western isles',
    '#69577d',
    [16, 164, 92, 145, 194, 187, 276, 162, 352, 183, 352, 200, 16, 200],
  );
  dusk('Evening tide', gradient('#406684', '#243955'), [16, 184, 624, 184, 624, 288, 16, 288]);
  dusk(
    'Moonlight',
    '#ffc99a',
    [149, 191, 224, 191, 201, 195, 139, 195],
    [172, 203, 246, 203, 217, 207, 162, 207],
    [132, 219, 206, 219, 186, 223, 119, 223],
    [174, 239, 213, 239, 199, 244, 154, 244],
  );
  dusk('Light beam', cream, [461, 101, 271, 99, 271, 75]);
  dusk('Watchtower', paper, [451, 108, 481, 108, 497, 192, 435, 192]);
  dusk(
    'Tower stripes',
    coral,
    [442, 153, 490, 153, 493, 167, 439, 167],
    [448, 121, 484, 121, 487, 135, 445, 135],
  );
  dusk(
    'Lantern',
    '#242646',
    [438, 107, 494, 107, 494, 114, 438, 114],
    [450, 94, 466, 79, 482, 94],
    [451, 93, 455, 93, 455, 108, 451, 108],
    [477, 93, 481, 93, 481, 108, 477, 108],
  );
  dusk('Lantern glow', cream, [455, 94, 477, 94, 477, 107, 455, 107]);
  dusk(
    'North cape',
    '#163349',
    [260, 288, 308, 252, 385, 228, 416, 179, 501, 174, 562, 207, 624, 180, 624, 288],
  );
  dusk(
    'Rock face',
    '#394866',
    [416, 179, 458, 176, 410, 218, 419, 231, 342, 274, 370, 240, 385, 228],
  );

  studio.sprites.push(...front);
  return withStudioProject(graph, studio);
}
