import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import type { StudioMediaMetadata } from '../../src/studio/media-definition';

// Paint a short film at explicit timestamps. Its orange hull is a visible playhead.
async function ferry(page: Page) {
  const module = '/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs';
  if (process.env.VN_STUDIO_ALPHA_BUILD) {
    const path = fileURLToPath(new URL('../..' + module, import.meta.url));
    await page.route(new URL(module, page.url()).href, (route) =>
      route.fulfill({ path, contentType: 'text/javascript' }),
    );
  }
  const bytes = await page.evaluate(async (url) => {
    const { CanvasSource, BufferTarget, Output, WebMOutputFormat } = (await import(
      url
    )) as typeof import('mediabunny');
    const canvas = document.createElement('canvas');
    canvas.width = 576;
    canvas.height = 240;
    const c = canvas.getContext('2d', { alpha: false })!;
    const target = new BufferTarget();
    const out = new Output({ format: new WebMOutputFormat(), target });
    const track = new CanvasSource(canvas, { codec: 'vp8', bitrate: 500_000 });
    const fps = 16;
    out.addVideoTrack(track, { frameRate: fps });
    await out.start();
    function box(color: string, x: number, y: number, w: number, h: number) {
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
    }
    function disc(color: string, x: number, y: number, r: number) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    function hull(color: string, ...points: number[]) {
      c.fillStyle = color;
      c.beginPath();
      for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
      c.fill();
    }
    const navy = '#193049',
      ivory = '#fff4d6',
      orange = '#f74018';
    const sky = c.createLinearGradient(0, 0, 0, 142);
    sky.addColorStop(0, '#545889');
    sky.addColorStop(0.55, '#f08080');
    sky.addColorStop(1, '#ffc981');
    const sea = c.createLinearGradient(0, 142, 0, 240);
    sea.addColorStop(0, '#368696');
    sea.addColorStop(1, '#0f3650');
    for (let i = 0; i < fps * 6; i++) {
      const t = i / fps,
        x = 78 + t * 70;
      c.fillStyle = sky;
      c.fillRect(0, 0, 576, 142);
      disc('#ffbd7150', 379, 89, 61);
      disc('#ffe894', 379, 89, 46);
      for (let j = 0; j < 11; j++)
        box(
          '#ffdeb569',
          ((85 * j + 6 * t) % 665) - 85,
          24 + ((j * 37) % 86),
          28 + j * 4,
          2 + (j % 3),
        );
      // The headlands, an island light and its keeper's red cottage.
      for (const [left, base, size] of [
        [290, 137, 19],
        [473, 126, 37],
        [150, 132, 22],
        [2, 118, 48],
      ]) {
        const color = size > 25 ? '#244059' : '#69486a';
        hull(color, left - 130, 142, left - 37, base, left + 42, base - 3, left + 155, 142);
        for (let j = 0; j < 14; j++) {
          const a = left - 45 + j * 7,
            b = base + 4;
          hull(color, a - 9, b, a, b - size * (0.6 + 0.38 * Math.cos(j * 2.7)), a + 10, b);
        }
      }
      box('#c74033', 69, 116, 33, 18);
      hull(navy, 64, 117, 84, 104, 107, 117);
      for (const a of [73, 85, 96]) box('#ffdf78', a, 121, 4, 6);
      hull('#182f48', 0, 119, 107, 133, 143, 142, 0, 142);
      hull(ivory, 518, 128, 524, 61, 538, 61, 544, 128);
      hull('#db4738', 521, 92, 523, 77, 540, 77, 541, 92);
      box(navy, 520, 48, 22, 17);
      box('#ffdc80', 523, 51, 16, 9);
      hull(navy, 516, 48, 531, 37, 546, 48);
      disc('#ffeda865', 531, 55, 12 + 8 * Math.sin(t * 5));
      hull(navy, 410, 142, 506, 123, 576, 118, 576, 142);
      c.fillStyle = sea;
      c.fillRect(0, 142, 576, 98);
      for (let j = 0; j < 36; j++) {
        const w = 12 + 60 * Math.sin(j * 7 + t) ** 2;
        box('#ffd796b0', 379 - w / 2 + Math.sin(j * 3 + t) * 13, 142 + j * 2, w, 1.3);
      }
      for (let j = 0; j < 98; j++)
        box(
          '#a6eee854',
          ((j * 193 - t * 12 + 670) % 670) - 60,
          147 + ((j * 33) % 91),
          7 + (j % 21),
          1.5,
        );
      // Two gulls and a plume drift above the ferry.
      for (const a of [0, 1]) {
        const u = 155 + 30 * a + t * 18,
          v = 46 - a * 12 + 4 * Math.sin(t * 3);
        const flap = 6 * Math.sin(t * 7 + a);
        hull(ivory, u - 11, v - flap, u, v, u + 11, v - flap, u, v + 3);
      }
      c.save();
      c.translate(x, 183 + Math.sin(t * 4));
      for (let j = 0; j < 4; j++)
        disc('#fff5df80', -26 - 10 * j, -46 - 6 * j + 3 * Math.sin(j + t * 4), 4 + j * 1.3);
      box(ivory, -48, -22, 91, 21);
      box(ivory, 4, -35, 31, 15);
      box(navy, 1, -37, 37, 3);
      box(navy, 6, -32, 26, 8);
      box(ivory, 18, -32, 3, 8);
      box(orange, -26, -38, 12, 16);
      box(navy, -27, -41, 14, 5);
      box(navy, -50, -23, 95, 3);
      for (let j = 0; j < 8; j++) box(navy, -43 + 11 * j, -17, 8, 10);
      hull(navy, -60, -5, 66, -7, 51, 16, -47, 16);
      hull(orange, -59, -5, 65, -5, 58, 5, -53, 5);
      box(ivory, -68, 14, 117, 2);
      for (let j = 0; j < 6; j++)
        box('#b0e2e8', -75 - j * 4 + 10 * Math.sin(10 * t + j), 16 + 2 * j, 43 - 4 * j, 1.5);
      c.restore();
      await track.add(t, 1 / fps, { keyFrame: i % fps === 0 });
    }
    await out.finalize();
    return [...new Uint8Array(target.buffer!)];
  }, module);
  return Buffer.from(bytes);
}

