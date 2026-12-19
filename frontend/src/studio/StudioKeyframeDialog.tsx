import { useState } from 'react';
import { Modal } from '../components/Modal';
import { studioTrackProperties, type StudioProjectV1, type StudioTrack } from './document';
import type { StudioKeyframeTarget } from './keyframe-authoring';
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
import { useScoreDraftSave } from './StudioScoreEventForms';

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
  edit: (target: StudioKeyframeTarget, input?: StudioKeyframeInput) => Promise<void>;
  onTweenPosition?: (trackId: string) => void;
  onRecordMotion?: (spanIds: readonly string[], firstFrame: number) => void;
  record?: () => void;
}

export function StudioKeyframeDialog({
  project: currentProject,
  request,
  close,
  edit,
  onTweenPosition,
  onRecordMotion,
  record,
}: StudioKeyframeDialogProps) {
  const [picked, setPicked] = useState<StudioTrack['property']>(request.property ?? 'position');
  const [project] = useState(currentProject);
  const { alert, error, save, saving } = useScoreDraftSave();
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

  const target = {
    span,
    sceneId: request.sceneId,
    property,
    trackId: track?.id,
    original: keyframe,
  };

  return (
    <Modal title={title} close={close} dismissible={!saving}>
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
              disabled={saving}
              onChange={(event) => setPicked(event.currentTarget.value as StudioTrack['property'])}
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
          disabled={saving}
          onSave={(input) => void save(() => edit(target, input), close)}
          onRemove={keyframe ? () => void save(() => edit(target), close) : undefined}
        />
        {track?.property === 'position' && onTweenPosition && (
          <button type="button" disabled={saving} onClick={() => onTweenPosition(track.id)}>
            Tweening…
          </button>
        )}
        {onRecordMotion && property === 'position' && !sprite.locked && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onRecordMotion([span.id], span.firstFrame + frame)}
          >
            Record motion…
          </button>
        )}
        {record && property === 'position' && (
          <button type="button" onClick={record} disabled={saving}>
            Record position on Stage
          </button>
        )}
        {error && (
          <p className="studio-keyframe-error" role="alert" tabIndex={-1} ref={alert}>
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
