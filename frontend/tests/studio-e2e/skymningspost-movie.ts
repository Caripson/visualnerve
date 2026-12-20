import { getStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { prepareStudioAnimatedGif, applyStudioAnimatedGif } from '../../src/studio/image-sequence';
import { prepareSequenceAppearance } from '../../src/studio/sequence-appearance';
import { skymningspostGif, skymningspostNight } from './skymningspost';

/** Build a playable example through the same file decoder, palette import
 * and authoring path used by the encrypted editor. Run in a browser. */
export async function skymningspostMovie(): Promise<StudioEnvelope> {
  const { graph, studio, place, add, block } = interactiveExample('Skymningspost', 'Postrutten', {
    widthPx: 640,
    heightPx: 456,
    background: '#191832',
  });
  const id = () => crypto.randomUUID();
  const file = new File([skymningspostGif()], 'Luftpost.gif', { type: 'image/gif' });
  const gif = await prepareStudioAnimatedGif(file);
  const day = id(),
    night = id();
  const appearance = await prepareSequenceAppearance(
    gif.frames,
    { mode: 'import', paletteId: day, name: 'Solnedgång', useAsMovie: true },
    undefined,
    new AbortController().signal,
  );
  const imported = applyStudioAnimatedGif(graph, gif, gif.name, id(), appearance);
  const project = getStudioProject(imported.graph)!;
  studio.cast = project.cast;
  studio.assets = project.assets;
  studio.paletteCastId = day;
  studio.cast.push({
    id: night,
    name: 'Månsken',
    content: { kind: 'palette', colors: [...skymningspostNight] },
  });
  const sceneId = studio.scenes[0].id;
  const points = [0, 60, 120];
  studio.markers = points.map((frame, i) => ({
    id: id(),
    sceneId,
    frame,
    name: ['Kväll', 'Toning', 'Natt'][i],
  }));
  studio.palettePoints = [{ id: id(), sceneId, frame: 60, castId: night, fadeFrames: 60 }];
  studio.cues = [
    {
      id: id(),
      sceneId,
      frame: 210,
      action: { kind: 'waitInput', markerId: studio.markers[0].id },
    },
  ];
  place(gif.name, imported.castId, 0, 0, 640, 360);
  block('Kontrollrad', '#191832', 0, 360, 640, 96);
  add(
    'Titel',
    {
      kind: 'text',
      text: 'Skymningspost',
      style: {
        color: '#fff0df',
        background: 'transparent',
        textAlign: 'left',
        fontSizePx: 24,
        fontWeight: 'bold',
      },
    },
    14,
    372,
    222,
    42,
  );
  add(
    'Postlinje',
    {
      kind: 'text',
      text: 'LUFTPOST    /    36 BILDRUTOR',
      style: { color: '#e4b7c8', background: 'transparent', textAlign: 'left', fontSizePx: 11 },
    },
    14,
    411,
    222,
    30,
  );
  studio.markers.forEach(({ name, id: markerId, frame }, i) => {
    const x = 246 + 129 * i;
    add(name, { kind: 'button', text: name, action: { kind: 'goto', markerId } }, x, 383, 117, 44);
    block('Val ' + name, ['#ffab69', '#d399db', '#83d5ef'][i], x + 5, 433, 107, 4);
    Object.assign(studio.spans.at(-1)!, { firstFrame: frame, endFrame: points[i + 1] ?? 1800 });
  });
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}
