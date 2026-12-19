import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';

export const digitsOnlySource = `parameter nextField as text
property accepted as text = ""

on spriteKey
  if event.phase == "up" then
    set accepted to fieldText(event.spriteId)
    pass
  end if
  if event.key == "Enter" then
    set fieldFocus to nextField
    stopEvent
  end if
  if event.key == "Backspace" then
    pass
  end if
  if event.key == "Delete" then
    pass
  end if
  if contains("0123456789", event.key) then
    pass
  end if
  stopEvent
end`;

export function createStudioFieldExample(name: string) {
  const { graph, studio, add, block } = interactiveExample(name, 'Destination', {
    widthPx: 560,
    heightPx: 280,
    background: '#fffdf8',
  });
  graph.diagram.description =
    'Enter a numeric postal code, then press Tab or Enter to type a city. Inspect the accepted value on key release.';
  const label = (
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    size: number,
    color = '#153c42',
  ) =>
    add(
      name,
      {
        kind: 'text',
        text,
        style: {
          fontSizePx: size,
          fontWeight: 'bold',
          color,
          textAlign: 'left',
          background: 'transparent',
        },
      },
      x,
      y,
      width,
      Math.max(42, Math.ceil(size * 1.5) + 18),
    );
  const field = (name: string, x: number, width: number) =>
    add(
      name,
      {
        kind: 'text',
        text: '',
        editable: true,
        autoTab: true,
        style: { fontSizePx: 21, color: '#153c42', textAlign: 'left' },
      },
      x,
      132,
      width,
      56,
    );
  block('Top rule', '#147665', 0, 0, 560, 7);
  label('Heading', 'Parcel label', 18, 15, 290, 26);
  label('Region', 'DESTINATION', 397, 23, 154, 15, '#147665');
  block('Divider', '#a4beb4', 24, 81, 512, 2);
  label('Postal code label', 'Postal code', 17, 88, 176, 15);
  label('City label', 'City', 209, 88, 320, 15);
  const postalCode = field('Postal code', 24, 176);
  const city = field('City', 216, 320);
  label('Instructions', 'Type digits, then press Tab or Enter to move to City.', 17, 207, 526, 15);
  const definitionId = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id: definitionId, version: 4, name: 'Digits only', source: digitsOnlySource }],
    bindings: [],
  };
  studio.behaviorInstances = [
    {
      id: crypto.randomUUID(),
      definitionId,
      spriteId: postalCode,
      enabled: true,
      parameters: { nextField: city },
    },
  ];
  return withStudioProject(graph, studio);
}
