import { useState } from 'react';
import { Modal } from '../components/Modal';
import { studioTrackProperties, type StudioProjectV1, type StudioTrack } from './document';
import {
  canAnimateStudioProperty,
  evaluateStudioTrack,
  type StudioKeyframeInput,
} from './keyframes';
import {
  StudioKeyframeEditor,
  studioKeyframePropertyLabels,
  studioStaticKeyframeValue,
} from './StudioKeyframesPanel';

export interface StudioKeyframeRequest {
  origin: 'score' | 'stage';
  spanId: string;
  sceneId: string;
  sceneFrame: number;
  property?: StudioTrack['property'];
  keyframeId?: string;
}

interface StudioKeyframeDialogProps {
  project: StudioProjectV1;
  request: StudioKeyframeRequest;
  close: () => void;
  add: (spanId: string, property: StudioTrack['property'], input: StudioKeyframeInput) => void;
  update: (trackId: string, keyframeId: string, input: StudioKeyframeInput) => void;
  remove: (trackId: string, keyframeId: string) => void;
  record?: () => void;
}

export function StudioKeyframeDialog({
  project,
  request,
  close,
  add,
  update,
  remove,
  record,
}: StudioKeyframeDialogProps) {
  const [picked, setPicked] = useState<StudioTrack['property']>(request.property ?? 'position');
  const [error, setError] = useState('');
  const span = project.spans.find(({ id }) => id === request.spanId);
  const channel = span && project.channels.find(({ id }) => id === span.channelId);
  const sprite = span && project.sprites.find(({ id }) => id === span.spriteId);
  const cast = sprite && project.cast.find(({ id }) => id === sprite.castId);
  const allowed = sprite
    ? studioTrackProperties.filter((property) =>
        canAnimateStudioProperty(project, sprite, property),
      )
    : [];
  const property = request.property ?? (allowed.includes(picked) ? picked : allowed[0]);
  const track = project.tracks?.find(
    ({ spanId, property: kind }) => spanId === request.spanId && kind === property,
  );
  const offset = span ? request.sceneFrame - span.firstFrame : -1;
  const keyframe = track?.keyframes.find(({ id, frame }) =>
    request.keyframeId ? id === request.keyframeId : frame === offset,
  );
  const ends = span && span.endFrame - span.firstFrame - 1;
  const frame = keyframe?.frame ?? offset;
  const title = request.origin === 'stage' ? 'Edit Stage keyframes' : 'Edit Score keyframe';
  if (
    !span ||
    channel?.sceneId !== request.sceneId ||
    !sprite ||
    !property ||
    !allowed.includes(property) ||
    ends === undefined ||
    frame < 0 ||
    frame > ends ||
    (request.keyframeId && !keyframe)
  )
    return (
      <Modal title={title} close={close}>
        <p role="status">This keyframe or span is no longer available for editing.</p>
      </Modal>
    );

  const value =
    keyframe?.value ??
    (track && evaluateStudioTrack(track, frame)) ??
    studioStaticKeyframeValue(property, sprite, cast?.content);

  function perform(action: () => void) {
    setError('');
    try {
      action();
      close();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The keyframe edit could not be saved.');
    }
  }

  return (
    <Modal title={title} close={close}>
      <div className="studio-keyframes studio-keyframes-dialog">
        <div className="studio-keyframe-heading">
          <strong>{sprite.name}</strong>
          <span>Frame {span.firstFrame + frame}</span>
        </div>
        {request.origin === 'stage' && (
          <label>
            Animated property
            <select
              value={property}
              onChange={(event) => {
                setPicked(event.currentTarget.value as StudioTrack['property']);
                setError('');
              }}
            >
              {allowed.map((kind) => (
                <option key={kind} value={kind}>
                  {studioKeyframePropertyLabels[kind]}
                </option>
              ))}
            </select>
          </label>
        )}
        <StudioKeyframeEditor
          key={`${span.id}/${property}/${keyframe?.id ?? 'new'}/${frame}/${keyframe?.easing ?? 'linear'}/${JSON.stringify(value)}`}
          property={property}
          frame={frame}
          value={value}
          easing={keyframe?.easing}
          maxFrame={ends}
          onSave={(input) =>
            perform(() => {
              if (track && keyframe) update(track.id, keyframe.id, input);
              else add(span.id, property, input);
            })
          }
          onRemove={
            track && keyframe ? () => perform(() => remove(track.id, keyframe.id)) : undefined
          }
        />
        {record && property === 'position' && (
          <button type="button" onClick={record}>
            Record position on Stage
          </button>
        )}
        {error && (
          <p className="studio-keyframe-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
