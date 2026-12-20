import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  isStudioCuePointName,
  STUDIO_CUE_NAME_LIMIT,
  STUDIO_CUE_POINT_LIMIT,
} from '../behaviors/language-contract';
import type { CastContent } from './document';
import { studioMediaLimits } from './media-definition';
import { useStudioDraftSave } from './useStudioDraftSave';
import './cast-cue-points.css';

type MediaContent = Extract<CastContent, { kind: 'media' }>;
interface CueDraft {
  original: MediaContent;
  index?: number;
  time: string;
  name: string;
}

function milliseconds(element: HTMLMediaElement) {
  return Math.round(element.currentTime * 1000);
}

export default function StudioCastCuePoints({
  content,
  durationMs,
  player,
  disabled,
  onSave,
}: {
  content: MediaContent;
  durationMs: number;
  player: RefObject<HTMLMediaElement | null>;
  disabled?: boolean;
  onSave?: (original: MediaContent, edited: MediaContent) => Promise<void>;
}) {
  const { alert, error, clearError, saving, save } = useStudioDraftSave(
    'Could not save this cue point.',
  );
  const [draft, setDraft] = useState<CueDraft>();
  const [position, setPosition] = useState(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const points = content.cuePoints ?? [];
  const max = Math.min(durationMs - 1, studioMediaLimits.cueTimeMs);
  const full = points.length >= STUDIO_CUE_POINT_LIMIT;
  const busy = disabled || saving;

  useEffect(() => {
    const element = player.current;
    if (!element) return;
    const sample = () => setPosition(milliseconds(element));
    sample();
    element.addEventListener('timeupdate', sample);
    element.addEventListener('seeked', sample);
    return () => {
      element.removeEventListener('timeupdate', sample);
      element.removeEventListener('seeked', sample);
    };
  }, [player]);

  function seek(timeMs: number) {
    const element = player.current;
    if (!element) return;
    element.pause();
    element.currentTime = timeMs / 1000;
    setPosition(timeMs);
  }

  function edit(index?: number) {
    const element = player.current;
    if (!element) return;
    const cue = index === undefined ? undefined : points[index];
    const timeMs = cue?.timeMs ?? Math.min(milliseconds(element), max);
    seek(timeMs);
    clearError();
    setDraft({ original: content, index, name: cue?.name ?? '', time: String(timeMs) });
  }

  const name = draft?.name.trim() ?? '';
  const timeMs = Number(draft?.time);
  const previous = draft?.original.cuePoints ?? [];
  const duplicate =
    draft?.time !== '' &&
    previous.some((cue, index) => index !== draft?.index && cue.timeMs === timeMs);
  const problem = duplicate
    ? 'A cue already exists at this time. Choose another millisecond.'
    : !isStudioCuePointName(name)
      ? 'Remove control characters from the cue name.'
      : '';

  function close() {
    setDraft(undefined);
    requestAnimationFrame(() => {
      const button = addButton.current;
      if (button && button.ownerDocument.activeElement === button.ownerDocument.body)
        button.focus();
    });
  }

  function commit(remove = false) {
    if (!onSave || !draft || busy || (!remove && problem)) return;
    const next = previous.filter((_, index) => index !== draft.index);
    if (!remove) next.push({ name, timeMs });
    next.sort((a, b) => a.timeMs - b.timeMs);
    const edited = { ...draft.original };
    if (next.length) edited.cuePoints = next;
    else delete edited.cuePoints;
    void save(
      () => onSave(draft.original, edited),
      () => {
        if (!remove) seek(timeMs);
        close();
      },
    );
  }

  return (
    <div className="cast-cues" role="group" aria-label="Media cue points">
      <div className="cast-cues-heading">
        <strong>Cue points</strong>
        <span>{position} ms</span>
        {onSave && (
          <button
            type="button"
            className="studio-action-icon"
            ref={addButton}
            aria-label="Add cue at playhead"
            title={full ? 'Up to 256 cue points per member.' : 'Add cue at playhead'}
            disabled={busy || full || !!draft}
            onClick={() => edit()}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="cast-cues-ruler">
        <input
          aria-label="Cue playhead (ms)"
          type="range"
          min={0}
          max={durationMs}
          value={position}
          onChange={(event) => seek(Number(event.target.value))}
        />
        <div aria-hidden="true">
          {points.map(({ timeMs }) => (
            <i key={timeMs} style={{ left: `${(100 * timeMs) / durationMs}%` }} />
          ))}
        </div>
      </div>
      {draft && onSave && (
        <form
          aria-label="Edit cue point"
          aria-busy={saving || undefined}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !saving) {
              event.stopPropagation();
              close();
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (event.currentTarget.checkValidity()) commit();
          }}
        >
          <label>
            Cue time (ms)
            <input
              type="number"
              min={0}
              max={max}
              required
              value={draft.time}
              disabled={busy}
              aria-invalid={duplicate || undefined}
              onChange={(event) => {
                clearError();
                setDraft({ ...draft, time: event.target.value });
              }}
            />
          </label>
          <label>
            Cue name
            <input
              autoFocus
              value={draft.name}
              maxLength={STUDIO_CUE_NAME_LIMIT}
              placeholder="Optional"
              disabled={busy}
              onChange={(event) => {
                clearError();
                setDraft({ ...draft, name: event.target.value });
              }}
            />
          </label>
          {(problem || error) && (
            <p role="alert" ref={alert} tabIndex={-1}>
              {problem || error}
            </p>
          )}
          <div className="cast-cue-actions">
            {draft.index !== undefined && (
              <button
                type="button"
                className="studio-action-icon danger"
                disabled={busy}
                aria-label="Delete cue point"
                title="Delete cue point"
                onClick={() => commit(true)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Cancel cue edit"
              title="Cancel cue edit"
              disabled={saving}
              onClick={close}
            >
              <X size={15} aria-hidden="true" />
            </button>
            <button type="submit" className="primary" disabled={busy || !!problem}>
              Save cue point
            </button>
          </div>
        </form>
      )}
      {!!points.length && (
        <ol aria-label="Cue points in time order">
          {points.map((cue, index) => (
            <li key={cue.timeMs}>
              <button
                type="button"
                aria-label={`Go to cue ${index + 1}`}
                title={`${cue.name || 'Unnamed'} · ${cue.timeMs} ms`}
                onClick={() => seek(cue.timeMs)}
              >
                <span>{cue.name || `Cue ${index + 1}`}</span>
                <small>{cue.timeMs} ms</small>
              </button>
              {onSave && (
                <button
                  type="button"
                  className="studio-action-icon"
                  aria-label={`Edit cue ${index + 1}`}
                  title={`Edit cue ${index + 1}`}
                  disabled={busy || !!draft}
                  onClick={() => edit(index)}
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
