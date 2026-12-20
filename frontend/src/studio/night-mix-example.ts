import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import type { CastContent } from './document';
import { artwork, oval, path } from './example-vector';
import { interactiveExample } from './interactive-example';
import type { StudioMediaAssetV1 } from './media-definition';

// Each part is an eight-second mono loop. The bass line and bells share a
// four-bar progression, with their fundamentals in separate octaves.
function loop(bass: boolean): StudioMediaAssetV1 {
  const rate = 16000,
    frames = 8 * rate;
  const bytes = new Uint8Array(44 + 2 * frames);
  const pcm = new DataView(bytes.buffer);
  const ascii = new TextEncoder();
  bytes.set(ascii.encode('RIFF'), 0);
  pcm.setUint32(4, bytes.byteLength - 8, true);
  bytes.set(ascii.encode('WAVEfmt '), 8);
  pcm.setUint32(16, 16, true);
  pcm.setUint16(20, 1, true);
  pcm.setUint16(22, 1, true);
  pcm.setUint32(24, rate, true);
  pcm.setUint32(28, 2 * rate, true);
  pcm.setUint16(32, 2, true);
  pcm.setUint16(34, 16, true);
  bytes.set(ascii.encode('data'), 36);
  pcm.setUint32(40, 2 * frames, true);
  const notes = bass
    ? [38, 38, 45, 41, 34, 41, 38, 41, 36, 43, 40, 36, 33, 40, 37, 40]
    : [
        74, 77, 81, 76, 74, 81, 77, 72, 70, 74, 77, 79, 81, 77, 74, 70, 72, 76, 79, 83, 84, 79, 76,
        74, 73, 76, 81, 79, 76, 73, 69, 76,
      ];
  const noteLength = frames / notes.length;
  for (let i = 0; i < frames; i++) {
    const age = (i % noteLength) / rate;
    const edge = Math.min(1, age * 180, ((noteLength - (i % noteLength)) * 180) / rate);
    const key = notes[Math.floor(i / noteLength)];
    const phase = 2 * Math.PI * 440 * 2 ** ((key - 69) / 12) * age;
    const attack = Math.exp(-age * 18);
    const timbre = bass
      ? 0.26 * Math.sin(2 * phase)
      : (0.12 + 0.35 * attack) * Math.sin(3.008 * phase);
    const sample = (Math.sin(phase) * (1 + 0.15 * attack) + timbre) * edge;
    pcm.setInt16(44 + 2 * i, Math.round(6600 * sample), true);
  }
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += Reflect.apply(String.fromCharCode, undefined, bytes.subarray(offset, offset + 8192));
  return {
    id: crypto.randomUUID(),
    kind: 'audio',
    mime: 'audio/wav',
    formatVersion: 1,
    durationMs: 8000,
    encoding: 'base64',
    data: btoa(binary),
    byteLength: bytes.byteLength,
    // These are the digests of the complete WAVs including their headers.
    sha256: bass
      ? 'c98e40dd555ead25a3a94ccc4fca652faf45250584c233001249ec1885d38902'
      : '27ef849cf74eeef9cbd42c6a48813b2b6b93b85aa9d6ddd82e681158a2b4e747',
  };
}

export const nightMixStartSource = `property angle as number = 0

on startMovie
  hold score
  play sound 1 member "Bass line"
  play sound 2 member "Bells"
  set loop of sound 1 to true
  set loop of sound 2 to true
  set pan of sound 1 to -100
  set pan of sound 2 to 100
  set volume of sound 1 to 0.6
  set volume of sound 2 to 0.6
  place sprite 1 from member "Reel" at 57, 78 size 180, 180
  place sprite 2 from member "Reel" at 423, 78 size 180, 180
  place sprite 3 from member "Stereo image" at 232, 123 size 196, 46
  place sprite 4 from member "Levels" at 232, 165 size 196, 50
  start timer "Tape" every 70 ms
end

on timer
  set angle to (angle + 3) % 360
  set angle of sprite 1 to angle
  set angle of sprite 2 to (angle + 50) % 360
end`;

export const nightMixControlSource = `parameter choice as text
property flipped as boolean = false

on spriteActivated
  if choice == "Bass" then
    fade sound 1 to 1 over 2000 ms
    fade out sound 2 over 2000 ms
    set text of sprite 4 to "BASS"
  end if
  if choice == "Bells" then
    fade out sound 1 over 2000 ms
    fade sound 2 to 1 over 2000 ms
    set text of sprite 4 to "BELLS"
  end if
  if choice == "Both" then
    fade sound 1 to 0.6 over 2000 ms
    fade sound 2 to 0.6 over 2000 ms
    set text of sprite 4 to "BOTH"
  end if
  if choice == "Swap" then
    if flipped then
      set pan of sound 1 to -100
      set pan of sound 2 to 100
      set text of sprite 3 to "BASS   ·   BELLS"
      set flipped to false
    else
      set pan of sound 1 to 100
      set pan of sound 2 to -100
      set text of sprite 3 to "BELLS   ·   BASS"
      set flipped to true
    end if
  end if
  if choice == "Fade out" then
    fade out sound 1 over 2000 ms
    fade out sound 2 over 2000 ms
    set text of sprite 4 to "SILENT"
  end if
  if choice == "Fade in" then
    set volume of sound 1 to 0.6
    set volume of sound 2 to 0.6
    fade in sound 1 over 2000 ms
    fade in sound 2 over 2000 ms
    set text of sprite 4 to "BOTH"
  end if
end`;

