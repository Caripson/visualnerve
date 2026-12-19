import { blankGraph } from '../model/types';
import { emptyStudioProject, type CastContent, type StudioStageFrame } from './document';

const uuid = () => crypto.randomUUID();

/** Editable Cast artwork with one channel per placement on a waiting Score. */
export function interactiveExample(name: string, scene: string, frame: StudioStageFrame) {
  const graph = blankGraph(name, 'freeform');
  const studio = emptyStudioProject();
  const sceneId = uuid();
  const frameCount = 1800;
  studio.stageFrame = frame;
  studio.scenes.push({ id: sceneId, name: scene, frameCount });
  studio.cues = [{ id: uuid(), sceneId, frame: 0, action: { kind: 'wait', signal: 'finish' } }];
  function add(
    name: string,
    content: CastContent,
    xPx: number,
    yPx: number,
    widthPx: number,
    heightPx: number,
  ) {
    const castId = uuid();
    studio.cast.push({ id: castId, name, content });
    return place(name, castId, xPx, yPx, widthPx, heightPx);
  }
  function place(
    name: string,
    castId: string,
    xPx: number,
    yPx: number,
    widthPx: number,
    heightPx: number,
    editable?: boolean,
  ) {
    const id = uuid(),
      channelId = uuid();
    studio.sprites.push({
      id,
      castId,
      name,
      opacity: 1,
      ...(editable !== undefined && { editable }),
      transform: { xPx, yPx, widthPx, heightPx, rotationRad: 0 },
    });
    studio.channels.push({ id: channelId, name, sceneId });
    studio.spans.push({ id: uuid(), channelId, spriteId: id, firstFrame: 0, endFrame: frameCount });
    return id;
  }
  function block(name: string, fill: string, x: number, y: number, width: number, height: number) {
    return add(
      name,
      { kind: 'shape', shape: 'rectangle', style: { fill, stroke: fill, strokeWidthPx: 0 } },
      x,
      y,
      width,
      height,
    );
  }
  return { graph, studio, add, block, place };
}
