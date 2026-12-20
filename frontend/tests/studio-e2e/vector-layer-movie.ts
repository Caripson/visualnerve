import type { CastContent, StudioEnvelope, StudioVector } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

// One Cast drawing, two saved sprites and a small live copy across the flight line.
const source = `parameter leftWing as text
parameter rightWing as text
on startMovie
  hold score
  place sprite 1 from member "Vinge" at 546, 10 size 38, 45
  draw line "Flyglinje" from 462, 33 to 599, 33 width 6 color "#F5E9CD"
  set directToStage of sprite rightWing to true
  set directToStage of sprite 1 to spriteDirectToStage(rightWing)
  draw rectangle "Val" at 414, 388 size 186, 4 color "#FFAE65"
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and event.y >= 339 and event.y <= 392 then
    if event.x >= 24 and event.x <= 210 then
      set directToStage of sprite leftWing to true
      set directToStage of sprite rightWing to false
      draw rectangle "Val" at 24, 388 size 186, 4 color "#FFAE65"
    end if
    if event.x >= 219 and event.x <= 405 then
      set directToStage of sprite leftWing to false
      set directToStage of sprite rightWing to false
      draw rectangle "Val" at 219, 388 size 186, 4 color "#FFAE65"
    end if
    if event.x >= 414 and event.x <= 600 then
      set directToStage of sprite leftWing to false
      set directToStage of sprite rightWing to true
      draw rectangle "Val" at 414, 388 size 186, 4 color "#FFAE65"
    end if
    set directToStage of sprite 1 to spriteDirectToStage(rightWing)
  end if
end`;

export function vectorLayerMovie(): StudioEnvelope {
  const { studio, graph, add, place, block } = interactiveExample('Vingparet', 'Flygblad', {
    widthPx: 624,
    heightPx: 414,
    background: '#102E3D',
  });
  delete studio.cues;
  const wing: StudioVector = {
    kind: 'vector',
    intrinsicSize: { widthPx: 190, heightPx: 224 },
    fill: { kind: 'solid', color: '#FF9755' },
    stroke: '#FF9755',
    strokeWidthPx: 0,
    paths: [
      {
        closed: true,
        vertices: [
          { x: 1, y: 1, out: { x: 62, y: 49 } },
          { x: 189, y: 141, in: { x: -7, y: -87 }, out: { x: -6, y: 36 } },
          { x: 146, y: 222, in: { x: 40, y: -3 }, out: { x: -25, y: 2 } },
          { x: 78, y: 169, in: { x: 12, y: 34 }, out: { x: 22, y: 13 } },
          { x: 143, y: 182, in: { x: -22, y: 3 }, out: { x: -50, y: -10 } },
          { x: 38, y: 107, in: { x: 13, y: 38 }, out: { x: 29, y: 19 } },
          { x: 118, y: 132, in: { x: -22, y: -2 }, out: { x: -58, y: -25 } },
          { x: 16, y: 65, in: { x: 26, y: 39 }, out: { x: 23, y: 16 } },
          { x: 98, y: 92, in: { x: -33, y: -5 }, out: { x: -68, y: -29 } },
        ],
      },
    ],
  };
  const leftWing = add('Vinge', wing, 65, 76, 190, 224);
  const rightWing = place('Höger vinge', studio.cast[0].id, 369, 76, 190, 224);
  studio.sprites[1].transform.flipH = true;
  for (const sprite of studio.sprites) {
    sprite.opacity = 0.55;
    sprite.ink = { kind: 'blend' };
  }
  function label(
    text: string,
    fontSizePx: number,
    color: string,
    background = 'transparent',
  ): CastContent {
    return {
      kind: 'text',
      text,
      style: { fontSizePx, color, background, fontWeight: 'bold', textAlign: 'center' },
    };
  }
  block('Markering', '#FF9755', 24, 18, 5, 28);
  add('Namn', label('Vingparet', 25, '#F5E9CD'), 34, 5, 140, 55);
  add('Serie', label('V E K T O R    /    0 6', 13, '#FFAE65'), 229, 11, 166, 43);
  block('Rubrikband', '#F5E9CD', 24, 164, 576, 54);
  add('Titel', label('F L Y G', 22, '#102E3D'), 255, 164, 114, 54);
  add('Vänster', label('Vänster framför', 16, '#102E3D', '#9EDBD1'), 24, 339, 186, 43);
  add('Båda', label('Båda bakom', 16, '#102E3D', '#9EDBD1'), 219, 339, 186, 43);
  add('Höger', label('Höger framför', 16, '#102E3D', '#9EDBD1'), 414, 339, 186, 43);
  const definition = { id: crypto.randomUUID(), name: 'Flygledare', version: 4, source };
  studio.movieBehaviors = [
    {
      id: crypto.randomUUID(),
      definitionId: definition.id,
      enabled: true,
      parameters: { leftWing, rightWing },
    },
  ];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