export function createStudioNightMixExample(name: string): Graph {
  const ink = '#14252a',
    cream = '#fff2d6',
    orange = '#ff8748',
    mint = '#5adccb';
  const { graph, studio, add, block, place } = interactiveExample(name, 'Studio A', {
    widthPx: 660,
    heightPx: 410,
    background: ink,
  });
  delete studio.cues;
  graph.diagram.description =
    'Try headphones. Choose Bass or Bells for a two-second crossfade. Choose Both to blend the tracks, or Swap to exchange the left and right channels.';
  function member(name: string, content: CastContent) {
    const id = crypto.randomUUID();
    studio.cast.push({ id, name, content });
    return id;
  }
  function text(value: string, color: string, fontSizePx: number): CastContent {
    return {
      kind: 'text',
      text: value,
      style: {
        background: 'transparent',
        color,
        fontSizePx,
        fontWeight: 'bold',
        textAlign: 'center',
      },
    };
  }
  function disc(
    name: string,
    x: number,
    y: number,
    r: number,
    fill: string,
    stroke = fill,
    strokeWidthPx = 0,
  ) {
    add(
      name,
      { kind: 'shape', shape: 'ellipse', style: { fill, stroke, strokeWidthPx } },
      x - r,
      y - r,
      2 * r,
      2 * r,
    );
  }
  const bass = loop(true),
    bells = loop(false);
  studio.mediaAssets = [bass, bells];
  member('Bass line', { kind: 'media', assetId: bass.id });
  member('Bells', { kind: 'media', assetId: bells.id });
  member('Stereo image', text('BASS   ·   BELLS', cream, 14));
  member('Levels', text('BOTH', mint, 17));
  // The windows are cut out of a single editable Cast vector.
  member(
    'Reel',
    artwork(
      [
        oval(90, 90, 88),
        oval(90, 90, 20),
        ...[0, 1, 2].map((i) =>
          oval(
            90 + 52 * Math.cos((2 * Math.PI * i) / 3),
            90 + 52 * Math.sin((2 * Math.PI * i) / 3),
            23,
          ),
        ),
      ],
      {
        kind: 'linear',
        start: '#fff4d8',
        end: '#a19a80',
        angle: 55,
        cycles: 1,
        offsetX: 0,
        offsetY: 0,
        spread: 100,
      },
      1,
      cream,
      180,
      180,
    ),
  );
  block('Front panel', '#24383b', 18, 12, 624, 289);
  block('Top edge', '#516164', 18, 12, 624, 2);
  add('Title', text('Night mix', cream, 26), 30, 12, 164, 59);
  add('Model', text('S T E R E O      /      02', cream, 12), 422, 20, 196, 40);
  for (const [x, color] of [
    [197, orange],
    [206, '#ffd469'],
    [215, mint],
  ] as const)
    block('Stripe ' + x, color, x, 31, 5, 20);
  block('Display', '#0b191e', 246, 90, 168, 152);
  block('Divider', '#445455', 257, 167, 146, 1);
  add('Left', text('L', orange, 13), 252, 92, 40, 40);
  add('Right', text('R', mint, 13), 368, 92, 40, 40);
  add('Signal', text('MIX', cream, 11), 295, 202, 70, 36);
  add(
    'Tape',
    artwork(
      [path(false, [66, 195], [218, 271], [442, 271], [594, 195])],
      { kind: 'none' },
      4,
      '#0b191e',
      660,
      410,
    ),
    0,
    0,
    660,
    410,
  );
  for (const [x, guide, color, side] of [
    [147, 218, orange, 'L'],
    [513, 442, mint, 'R'],
  ] as const) {
    disc('Reel base ' + side, x, 168, 96, '#0b191e', '#506369', 2);
    disc('Magnetic tape ' + side, x, 168, 79, color);
    disc('Hub ' + side, x, 168, 18, ink, cream, 2);
    disc('Spindle ' + side, x, 168, 6, cream);
    disc('Guide roller ' + side, guide, 264, 10, ink, '#8e978b', 4);
  }
  block('Tape head', '#81958a', 295, 254, 70, 25);
  block('Gap', ink, 301, 258, 58, 14);
  for (const [x, width, textValue] of [
    [24, 305, 'CROSSFADE   /   2 S'],
    [339, 95, 'STEREO'],
    [442, 194, 'LEVEL'],
  ] as const) {
    add(textValue, text(textValue, '#a5bfba', 11), x, 303, width, 36);
  }
  const definitions = [
    { id: crypto.randomUUID(), name: 'Tape start', version: 4, source: nightMixStartSource },
    { id: crypto.randomUUID(), name: 'Mix', version: 4, source: nightMixControlSource },
  ];
  studio.movieBehaviors = [
    { id: crypto.randomUUID(), definitionId: definitions[0].id, enabled: true, parameters: {} },
  ];
  studio.behaviorInstances = ['Bass', 'Bells', 'Both', 'Swap', 'Fade out', 'Fade in'].map(
    (choice, i) => ({
      id: crypto.randomUUID(),
      definitionId: definitions[1].id,
      enabled: true,
      parameters: { choice },
      // Sound references use unique Cast names. Keep the Bells button distinct.
      spriteId: place(
        choice,
        member(choice + ' button', { kind: 'button', text: choice }),
        24 + 104 * i,
        341,
        92,
        44,
      ),
    }),
  );
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  return withStudioProject(graph, studio);
}
