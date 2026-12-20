import { StorageError } from '../model/errors';
import {
  addStudioKeyframe,
  addStudioSpan,
  placeStudioMember,
  withStudioProject,
} from '../studio/authoring';
import { upsertStudioCastMember } from '../studio/cast-authoring';
import { emptyStudioProject, type Scene } from '../studio/document';
import { upsertStudioChannel, upsertStudioScene } from '../studio/score-authoring';
import type { StudioWorkflowPlanner } from './workflow-host';

function invalid(message: string): never {
  throw new StorageError(422, message);
}

// Resolve names only inside this invocation. A name from an import or a previous
// run must never silently become the target of an edit.
export function createStudioWorkflowPlanner(): StudioWorkflowPlanner {
  const scenes = new Map<string, Scene>();
  const members = new Map<string, string>();
  const placements = new Map<
    string,
    { spanId: string; firstFrame: number; durationFrames: number }
  >();
  return (graph, action) => {
    const name = action.name.trim();
    if (!name) invalid('Enter a scene or placement name.');
    switch (action.kind) {
      case 'createScene': {
        if (scenes.has(name)) invalid('Choose a different name for each scene in this workflow.');
        const { frameCount } = action;
        if (!Number.isSafeInteger(frameCount) || frameCount < 1)
          invalid('Enter a positive whole number of frames for the scene.');
        const scene = { id: crypto.randomUUID(), name, frameCount };
        const target =
          graph.diagram.settings.studio === undefined
            ? withStudioProject(graph, emptyStudioProject())
            : graph;
        const next = upsertStudioScene(target, scene);
        scenes.set(name, scene);
        return { graph: next, message: `Scene “${name}” · ${frameCount} frames` };
      }
      case 'placeNode': {
        const { firstFrame, durationFrames, nodeId, x, y } = action;
        const scene = scenes.get(action.scene.trim());
        if (!scene) invalid('Create the named scene earlier in this workflow.');
        if (placements.has(name))
          invalid('Choose a different name for each placement in this workflow.');
        const node = graph.nodes.find(({ id }) => id === nodeId);
        if (!node) invalid('Choose a node in this diagram.');
        if (
          !Number.isSafeInteger(firstFrame) ||
          firstFrame < 0 ||
          !Number.isSafeInteger(durationFrames) ||
          durationFrames < 1 ||
          firstFrame + durationFrames > scene.frameCount
        )
          invalid(
            `The entire placement must fit within frames 0–${scene.frameCount - 1} of “${scene.name}”.`,
          );
        let castId = members.get(nodeId);
        if (!castId) {
          castId = crypto.randomUUID();
          graph = upsertStudioCastMember(graph, {
            id: castId,
            name: node.title,
            content: { kind: 'chartNode' },
          });
          members.set(nodeId, castId);
        }
        const sprite = placeStudioMember(graph, castId, { xPx: x, yPx: y }, { name, nodeId });
        // Reserve a layer per placement, including when spans are authored out of order.
        const channel = { id: crypto.randomUUID(), name, sceneId: scene.id };
        const placed = addStudioSpan(
          upsertStudioChannel(sprite.graph, channel),
          sprite.spriteId,
          channel.id,
          firstFrame,
          durationFrames,
        );
        placements.set(name, { spanId: placed.spanId, firstFrame, durationFrames });
        return {
          graph: placed.graph,
          message: `“${node.title}” as “${name}” · ${scene.name}, frames ${firstFrame}–${firstFrame + durationFrames - 1} at (${x}, ${y})`,
        };
      }
      case 'keyframePosition': {
        const placement = placements.get(name);
        if (!placement) invalid('Place the named sprite earlier in this workflow.');
        const { frame, x, y } = action;
        if (!Number.isSafeInteger(frame) || frame < 0 || frame >= placement.durationFrames)
          invalid(`Choose a frame offset from 0 to ${placement.durationFrames - 1} for “${name}”.`);
        return {
          graph: addStudioKeyframe(graph, placement.spanId, 'position', {
            frame,
            value: { xPx: x, yPx: y },
          }),
          message: `“${name}” · frame ${placement.firstFrame + frame} (+${frame}) at (${x}, ${y})`,
        };
      }
    }
  };
}
