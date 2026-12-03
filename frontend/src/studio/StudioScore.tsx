import { ArrowRight, Code2, Flag, Plus } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { ScoreChannel, ScoreSpan, StudioProjectV1 } from './document';
import { studioCastDragType } from './StudioCastPanel';
import './score.css';

type SpanRange = Pick<ScoreSpan, 'firstFrame' | 'endFrame' | 'channelId'>;
type DragMode = 'move' | 'start' | 'end';

interface StudioScoreProps {
  project: StudioProjectV1;
  sceneId: string;
  playheadFrame?: number;
  previewFrame?: number;
  selectedSpriteId?: string;
  selectedSpanId?: string;
  onSelect: (spriteId: string, spanId: string) => void;
  onAddChannel: () => void;
  onUpdateSpan: (spanId: string, range: SpanRange) => void;
  onRemoveSpan?: (spanId: string) => void;
  onRemoveChannel?: (channelId: string) => void;
  onDropCast: (castId: string, target: { channelId: string; firstFrame: number }) => void;
  onPreviewFrame?: (frame: number) => void;
  onSelectFrameBehavior?: (frame: number) => void;
}

interface SpanDrag {
  sceneId: string;
  span: ScoreSpan;
  mode: DragMode;
  pointerId: number;
  clientX: number;
  scrollLeft: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const zoomLevels = [50, 100, 150, 200, 300];
const pointSize = 24;

type PointKind = 'markers' | 'cues' | 'frameCode';

const pointLanes = {
  markers: { name: 'Markers', icon: Flag },
  cues: { name: 'Cues', icon: ArrowRight },
  frameCode: { name: 'Frame code', icon: Code2 },
};

interface ScorePoint {
  id: string;
  frame: number;
  label: string;
}

function scorePoints(project: StudioProjectV1, sceneId: string): Record<PointKind, ScorePoint[]> {
  const markers = project.markers ?? [];
  const markerNames = new Map(markers.map(({ id, name }) => [id, name]));
  return {
    markers: markers
      .filter((marker) => marker.sceneId === sceneId)
      .map(({ id, frame, name }) => ({ id, frame, label: `Marker ${name} at frame ${frame}` })),
    cues: (project.cues ?? [])
      .filter((cue) => cue.sceneId === sceneId)
      .map(({ id, frame, action }) => {
        const marker = markerNames.get(action.markerId ?? '');
        const description =
          action.kind === 'wait'
            ? `Wait for ${action.signal}${marker ? `, then go to ${marker}` : ''}`
            : `${action.kind === 'loop' ? 'Loop to' : 'Go to'} ${marker ?? 'marker'}`;
        return { id, frame, label: `Cue at frame ${frame}, ${description}` };
      }),
    frameCode: [
      ...new Set(
        (project.frameBehaviors ?? [])
          .filter((binding) => binding.sceneId === sceneId)
          .map(({ frame }) => frame),
      ),
    ].map((frame) => ({
      id: `${sceneId}/${frame}`,
      frame,
      label: `Frame code at frame ${frame}`,
    })),
  };
}

function ScorePointLane({
  kind,
  points,
  pixelsPerFrame,
  selected,
  onSelect,
}: {
  kind: PointKind;
  points: ScorePoint[];
  pixelsPerFrame: number;
  selected: string | undefined;
  onSelect: (point: ScorePoint) => void;
}) {
  const { name, icon: Icon } = pointLanes[kind];
  const { layout, height } = useMemo(() => {
    const rowEnds: number[] = [];
    const layout = [...points]
      .sort((a, b) => a.frame - b.frame)
      .map((point) => {
        const left = point.frame * pixelsPerFrame;
        const freeRow = rowEnds.findIndex((end) => end <= left);
        const row = freeRow < 0 ? rowEnds.length : freeRow;
        rowEnds[row] = left + pointSize;
        return { point, left, top: row * pointSize };
      });
    return { layout, height: rowEnds.length * pointSize + 1 };
  }, [points, pixelsPerFrame]);
  if (!layout.length) return null;
  return (
    <div
      className="studio-score-row studio-score-point-lane"
      role="group"
      aria-label={`Score ${name.toLowerCase()}`}
    >
      <span className="studio-score-track-label">{name}</span>
      <div className="studio-score-track" style={{ height }}>
        {layout.map(({ point, left, top }) => (
          <button
            key={point.id}
            className="studio-score-point"
            type="button"
            data-score-frame={point.frame}
            style={{ left, top, width: pointSize, height: pointSize }}
            aria-label={point.label}
            title={point.label}
            aria-pressed={selected === point.id}
            onClick={() => onSelect(point)}
          >
            <Icon aria-hidden="true" size={14} />
          </button>
        ))}
      </div>
    </div>
  );
}

function sameRange(a: SpanRange, b: SpanRange): boolean {
  return a.channelId === b.channelId && a.firstFrame === b.firstFrame && a.endFrame === b.endFrame;
}

function editRange(
  span: ScoreSpan,
  mode: DragMode,
  delta: number,
  channelId: string,
  frameCount: number,
): SpanRange {
  const { firstFrame, endFrame } = span;
  if (mode === 'start')
    return {
      channelId: span.channelId,
      firstFrame: clamp(firstFrame + delta, 0, endFrame - 1),
      endFrame,
    };
  if (mode === 'end')
    return {
      channelId: span.channelId,
      firstFrame,
      endFrame: clamp(endFrame + delta, firstFrame + 1, frameCount),
    };
  const length = endFrame - firstFrame;
  const start = clamp(firstFrame + delta, 0, frameCount - length);
  return { channelId, firstFrame: start, endFrame: start + length };
}

function spanStyle(range: SpanRange, pixelsPerFrame: number): CSSProperties {
  return {
    left: range.firstFrame * pixelsPerFrame,
    width: (range.endFrame - range.firstFrame) * pixelsPerFrame,
  };
}

function ScoreRangeEditor({
  span,
  channels,
  frameCount,
  onUpdateSpan,
  onRemoveSpan,
}: {
  span: ScoreSpan;
  channels: ScoreChannel[];
  frameCount: number;
  onUpdateSpan: StudioScoreProps['onUpdateSpan'];
  onRemoveSpan?: StudioScoreProps['onRemoveSpan'];
}) {
  const key = `${span.id}/${span.channelId}/${span.firstFrame}/${span.endFrame}`;
  const [draft, setDraft] = useState<{
    key: string;
    channelId: string;
    firstFrame: string;
    endFrame: string;
  }>();
  const fields =
    draft?.key === key
      ? draft
      : {
          key,
          channelId: span.channelId,
          firstFrame: String(span.firstFrame),
          endFrame: String(span.endFrame),
        };
  const range = {
    channelId: fields.channelId,
    firstFrame: Number(fields.firstFrame),
    endFrame: Number(fields.endFrame),
  };
  const changed = !sameRange(span, range);

  return (
    <form
      aria-label="Selected Score span"
      className="studio-score-range"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) onUpdateSpan(span.id, range);
      }}
    >
      <label>
        Channel
        <select
          value={fields.channelId}
          onChange={(event) => setDraft({ ...fields, channelId: event.target.value })}
        >
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              {channel.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        First frame
        <input
          type="number"
          min={0}
          max={frameCount - 1}
          required
          value={fields.firstFrame}
          onChange={(event) => setDraft({ ...fields, firstFrame: event.target.value })}
        />
      </label>
      <label>
        End frame (exclusive)
        <input
          type="number"
          min={1}
          max={frameCount}
          required
          value={fields.endFrame}
          onChange={(event) => setDraft({ ...fields, endFrame: event.target.value })}
        />
      </label>
      <button type="submit" disabled={!changed}>
        Apply range
      </button>
      {onRemoveSpan && (
        <button type="button" onClick={() => onRemoveSpan(span.id)}>
          Remove span
        </button>
      )}
    </form>
  );
}

