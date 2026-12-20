import type { StudioEnvelope, StudioVector } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';

// Same valley at four times of day. Keep navigation below the moving picture.
export function mountainMovie(holdSamples = false): StudioEnvelope {
  const { graph, studio, block, add } = interactiveExample('Fjälljus', 'Dygnet', {
    widthPx: 640,
    heightPx: 400,
    background: '#101E30',
  });
  const id = () => crypto.randomUUID();
  const sceneId = studio.scenes[0].id;
  const colors = [
    ['#FC9666', '#FFE8A2', '#B95150', '#722F4A', '#30263F'],
    ['#54C6EA', '#FFF7CA', '#517AB3', '#1C5878', '#113446'],
    ['#F6C258', '#FFED8F', '#D1654A', '#8E3947', '#472B47'],
    ['#183462', '#C2EDFF', '#345286', '#202C56', '#111D32'],
  ];
  const starts = [0, 30, 90, 150];
  const names = ['Gryning', 'Dag', 'Kväll', 'Natt'];
  studio.markers = starts.map((frame, i) => ({ id: id(), sceneId, frame, name: names[i] }));
  studio.cues = (holdSamples ? [45, 105, 165] : [199]).map((frame) => ({
    id: id(),
    sceneId,
    frame,
    action: { kind: 'wait', signal: 'next' },
  }));
  const area = { x: 0, y: 0, width: 100, height: 75 };
  studio.transitionPoints = [
    { id: id(), sceneId, frame: 30, kind: 'dissolve', durationFrames: 30, area },
    { id: id(), sceneId, frame: 90, kind: 'wipe', direction: 'left', durationFrames: 30, area },
    {
      id: id(),
      sceneId,
      frame: 150,
      kind: 'push',
      direction: 'left',
      durationFrames: 30,
      area,
      from: { sceneId, frame: 125 },
    },
  ];
  function circle(name: string, fill: string, x: number, y: number, d: number) {
    add(
      name,
      { kind: 'shape', shape: 'ellipse', style: { fill, stroke: fill, strokeWidthPx: 0 } },
      x,
      y,
      d,
      d,
    );
  }
  function landscape(name: string, color: string, points: number[][]) {
    const art: StudioVector = {
      kind: 'vector',
      intrinsicSize: { widthPx: 640, heightPx: 300 },
      fill: { kind: 'solid', color },
      stroke: color,
      strokeWidthPx: 0,
      paths: [{ closed: true, vertices: points.map(([x, y]) => ({ x, y })) }],
    };
    add(name, art, 0, 0, 640, 300);
  }
  function title(text: string, size: number, color: string, x: number, y: number, width: number) {
    add(
      text,
      {
        kind: 'text',
        text,
        style: {
          fontSizePx: size,
          color,
          fontWeight: 'bold',
          background: 'transparent',
          textAlign: 'left',
        },
      },
      x,
      y,
      width,
      size + 34,
    );
  }
  colors.forEach(([sky, sun, far, mid, near], i) => {
    const start = studio.spans.length;
    block('Himmel · ' + names[i], sky, 0, 0, 640, 300);
    circle(
      i === 3 ? 'Måne' : 'Sol',
      sun,
      [126, 278, 460, 114][i],
      [101, 43, 118, 54][i],
      i === 3 ? 62 : 100,
    );
    if (i === 3) {
      circle('Månskära', sky, 134, 48, 54);
      for (const [x, y, d] of [
        [52, 78, 3],
        [221, 50, 5],
        [266, 95, 3],
        [401, 49, 3],
        [492, 71, 5],
        [553, 55, 3],
        [577, 108, 3],
      ])
        circle('Stjärna ' + x, sun, x, y, d);
    }
    landscape('Topp', far, [
      [0, 150],
      [82, 194],
      [206, 98],
      [263, 149],
      [308, 127],
      [339, 149],
      [396, 75],
      [567, 215],
      [640, 147],
      [640, 300],
      [0, 300],
    ]);
    landscape('Snö', sun, [
      [343, 144],
      [396, 75],
      [468, 134],
      [418, 112],
      [409, 129],
      [387, 110],
    ]);
    landscape('Dal', mid, [
      [0, 137],
      [83, 208],
      [144, 194],
      [194, 229],
      [334, 155],
      [379, 186],
      [426, 172],
      [487, 212],
      [577, 142],
      [640, 171],
      [640, 300],
      [0, 300],
    ]);
    landscape('Ås', near, [
      [0, 183],
      [82, 238],
      [156, 221],
      [226, 253],
      [299, 238],
      [357, 265],
      [429, 242],
      [494, 252],
      [640, 189],
      [640, 300],
      [0, 300],
    ]);
    title(names[i].toUpperCase(), 15, '#FFFFFF', 18, 248, 172);
    for (const span of studio.spans.slice(start)) {
      span.firstFrame = starts[i];
      span.endFrame = starts[i + 1] ?? 1800;
    }
  });
  block('Panel', '#101E30', 0, 300, 640, 100);
  title('Fjälljus', 30, '#FFF5D9', 14, 319, 151);
  studio.markers.forEach(({ name, id: markerId }, i) => {
    add(
      name,
      { kind: 'button', text: name, action: { kind: 'goto', markerId } },
      174 + 112 * i,
      328,
      102,
      44,
    );
  });
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
