import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { studioCastFrameLimit as maxSelection, type StudioProjectV1 } from './document';
import { studioGifFrameCount } from './gif-time';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';
import type { SequenceImage, SequenceAppearance } from './sequence-appearance';
import { useSequenceAppearance } from './useSequenceAppearance';
import './image-sequence.css';

export interface SequenceItem extends Partial<SequenceImage> {
  name: string;
  src: string;
  width: number;
  height: number;
  delayMs?: number;
  /** Present only when the entire selection came from one GIF. */
  gif?: { name: string; loopCount?: number };
}

export interface SequenceSelection {
  indices: number[];
  appearance?: SequenceAppearance;
  /** Name of a single animated member, even if no Score placement was requested. */
  animatedGif?: string;
  placement?: { sceneId?: string; firstFrame: number; durations: number[]; name: string };
}

interface Props {
  items: readonly SequenceItem[];
  fromCast: boolean;
  initialIndex: number;
  initialSceneId?: string;
  initialFrame: number;
  project: StudioProjectV1;
  onCancel: () => void;
  onSave: (selection: SequenceSelection) => Promise<void>;
}

const rate = studioScoreTicksPerSecond / studioScoreFrameTicks;

function whole(value: string, min: number, max = Number.MAX_SAFE_INTEGER) {
  return value !== '' && Number.isSafeInteger(+value) && +value >= min && +value <= max;
}

// Round elapsed time, not each exposure. A 12 fps animation alternates 3 and 2 Score frames.
function exposures(
  items: readonly SequenceItem[],
  indices: number[],
  clock: string,
  value: string,
) {
  if (clock !== 'file' && !whole(value, 1, clock === 'fps' ? rate : undefined)) return;
  let elapsed = 0;
  let previous = 0;
  const durations = indices.map((index) => {
    if (clock === 'frames') return +value;
    elapsed += clock === 'file' ? Math.max(1000, (items[index].delayMs || 100) * rate) : rate;
    const end = Math.round(elapsed / (clock === 'file' ? 1000 : +value));
    const duration = end - previous;
    previous = end;
    return duration;
  });
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  if (Number.isSafeInteger(total)) return { durations, total };
}

export default function StudioImageSequence(props: Props) {
  const title = props.fromCast ? 'Cast to Time' : 'Import image sequence';
  return createPortal(
    <SequenceDialog {...props} title={title} />,
    document.fullscreenElement ?? document.body,
  );
}

