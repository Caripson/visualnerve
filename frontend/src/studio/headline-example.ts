import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';

export const headlineSource = `property lastWord as text = ""
property lastWeight as text = ""

on spriteEntered
  set fieldFocus to event.spriteId
  set fieldSelection of sprite to 2, 7
end

on spriteKey
  if event.phase == "down" and event.key == "Enter" then
    if event.repeat == false then
      local first as number = fieldStart(event.spriteId)
      set lastWord to selectedText(event.spriteId)
      set lastWeight to selectionStyle(event.spriteId, "fontWeight")
      if lastWord == "bright" then
        set selectedText of sprite to "quiet"
        set fieldSelection of sprite to first, first + 5
      else
        set selectedText of sprite to "bright"
        set fieldSelection of sprite to first, first + 6
      end if
    end if
    stopEvent
  else
    pass
  end if
end`;

export function createStudioHeadlineExample(name: string) {
  const { graph, studio, add, block } = interactiveExample(name, 'Morning edition', {
    widthPx: 600,
    heightPx: 290,
    background: '#fffcf4',
  });
  graph.diagram.description =
    'Change a selected word on Stage without losing the style of the headline.';
  const ink = '#153942',
    accent = '#b74317';
  function caption(
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    size: number,
    color = ink,
  ) {
    add(
      name,
      {
        kind: 'text',
        text,
        style: {
          fontSizePx: size,
          fontWeight: 'bold',
          color,
          background: 'transparent',
          textAlign: 'left',
        },
      },
      x,
      y,
      width,
      42,
    );
  }
  block('Top rule', ink, 24, 21, 552, 3);
  caption('Nameplate', 'THE MORNING POST', 17, 27, 296, 16);
  caption('Edition', 'FIRST EDITION', 430, 27, 148, 15, accent);
  block('Column rule', '#adbbb9', 24, 72, 552, 1);
  add(
    'Sun',
    {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill: '#ed9a36', stroke: '#ed9a36', strokeWidthPx: 0 },
    },
    497,
    105,
    64,
    64,
  );
  block('Horizon', ink, 480, 151, 98, 4);
  block('Wave', '#19786c', 492, 163, 74, 4);
  block('Ripple', '#19786c', 505, 175, 48, 4);
  const spriteId = add(
    'Headline',
    {
      kind: 'text',
      text: 'A quiet morning',
      editable: true,
      style: {
        fontSizePx: 36,
        fontWeight: 'normal',
        color: ink,
        background: 'transparent',
        textAlign: 'left',
      },
      runs: [
        { start: 2, end: 7, fontWeight: 'bold', fontStyle: 'italic', color: accent },
        { start: 8, end: 15, color: '#137466', fontWeight: 'bold' },
      ],
    },
    17,
    100,
    447,
    84,
  );
  block('Footer rule', '#adbbb9', 24, 205, 552, 1);
  caption('Hint', 'Press Enter to swap the selected word, or type your own.', 17, 221, 566, 16);
  const definitionId = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, version: 4, name: 'Swap word', source: headlineSource }],
    bindings: [],
  };
  studio.behaviorInstances = [
    { id: crypto.randomUUID(), definitionId, spriteId, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