// A plucked melody with a soft bass line, and a separate wooden button click.
function wave(click: boolean) {
  const rate = 16000,
    frames = click ? 2400 : rate * 6;
  const pcm = Buffer.alloc(44 + 2 * frames);
  pcm.write('RIFF', 0);
  pcm.writeUInt32LE(pcm.length - 8, 4);
  pcm.write('WAVEfmt ', 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(rate, 24);
  pcm.writeUInt32LE(2 * rate, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write('data', 36);
  pcm.writeUInt32LE(2 * frames, 40);
  const notes = [
    62, 69, 73, 76, 74, 69, 66, 64, 59, 66, 71, 74, 73, 69, 66, 64, 55, 62, 69, 71, 66, 64, 62, 57,
  ];
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    function pluck(key: number, age: number, decay: number) {
      const phase = Math.PI * 2 * 440 * 2 ** ((key - 69) / 12) * age;
      return (
        (Math.sin(phase) + 0.23 * Math.sin(2.01 * phase)) *
        Math.exp(-age * decay) *
        Math.min(age * 280, 1)
      );
    }
    const beat = Math.floor(t * 4);
    let sample = 0;
    for (let n = Math.max(0, beat - 3); n <= beat; n++) sample += pluck(notes[n], t - n / 4, 6);
    sample += 0.7 * pluck([38, 35, 31, 38][Math.floor(t / 1.5)], t % 1.5, 3.5);
    pcm.writeInt16LE(
      Math.round(6500 * (click ? pluck(86, t, 46) : Math.min(1, (6 - t) * 20) * sample)),
      44 + i * 2,
    );
  }
  return pcm;
}

// Two departure signals and an unlabeled beat in between. The IDs and order on
// disk are deliberately different from the one-based ordinals used by VNS.
export function ferrySignalWav() {
  const pcm = wave(false);
  const rate = pcm.readUInt32LE(24);
  function chunk(tag: string, data: Buffer) {
    const header = Buffer.alloc(8);
    header.write(tag);
    header.writeUInt32LE(data.length, 4);
    return Buffer.concat([header, data, Buffer.alloc(data.length % 2)]);
  }
  const points = Buffer.alloc(4 + 3 * 24);
  points.writeUInt32LE(3);
  for (const [index, [id, second]] of [
    [37, 3],
    [10, 1],
    [91, 2],
  ].entries()) {
    const offset = 4 + index * 24;
    points.writeUInt32LE(id, offset);
    points.write('data', offset + 8);
    points.writeUInt32LE(second * rate, offset + 20);
  }
  function label(id: number) {
    const data = Buffer.alloc(4 + Buffer.byteLength('Avgång') + 1);
    data.writeUInt32LE(id);
    data.write('Avgång', 4);
    return chunk('labl', data);
  }
  const buffer = Buffer.concat([
    pcm,
    chunk('cue ', points),
    chunk('LIST', Buffer.concat([Buffer.from('adtl'), label(10), label(37)])),
  ]);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  return { name: 'Avgångssignal.wav', mimeType: 'audio/wav', buffer };
}

export function mediaAsset(bytes: Buffer, metadata: StudioMediaMetadata) {
  return {
    id: randomUUID(),
    formatVersion: 1 as const,
    encoding: 'base64' as const,
    byteLength: bytes.length,
    data: bytes.toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    ...metadata,
  };
}

export async function mediaTransport(page: Page) {
  const film = mediaAsset(await ferry(page), {
    kind: 'video',
    mime: 'video/webm',
    widthPx: 576,
    heightPx: 240,
    durationMs: 6000,
  });
  const theme = mediaAsset(wave(false), { kind: 'audio', mime: 'audio/wav', durationMs: 6000 });
  const click = mediaAsset(wave(true), { kind: 'audio', mime: 'audio/wav', durationMs: 150 });
  const { graph, studio, add, block } = interactiveExample(
    'Skärgårdsbio · Sista färjan',
    'Kvällsturen',
    {
      widthPx: 624,
      heightPx: 408,
      background: '#112437',
    },
  );
  delete studio.cues;
  studio.mediaAssets = [film, theme, click];
  studio.cast.push(
    { id: randomUUID(), name: 'Theme', content: { kind: 'media', assetId: theme.id } },
    { id: randomUUID(), name: 'Click', content: { kind: 'media', assetId: click.id } },
  );
  const screen = add('Filmduk', { kind: 'media', assetId: film.id }, 24, 65, 576, 240);
  function label(
    text: string,
    color: string,
    px: number,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    add(
      text,
      {
        kind: 'text',
        text,
        style: {
          color,
          background: 'transparent',
          fontSizePx: px,
          fontWeight: 'bold',
          textAlign: 'left',
        },
      },
      x,
      y,
      w,
      h,
    );
  }
  block('Affischkant', '#fb916c', 24, 20, 5, 27);
  label('Sista färjan', '#fff1d2', 26, 34, 3, 290, 60);
  const notes = { id: randomUUID(), name: 'Om filmen', frameCount: studio.scenes[0].frameCount };
  studio.scenes.push(notes);
  studio.markers = studio.scenes.map(({ id, name }) => ({
    id: randomUUID(),
    sceneId: id,
    name,
    frame: 0,
  }));
  label('SKÄRGÅRDSBIO    /    01', '#ffab7c', 13, 311, 14, 180, 39);
  add(
    'Om filmen',
    { kind: 'button', text: 'Om filmen', action: { kind: 'goto', markerId: studio.markers[1].id } },
    496,
    15,
    104,
    36,
  );
  label('FILM  +  MUSIK', '#ffab7c', 11, 15, 308, 160, 35);
  label('UTSNITT', '#ffab7c', 11, 309, 308, 100, 35);
  label('BILD', '#ffab7c', 11, 407, 308, 85, 35);
  label('SCORE', '#ffab7c', 11, 505, 308, 92, 35);
  block('Filmspår', '#436070', 122, 325, 184, 1);
  block('Klipp', '#fb916c', 378, 325, 26, 1);
  block('Bildspår', '#436070', 452, 325, 50, 1);
  block('Tempospår', '#436070', 563, 325, 37, 1);
  const opening = {
    id: randomUUID(),
    name: 'Filmstart',
    version: 4,
    source:
      'parameter screen as text\non startMovie\n  hold score\n  set movieRate of sprite screen to 1\n  play sound 1 member "Theme"\nend',
  };
  const actions = [
    ['Spela', 'set movieRate of sprite screen to 1', 'resume sound 1'],
    ['Paus', 'set movieRate of sprite screen to 0', 'pause sound 1'],
    [
      'Till start',
      'set startTime of sprite screen to 0',
      'set stopTime of sprite screen to 360',
      'set movieRate of sprite screen to 0',
      'play sound 1 member "Theme"',
      'stop sound 1',
    ],
    [
      '1–3 s',
      'set startTime of sprite screen to 60',
      'set stopTime of sprite screen to 180',
      'set movieRate of sprite screen to 1',
      'play sound 1 member "Theme" from 3000 ms to 4000 ms',
      'queue sound 1 member "Theme" from 500 ms to 1500 ms',
    ],
    ['Bild 3 s', 'set movieTime of sprite screen to 180'],
    ['24 fps', 'puppetTempo 24'],
  ];
  const control = {
    id: randomUUID(),
    name: 'Bioknappar',
    version: 4,
    source: [
      'parameter screen as text',
      'parameter choice as text',
      // startMovie runs once. Only the Play button restarts the film on re-entry.
      'on spriteEntered',
      '  if choice == "Spela" then',
      '    if event.tick > 0 then',
      '      set movieRate of sprite screen to 1',
      '      play sound 1 member "Theme"',
      '    end if',
      '  end if',
      'end',
      'on spriteActivated',
      '  play sound 2 member "Click"',
      ...actions.flatMap(([label, ...commands]) => [
        `  if choice == "${label}" then`,
        ...commands.map((command) => '    ' + command),
        '  end if',
      ]),
      'end',
    ].join('\n'),
  };
  studio.movieBehaviors = [
    { id: randomUUID(), definitionId: opening.id, enabled: true, parameters: { screen } },
  ];
  studio.behaviorInstances = actions.map(([text], i) => ({
    id: randomUUID(),
    definitionId: control.id,
    enabled: true,
    spriteId: add(text, { kind: 'button', text }, 24 + i * 98, 343, 86, 42),
    parameters: { screen, choice: text },
  }));
  const firstNotesChannel = studio.channels.length;
  block('Kant', '#fb916c', 24, 20, 5, 27);
  label('Om filmen', '#fff1d2', 26, 34, 3, 290, 60);
  label('SKÄRGÅRDSBIO    /    02', '#ffab7c', 13, 311, 14, 180, 39);
  block('Linje', '#436070', 24, 65, 576, 1);
  label('01    FILMSTART', '#ffab7c', 13, 15, 79, 300, 35);
  label('Score står stilla medan filmen och musiken spelas.', '#fff1d2', 18, 15, 106, 600, 43);
  label('02    UTSNITT  /  1–3 S', '#ffab7c', 13, 15, 158, 300, 35);
  label('Två klipp ur samma låt följer färjan i två sekunder.', '#fff1d2', 18, 15, 185, 600, 43);
  label('03    BILD 3 S', '#ffab7c', 13, 15, 237, 300, 35);
  label(
    '180 enheter i movieTime är tre sekunder även vid 24 fps.',
    '#fff1d2',
    18,
    15,
    264,
    600,
    43,
  );
  block('Sidfot', '#436070', 24, 325, 576, 1);
  add(
    'Visa filmen',
    {
      kind: 'button',
      text: 'Visa filmen',
      action: { kind: 'goto', markerId: studio.markers[0].id },
    },
    24,
    343,
    148,
    42,
  );
  for (const channel of studio.channels.slice(firstNotesChannel)) channel.sceneId = notes.id;
  const definitions = [opening, control];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definitions };
}