function SequenceDialog({
  items,
  fromCast,
  initialIndex,
  initialSceneId,
  initialFrame,
  project,
  onCancel,
  onSave,
  title,
}: Props & { title: string }) {
  // Indices belong to the list the user reviewed, even if a document refresh arrives.
  const [images] = useState(() => items.map((item) => ({ ...item })));
  const [order, setOrder] = useState(() => images.map((_, i) => i));
  const first = Math.max(0, Math.min(initialIndex, images.length - 1));
  const [cursor, setCursor] = useState(first);
  const [included, setIncluded] = useState(
    () => new Set(fromCast ? order.slice(first, first + maxSelection) : order),
  );
  const [range, setRange] = useState<{ from: string; through: string }>();
  const [playing, setPlaying] = useState(false);
  const [place, setPlace] = useState(true);
  const [sceneId, setSceneId] = useState(initialSceneId ?? '');
  const [frame, setFrame] = useState(String(initialFrame));
  const sourceGif = !fromCast && images[first]?.gif;
  const [asGif, setAsGif] = useState(false);
  const [spanFrames, setSpanFrames] = useState<string>();
  const [editedName, setName] = useState<string>();
  const name =
    editedName ??
    (asGif && sourceGif
      ? sourceGif.name
      : images[first]?.name.replace(/\.[a-z0-9]+$/i, '').trim() || 'Image sequence');
  const hasDelays = images.some((image) => image.delayMs !== undefined);
  const [clock, setClock] = useState(hasDelays ? 'file' : 'frames');
  const [frames, setFrames] = useState('1');
  const [fps, setFps] = useState('12');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const strip = useRef<HTMLDivElement>(null);
  const indices = useMemo(() => order.filter((i) => included.has(i)), [included, order]);
  const colors = useSequenceAppearance(images, indices, project);
  const current = colors.preview[cursor];
  const position = indices.indexOf(cursor);
  const gif = useMemo(() => {
    if (!asGif || !sourceGif || !indices.length) return;
    return {
      kind: 'animatedGif' as const,
      frames: indices.map((i) => ({ assetId: String(i), delayMs: images[i].delayMs ?? 0 })),
      loopCount: sourceGif.loopCount,
    };
  }, [asGif, sourceGif, images, indices]);
  const span = spanFrames ?? String(gif ? studioGifFrameCount(gif) : 1);
  const timing = useMemo(
    () =>
      asGif
        ? { total: +span, durations: [+span] }
        : exposures(images, indices, clock, clock === 'fps' ? fps : frames),
    [asGif, span, images, indices, clock, fps, frames],
  );
  const firstFrame = sceneId ? +frame : 0;
  const scene = project.scenes.find(({ id }) => id === sceneId);
  const end = firstFrame + (timing?.total ?? 0);
  const stale =
    items.length !== images.length ||
    images.some((image, i) => {
      const item = items[i];
      return (
        item.name !== image.name ||
        item.src !== image.src ||
        image.delayMs !== item.delayMs ||
        image.gif?.name !== item.gif?.name ||
        image.gif?.loopCount !== item.gif?.loopCount ||
        item.width !== image.width ||
        item.height !== image.height
      );
    });

  function select(index: number) {
    setPlaying(false);
    setCursor(index);
  }

  function choose(list: number[]) {
    setIncluded(new Set(list));
    select(list[0]);
    setRange(undefined);
  }

  function rearrange(change: 'reverse' | -1 | 1) {
    const next = [...indices];
    if (change === 'reverse') next.reverse();
    else {
      const other = position + change;
      [next[position], next[other]] = [next[other], next[position]];
    }
    let index = 0;
    setOrder(order.map((item) => (included.has(item) ? next[index++] : item)));
    setPlaying(false);
  }

  function step(direction: -1 | 1) {
    const start = order.indexOf(cursor);
    for (let i = 1; i <= order.length; i++) {
      const index = order[(start + direction * i + order.length) % order.length];
      if (included.has(index)) return select(index);
    }
  }

  useEffect(() => {
    const list = strip.current;
    const thumb = list?.children[order.indexOf(cursor)] as HTMLElement | undefined;
    if (!list || !thumb) return;
    if (thumb.offsetLeft < list.scrollLeft) list.scrollLeft = thumb.offsetLeft;
    const right = thumb.offsetLeft + thumb.offsetWidth - list.clientWidth;
    if (right > list.scrollLeft) list.scrollLeft = right;
  }, [order, cursor]);

  useEffect(() => {
    if (!playing || !timing || position < 0) return;
    const ms = gif
      ? gif.frames[position].delayMs || 100
      : (timing.durations[position] * 1000) / rate;
    const id = window.setTimeout(
      () => setCursor(indices[(position + 1) % indices.length]),
      Math.min(ms, 2_147_483_647),
    );
    return () => window.clearTimeout(id);
  }, [playing, timing, position, indices, gif]);

  const rangeValid =
    range &&
    whole(range.from, 1, images.length) &&
    whole(range.through, +range.from, Math.min(images.length, +range.from + maxSelection - 1));
  function applyRange() {
    if (rangeValid) choose(order.filter((i) => i >= +range.from - 1 && i < +range.through));
  }

  function validation() {
    if (stale) return 'The source images changed. Close this dialog and select the images again.';
    if (!indices.length || indices.length > maxSelection) return `Select 1–${maxSelection} frames.`;
    if (colors.error) return colors.error;
    if ((place || asGif) && !name.trim()) return 'Enter a sequence name.';
    if (!place) return;
    if (asGif && !whole(span, 1)) return 'Enter a positive whole number of Score frames.';
    if (sceneId && !scene) return 'That scene is no longer available. Choose another scene.';
    if (sceneId && !whole(frame, 0)) return 'Enter a whole Score frame number starting at 0.';
    if (!timing)
      return clock === 'fps'
        ? `Enter a whole frame rate from 1 to ${rate}.`
        : 'Enter a positive whole number of frames per image.';
    if (!Number.isSafeInteger(end)) return 'Reduce the start frame or sequence duration.';
  }

  const warning = validation();
  const canPlay = timing && indices.length > 1 && indices.length <= maxSelection;
  const indexLabel = position === -1 ? 'Skipped' : `${position + 1} of ${indices.length}`;
  return (
    <Modal title={title} className="image-sequence-dialog" close={onCancel} dismissible={!saving}>
      <form
        noValidate
        aria-busy={saving}
        onChange={() => {
          setPlaying(false);
          setError('');
        }}
        onSubmit={async (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (pending.current) return;
          if (range) return applyRange();
          if (warning || colors.pending || (place && !timing)) return;
          setPlaying(false);
          pending.current = true;
          setSaving(true);
          setError('');
          try {
            await onSave({
              indices: [...indices],
              ...(colors.appearance && { appearance: colors.appearance }),
              ...(asGif && { animatedGif: name.trim() }),
              ...(place &&
                timing && {
                  placement: {
                    ...(sceneId && { sceneId }),
                    firstFrame,
                    durations: [...timing.durations],
                    name: name.trim(),
                  },
                }),
            });
          } catch (issue) {
            pending.current = false;
            setSaving(false);
            setError(issue instanceof Error ? issue.message : 'The sequence could not be saved.');
          }
        }}
      >
        <fieldset disabled={saving} className="sequence-layout">
          <div className="sequence-left">
            <div className="sequence-screen">
              {current && <img alt="Sequence preview" src={current.src} />}
            </div>
            <div className="sequence-playback">
              <button
                type="button"
                aria-label="Previous frame"
                title="Previous frame"
                disabled={!indices.length}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label={playing ? 'Pause preview' : 'Play preview'}
                title={playing ? 'Pause preview' : 'Play preview'}
                className="primary"
                disabled={!canPlay}
                onClick={() => {
                  if (position < 0) setCursor(indices[0]);
                  setPlaying(!playing);
                }}
              >
                {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
              </button>
              <button
                type="button"
                aria-label="Next frame"
                title="Next frame"
                disabled={!indices.length}
                onClick={() => step(1)}
              >
                <ChevronRight size={16} />
              </button>
              <span>{indexLabel}</span>
              {current && (
                <div>
                  <strong title={current.name}>{current.name}</strong>
                  <span>
                    {current.width} × {current.height} px
                    {current.delayMs !== undefined && ` · ${current.delayMs} ms`}
                  </span>
                </div>
              )}
            </div>
            <div
              ref={strip}
              className="sequence-filmstrip"
              role="group"
              aria-label="Sequence frames"
              onKeyDown={(event) => {
                const at = order.indexOf(cursor);
                const target =
                  event.key === 'ArrowRight'
                    ? at + 1
                    : event.key === 'ArrowLeft'
                      ? at - 1
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? order.length - 1
                          : -1;
                if (target < 0 || target >= order.length) return;
                event.preventDefault();
                select(order[target]);
                strip.current?.children[target]
                  ?.querySelector('button')
                  ?.focus({ preventScroll: true });
              }}
            >
              {order.map((i) => (
                <div key={i} className={cursor === i ? 'current' : ''}>
                  <button
                    type="button"
                    title={images[i].name}
                    aria-label={`Preview frame ${i + 1}`}
                    aria-current={cursor === i}
                    tabIndex={cursor === i ? 0 : -1}
                    onClick={() => select(i)}
                  >
                    <img alt="" loading="lazy" src={colors.preview[i].src} />
                  </button>
                  <label>
                    <input
                      type="checkbox"
                      checked={included.has(i)}
                      tabIndex={cursor === i ? 0 : -1}
                      aria-label={`Include frame ${i + 1}`}
                      onChange={() => {
                        const next = new Set(included);
                        if (next.has(i)) next.delete(i);
                        else next.add(i);
                        setIncluded(next);
                        select(i);
                      }}
                    />
                    {i + 1}
                  </label>
                </div>
              ))}
            </div>
            <div className="sequence-tools">
              <button
                type="button"
                aria-label="Select all frames"
                disabled={order.length > maxSelection || !current}
                onClick={() => choose(order)}
              >
                All
              </button>
              <button type="button" disabled={!current} onClick={() => choose([cursor])}>
                Only this frame
              </button>
              <button
                type="button"
                aria-expanded={!!range}
                disabled={!current}
                onClick={() => {
                  setPlaying(false);
                  setRange(
                    range
                      ? undefined
                      : {
                          from: String(cursor + 1),
                          through: String(Math.min(images.length, cursor + maxSelection)),
                        },
                  );
                }}
              >
                Select range
              </button>
              <span className="sequence-order">
                <button
                  type="button"
                  title="Move earlier"
                  aria-label="Move earlier"
                  disabled={position < 1}
                  onClick={() => rearrange(-1)}
                >
                  <ArrowLeft size={16} />
                </button>
                <button
                  type="button"
                  title="Move later"
                  aria-label="Move later"
                  disabled={position < 0 || position === indices.length - 1}
                  onClick={() => rearrange(1)}
                >
                  <ArrowRight size={16} />
                </button>
                <button
                  type="button"
                  title="Reverse order"
                  aria-label="Reverse order"
                  disabled={indices.length < 2}
                  onClick={() => rearrange('reverse')}
                >
                  <ArrowRightLeft size={16} />
                </button>
              </span>
            </div>
            {range && (
              <div className="sequence-range">
                <Field title="From frame">
                  <input
                    type="number"
                    value={range.from}
                    min={1}
                    max={images.length}
                    onChange={(event) => setRange({ ...range, from: event.target.value })}
                  />
                </Field>
                <Field title="Through frame">
                  <input
                    type="number"
                    value={range.through}
                    min={1}
                    max={images.length}
                    onChange={(event) => setRange({ ...range, through: event.target.value })}
                  />
                </Field>
                <button type="button" disabled={!rangeValid} onClick={applyRange}>
                  Apply range
                </button>
                {!rangeValid && (
                  <p role="alert">
                    Choose up to {maxSelection} consecutive source frames from 1 to {images.length}.
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="sequence-options">
            <div>
              <strong>
                {indices.length} of {images.length} selected
              </strong>
              {gif ? (
                <span>
                  {gif.frames.reduce((t, f) => t + (f.delayMs || 100), 0) / 1000} s per play ·{' '}
                  {gif.loopCount === 0
                    ? 'Loops forever'
                    : gif.loopCount === undefined
                      ? 'Plays once'
                      : `${gif.loopCount + 1} plays`}
                </span>
              ) : (
                timing &&
                !!indices.length && (
                  <span>
                    {timing.total} Score {timing.total === 1 ? 'frame' : 'frames'} ·{' '}
                    {(timing.total / rate).toFixed(2)} s
                  </span>
                )
              )}
            </div>
            {sourceGif && (
              <Field title="Import as">
                <select
                  data-modal-initial-focus
                  value={asGif ? 'animatedGif' : 'sequence'}
                  onChange={(event) => setAsGif(event.target.value === 'animatedGif')}
                >
                  <option value="sequence">PNG sequence</option>
                  <option value="animatedGif">Animated GIF</option>
                </select>
              </Field>
            )}
            {!fromCast && colors.controls}
            {asGif ? (
              <p>
                One Cast member keeps the selected images, delays and play count. Change timing for
                each sprite in Inspector.
              </p>
            ) : (
              <>
                <Field title="Timing">
                  <select value={clock} onChange={(event) => setClock(event.target.value)}>
                    {hasDelays && <option value="file">GIF delays</option>}
                    <option value="frames">Score frames per image</option>
                    <option value="fps">Fixed frame rate</option>
                  </select>
                </Field>
                {clock === 'frames' && (
                  <Field title="Frames per image">
                    <input
                      type="number"
                      min={1}
                      value={frames}
                      onChange={(event) => setFrames(event.target.value)}
                    />
                  </Field>
                )}
                {clock === 'fps' && (
                  <Field title="Frames per second">
                    <input
                      type="number"
                      min={1}
                      max={rate}
                      value={fps}
                      onChange={(event) => setFps(event.target.value)}
                    />
                  </Field>
                )}
                {clock === 'file' && (
                  <p>Each image gets at least one Score frame. A zero delay uses 100 ms.</p>
                )}
              </>
            )}
            {!fromCast && (
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={place}
                  onChange={(event) => setPlace(event.target.checked)}
                />
                Place on Score
              </label>
            )}
            {(place || asGif) && (
              <Field title="Sequence name">
                <input
                  required
                  data-modal-initial-focus={!sourceGif || undefined}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
            )}
            {place ? (
              <>
                <div className="sequence-destination">
                  <Field title="Scene">
                    <select
                      value={sceneId}
                      onChange={(event) => {
                        setSceneId(event.target.value);
                        setFrame(
                          event.target.value === initialSceneId ? String(initialFrame) : '0',
                        );
                      }}
                    >
                      <option value="">New scene</option>
                      {sceneId && !scene && (
                        <option value={sceneId} disabled>
                          Missing scene
                        </option>
                      )}
                      {project.scenes.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field title="First Score frame">
                    <input
                      type="number"
                      value={sceneId ? frame : '0'}
                      disabled={!sceneId}
                      min={0}
                      onChange={(event) => setFrame(event.target.value)}
                    />
                  </Field>
                </div>
                {asGif && (
                  <Field title="GIF span (frames)">
                    <input
                      type="number"
                      min={1}
                      value={span}
                      onChange={(event) => setSpanFrames(event.target.value)}
                    />
                  </Field>
                )}
                <p>
                  {asGif
                    ? 'One sprite plays the GIF on a new channel.'
                    : 'One sprite swaps Cast images frame by frame on a new channel.'}
                  {scene &&
                    end > scene.frameCount &&
                    Number.isSafeInteger(end) &&
                    ` This extends the scene to ${end} frames.`}
                </p>
                {!asGif && (
                  <p>Preview uses {rate} fps. Score tempo and holds apply during playback.</p>
                )}
              </>
            ) : asGif ? (
              <p>Place this member from Cast whenever you need a sprite.</p>
            ) : (
              <p>
                Import the selected images in this order. Timing is for preview only. Score stays
                unchanged.
              </p>
            )}
          </div>
        </fieldset>
        {(error || warning) && <p role="alert">{error || warning}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            className="primary"
            disabled={saving || colors.pending || !!warning || !!range}
          >
            {saving
              ? 'Saving…'
              : asGif
                ? 'Import animated GIF'
                : place
                  ? 'Cast to Time'
                  : 'Import to Cast'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
