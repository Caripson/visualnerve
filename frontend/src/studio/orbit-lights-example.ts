import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';
import lens from './template-fixtures/orbit-lens.png?inline';
import observatory from './template-fixtures/orbit-observatory.png?inline';

const uuid = () => crypto.randomUUID();
const images = {
  Lens: {
    url: lens,
    widthPx: 320,
    heightPx: 320,
    byteLength: 32720,
    sha256: 'b3206cc8dab949d4372f5185d924ff2cb1953c585cca40c90d932e344f942ba2',
  },
  Observatory: {
    url: observatory,
    widthPx: 960,
    heightPx: 540,
    byteLength: 27586,
    sha256: 'cead1a326c71d73258e51bf7074f60d1986cc7ae8244d9f13c5a3a9bdf7f48a9',
  },
};

export function createStudioOrbitLightsExample(name: string) {
  const { graph, studio, place } = interactiveExample(name, 'Color orbits', {
    widthPx: 960,
    heightPx: 540,
    background: '#070e24',
  });
  graph.diagram.description =
    'Three tinted copies of the same white lens mix as they orbit. Compare Add Pin with Add on Cobalt.';
  const scene = studio.scenes[0];
  scene.frameCount = 241;
  delete studio.cues;
  studio.tracks = [];
  function image(name: keyof typeof images) {
    const { url, ...properties } = images[name];
    const assetId = uuid(),
      id = uuid();
    studio.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      data: url.slice('data:image/png;base64,'.length),
      ...properties,
    });
    studio.cast.push({ id, name, content: { kind: 'asset', assetId } });
    return id;
  }
  place('Observatory', image('Observatory'), 0, 0, 960, 540);
  studio.sprites.at(-1)!.locked = true;
  const lensId = image('Lens');
  const lights = [
    ['Coral', '#fa1930'],
    ['Jade', '#09e970'],
    ['Cobalt', '#2148ff'],
  ] as const;
  lights.forEach(([label, color], index) => {
    // A full revolution in 240 frames. Whole Stage coordinates make the
    // first and final frames identical, including the sampled edge pixels.
    const keys = Array.from({ length: 41 }, (_, i) => {
      const phase = (i * Math.PI) / 20;
      const angle = phase + (index * Math.PI * 2) / 3 - Math.PI / 2;
      const radius = 74 + 86 * Math.sin(phase) ** 2;
      return {
        id: uuid(),
        frame: i * 6,
        value: {
          xPx: Math.round(320 + radius * Math.cos(angle)),
          yPx: Math.round(110 + radius * Math.sin(angle)),
        },
      };
    });
    const { xPx, yPx } = keys[0].value;
    place(label, lensId, xPx, yPx, 320, 320);
    const sprite = studio.sprites.at(-1)!;
    sprite.color = color;
    sprite.ink = { kind: 'addPin' };
    studio.tracks!.push({
      id: uuid(),
      property: 'position',
      spanId: studio.spans.at(-1)!.id,
      keyframes: keys,
    });
  });
  for (const span of studio.spans) span.endFrame = scene.frameCount;
  studio.markers = ['Overlap', 'Separate', 'Cross', 'Separate again', 'Return'].map((name, i) => ({
    id: uuid(),
    name,
    sceneId: scene.id,
    frame: i * 60,
  }));
  return withStudioProject(graph, studio);
}
