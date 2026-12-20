import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { EmbeddedChoice, EmbeddedTrack } from './embedded-tracks';
import type { VideoContent } from './media-tracks';
import {
  studioMediaLimits,
  studioMediaTrackLimits,
  type StudioMediaAssetV1,
} from './media-definition';

type Source = { video: StudioMediaAssetV1; content: VideoContent; assets: StudioMediaAssetV1[] };

export function StudioEmbeddedTracks({
  source,
  saving,
  disabled,
  close,
  submit,
}: {
  source: Source;
  saving: boolean;
  disabled: boolean;
  close: () => void;
  submit: (tracks: EmbeddedTrack[]) => void;
}) {
  const [choices, setChoices] = useState<EmbeddedChoice[]>();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [error, setError] = useState('');
  useEffect(() => {
    const cancel = new AbortController();
    const { signal } = cancel;
    async function read() {
      const { inspectEmbeddedTracks } = await import('./embedded-tracks');
      const list = await inspectEmbeddedTracks(source.video, source.content, source.assets, signal);
      if (!signal.aborted) setChoices(list);
    }
    void read().catch(() => {
      if (!signal.aborted)
        setError('Cannot read embedded tracks. You can still add separate audio and captions.');
    });
    return () => cancel.abort();
  }, [source]);

  const picked = (choices ?? []).filter(
    (c, i): c is EmbeddedTrack => !('reason' in c) && selected.has(i),
  );
  const space = studioMediaTrackLimits.tracks - (source.content.tracks?.length ?? 0);
  let bytes = source.assets.reduce((n, a) => n + a.byteLength, 0);
  const known = new Set(source.assets.map((a) => a.sha256.toLowerCase()));
  for (const t of picked) {
    if (t.kind === 'audio' && !known.has(t.media.sha256)) {
      known.add(t.media.sha256);
      bytes += t.media.byteLength;
    }
  }
  const problem =
    picked.length > space
      ? 'Choose up to ' + space + ' more tracks.'
      : bytes > studioMediaLimits.projectBytes
        ? 'These tracks would exceed 16 MiB of project media. Choose fewer soundtracks.'
        : '';
  return (
    <div role="group" aria-label="Embedded tracks" className="cast-embedded">
      <div className="cast-track-row">
        <span>
          <strong>Embedded tracks</strong>
        </span>
        <button
          type="button"
          className="studio-action-icon"
          disabled={saving}
          onClick={close}
          aria-label="Close embedded tracks"
        >
          <X size={15} />
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !choices ? (
        <p role="status">Reading video…</p>
      ) : !choices.length ? (
        <p role="status">
          No additional audio or supported captions found. The original sound stays on track 2.
        </p>
      ) : (
        <>
          <small>
            Track 2 keeps the original sound. Add copies to switch tracks during playback.
          </small>
          {choices.map((item, i) => (
            <label key={i} className="cast-track-row">
              <input
                type="checkbox"
                checked={selected.has(i)}
                disabled={disabled || 'reason' in item}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(i);
                  else next.delete(i);
                  setSelected(next);
                }}
              />
              <span>
                {item.name}
                <small>
                  {'reason' in item
                    ? item.reason
                    : item.kind === 'audio'
                      ? 'Audio · ' + Math.ceil(item.media.byteLength / 1024) + ' KiB'
                      : item.cues.length + ' captions'}
                </small>
              </span>
            </label>
          ))}
          {problem && <p role="alert">{problem}</p>}
          {choices.some((c) => !('reason' in c)) && (
            <button
              type="button"
              disabled={disabled || !!problem || !picked.length}
              onClick={() => submit(picked)}
            >
              Add selected tracks
            </button>
          )}
        </>
      )}
    </div>
  );
}
