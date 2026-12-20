import type { StudioEnvelope, CastContent } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioMediaAssetV1 } from '../../src/studio/media-definition';

const source = `parameter film as text
on startMovie
  hold score
  draw line "Horisont" from 24, 331 to 600, 331 width 1 color "#487287"
  setTrackEnabled sprite film 3 true
  setTrackEnabled sprite film 4 true
  set movieRate of sprite film to 1
end

on moviePointer
  if event.phase == "down" and event.button == "primary" and event.y > 340 and event.y < 395 then
    if event.x >= 24 and event.x <= 206 then
      setTrackEnabled sprite film 1 not trackEnabled(film, 1)
    end if
    if event.x >= 218 and event.x <= 400 then
      set movieTime of sprite film to 0
      setTrackEnabled sprite film 1 true
    end if
    if event.x >= 412 and event.x <= 600 then
      setTrackEnabled sprite film 3 false
      setTrackEnabled sprite film 5 true
    end if
  end if
end

on mediaEnded
  if event.mediaKind == "video" then
    set movieTime of sprite film to 0
    set movieRate of sprite film to 1
  end if
end`;

// Both the browser test and the editable example use the same local originals.
export function crossingMovie(assets: StudioMediaAssetV1[], scripted = true): StudioEnvelope {
  const film = assets.find((a) => a.kind === 'video')!;
  const music = assets.find((a) => a.kind === 'audio' && a.durationMs === 6000)!;
  const { studio, graph, add, block } = interactiveExample('Över sundet', 'Kvällstur', {
    widthPx: 624,
    heightPx: scripted ? 410 : 335,
    background: '#112C40',
  });
  delete studio.cues;
  studio.mediaAssets = [film, music];
  studio.cast.push({
    id: crypto.randomUUID(),
    name: 'Kvällsvals',
    content: { kind: 'media', assetId: music.id },
  });
  function captions(lines: string[]) {
    return lines.map((text, i) => ({ text, startMs: i * 2000, endMs: (i + 1) * 2000 }));
  }
  const content: Extract<CastContent, { kind: 'media' }> = { kind: 'media', assetId: film.id };
  if (scripted)
    content.tracks = [
      { kind: 'audio', name: 'Kvällsvals', assetId: music.id },
      {
        kind: 'text',
        name: 'Svenska',
        cues: captions([
          'Färjan lämnar hamnen.',
          'Solen går ner över sundet.',
          'Nästa stopp är fyrön.',
        ]),
      },
      {
        kind: 'text',
        name: 'English',
        cues: captions([
          'The ferry leaves the harbour.',
          'Sunset over the strait.',
          'Next stop, Lighthouse Island.',
        ]),
      },
    ];
  const screen = add('Kvällstur', content, 24, 66, 576, 240);
  block('Vimpel', '#F68C68', 24, 19, 5, 27);
  const label = (
    text: string,
    fontSizePx: number,
    color: string,
    background = 'transparent',
  ): CastContent => ({
    kind: 'text',
    text,
    style: { fontSizePx, color, background, fontWeight: 'bold', textAlign: 'center' },
  });
  add('Titel', label('Över sundet', 27, '#FFE9C4'), 35, 5, 174, 55);
  add('Serie', label('S K Ä R G Å R D S B I O    /    03', 13, '#FB9C78'), 342, 13, 275, 40);
  if (scripted) {
    add('Bild', label('Frys / släpp bild', 17, '#112C40', '#9FE0D7'), 24, 347, 182, 43);
    add('Början', label('Från början', 17, '#112C40', '#9FE0D7'), 218, 347, 182, 43);
    add('Språk', label('Tyst · English', 17, '#112C40', '#FFB486'), 412, 347, 188, 43);
    const definition = { id: crypto.randomUUID(), name: 'Överfarten', version: 4, source };
    studio.movieBehaviors = [
      {
        id: crypto.randomUUID(),
        definitionId: definition.id,
        enabled: true,
        parameters: { film: screen },
      },
    ];
    graph.diagram.settings.behaviors = { definitions: [definition], bindings: [] };
  }
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
