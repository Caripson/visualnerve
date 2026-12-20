import { useEffect, useState, type RefCallback, type RefObject } from 'react';
import { FileSearch, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { EmbeddedTrack } from './embedded-tracks';
import { StudioEmbeddedTracks } from './StudioEmbeddedTracks';
import type { StudioProjectV1 } from './document';
import { StudioVideoCaption, useStudioMediaUrl } from './StudioMediaPlayback';
import {
  studioMediaTrackLimits,
  type StudioMediaTrack,
  type StudioMediaAssetV1,
} from './media-definition';
import { currentStudioTextCue, type VideoContent } from './media-tracks';
import { TrackPicker } from './StudioTrackControls';
import { captionFileLimit, parseStudioCaptions, studioCaptionsSource } from './text-tracks';
import { useStudioDraftSave } from './useStudioDraftSave';

type Props = {
  media: RefCallback<HTMLMediaElement>;
  player: RefObject<HTMLMediaElement | null>;
  url?: string;
  project?: Pick<StudioProjectV1, 'cast' | 'mediaAssets'>;
  content: VideoContent;
  asset: StudioMediaAssetV1;
  disabled?: boolean;
  onAddTracks?: (original: VideoContent, tracks: EmbeddedTrack[]) => Promise<void>;
  onSave?: (original: VideoContent, edited: VideoContent) => Promise<void>;
};
type Draft = {
  original: VideoContent;
  index?: number;
  kind: 'audio' | 'text';
  name: string;
  assetId: string;
  source: string;
};

function TrackForm({
  draft,
  sounds,
  close,
  submit,
  busy,
  durationMs,
}: {
  draft: Draft;
  sounds: Map<string, string>;
  close: () => void;
  submit: (value: StudioMediaTrack) => void;
  busy: boolean;
  durationMs: number;
}) {
  const [name, setName] = useState(draft.name);
  const [assetId, setAssetId] = useState(draft.assetId);
  const [source, setSource] = useState(draft.source);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const audio = draft.kind === 'audio';
  async function load(file: File) {
    setError('');
    setReading(true);
    try {
      if (file.size > captionFileLimit) throw new Error('Choose a caption file up to 1 MiB.');
      const incoming = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      parseStudioCaptions(incoming, durationMs);
      setSource(incoming);
      if (!name)
        setName(file.name.replace(/\.(vtt|srt)$/i, '').slice(0, studioMediaTrackLimits.nameLength));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Choose a UTF-8 caption file.');
    } finally {
      setReading(false);
    }
  }
  return (
    <form
      aria-label="Edit video track"
      onSubmit={(e) => {
        e.preventDefault();
        const label = name.trim();
        if (
          !label ||
          draft.original.tracks?.some((t, i) => t.name === label && i !== draft.index)
        ) {
          setError('Give each track a different name.');
          return;
        }
        try {
          const prior =
            draft.index === undefined ? undefined : draft.original.tracks?.[draft.index];
          submit(
            audio
              ? { kind: 'audio', name: label, assetId }
              : {
                  kind: 'text',
                  name: label,
                  cues:
                    prior?.kind === 'text' && source === draft.source
                      ? prior.cues
                      : parseStudioCaptions(source, durationMs),
                },
          );
          setError('');
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Check the track.');
        }
      }}
    >
      <fieldset disabled={busy || reading}>
        <label>
          Track name
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={studioMediaTrackLimits.nameLength}
            placeholder="Svenska"
            required
            autoFocus
          />
        </label>
        {audio ? (
          <label>
            Cast audio
            <select
              required
              value={assetId}
              onChange={(e) => {
                if (!name || name === sounds.get(assetId))
                  setName(sounds.get(e.target.value) ?? '');
                setAssetId(e.target.value);
              }}
            >
              <option value="">Choose audio…</option>
              {[...sounds].map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              Import WebVTT or SRT
              <input
                type="file"
                accept=".vtt,.srt,text/vtt"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void load(file);
                }}
              />
            </label>
            <label>
              Timed captions
              <textarea
                rows={6}
                value={source}
                onChange={(e) => setSource(e.target.value)}
                required
                placeholder={'00:00.000 --> 00:01.500\nFärjan avgår.'}
              />
            </label>
            <small>
              Use plain text, one blank line between captions. Video ends at {durationMs} ms.
            </small>
          </>
        )}
        <div className="cast-track-row">
          <button type="submit">Save track</button>
          <button
            type="button"
            className="studio-action-icon"
            onClick={close}
            aria-label="Cancel track edit"
          >
            <X size={15} />
          </button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function CastVideo({
  media,
  player,
  url,
  content,
  project,
  asset,
  onAddTracks,
  disabled,
  onSave,
}: Props) {
  const { save, saving, error, alert, clearError } = useStudioDraftSave(
    'Could not save this track.',
  );
  const { durationMs } = asset;
  const [inspecting, setInspecting] = useState<{
    video: StudioMediaAssetV1;
    content: VideoContent;
    assets: StudioMediaAssetV1[];
  }>();
  const [draft, setDraft] = useState<Draft>();
  const [removal, setRemoval] = useState<{ original: VideoContent; index: number }>();
  const removing = removal?.original === content ? removal.index : undefined;
  const tracks = content.tracks ?? [];
  const busy = disabled || saving || !!inspecting;
  const audioAssets = new Map(
    project?.mediaAssets?.filter((a) => a.kind === 'audio').map((a) => [a.id, a]),
  );
  const sounds = new Map<string, string>();
  for (const member of project?.cast ?? []) {
    if (member.content.kind === 'media' && audioAssets.has(member.content.assetId))
      sounds.set(member.content.assetId, member.name);
  }
  for (const t of tracks)
    if (t.kind === 'audio' && !sounds.has(t.assetId)) sounds.set(t.assetId, t.name);
  const [preview, setPreview] = useState<{
    original: VideoContent;
    audioTrack?: number;
    textTrack?: number;
  }>();
  const chosen = preview?.original === content ? preview : content;
  const audioTrack = chosen.audioTrack ?? content.audioTrack ?? 2;
  const textTrack = chosen.textTrack ?? content.textTrack ?? 0;
  const audio = tracks[audioTrack - 3],
    text = tracks[textTrack - 3];
  const audioUrl = useStudioMediaUrl(
    audio?.kind === 'audio' ? audioAssets.get(audio.assetId) : undefined,
  );
  const [caption, setCaption] = useState('');
  const [failed, setFailed] = useState(false);

  // Caption selection must not recreate or seek the active audio decoder.
  useEffect(() => {
    const video = player.current;
    if (!video || text?.kind !== 'text') {
      setCaption('');
      return;
    }
    let frame = 0;
    const sample = () => {
      const ms = video.currentTime * 1000;
      setCaption(currentStudioTextCue(text.cues, ms + ms * Number.EPSILON)?.text ?? '');
    };
    const update = () => {
      cancelAnimationFrame(frame);
      sample();
      if (!video.paused && !video.ended) frame = requestAnimationFrame(update);
    };
    const events = ['playing', 'pause', 'seeked', 'ended'];
    for (const event of events) video.addEventListener(event, update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      for (const event of events) video.removeEventListener(event, update);
    };
  }, [player, text]);

  // Use the native preview's clock for both streams. Never play a second
  // soundtrack over the embedded one, even when changing tracks mid-clip.
  useEffect(() => {
    const video = player.current;
    if (!video) return;
    setFailed(false);
    const sound = audioUrl ? new Audio(audioUrl) : undefined;
    const muted = video.muted;
    let live = true;
    if (audioTrack !== 2) video.muted = true;
    const sample = () => {
      if (audioTrack !== 2 && !video.muted) video.muted = true;
      if (!sound) return;
      sound.playbackRate = video.playbackRate;
      sound.volume = video.volume;
      if (video.paused || video.ended || video.seeking || video.currentTime >= sound.duration) {
        sound.pause();
        return;
      }
      if (Math.abs(sound.currentTime - video.currentTime) > 0.075 || sound.paused)
        sound.currentTime = video.currentTime;
      if (sound.paused)
        void sound.play().catch((e) => {
          if (live && e.name !== 'AbortError') setFailed(true);
        });
    };
    const events = [
      'playing',
      'pause',
      'ended',
      'seeked',
      'seeking',
      'ratechange',
      'timeupdate',
      'volumechange',
    ];
    for (const event of events) video.addEventListener(event, sample);
    sound?.addEventListener('loadedmetadata', sample);
    sample();
    return () => {
      live = false;
      for (const event of events) video.removeEventListener(event, sample);
      if (sound) {
        sound.removeEventListener('loadedmetadata', sample);
        sound.pause();
        sound.removeAttribute('src');
        sound.load();
      }
      video.muted = muted;
    };
  }, [player, audioUrl, audioTrack]);

  function edit(kind: 'audio' | 'text', index?: number) {
    player.current?.pause();
    clearError();
    setRemoval(undefined);
    const track = index === undefined ? undefined : tracks[index];
    setDraft({
      original: content,
      index,
      kind,
      name: track?.name ?? '',
      assetId: track?.kind === 'audio' ? track.assetId : '',
      source: track?.kind === 'text' ? studioCaptionsSource(track.cues) : '',
    });
  }
  function persist(original: VideoContent, next: VideoContent) {
    if (!onSave) return;
    void save(
      () => onSave(original, next),
      () => {
        setDraft(undefined);
        setPreview(undefined);
        setRemoval(undefined);
      },
    );
  }
  function remove(index: number) {
    const number = index + 3;
    const next: VideoContent = { ...content, tracks: tracks.filter((_, i) => i !== index) };
    for (const key of ['audioTrack', 'textTrack'] as const) {
      const n = next[key];
      if (n === number) delete next[key];
      else if (n && n > number) next[key] = n - 1;
    }
    if (!next.tracks?.length) delete next.tracks;
    persist(content, next);
  }
  return (
    <>
      <div className="cast-track-preview">
        <video
          ref={media}
          aria-label="Cast video preview"
          controls
          src={url}
          preload="auto"
          playsInline
        />
        {caption && (
          <StudioVideoCaption text={caption} track={textTrack} className="cast-track-caption" />
        )}
      </div>
      {failed && <p role="alert">Cannot play the selected audio. Try playing the video again.</p>}
      {(onSave || tracks.length > 0) && (
        <details className="cast-video-tracks">
          <summary>Audio &amp; captions{tracks.length ? ' (' + tracks.length + ')' : ''}</summary>
          <div role="group" aria-label="Preview tracks">
            {(['audio', 'text'] as const).map((kind) => {
              const field = kind === 'audio' ? 'audioTrack' : 'textTrack';
              return (
                <TrackPicker
                  key={kind}
                  kind={kind}
                  label={kind === 'audio' ? 'Preview audio' : 'Preview captions'}
                  content={content}
                  value={kind === 'audio' ? audioTrack : textTrack}
                  disabled={saving || !!draft}
                  onPick={(track) =>
                    setPreview({ original: content, audioTrack, textTrack, [field]: track })
                  }
                />
              );
            })}
            {onSave &&
              (audioTrack !== (content.audioTrack ?? 2) ||
                textTrack !== (content.textTrack ?? 0)) && (
                <button
                  type="button"
                  disabled={busy || !!draft}
                  onClick={() => persist(content, { ...content, audioTrack, textTrack })}
                >
                  Save as defaults
                </button>
              )}
          </div>
          {tracks.map((t, i) => (
            <div className="cast-track-row" key={i}>
              <span>
                {i + 3} · {t.name}
                <small>
                  {t.kind === 'text' ? t.cues.length + ' captions' : sounds.get(t.assetId)}
                </small>
              </span>
              {onSave && (
                <>
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label={'Edit track ' + t.name}
                    disabled={busy || !!draft}
                    onClick={() => edit(t.kind, i)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label={'Remove track ' + t.name}
                    disabled={busy || !!draft}
                    onClick={() => setRemoval({ original: content, index: i })}
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </div>
          ))}
          {removing !== undefined && (
            <div role="group" aria-label="Confirm track removal">
              <p>
                Remove track {removing + 3} · {tracks[removing].name}?
              </p>
              {removing < tracks.length - 1 && (
                <p>Later tracks will be renumbered. Check any scripts that refer to them.</p>
              )}
              <div className="cast-track-row">
                <button type="button" disabled={busy} onClick={() => remove(removing)}>
                  Remove track
                </button>
                <button type="button" disabled={busy} onClick={() => setRemoval(undefined)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {inspecting && onAddTracks ? (
            <StudioEmbeddedTracks
              source={inspecting}
              saving={saving}
              disabled={!!disabled || saving}
              close={() => {
                clearError();
                setInspecting(undefined);
              }}
              submit={(tracks) =>
                void save(
                  () => onAddTracks(inspecting.content, tracks),
                  () => {
                    setInspecting(undefined);
                    setPreview(undefined);
                  },
                )
              }
            />
          ) : draft ? (
            <TrackForm
              draft={draft}
              sounds={sounds}
              busy={!!busy}
              durationMs={durationMs}
              close={() => {
                clearError();
                setDraft(undefined);
              }}
              submit={(value) => {
                const list = [...(draft.original.tracks ?? [])];
                list[draft.index ?? list.length] = value;
                persist(draft.original, { ...draft.original, tracks: list });
              }}
            />
          ) : (
            onSave &&
            tracks.length < studioMediaTrackLimits.tracks && (
              <>
                <div className="cast-track-row">
                  <button
                    type="button"
                    disabled={busy || !sounds.size}
                    onClick={() => edit('audio')}
                  >
                    <Plus size={13} />
                    Audio
                  </button>
                  <button type="button" disabled={busy} onClick={() => edit('text')}>
                    <Plus size={13} />
                    Captions
                  </button>
                </div>
                {onAddTracks && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      player.current?.pause();
                      clearError();
                      setRemoval(undefined);
                      setInspecting({ video: asset, content, assets: project?.mediaAssets ?? [] });
                    }}
                  >
                    <FileSearch size={14} />
                    Read embedded tracks
                  </button>
                )}
                {!sounds.size && (
                  <small>To use a separate recording, add audio to Cast first.</small>
                )}
              </>
            )
          )}
          {error && (
            <p role="alert" ref={alert} tabIndex={-1}>
              {error}
            </p>
          )}
        </details>
      )}
    </>
  );
}