export function StudioScore({
  project,
  sceneId,
  playheadFrame,
  previewFrame,
  selectedSpriteId,
  selectedSpanId,
  onSelect,
  onAddChannel,
  onUpdateSpan,
  onRemoveSpan,
  onRemoveChannel,
  onDropCast,
  onPreviewFrame,
  onSelectFrameBehavior,
}: StudioScoreProps) {
  const heading = useId();
  const shortcuts = useId();
  const rulerHelp = useId();
  const scrollport = useRef<HTMLDivElement>(null);
  const tracks = useRef(new Map<string, HTMLDivElement>());
  const gesture = useRef<SpanDrag>(undefined);
  const scrub = useRef<{ sceneId: string; pointerId: number; frame: number }>(undefined);
  const keyboardFrame = useRef<{ sceneId: string; frame: number }>(undefined);
  const zoomScroll = useRef<number>(undefined);
  const [zoom, setZoom] = useState(100);
  const [selectedPoint, setSelectedPoint] = useState<{ kind: PointKind; id: string }>();
  const [selectedChannelId, setSelectedChannelId] = useState<string>();
  const [preview, setPreview] = useState<{ spanId: string; range: SpanRange }>();
  const [castPreview, setCastPreview] = useState<{ channelId: string; firstFrame: number }>();
  const lanePoints = useMemo(() => scorePoints(project, sceneId), [project, sceneId]);
  useLayoutEffect(() => {
    if (zoomScroll.current === undefined || !scrollport.current) return;
    scrollport.current.scrollLeft = zoomScroll.current;
    zoomScroll.current = undefined;
  }, [zoom]);
  const scene = project.scenes.find(({ id }) => id === sceneId);
  const channels = project.channels.filter((channel) => channel.sceneId === sceneId);
  const spansByChannel = new Map<string, ScoreSpan[]>(channels.map(({ id }) => [id, []]));
  const sprites = new Map(project.sprites.map((sprite) => [sprite.id, sprite]));
  let selectedSpan: ScoreSpan | undefined;
  let spriteSpan: ScoreSpan | undefined;
  for (const span of project.spans) {
    const channelSpans = spansByChannel.get(span.channelId);
    if (!channelSpans) continue;
    channelSpans.push(span);
    if (span.id === selectedSpanId && (!selectedSpriteId || span.spriteId === selectedSpriteId))
      selectedSpan = span;
    if (span.spriteId === selectedSpriteId && !spriteSpan) spriteSpan = span;
  }
  selectedSpan ??= spriteSpan;
  const selectedChannel =
    channels.find(({ id }) => id === selectedChannelId) ??
    channels.find(({ id }) => id === selectedSpan?.channelId);
  if (!scene) return null;

  const { frameCount } = scene;
  const displayedFrame = clamp(previewFrame ?? playheadFrame ?? 0, 0, frameCount - 1);
  const hasTimeline =
    channels.length > 0 ||
    !!onPreviewFrame ||
    Object.values(lanePoints).some((points) => points.length);

  // Keep the ruler renderable for long imported scenes; the range fields retain frame precision.
  const timelineWidth = (clamp(frameCount * 18, 336, 24000) * zoom) / 100;
  const pixelsPerFrame = timelineWidth / frameCount;
  const tickStep = Math.max(5, Math.ceil(frameCount / Math.min(120, timelineWidth / 64) / 5) * 5);
  const ticks = Array.from(
    { length: Math.ceil(frameCount / tickStep) },
    (_, index) => index * tickStep,
  );
  const rulerStyle = {
    '--score-time-width': `${timelineWidth}px`,
    '--score-frame-width': `${pixelsPerFrame >= 5 ? pixelsPerFrame : pixelsPerFrame * tickStep}px`,
  } as CSSProperties;

  const frameAt = (clientX: number, track: Element) =>
    clamp(
      Math.floor((clientX - track.getBoundingClientRect().left) / pixelsPerFrame),
      0,
      frameCount - 1,
    );

  const beginScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (
      !onPreviewFrame ||
      event.button !== 0 ||
      gesture.current?.sceneId === sceneId ||
      scrub.current?.sceneId === sceneId
    )
      return;
    const frame = frameAt(event.clientX, event.currentTarget);
    scrub.current = { sceneId, pointerId: event.pointerId, frame };
    keyboardFrame.current = undefined;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onPreviewFrame(frame);
  };

  const scrubbing = (event: PointerEvent<HTMLDivElement>) => {
    const active = scrub.current;
    if (!active || active.sceneId !== sceneId || active.pointerId !== event.pointerId) return;
    const frame = frameAt(event.clientX, event.currentTarget);
    if (active.frame === frame) return;
    active.frame = frame;
    onPreviewFrame?.(frame);
  };

  const finishScrub = (event: PointerEvent<HTMLDivElement>, apply: boolean) => {
    if (scrub.current?.pointerId !== event.pointerId) return;
    if (apply) scrubbing(event);
    if (scrub.current?.sceneId === sceneId)
      keyboardFrame.current = { sceneId, frame: scrub.current.frame };
    scrub.current = undefined;
  };

  const previewOnKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onPreviewFrame || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from =
      keyboardFrame.current?.sceneId === sceneId ? keyboardFrame.current.frame : displayedFrame;
    let target: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        target = from - 1;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        target = from + 1;
        break;
      case 'PageDown':
        target = from - 10;
        break;
      case 'PageUp':
        target = from + 10;
        break;
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = frameCount - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const frame = clamp(target, 0, frameCount - 1);
    keyboardFrame.current = { sceneId, frame };
    const scroll = scrollport.current;
    if (scroll) {
      const bounds = scroll.getBoundingClientRect();
      const labelWidth =
        event.currentTarget.previousElementSibling?.getBoundingClientRect().width ?? 0;
      const x = event.currentTarget.getBoundingClientRect().left + frame * pixelsPerFrame;
      const left = bounds.left + labelWidth;
      const right = bounds.left + scroll.clientWidth - 2;
      if (x < left) scroll.scrollLeft += x - left;
      else if (x > right) scroll.scrollLeft += x - right;
    }
    onPreviewFrame(frame);
  };

  const selectSpan = (span: ScoreSpan) => {
    setSelectedChannelId(undefined);
    onSelect(span.spriteId, span.id);
  };

  const begin = (event: PointerEvent<HTMLElement>, span: ScoreSpan, mode: DragMode) => {
    if (
      event.button !== 0 ||
      gesture.current?.sceneId === sceneId ||
      scrub.current?.sceneId === sceneId
    )
      return;
    gesture.current = {
      sceneId,
      span,
      mode,
      pointerId: event.pointerId,
      clientX: event.clientX,
      scrollLeft: scrollport.current?.scrollLeft ?? 0,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    selectSpan(span);
  };

  const rangeAtPointer = (event: PointerEvent, drag: SpanDrag) => {
    const deltaPx =
      event.clientX - drag.clientX + (scrollport.current?.scrollLeft ?? 0) - drag.scrollLeft;
    const delta = Math.abs(deltaPx) < 3 ? 0 : Math.round(deltaPx / pixelsPerFrame);
    let channelId = drag.span.channelId;
    if (drag.mode === 'move') {
      for (const [id, track] of tracks.current) {
        const { top, bottom } = track.getBoundingClientRect();
        if (top <= event.clientY && event.clientY < bottom) {
          channelId = id;
          break;
        }
      }
    }
    return editRange(drag.span, drag.mode, delta, channelId, frameCount);
  };

  const updateDrag = (event: PointerEvent) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.sceneId !== sceneId) return;
    const range = rangeAtPointer(event, drag);
    setPreview(sameRange(drag.span, range) ? undefined : { spanId: drag.span.id, range });
  };

  const finishDrag = (event: PointerEvent, apply: boolean) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    gesture.current = undefined;
    setPreview(undefined);
    if (!apply || drag.sceneId !== sceneId) return;
    const current = spansByChannel.get(drag.span.channelId)?.find(({ id }) => id === drag.span.id);
    if (!current || !sameRange(drag.span, current)) return;
    const range = rangeAtPointer(event, drag);
    if (!sameRange(drag.span, range)) onUpdateSpan(drag.span.id, range);
  };

  const moveOnKey = (
    event: KeyboardEvent<HTMLButtonElement>,
    span: ScoreSpan,
    channelIndex: number,
  ) => {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && onRemoveSpan) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && !gesture.current && !scrub.current) onRemoveSpan(span.id);
      return;
    }
    let delta = 0;
    let nextChannel = channelIndex;
    switch (event.key) {
      case 'ArrowLeft':
        delta = -1;
        break;
      case 'ArrowRight':
        delta = 1;
        break;
      case 'ArrowUp':
        nextChannel--;
        break;
      case 'ArrowDown':
        nextChannel++;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    selectSpan(span);
    const range = editRange(
      span,
      'move',
      delta,
      channels[clamp(nextChannel, 0, channels.length - 1)].id,
      frameCount,
    );
    if (sameRange(span, range)) return;
    const button = event.currentTarget;
    onUpdateSpan(span.id, range);
    if (span.channelId !== range.channelId)
      requestAnimationFrame(() => {
        // Moving to a different row remounts the button. Keep keyboard focus on the span.
        if (!button.isConnected && document.activeElement === document.body)
          scrollport.current
            ?.querySelector<HTMLButtonElement>(`[data-span-id="${span.id}"] button`)
            ?.focus();
      });
  };

  const dropFrame = (event: DragEvent) => frameAt(event.clientX, event.currentTarget);

  return (
    <section className="studio-score" aria-labelledby={heading}>
      <header className="studio-score-header">
        <h2 id={heading}>Score</h2>
        <span className="studio-score-scene" title={scene.name}>
          {scene.name}
        </span>
        {hasTimeline && (
          <label className="studio-score-zoom">
            Zoom
            <select
              aria-label="Score zoom"
              value={zoom}
              onChange={(event) => {
                const next = Number(event.currentTarget.value);
                zoomScroll.current = ((scrollport.current?.scrollLeft ?? 0) * next) / zoom;
                setZoom(next);
              }}
            >
              {zoomLevels.map((level) => (
                <option key={level} value={level}>
                  {level}%
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={onAddChannel}>
          <Plus size={15} aria-hidden="true" />
          Add channel
        </button>
      </header>
      {channels.length === 0 && (
        <p className="studio-score-empty">Add a channel to arrange sprites in this scene.</p>
      )}
      {hasTimeline && (
        <div
          className="studio-score-scroll"
          role="region"
          aria-label="Score channels and frames"
          tabIndex={0}
          ref={scrollport}
        >
          <div className="studio-score-grid" style={rulerStyle}>
            <div className="studio-score-ruler">
              <span className="studio-score-track-label">Channels</span>
              <div
                className="studio-score-time-labels"
                aria-hidden={!onPreviewFrame}
                role={onPreviewFrame ? 'slider' : undefined}
                tabIndex={onPreviewFrame ? 0 : undefined}
                aria-label={onPreviewFrame ? 'Score playhead' : undefined}
                aria-describedby={onPreviewFrame ? rulerHelp : undefined}
                aria-valuemin={onPreviewFrame ? 0 : undefined}
                aria-valuemax={onPreviewFrame ? frameCount - 1 : undefined}
                aria-valuenow={onPreviewFrame ? displayedFrame : undefined}
                aria-valuetext={
                  onPreviewFrame
                    ? `${previewFrame === undefined ? 'Frame' : 'Preview frame'} ${displayedFrame}`
                    : undefined
                }
                onPointerDown={beginScrub}
                onPointerMove={scrubbing}
                onPointerUp={(event) => finishScrub(event, true)}
                onPointerCancel={(event) => finishScrub(event, false)}
                onLostPointerCapture={(event) => finishScrub(event, false)}
                onKeyDown={previewOnKey}
                onBlur={() => {
                  keyboardFrame.current = undefined;
                }}
              >
                {ticks.map((frame) => (
                  <span key={frame} style={{ left: frame * pixelsPerFrame }}>
                    {frame}
                  </span>
                ))}
                {playheadFrame !== undefined && playheadFrame < scene.frameCount && (
                  <i
                    className="studio-score-playhead"
                    data-playhead-frame={playheadFrame}
                    style={{ left: playheadFrame * pixelsPerFrame }}
                  />
                )}
                {previewFrame !== undefined && previewFrame < frameCount && (
                  <i
                    className="studio-score-playhead studio-score-preview-playhead"
                    data-preview-frame={previewFrame}
                    style={{ left: previewFrame * pixelsPerFrame }}
                  />
                )}
              </div>
            </div>
            {(Object.keys(pointLanes) as PointKind[]).map((kind) => (
              <ScorePointLane
                key={kind}
                kind={kind}
                points={lanePoints[kind]}
                pixelsPerFrame={pixelsPerFrame}
                selected={selectedPoint?.kind === kind ? selectedPoint.id : undefined}
                onSelect={(point) => {
                  setSelectedPoint({ kind, id: point.id });
                  if (kind === 'frameCode' && onSelectFrameBehavior)
                    onSelectFrameBehavior(point.frame);
                  else onPreviewFrame?.(point.frame);
                }}
              />
            ))}
            <ul className="studio-score-channels" aria-label="Channels">
              {channels.map((channel, index) => (
                <li className="studio-score-row" key={channel.id}>
                  {onRemoveChannel ? (
                    <button
                      type="button"
                      className="studio-score-track-label"
                      title={channel.name}
                      aria-label={`Select channel ${channel.name}`}
                      aria-pressed={selectedChannel?.id === channel.id}
                      onClick={() => setSelectedChannelId(channel.id)}
                    >
                      {channel.name}
                    </button>
                  ) : (
                    <span className="studio-score-track-label" title={channel.name}>
                      {channel.name}
                    </span>
                  )}
                  <div
                    className="studio-score-track"
                    data-channel-id={channel.id}
                    ref={(track) => {
                      if (track) tracks.current.set(channel.id, track);
                      else tracks.current.delete(channel.id);
                    }}
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes(studioCastDragType)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = 'copy';
                      setCastPreview({ channelId: channel.id, firstFrame: dropFrame(event) });
                    }}
                    onDragLeave={(event) => {
                      if (
                        event.relatedTarget instanceof Node &&
                        event.currentTarget.contains(event.relatedTarget)
                      )
                        return;
                      setCastPreview((current) =>
                        current?.channelId === channel.id ? undefined : current,
                      );
                    }}
                    onDrop={(event) => {
                      if (!event.dataTransfer.types.includes(studioCastDragType)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      setCastPreview(undefined);
                      const castId = event.dataTransfer.getData(studioCastDragType);
                      if (castId)
                        onDropCast(castId, { channelId: channel.id, firstFrame: dropFrame(event) });
                    }}
                  >
                    {spansByChannel.get(channel.id)?.map((span) => {
                      const name = sprites.get(span.spriteId)?.name ?? 'Sprite';
                      return (
                        <div
                          key={span.id}
                          className="studio-score-span"
                          data-span-id={span.id}
                          data-same-sprite={span.spriteId === selectedSpriteId}
                          data-preview-origin={preview?.spanId === span.id}
                          style={spanStyle(span, pixelsPerFrame)}
                          onPointerMove={updateDrag}
                          onPointerUp={(event) => finishDrag(event, true)}
                          onPointerCancel={(event) => finishDrag(event, false)}
                          onLostPointerCapture={(event) => finishDrag(event, false)}
                        >
                          <button
                            type="button"
                            aria-label={`${name}, ${channel.name}, frames ${span.firstFrame} through ${span.endFrame - 1}`}
                            aria-pressed={span.id === selectedSpan?.id}
                            aria-describedby={shortcuts}
                            aria-keyshortcuts={onRemoveSpan ? 'Delete Backspace' : undefined}
                            title={`${name} · [${span.firstFrame}, ${span.endFrame})`}
                            onClick={(event) => {
                              if (event.detail === 0) selectSpan(span);
                            }}
                            onPointerDown={(event) => begin(event, span, 'move')}
                            onKeyDown={(event) => moveOnKey(event, span, index)}
                          >
                            <span>{name}</span>
                          </button>
                          <span
                            aria-hidden="true"
                            className="studio-score-grip studio-score-grip-start"
                            onPointerDown={(event) => begin(event, span, 'start')}
                          />
                          <span
                            aria-hidden="true"
                            className="studio-score-grip studio-score-grip-end"
                            onPointerDown={(event) => begin(event, span, 'end')}
                          />
                        </div>
                      );
                    })}
                    {preview?.range.channelId === channel.id && (
                      <span
                        className="studio-score-span-preview"
                        aria-hidden="true"
                        style={spanStyle(preview.range, pixelsPerFrame)}
                      />
                    )}
                    {castPreview?.channelId === channel.id && (
                      <span
                        className="studio-score-cast-target"
                        aria-hidden="true"
                        style={{ left: castPreview.firstFrame * pixelsPerFrame }}
                      />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {onPreviewFrame && (
        <span className="studio-score-shortcuts" id={rulerHelp}>
          Use arrow keys to preview frames, Page Up or Page Down to move ten frames, and Home or End
          to preview the first or last frame.
        </span>
      )}
      <span className="studio-score-shortcuts" id={shortcuts}>
        Use the arrow keys to move in time or between channels. Select the span to enter exact
        frames.
      </span>
      {selectedSpan && (
        <ScoreRangeEditor
          span={selectedSpan}
          channels={channels}
          frameCount={frameCount}
          onUpdateSpan={onUpdateSpan}
          onRemoveSpan={onRemoveSpan}
        />
      )}
      {selectedChannel && onRemoveChannel && (
        <div
          className="studio-score-channel-actions"
          role="group"
          aria-label="Selected Score channel"
        >
          <span>{selectedChannel.name}</span>
          <button type="button" onClick={() => onRemoveChannel(selectedChannel.id)}>
            Remove channel
          </button>
        </div>
      )}
    </section>
  );
}