const crossingScript = `  if event.mediaKind == "video" then
    if event.cuePointNumber == 1 then
      place sprite 1 from member "Textremsa" at 14, 331 size 595, 49
    end if
    set text of sprite 1 to event.cuePointName
  end if
end
on mediaEnded
  if event.mediaKind == "video" then
    remove sprite 1
    signal score "arrive"
  end if
end`;

export const ferrySignalSource = `on startMovie
  play sound 1 member "Avgångssignal.wav"
end
on cuePassed
  if event.mediaKind == "audio" and event.channel == 1 then
    local names as list of text = cuePointNames("Avgångssignal.wav")
    local times as list of number = cuePointTimes("Avgångssignal.wav")
    local current as number = mostRecentCuePoint(1)
    if current == 1 then
      place sprite 1 from member "Textremsa" at 355, 331 size 245, 49
    end if
    if isPastCuePoint(1, "Avgång") == 2 then
      remove sprite 1
      signal score "depart"
    else
      if at(names, current) == "" then
        set text of sprite 1 to "Stänger landgången."
      else
        local seconds as number = round((at(times, 3) - event.timeMs) / 1000)
        set text of sprite 1 to concat("Avgång om ", concat(asText(seconds), " s"))
      end if
    end if
  end if
${crossingScript}`;

