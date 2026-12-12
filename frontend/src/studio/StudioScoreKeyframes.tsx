import { Diamond, DiamondPlus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  studioTrackProperties,
  type ScoreSpan,
  type SpriteInstance,
  type StudioKeyframe,
  type StudioProjectV1,
  type StudioTrack,
} from './document';
import { canAnimateStudioProperty } from './keyframes';
import { studioKeyframePropertyLabels } from './StudioKeyframesPanel';

const markerSize = 24;
const dragThreshold = 4;

type OpenKeyframe = (
  spanId: string,
  property: StudioTrack['property'],
  keyframeId?: string,
  sceneFrame?: number,
) => void;

export function StudioScoreKeyframeAdd({
  project,
  span,
  sprite,
  frame,
  tracks,
  onEdit,
}: {
  project: StudioProjectV1;
  span: ScoreSpan;
  sprite: SpriteInstance;
  frame: number;
  tracks: readonly StudioTrack[];
  onEdit: OpenKeyframe;
}) {
  const [requestedProperty, setRequestedProperty] = useState<StudioTrack['property']>('position');
  const properties = studioTrackProperties.filter((value) =>
    canAnimateStudioProperty(project, sprite, value),
  );
  const property = properties.includes(requestedProperty) ? requestedProperty : properties[0];
  const keyframe = tracks
    .find((track) => track.property === property)
    ?.keyframes.find((key) => key.frame + span.firstFrame === frame);
  const inSpan = frame >= span.firstFrame && frame < span.endFrame;
  if (!properties.length) return null;
  const label = `${keyframe ? 'Edit' : 'Add'} keyframe at frame ${frame}`;
  return (
    <div className="studio-score-keyframe-add">
      <select
        aria-label="Score keyframe property"
        value={property}
        onChange={(event) =>
          setRequestedProperty(event.currentTarget.value as StudioTrack['property'])
        }
      >
        {properties.map((value) => (
          <option value={value} key={value}>
            {studioKeyframePropertyLabels[value]}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="studio-action-icon"
        aria-label={label}
        disabled={!inSpan}
        title={inSpan ? label : 'Move the playhead inside the selected span.'}
        onClick={() => onEdit(span.id, property, keyframe?.id, frame)}
      >
        {keyframe ? (
          <Diamond size={16} aria-hidden="true" />
        ) : (
          <DiamondPlus size={16} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

interface KeyframeDrag {
  button: HTMLButtonElement;
  pointerId: number;
  keyframeId: string;
  firstOffset: number;
  startX: number;
  startTrackX: number;
  top: number;
  moved: boolean;
}

function limitedOffset(value: number, span: ScoreSpan) {
  return Math.min(span.endFrame - span.firstFrame - 1, Math.max(0, value));
}

function markerStyle(frame: number, top: number, pixelsPerFrame: number): CSSProperties {
  const left = frame * pixelsPerFrame;
  return { left, top, marginLeft: -Math.min(left, markerSize / 2) };
}

export function StudioScoreKeyframeTrack({
  track,
  span,
  spriteName,
  pixelsPerFrame,
  editable,
  selectedKeyframeId,
  onSelect,
  onMove,
}: {
  track: StudioTrack;
  span: ScoreSpan;
  spriteName: string;
  pixelsPerFrame: number;
  editable: boolean;
  selectedKeyframeId?: string;
  onSelect: (keyframe: StudioKeyframe) => void;
  onMove?: (trackId: string, keyframeId: string, frame: number) => void;
}) {
  const lane = useRef<HTMLDivElement>(null);
  const gesture = useRef<KeyframeDrag>(undefined);
  const [preview, setPreview] = useState<{ offset: number; top: number; occupied: boolean }>();
  const { markers, height } = useMemo(() => {
    const rowEnds: number[] = [];
    const markers = [...track.keyframes]
      .sort((a, b) => a.frame - b.frame)
      .map((keyframe) => {
        const frame = span.firstFrame + keyframe.frame;
        const left = Math.max(0, frame * pixelsPerFrame - markerSize / 2);
        const available = rowEnds.findIndex((end) => end <= left);
        const row = available === -1 ? rowEnds.length : available;
        rowEnds[row] = left + markerSize;
        return { keyframe, frame, top: row * markerSize };
      });
    return { markers, height: rowEnds.length * markerSize + 1 };
  }, [track.keyframes, span.firstFrame, pixelsPerFrame]);

  const cancel = useCallback(() => {
    const active = gesture.current;
    if (!active) return;
    gesture.current = undefined;
    setPreview(undefined);
    if (active.button.hasPointerCapture?.(active.pointerId))
      active.button.releasePointerCapture(active.pointerId);
  }, []);
  useLayoutEffect(cancel, [
    cancel,
    track.keyframes,
    span.id,
    span.firstFrame,
    span.endFrame,
    pixelsPerFrame,
  ]);
  useEffect(() => {
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, [cancel]);

  const begin = (event: PointerEvent<HTMLButtonElement>, keyframe: StudioKeyframe, top: number) => {
    if (!onMove || gesture.current || event.button !== 0 || event.isPrimary === false) return;
    const trackBounds = lane.current?.getBoundingClientRect();
    if (!trackBounds) return;
    const button = event.currentTarget;
    try {
      button.setPointerCapture?.(event.pointerId);
    } catch {
      return;
    }
    event.preventDefault();
    button.focus({ preventScroll: true });
    gesture.current = {
      button,
      pointerId: event.pointerId,
      keyframeId: keyframe.id,
      firstOffset: keyframe.frame,
      startX: event.clientX,
      startTrackX: trackBounds.left,
      top,
      moved: false,
    };
  };

  const dragOffset = (event: PointerEvent<HTMLButtonElement>, active: KeyframeDrag) => {
    const trackX = lane.current?.getBoundingClientRect().left ?? active.startTrackX;
    const dx = event.clientX - active.startX - (trackX - active.startTrackX);
    if (!active.moved && Math.abs(dx) < dragThreshold) return undefined;
    active.moved = true;
    return limitedOffset(active.firstOffset + Math.round(dx / pixelsPerFrame), span);
  };

  const update = (event: PointerEvent<HTMLButtonElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId || active.button !== event.currentTarget)
      return;
    const offset = dragOffset(event, active);
    if (offset === undefined) return;
    setPreview({
      offset,
      top: active.top,
      occupied: track.keyframes.some((key) => key.id !== active.keyframeId && key.frame === offset),
    });
  };

  const finish = (event: PointerEvent<HTMLButtonElement>, commit: boolean) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId || active.button !== event.currentTarget)
      return;
    const offset = commit ? dragOffset(event, active) : undefined;
    cancel();
    const keyframe = track.keyframes.find((key) => key.id === active.keyframeId);
    if (!commit || !keyframe || keyframe.frame !== active.firstOffset) return;
    if (offset === undefined) onSelect(keyframe);
    else if (offset !== keyframe.frame) onMove?.(track.id, keyframe.id, offset);
  };

  const moveOnKey = (event: KeyboardEvent<HTMLButtonElement>, keyframe: StudioKeyframe) => {
    if (event.key === 'Escape' && gesture.current) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    if (!onMove || gesture.current || event.ctrlKey || event.metaKey || event.altKey) return;
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const offset = limitedOffset(keyframe.frame + direction * (event.shiftKey ? 10 : 1), span);
    if (offset !== keyframe.frame) onMove(track.id, keyframe.id, offset);
  };

  const property = studioKeyframePropertyLabels[track.property];
  return (
    <li className="studio-score-row studio-score-keyframe-lane">
      <span className="studio-score-track-label" title={`${spriteName} · ${property}`}>
        <Diamond size={12} aria-hidden="true" /> {property}
      </span>
      <div
        className="studio-score-track"
        role="group"
        aria-label={`${property} keyframes for ${spriteName}`}
        ref={lane}
        style={{ minHeight: height }}
      >
        {markers.map(({ keyframe, frame, top }) => (
          <button
            key={keyframe.id}
            type="button"
            className="studio-score-keyframe"
            data-score-frame={frame}
            data-keyframe-id={keyframe.id}
            style={markerStyle(frame, top, pixelsPerFrame)}
            aria-label={`${editable ? 'Edit' : 'Preview'} ${property} keyframe at frame ${frame}`}
            aria-pressed={selectedKeyframeId === keyframe.id}
            aria-keyshortcuts={
              onMove ? 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight' : undefined
            }
            title={onMove ? 'Edit keyframe. Drag or use arrow keys to move it.' : `Frame ${frame}`}
            onClick={(event) => {
              if (!onMove || event.detail === 0) onSelect(keyframe);
            }}
            onPointerDown={(event) => begin(event, keyframe, top)}
            onPointerMove={update}
            onPointerUp={(event) => finish(event, true)}
            onPointerCancel={(event) => finish(event, false)}
            onLostPointerCapture={(event) => finish(event, false)}
            onKeyDown={(event) => moveOnKey(event, keyframe)}
          >
            <Diamond size={13} aria-hidden="true" />
          </button>
        ))}
        {preview && (
          <span
            className="studio-score-keyframe-preview"
            aria-hidden="true"
            data-keyframe-preview-frame={span.firstFrame + preview.offset}
            data-occupied={preview.occupied || undefined}
            style={markerStyle(span.firstFrame + preview.offset, preview.top, pixelsPerFrame)}
          >
            <Diamond size={13} aria-hidden="true" />
          </span>
        )}
      </div>
    </li>
  );
}
