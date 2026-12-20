import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';

export const printControlsSource = `parameter draft as text
parameter useRTF as boolean

on spriteActivated
  if useRTF then
    set fieldRTF of sprite to fieldRTF(draft)
  else
    set fieldHTML of sprite to fieldHTML(draft)
  end if
end`;

const masthead = `on startMovie
  draw ellipse "Sun" at 47, 21 size 32, 32 color "#f17443"
  draw rectangle "Water" at 35, 44 size 58, 12 color "#f9f6ec"
  draw line "Horizon" from 32, 45 to 93, 45 width 4 color "#152e41"
  draw line "Wave" from 39, 54 to 85, 54 width 4 color "#12685e"
  draw line "Ripple" from 50, 63 to 74, 63 width 4 color "#12685e"
end`;

/** Two proofs share one script. Each snapshots the draft on its own activation. */
export function createStudioPrintDeskExample(name: string) {
  const ink = '#152e41',
    green = '#12685e',
    red = '#b34324';
  const { graph, studio, add, block } = interactiveExample(name, 'Edition', {
    widthPx: 730,
    heightPx: 396,
    background: '#f9f6ec',
  });
  graph.diagram.description =
    'Edit the draft and click a proof to copy its current formatting using HTML or RTF.';
  function label(
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    size: number,
    color = ink,
    right = false,
  ) {
    add(
      name,
      {
        kind: 'text',
        text,
        style: {
          fontSizePx: size,
          color,
          fontWeight: 'bold',
          background: 'transparent',
          textAlign: right ? 'right' : 'left',
        },
      },
      x,
      y,
      width,
      size + 27,
    );
  }
  label('Paper', 'The Coast', 98, 10, 320, 36);
  label('Edition', 'PRINT DESK     /     No. 08', 425, 21, 283, 15, green, true);
  block('Top rule', ink, 30, 82, 670, 3);
  label('Draft heading', '01    EDIT THE HEADLINE', 23, 92, 427, 14, green);
  const draft = add(
    'Draft',
    {
      kind: 'text',
      editable: true,
      text: 'A quiet harbour',
      style: { fontSizePx: 28, color: ink, background: '#ffffff', textAlign: 'left' },
      runs: [
        { start: 2, end: 7, fontWeight: 'bold', fontStyle: 'italic', color: red },
        { start: 8, end: 15, fontWeight: 'bold', color: green, link: 'Harbour' },
      ],
    },
    30,
    135,
    670,
    59,
  );
  block('Draft rule', green, 30, 194, 670, 2);
  const definitionId = crypto.randomUUID();
  const movieId = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [
      { id: movieId, name: 'Masthead', version: 4, source: masthead },
      { id: definitionId, name: 'Print controls', version: 4, source: printControlsSource },
    ],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: movieId, enabled: true, parameters: {} },
  ];
  studio.behaviorInstances = ['HTML', 'RTF'].map((format, index) => {
    const x = 30 + 346 * index;
    label(
      format + ' heading',
      '0' + (index + 2) + '    ' + format + ' PROOF',
      x - 7,
      207,
      300,
      14,
      green,
    );
    const spriteId = add(
      format + ' proof',
      {
        kind: 'text',
        editable: false,
        text: 'Click to print',
        style: { fontSizePx: 21, color: '#465c62', background: '#ffffff', textAlign: 'center' },
      },
      x,
      249,
      324,
      74,
    );
    block(format + ' rule', ink, x, 323, 324, 2);
    return {
      id: crypto.randomUUID(),
      definitionId,
      spriteId,
      enabled: true,
      parameters: { draft, useRTF: index === 1 },
    };
  });
  label('Hint', 'Each proof keeps its copy until you click it again.', 23, 338, 680, 16);
  return withStudioProject(graph, studio);
}