/** A Cast sound, a video sprite and a movie script share three waiting scenes. */
export async function ferryCues(page: Page, mode: 'script' | 'score' | 'signal' = 'script') {
  const scoreOnly = mode === 'score';
  const film = mediaAsset(await ferry(page), {
    kind: 'video',
    mime: 'video/webm',
    widthPx: 576,
    heightPx: 240,
    durationMs: 6000,
  });
  const theme = mediaAsset(wave(false), { kind: 'audio', mime: 'audio/wav', durationMs: 6000 });
  const { graph, studio, add, block, place } = interactiveExample(
    'Sista färjan · ' +
      (scoreOnly ? 'Turlistan' : mode === 'signal' ? 'Två signaler' : 'Tre scener'),
    'Vid kajen',
    { widthPx: 624, heightPx: 394, background: '#112437' },
  );
  const sound = randomUUID();
  const picture = randomUUID();
  studio.mediaAssets = [film, theme];
  studio.cast.push(
    {
      id: sound,
      name: 'Kvällstoner',
      content: { kind: 'media', assetId: theme.id, cuePoints: [{ timeMs: 2000, name: 'Avgång' }] },
    },
    {
      id: picture,
      name: 'Kvällsturen',
      content: {
        kind: 'media',
        assetId: film.id,
        cuePoints: [
          ...(scoreOnly ? [] : [{ timeMs: 0, name: 'Vi lämnar kajen.' }]),
          { timeMs: 1800, name: 'Solen står lågt över sundet.' },
          { timeMs: 4100, name: 'Fyren visar vägen hem.' },
        ],
      },
    },
  );
  for (const name of ['Över sundet', 'Framme'])
    studio.scenes.push({ id: randomUUID(), name, frameCount: studio.scenes[0].frameCount });
  studio.markers = studio.scenes.map(({ id, name }) => ({
    id: randomUUID(),
    sceneId: id,
    name,
    frame: 0,
  }));
  const [, crossing, arrival] = studio.markers;
  const [departure, water, island] = studio.scenes;
  studio.cues = [
    {
      id: randomUUID(),
      sceneId: departure.id,
      frame: 0,
      action: { kind: 'wait', signal: 'depart', markerId: crossing.id },
    },
    {
      id: randomUUID(),
      sceneId: water.id,
      frame: 0,
      action: { kind: 'wait', signal: 'arrive', markerId: arrival.id },
    },
    { id: randomUUID(), sceneId: island.id, frame: 0, action: { kind: 'wait', signal: 'finish' } },
  ];
  const label = (
    name: string,
    text: string,
    color: string,
    fontSizePx: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) =>
    add(
      name,
      {
        kind: 'text',
        text,
        style: {
          color,
          background: 'transparent',
          fontSizePx,
          fontWeight: 'bold',
          textAlign: 'left',
        },
      },
      x,
      y,
      width,
      height,
    );
  const screens: string[] = [];
  studio.cast.push({
    id: randomUUID(),
    name: 'Textremsa',
    content: {
      kind: 'text',
      text: 'Överfart',
      style: {
        color: '#fff1d2',
        background: 'transparent',
        fontSizePx: 19,
        fontWeight: 'bold',
        textAlign: 'left',
      },
    },
  });
  for (const [index, scene] of studio.scenes.entries()) {
    const first = studio.channels.length;
    block('Kant', '#fb916c', 24, 20, 5, 27);
    label('Titel', 'Sista färjan', '#fff1d2', 26, 34, 3, 280, 60);
    label(
      'Scen',
      '0' + (index + 1) + '   /   ' + scene.name.toLocaleUpperCase('sv-SE'),
      '#ffab7c',
      13,
      412,
      14,
      205,
      39,
    );
    screens.push(place(scene.name, picture, 24, 65, 576, 240));
    block('Färdlinje', '#39556b', 24, 323, 576, 3);
    if (scoreOnly && index === 1) {
      for (const [step, text] of ['Båthuset', 'Sundet', 'Fyren'].entries()) {
        const x = 24 + step * 192;
        label(text, text, '#fff1d2', 18, x - 10, 332, 184, 47);
        const light = block('Nu vid ' + text, '#fb916c', x, 321, 180, 7);
        const segment = studio.spans.find((span) => span.spriteId === light)!;
        segment.firstFrame = step;
        if (step < 2) segment.endFrame = step + 1;
      }
    } else block('Etapp', '#fb916c', 24, 323, (index + 1) * 192, 3);
    const caption = ['Snart går sista färjan.', 'Överfart', 'Välkommen i land.'][index];
    if (index !== 1) label('Bildtext ' + (index + 1), caption, '#fff1d2', 19, 14, 331, 595, 49);
    for (const channel of studio.channels.slice(first)) channel.sceneId = scene.id;
  }
  if (scoreOnly) {
    studio.cast = studio.cast.filter((member) => member.name !== 'Textremsa');
    studio.cues = [];
    studio.audioClips = [
      {
        id: randomUUID(),
        castId: sound,
        name: 'Avgångssignal',
        sceneId: departure.id,
        firstFrame: 0,
        endFrame: 90,
        volume: 0.6,
      },
      {
        id: randomUUID(),
        castId: sound,
        name: 'Vid bryggan',
        sceneId: island.id,
        firstFrame: 0,
        endFrame: 120,
        offsetFrames: 60,
        volume: 0.6,
      },
    ];
    studio.spans.find((span) => span.spriteId === screens[2])!.sourceOffsetFrames = 177;
    studio.spans.find((span) => span.spriteId === screens[1])!.endFrame = 180;
    graph.diagram.settings.studio = studio;
    const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
    return { envelope, definitions: [] };
  }
  const opening = {
    id: randomUUID(),
    name: 'Resan',
    version: 4,
    source:
      mode === 'signal'
        ? 'on startMovie\n  hold score\nend'
        : `on startMovie
  play sound 1 member "Kvällstoner"
end
on cuePassed
${crossingScript}`,
  };
  const boarding = {
    id: randomUUID(),
    name: 'Avgång',
    version: 4,
    source: `on castCuePassed
  if event.channel == 1 and event.cuePointName == "Avgång" then
    signal score "depart"
  end if
end`,
  };
  const voyage = {
    id: randomUUID(),
    name: 'Överfart',
    version: 4,
    source: `parameter screen as text
parameter last as boolean
on spriteEntered
  if last then
    set movieTime of sprite screen to 355
    set movieRate of sprite screen to 0
  else
    set movieRate of sprite screen to 1
    play sound 2 member "Kvällstoner"
  end if
end`,
  };
  studio.movieBehaviors = [
    {
      id: randomUUID(),
      definitionId: opening.id,
      enabled: true,
      parameters: {},
    },
  ];
  if (mode === 'script')
    studio.castBehaviors = [
      { id: randomUUID(), definitionId: boarding.id, enabled: true, castId: sound, parameters: {} },
    ];
  studio.behaviorInstances = screens.slice(1).map((screen, index) => ({
    id: randomUUID(),
    definitionId: voyage.id,
    enabled: true,
    spriteId: screen,
    parameters: { screen, last: index === 1 },
  }));
  const definitions = mode === 'signal' ? [opening, voyage] : [opening, boarding, voyage];
  graph.diagram.settings.behaviors = { definitions, bindings: [] };
  graph.diagram.settings.studio = studio;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, definitions };
}
