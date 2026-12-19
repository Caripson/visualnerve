import { blankGraph } from '../model/types';
import { withStudioProject } from './authoring';
import { emptyStudioProject, type CastContent, type StudioKeyframeValue } from './document';

const uuid = () => crypto.randomUUID();

const handoff = `    if event.frame == 30 then
      puppetSprite 1, true
      signal score "hold"
    end if
    if event.frame == 90 then
      puppetSprite 1, false
      signal score "release"
    end if
    if event.frame == 120 then
      signal score "again"
    end if`;

const source = `on moviePointer
  if event.phase == "down" and event.button == "primary" then
${handoff}
  end if
end

on movieKey
  if event.phase == "down" and event.key == "Enter" and event.repeat == false then
${handoff}
  end if
end`;

export function createStudioHandoffExample(name: string) {
  const graph = blankGraph(name, 'freeform');
  graph.diagram.description =
    'Hold the sun while the Score cursor travels to the next stop. Release it to follow the saved animation again.';
  const project = emptyStudioProject();
  project.stageFrame = { widthPx: 640, heightPx: 360, background: '#182b50' };
  const sceneId = uuid();
  // Wait cues stop the playhead, but the run clock continues while the viewer decides.
  project.scenes.push({ id: sceneId, name: 'Solar arc', frameCount: 1800 });
  const sunrise = uuid();
  project.markers = [{ id: sunrise, sceneId, name: 'Start', frame: 0 }];
  project.cues = [
    { id: uuid(), sceneId, frame: 30, action: { kind: 'wait', signal: 'hold' } },
    { id: uuid(), sceneId, frame: 90, action: { kind: 'wait', signal: 'release' } },
    {
      id: uuid(),
      sceneId,
      frame: 120,
      action: { kind: 'wait', signal: 'again', markerId: sunrise },
    },
  ];

  // Keep the backdrop as untimed Cast artwork so the two moving channels are easy to find.
  function member(name: string, content: CastContent) {
    const castId = uuid();
    project.cast.push({ id: castId, name, content });
    return (xPx: number, yPx: number, widthPx: number, heightPx: number) => {
      const id = uuid();
      project.sprites.push({
        id,
        castId,
        name,
        opacity: 1,
        transform: { xPx, yPx, widthPx, heightPx, rotationRad: 0 },
      });
      return id;
    };
  }
  const ellipse = (name: string, fill: string, stroke?: string) =>
    member(name, {
      kind: 'shape',
      shape: 'ellipse',
      style: { fill, ...(stroke && { stroke }), strokeWidthPx: stroke ? 3 : 0 },
    });
  const bar = (name: string, fill: string) =>
    member(name, { kind: 'shape', shape: 'rectangle', style: { fill, strokeWidthPx: 0 } });
  const caption = (text: string, fontSizePx: number, color: string) =>
    member(text, {
      kind: 'text',
      text,
      style: {
        textAlign: 'center',
        fontWeight: 'bold',
        fontSizePx,
        color,
        background: 'transparent',
      },
    });
  const centerX = (frame: number) => 80 + frame * 4;
  const centerY = (frame: number) => 66 + Math.round(104 * ((frame - 60) / 60) ** 2);
  const guide = ellipse('Orbit dot', '#819fcb');
  for (let frame = 0; frame <= 120; frame += 5) guide(centerX(frame) - 2, centerY(frame) - 2, 4, 4);
  ellipse('Far hills', '#395782')(0, 174, 442, 122);
  ellipse('Eastern ridge', '#45679a')(238, 158, 402, 148);
  ellipse('Near hills', '#2a456c')(38, 194, 562, 108);
  bar('Clock face', '#0e203c')(0, 216, 640, 144);
  bar('Score rail', '#597398')(80, 250, 480, 4);
  const stop = ellipse('Stop', '#597398');
  for (const [frame, label] of [
    [0, 'START'],
    [30, 'HOLD'],
    [90, 'RELEASE'],
    [120, 'AGAIN'],
  ] as const) {
    stop(centerX(frame) - 6, 246, 12, 12);
    caption(label, 14, '#aac6e6')(centerX(frame) - 56, 263, 112, 36);
  }
  caption('Click the sun at each stop', 22, '#ffffff')(20, 295, 600, 48);
  const sun = ellipse('Sun', '#ff985f', '#ffecb6')(48, 138, 64, 64);
  const cursor = ellipse('Score cursor', '#6de6cf', '#effff7')(69, 241, 22, 22);
  const sunChannel = uuid();
  const cursorChannel = uuid();
  project.channels.push(
    { id: sunChannel, name: 'Sun', sceneId },
    { id: cursorChannel, name: 'Score cursor', sceneId },
  );
  project.tracks = [];
  function track(
    spanId: string,
    property: 'position' | 'color',
    keys: [number, StudioKeyframeValue][],
  ) {
    project.tracks!.push({
      id: uuid(),
      spanId,
      property,
      keyframes: keys.map(([frame, value]) => ({ id: uuid(), frame, value })),
    });
  }
  // The unowned sun vanishes at frames 46–74. Its second span has its own local keys.
  for (const [firstFrame, lastFrame, from, to] of [
    [0, 45, '#ff985f', '#ffda54'],
    [75, 120, '#ffda54', '#ff805b'],
  ] as const) {
    const id = uuid();
    project.spans.push({
      id,
      spriteId: sun,
      channelId: sunChannel,
      firstFrame,
      endFrame: lastFrame + 1,
    });
    track(
      id,
      'position',
      [0, 15, 30, 45].map((frame) => [
        frame,
        { xPx: centerX(firstFrame + frame) - 32, yPx: centerY(firstFrame + frame) - 32 },
      ]),
    );
    track(id, 'color', [
      [0, from],
      [30, to],
    ]);
  }
  const cursorSpan = uuid();
  project.spans.push({
    id: cursorSpan,
    spriteId: cursor,
    channelId: cursorChannel,
    firstFrame: 0,
    endFrame: 121,
  });
  track(cursorSpan, 'position', [
    [0, { xPx: 69, yPx: 241 }],
    [120, { xPx: 549, yPx: 241 }],
  ]);
  const definitionId = uuid();
  graph.diagram.settings.behaviors = {
    bindings: [],
    definitions: [{ id: definitionId, name: 'Hold the sun', version: 4, source }],
  };
  project.movieBehaviors = [{ id: uuid(), definitionId, parameters: {}, enabled: true }];
  return withStudioProject(graph, project);
}
