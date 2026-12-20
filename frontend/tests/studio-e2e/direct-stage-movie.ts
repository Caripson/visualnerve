import type { CastContent, StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioMediaAssetV1 } from '../../src/studio/media-definition';

// The route banner is a Score layer, the live badge a runtime sprite,
// and the dots and route line are drawn by the global script.
const source = `parameter screen as text
on startMovie
  hold score
  set movieRate of sprite screen to 1
  place sprite 1 from member "Sändning" at 42, 84 size 82, 30
  draw ellipse "Lampa" at 52, 94 size 10, 10 color "#FF7454"
  draw line "Rutt" from 45, 277 to 111, 277 width 3 color "#FF9D60"
  draw ellipse "Avresa" at 40, 272 size 10, 10 color "#FF9D60"
  draw ellipse "Ankomst" at 106, 272 size 10, 10 color "#FF9D60"
  if directToStage("Kvällstur") then
    draw rectangle "Val" at 219, 388 size 186, 4 color "#FFD087"
  else
    draw rectangle "Val" at 24, 388 size 186, 4 color "#FFD087"
  end if
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and event.y >= 339 and event.y <= 392 then
    if event.x >= 24 and event.x <= 210 then
      set directToStage of member "Kvällstur" to false
    end if
    if event.x >= 219 and event.x <= 405 then
      set directToStage of member "Kvällstur" to true
    end if
    if event.x >= 414 and event.x <= 600 then
      set movieTime of sprite screen to 0
    end if
    if directToStage("Kvällstur") then
      draw rectangle "Val" at 219, 388 size 186, 4 color "#FFD087"
    else
      draw rectangle "Val" at 24, 388 size 186, 4 color "#FFD087"
    end if
  end if
end

on mediaEnded
  if event.mediaKind == "video" then
    set movieTime of sprite screen to 0
    set movieRate of sprite screen to 1
  end if
end`;

export function directStageMovie(video: StudioMediaAssetV1): StudioEnvelope {
  const { studio, graph, add, block } = interactiveExample('Kvällslinjen', 'Ombord', {
    widthPx: 624,
    heightPx: 414,
    background: '#10273A',
  });
  delete studio.cues;
  studio.mediaAssets = [video];
  const screen = add('Kvällstur', { kind: 'media', assetId: video.id }, 24, 66, 576, 240);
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
  block('Vimpel', '#F68C68', 24, 18, 5, 28);
  add('Titel', label('Kvällslinjen', 26, '#FFE9C4'), 32, 5, 174, 55);
  add('Serie', label('S K Ä R G Å R D S B I O    /    05', 13, '#FB9C78'), 342, 13, 275, 40);
  block('Linjetavla', '#19354D', 24, 248, 244, 58);
  add('Hållplats', label('Kaj 4   /   Fyrön', 16, '#FFF2D6'), 115, 253, 151, 47);
  add('Lager', label('I lager', 18, '#112C40', '#9FE0D7'), 24, 339, 186, 43);
  add('Direkt', label('Direkt på scen', 18, '#112C40', '#9FE0D7'), 219, 339, 186, 43);
  add('Start', label('Från början', 18, '#112C40', '#FFB486'), 414, 339, 186, 43);
  studio.cast.push({
    id: crypto.randomUUID(),
    name: 'Sändning',
    content: label('    LIVE', 14, '#FFE9C4', '#19354D'),
  });
  const definition = { id: crypto.randomUUID(), name: 'Bildmixer', version: 4, source };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: definition.id, enabled: true, parameters: { screen } },
  ];
  graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
