import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';

export const proofSource = `on spriteActivated
  if fieldEditable(event.spriteId) == false then
    set editable of sprite to true
    set fieldFocus to event.spriteId
  end if
end

on spriteKey
  if event.phase == "down" and event.key == "Enter" then
    if event.shift then
      set editable of member to false
    else
      set editable of sprite to false
    end if
    stopEvent
  else
    pass
  end if
end`;

export function createStudioProofExample(name: string) {
  const { graph, studio, add, block, place } = interactiveExample(name, 'Copy desk', {
    widthPx: 640,
    heightPx: 304,
    background: '#f3f5f2',
  });
  graph.diagram.description =
    'Compare two headlines from the same Cast member. Click a locked title to edit it again.';
  const ink = '#173c43',
    accent = '#146859';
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
  block('Top rule', accent, 28, 21, 584, 3);
  caption('Desk', 'Copy desk', 21, 33, 240, 26);
  caption('Edition', 'PROOF SHEET    /    01', 419, 33, 201, 15, accent);
  caption('Draft label', 'A    DRAFT', 21, 85, 275, 15, accent);
  caption('Proof label', 'B    PROOF', 325, 85, 275, 15, accent);
  block('Draft paper', '#ffffff', 28, 128, 280, 66);
  block('Proof paper', '#ffffff', 332, 128, 280, 66);
  block('Draft rule', accent, 28, 194, 280, 2);
  block('Proof rule', '#99a9a8', 332, 194, 280, 2);
  const castId = crypto.randomUUID();
  studio.cast.push({
    id: castId,
    name: 'Title',
    content: {
      kind: 'text',
      text: 'Morning tide',
      editable: true,
      style: {
        fontSizePx: 26,
        fontWeight: 'bold',
        textAlign: 'left',
        color: ink,
        background: 'transparent',
      },
    },
  });
  const draft = place('Draft', castId, 34, 132, 268, 58);
  const proof = place('Proof', castId, 338, 132, 268, 58, false);
  caption('Keys', 'Enter locks one title. Shift+Enter locks both.', 21, 211, 598, 17);
  caption('Hint', 'Click a locked title to edit it again.', 21, 244, 598, 16, accent);
  const definitionId = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, version: 4, name: 'Proof controls', source: proofSource }],
    bindings: [],
  };
  studio.behaviorInstances = [draft, proof].map((spriteId) => ({
    id: crypto.randomUUID(),
    definitionId,
    spriteId,
    enabled: true,
    parameters: {},
  }));
  return withStudioProject(graph, studio);
}
