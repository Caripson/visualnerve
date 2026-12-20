import { withStudioProject } from './authoring';
import type { CastContent } from './document';
import { interactiveExample } from './interactive-example';
import mp3 from './template-fixtures/chime.mp3?inline';
import vorbis from './template-fixtures/chime-vorbis.ogg?inline';
import opus from './template-fixtures/chime-opus.ogg?inline';
import flac from './template-fixtures/chime.flac?inline';

// Two-second originals generated with the recipes in audio-formats.spec.ts.
const notes = [
  {
    name: 'A4',
    codec: 'MP3',
    mime: 'audio/mpeg',
    url: mp3,
    color: '#ff9676',
    x: 78,
    y: 237,
    sha256: 'e85c886ea539b8d849135bd684793bc8ebe2168213ab1ac909b9c8520f342f57',
  },
  {
    name: 'C♯5',
    codec: 'Ogg Vorbis',
    mime: 'audio/ogg',
    url: vorbis,
    color: '#ffd67b',
    x: 278,
    y: 172,
    sha256: '841702f543091293bec52ee5582a5aed696d5432ef9b4e882b7df7bb42abbf9f',
  },
  {
    name: 'E5',
    codec: 'Ogg Opus',
    mime: 'audio/ogg',
    url: opus,
    color: '#6ddbc0',
    x: 398,
    y: 237,
    sha256: 'a0d26a9524296be07f88337bb889ab955a9c2de01d3114024aebbfb8bbaed8f6',
  },
  {
    name: 'A5',
    codec: 'FLAC',
    mime: 'audio/flac',
    url: flac,
    color: '#a8a2fc',
    x: 638,
    y: 237,
    sha256: '06328d8f20bb5b87fe05fa3f75869a8661c830b0cc8561300bcfd308bda9e7bb',
  },
] as const;

const cue = (note: (typeof notes)[number]) => note.name + '   /   ' + note.codec;
const source = `on startMovie
  hold score
  local i as number = 0
  repeat 8
    draw rectangle concat("White ", asText(i)) at 40 + i * 80, 100 size 76, 170 color "#fff7e7"
    set i to i + 1
  end repeat
  draw rectangle "A sharp" at 95, 100 size 46, 105 color "#081620"
  draw rectangle "C sharp" at 255, 100 size 46, 105 color "#081620"
  draw rectangle "D sharp" at 335, 100 size 46, 105 color "#081620"
  draw rectangle "F sharp" at 495, 100 size 46, 105 color "#081620"
  draw rectangle "G sharp" at 575, 100 size 46, 105 color "#081620"
${notes.map(({ x, y, color }, i) => `  draw ellipse "Dot ${i + 1}" at ${x - 14}, ${y - 14} size 28, 28 color "${color}"`).join('\n')}
  place sprite 1 from member "Now playing" at 399, 28 size 277, 50
${notes.map(({ name }, i) => `  ${i ? 'queue' : 'play'} sound 1 member "${name}"`).join('\n')}
end

on cuePassed
  set text of sprite 1 to event.cuePointName
${notes
  .map(
    (note) => `  if event.cuePointName == "${cue(note)}" then
    draw ellipse "Pulse" at ${note.x - 22}, ${note.y - 22} size 44, 44 color "${note.color}"
    draw ellipse "Center" at ${note.x - 8}, ${note.y - 8} size 16, 16 color "#13263c"
  end if`,
  )
  .join('\n')}
end

on mediaEnded
  erase drawing "Pulse"
  erase drawing "Center"
  set text of sprite 1 to "Ready to play"
end

on movieKey
  if event.phase == "down" and event.repeat == false then
${notes
  .map(
    ({ name }, i) => `    if event.key == "${i + 1}" then
      play sound 1 member "${name}"
    end if`,
  )
  .join('\n')}
  end if
end

on moviePointer
  if event.phase == "down" and event.button == "primary" then
${notes
  .map(
    ({
      x,
      y,
      name,
    }) => `    if event.x >= ${x - 24} and event.x <= ${x + 24} and event.y >= ${y - 24} and event.y <= ${y + 24} then
      play sound 1 member "${name}"
    end if`,
  )
  .join('\n')}
  end if
end`;

export function createStudioKeyboardExample(name: string) {
  const { graph, studio, add } = interactiveExample(name, 'A major', {
    widthPx: 720,
    heightPx: 400,
    background: '#13263c',
  });
  delete studio.cues;
  graph.diagram.description =
    'Play four notes with the number keys or click the colored dots. Each sound lights its own key.';
  const label = (text: string, fontSizePx: number, color: string): CastContent => ({
    kind: 'text',
    text,
    style: {
      fontWeight: 'bold',
      textAlign: 'center',
      color,
      background: 'transparent',
      fontSizePx,
    },
  });
  add('Title', label('Color keys', 34, '#fff7e7'), 21, 21, 215, 62);
  add('Chord', label('A MAJOR', 14, '#6ddbc0'), 238, 35, 91, 38);
  add(
    'Instructions',
    label('Click a dot or tab to Stage and press 1–4', 18, '#e1ecff'),
    75,
    339,
    570,
    40,
  );
  studio.cast.push({
    id: crypto.randomUUID(),
    name: 'Now playing',
    content: label('Ready to play', 23, '#fff7e7'),
  });
  studio.mediaAssets = notes.map((note, i) => {
    const id = crypto.randomUUID();
    const data = note.url.slice(note.url.indexOf(',') + 1);
    studio.cast.push({
      id: crypto.randomUUID(),
      name: note.name,
      content: { kind: 'media', assetId: id, cuePoints: [{ name: cue(note), timeMs: 0 }] },
    });
    add(
      'Key ' + (i + 1),
      label(i + 1 + '   ' + note.name, 18, note.color),
      note.x - 53,
      279,
      106,
      40,
    );
    return {
      id,
      kind: 'audio',
      mime: note.mime,
      formatVersion: 1,
      durationMs: 2000,
      encoding: 'base64',
      data,
      byteLength: atob(data).length,
      sha256: note.sha256,
    };
  });
  const id = crypto.randomUUID();
  graph.diagram.settings.behaviors = {
    definitions: [{ id, name: 'Play keys', version: 4, source }],
    bindings: [],
  };
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: id, enabled: true, parameters: {} },
  ];
  return withStudioProject(graph, studio);
}
