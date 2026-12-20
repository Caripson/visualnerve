import type { StudioEnvelope, StudioPanorama, StudioAssetV1 } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

const source = `parameter lens as text
property cleared as boolean = false

on startMovie
  hold score
  set fieldOfView of sprite lens to 65
  place sprite 5 from member "Plats" at 26, 10 size 190, 46
  place sprite 3 from member "Loggbok" at 158, 556 size 785, 54
  place sprite 4 from member "Signal" at 737, 13 size 194, 40
  draw line "Bas" from 32, 547 to 928, 547 width 1 color "#3A626A"
  draw line "Led" from 52, 583 to 136, 583 width 3 color "#80CDC4"
  draw ellipse "Hamn" at 42, 573 size 20, 20 color "#FFD282"
  draw ellipse "Fyr" at 126, 573 size 20, 20 color "#80CDC4"
end

on nodeEnter
  if event.panoramaNode == 1 then
    set cleared to false
    set text of sprite 5 to "Hamnen"
    set text of sprite 3 to "Klicka på pilen för att begära fri passage."
    set text of sprite 4 to "INVÄNTA SIGNAL"
    draw ellipse "Hamn" at 42, 573 size 20, 20 color "#FFD282"
    draw ellipse "Fyr" at 126, 573 size 20, 20 color "#80CDC4"
  else
    set text of sprite 5 to "Fyren"
    set text of sprite 3 to "Du är framme. Klicka på pilen för att återvända."
    set text of sprite 4 to "FRAMME"
    draw ellipse "Hamn" at 42, 573 size 20, 20 color "#80CDC4"
    draw ellipse "Fyr" at 126, 573 size 20, 20 color "#FFD282"
  end if
end

on hotspotClick
  if event.targetNodeId == 2 and cleared == false then
    cancelNavigation
    set cleared to true
    set fieldOfView of sprite lens to 45
    set text of sprite 3 to "Fri passage! Klicka igen för att åka till fyren."
    set text of sprite 4 to "FRI PASSAGE"
  end if
end`;

// A saved panorama on Score channel one. The movie creates its own
// instrument panel on three script channels, leaving the Cast intact.
export function lighthouseMovie(content: StudioPanorama, assets: StudioAssetV1[]): StudioEnvelope {
  const { graph, studio, add } = interactiveExample('Fyrvakten', 'Farleden', {
    widthPx: 960,
    heightPx: 620,
    background: '#102E38',
  });
  delete studio.cues;
  studio.assets = assets;
  const lens = add('Farleden', content, 0, 66, 960, 470);
  function label(
    name: string,
    text: string,
    fontSizePx: number,
    color: string,
    background = 'transparent',
  ) {
    studio.cast.push({
      id: crypto.randomUUID(),
      name,
      content: {
        kind: 'text',
        text,
        style: { color, background, fontSizePx, fontWeight: 'bold', textAlign: 'center' },
      },
    });
  }
  label('Plats', 'Hamnen', 32, '#FFF1CD');
  label('Loggbok', 'Begär fri passage.', 22, '#F0F6ED');
  label('Signal', 'INVÄNTA SIGNAL', 15, '#153540', '#FFD282');
  add(
    'Titel',
    {
      kind: 'text',
      text: 'F Y R V A K T E N',
      style: {
        color: '#80CDC4',
        background: 'transparent',
        fontSizePx: 17,
        fontWeight: 'bold',
        textAlign: 'center',
      },
    },
    350,
    14,
    260,
    38,
  );
  const definition = { id: crypto.randomUUID(), name: 'Lotsen', version: 4, source };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: definition.id, enabled: true, parameters: { lens } },
  ];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
