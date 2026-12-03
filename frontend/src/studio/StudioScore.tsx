import { Plus } from 'lucide-react';
import {
  useId,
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
  selectedSpriteId?: string;
  selectedSpanId?: string;
  onSelect: (spriteId: string, spanId: string) => void;
  onAddChannel: () => void;
  onUpdateSpan: (spanId: string, range: SpanRange) => void;
  onDropCast: (castId: string, target: { channelId: string; firstFrame: number }) => void;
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
}: {
  span: ScoreSpan;
  channels: ScoreChannel[];
  frameCount: number;
  onUpdateSpan: StudioScoreProps['onUpdateSpan'];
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
    </form>
  );
}

export function StudioScore({
  project,
  sceneId,
  playheadFrame,
  selectedSpriteId,
  selectedSpanId,
  onSelect,
  onAddChannel,
  onUpdateSpan,
  onDropCast,
}: StudioScoreProps) {
  const heading = useId();
  const shortcuts = useId();
  const scrollport = useRef<HTMLDivElement>(null);
  const tracks = useRef(new Map<string, HTMLDivElement>());
  const gesture = useRef<SpanDrag>(undefined);
  const [preview, setPreview] = useState<{ spanId: string; range: SpanRange }>();
  const [castPreview, setCastPreview] = useState<{ channelId: string; firstFrame: number }>();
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
  if (!scene) return null;

  const { frameCount } = scene;
  // Keep the ruler renderable for long imported scenes; the range fields retain frame precision.
  const timelineWidth = clamp(frameCount * 18, 336, 24000);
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

  const begin = (event: PointerEvent<HTMLElement>, span: ScoreSpan, mode: DragMode) => {
    if (event.button !== 0 || (gesture.current && gesture.current.sceneId === sceneId)) return;
    gesture.current = {
      sceneId,
      span,
      mode,
      pointerId: event.pointerId,
      clientX: event.clientX,
      scrollLeft: scrollport.current?.scrollLeft ?? 0,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    onSelect(span.spriteId, span.id);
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
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(span.spriteId, span.id);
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

  const dropFrame = (event: DragEvent) =>
    clamp(
      Math.floor(
        (event.clientX - event.currentTarget.getBoundingClientRect().left) / pixelsPerFrame,
      ),
      0,
      frameCount - 1,
    );

  return (
    <section className="studio-score" aria-labelledby={heading}>
      <header className="studio-score-header">
        <h2 id={heading}>Score</h2>
        <span className="studio-score-scene" title={scene.name}>
          {scene.name}
        </span>
        <button type="button" onClick={onAddChannel}>
          <Plus size={15} aria-hidden="true" />
          Add channel
        </button>
      </header>
      {channels.length === 0 ? (
        <p className="studio-score-empty">Add a channel to arrange sprites in this scene.</p>
      ) : (
        <div
          className="studio-score-scroll"
          role="region"
          aria-label="Score channels and frames"
          tabIndex={0}
          ref={scrollport}
        >
          <div className="studio-score-grid" style={rulerStyle}>
            <div className="studio-score-ruler" aria-hidden="true">
              <span className="studio-score-track-label">Channels</span>
              <div className="studio-score-time-labels">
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
              </div>
            </div>
            <ul className="studio-score-channels" aria-label="Channels">
              {channels.map((channel, index) => (
                <li className="studio-score-row" key={channel.id}>
                  <span className="studio-score-track-label" title={channel.name}>
                    {channel.name}
                  </span>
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
                            title={`${name} · [${span.firstFrame}, ${span.endFrame})`}
                            onClick={(event) => {
                              if (event.detail === 0) onSelect(span.spriteId, span.id);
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
        />
      )}
    </section>
  );
}
