import type { Graph } from '../model/types';
import { withStudioProject } from './authoring';
import {
  getStudioProject,
  StudioDocumentError,
  type StudioPositionTween,
  validateStudioCurvature,
  validateStudioPositionTween,
} from './document';

export type StudioPositionSegmentEdit = { keyframeId: string; curvature: number | null };

function invalid(path: string, message: string): never {
  throw new StudioDocumentError(422, 'STUDIO_INVALID_INPUT', path, message);
}

/** One edit can change the track defaults and any number of its outgoing segments.
 * Removing a default leaves explicit segment settings intact. */
export function setStudioPositionTween(
  graph: Graph,
  trackId: string,
  tween: StudioPositionTween | null,
  segments: readonly StudioPositionSegmentEdit[] = [],
  path = 'positionTween',
): Graph {
  const project = getStudioProject(graph);
  const tracks = project?.tracks;
  const track = tracks?.find(({ id }) => id === trackId);
  if (!project || !tracks || !track || track.property !== 'position')
    invalid(path + '.trackId', 'Choose a saved position track.');
  if (tween !== null) validateStudioPositionTween(tween, path + '.tween');
  if (!Array.isArray(segments)) invalid(path + '.segments', 'Provide a list of position segments.');
  const keys = new Set(track.keyframes.map((key) => key.id));
  const edits = new Map<string, number | null>();
  for (const [index, edit] of segments.entries()) {
    const at = path + '.segments.' + index;
    if (
      !edit ||
      typeof edit !== 'object' ||
      Array.isArray(edit) ||
      !Object.hasOwn(edit, 'keyframeId') ||
      !Object.hasOwn(edit, 'curvature') ||
      Object.keys(edit).some((k) => k !== 'keyframeId' && k !== 'curvature')
    )
      invalid(at, 'Specify a keyframe ID and curvature for each segment.');
    const { keyframeId, curvature } = edit;
    if (!keys.has(keyframeId) || edits.has(keyframeId))
      invalid(at + '.keyframeId', 'Choose distinct keyframes on this position track.');
    if (curvature !== null) validateStudioCurvature(curvature, at + '.curvature');
    edits.set(keyframeId, curvature);
  }
  const { positionTween: previous, ...rest } = track;
  let changed =
    previous?.curvature !== tween?.curvature ||
    previous?.continuous !== tween?.continuous ||
    previous?.smoothChanges !== tween?.smoothChanges;
  const keyframes = !edits.size
    ? track.keyframes
    : track.keyframes.map((key) => {
        const edit = edits.get(key.id);
        if (edit === undefined || key.curvature === (edit ?? undefined)) return key;
        changed = true;
        const { curvature: _curvature, ...item } = key;
        return edit === null ? item : { ...item, curvature: edit };
      });
  if (!changed) return graph;
  const updated = { ...rest, keyframes, ...(tween && { positionTween: { ...tween } }) };
  return withStudioProject(graph, {
    ...project,
    tracks: tracks.map((item) => (item === track ? updated : item)),
  });
}
