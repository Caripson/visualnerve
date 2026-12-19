import { withStudioProject } from './authoring';
import { interactiveExample } from './interactive-example';
import type { StudioRegistrationPoint } from './document';
import arm from './template-fixtures/yard-arm.png?inline';
import hills from './template-fixtures/yard-hills.png?inline';
import front from './template-fixtures/yard-front.png?inline';
import train from './template-fixtures/yard-train.png?inline';

const uuid = () => crypto.randomUUID();
const images = {
  arm: {
    url: arm,
    widthPx: 200,
    heightPx: 40,
    byteLength: 2938,
    sha256: '57a49a891b9e2b01060838aa36e55ee1146eb7dfdd03d435173d5eb4c4927390',
  },
  hills: {
    url: hills,
    widthPx: 800,
    heightPx: 450,
    byteLength: 60382,
    sha256: '44d29078522dde4f563cbddeb7bffbea3d84371828ce0d4a54c588ae60ccbe16',
  },
  front: {
    url: front,
    widthPx: 800,
    heightPx: 450,
    byteLength: 30130,
    sha256: 'e459f2e174b05840abe7f46984a834c6fb9900617fd7e6206dcd0217edda0118',
  },
  train: {
    url: train,
    widthPx: 252,
    heightPx: 70,
    byteLength: 2756,
    sha256: 'ca9d4fde6db97652a6a262e3d726c9e5affb2b532097d72e3af9db2d2663bffa',
  },
};

export function createStudioSemaphoreExample(name: string) {
  const { graph, studio, place } = interactiveExample(name, 'Mountain pass', {
    widthPx: 800,
    heightPx: 450,
    background: '#97cacc',
  });
  graph.diagram.description =
    'A train passes two signals. Both arms share an off-center hinge in Cast.';
  const sceneId = studio.scenes[0].id;
  studio.scenes[0].frameCount = 300;
  delete studio.cues;
  studio.tracks = [];
  function image(key: keyof typeof images, name: string, regPoint?: StudioRegistrationPoint) {
    const { url, ...properties } = images[key];
    const assetId = uuid();
    studio.assets.push({
      id: assetId,
      formatVersion: 1,
      mime: 'image/png',
      encoding: 'base64',
      data: url.slice('data:image/png;base64,'.length),
      ...properties,
    });
    const id = uuid();
    studio.cast.push({
      id,
      name,
      content: { kind: 'asset', assetId, ...(regPoint && { regPoint }) },
    });
    return id;
  }
  place('Mountain pass', image('hills', 'Mountain pass'), 0, 0, 800, 450);
  studio.sprites.at(-1)!.locked = true;
  place('Express', image('train', 'Express'), -254, 270, 252, 70);
  studio.sprites.at(-1)!.matte = true;
  studio.tracks.push({
    id: uuid(),
    property: 'position',
    spanId: studio.spans.at(-1)!.id,
    keyframes: [
      { id: uuid(), frame: 32, value: { xPx: -254, yPx: 270 } },
      { id: uuid(), frame: 252, value: { xPx: 802, yPx: 270 } },
    ],
  });
  place('Masts', image('front', 'Masts and rails'), 0, 0, 800, 450);
  Object.assign(studio.sprites.at(-1)!, { locked: true, matte: true });

  // Pixel (20, 20) on the original is the brass axle of both signals.
  const armId = image('arm', 'Signal arm', { x: 0.1, y: 0.5 });
  function signal(label: string, x: number, y: number, scale: number, up: number, down: number) {
    const width = images.arm.widthPx * scale,
      height = images.arm.heightPx * scale;
    place(label, armId, x - width / 2, y - height / 2, width, height);
    studio.sprites.at(-1)!.matte = true;
    const raised = -Math.PI / 5;
    studio.tracks!.push({
      id: uuid(),
      property: 'rotation',
      spanId: studio.spans.at(-1)!.id,
      keyframes: [
        [up, 0],
        [up + 23, raised],
        [down, raised],
        [down + 23, 0],
      ].map(([frame, value]) => ({ id: uuid(), frame, value, easing: 'ease-in-out' })),
    });
  }
  signal('West signal', 157, 139, 1, 7, 137);
  signal('East signal', 434, 191, 0.78, 66, 198);
  for (const span of studio.spans) span.endFrame = studio.scenes[0].frameCount;
  studio.markers = [
    { id: uuid(), sceneId, frame: 0, name: 'Approach' },
    { id: uuid(), sceneId, frame: 114, name: 'Both clear' },
    { id: uuid(), sceneId, frame: 221, name: 'Departure' },
  ];
  return withStudioProject(graph, studio);
}
