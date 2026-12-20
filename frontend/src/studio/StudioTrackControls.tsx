import { useMemo, useState } from 'react';
import { Captions, AudioLines } from 'lucide-react';
import type { StudioRunState } from '../simulation/protocol';
import type { StudioProjectV1 } from './document';
import type { VideoContent, StudioTrackIntent } from './media-tracks';
import './studio-tracks.css';

export function TrackPicker({
  content,
  kind,
  value,
  onPick,
  label,
  disabled,
}: {
  content: VideoContent;
  kind: 'audio' | 'text';
  value: number;
  onPick: (track: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const audio = kind === 'audio';
  const Icon = audio ? AudioLines : Captions;
  return (
    <label className="studio-track-choice" title={label}>
      <Icon size={16} aria-hidden="true" />
      <select
        value={value}
        aria-label={label}
        disabled={disabled}
        onChange={(e) => onPick(Number(e.target.value))}
      >
        <option value={0}>{audio ? 'Mute' : 'Off'}</option>
        {audio && <option value={2}>Original</option>}
        {content.tracks?.map(
          (t, index) =>
            t.kind === kind && (
              <option key={index} value={index + 3}>
                {t.name}
              </option>
            ),
        )}
      </select>
    </label>
  );
}

export function StudioTrackControls({
  project,
  state,
  send,
}: {
  project?: StudioProjectV1;
  state?: StudioRunState;
  send?: (input: StudioTrackIntent) => void;
}) {
  const [chosen, setChosen] = useState('');
  const all = useMemo(() => {
    const media = new Map<string, VideoContent>();
    for (const { id, content } of project?.cast ?? [])
      if (content.kind === 'media' && content.tracks?.length) media.set(id, content);
    if (!media.size) return [];
    const scheduled = new Set(project?.spans.map((s) => s.spriteId));
    return project!.sprites.flatMap(({ castId, id, name }) => {
      const content = media.get(castId);
      return content ? [{ id, name, content, scheduled: scheduled.has(id) }] : [];
    });
  }, [project]);
  if (!all.length || !state?.score.started || state.preview) return null;
  const choices = all.filter((t) => !t.scheduled || state.score.activeSpriteIds.includes(t.id));
  const selected = choices.find((t) => t.id === chosen) ?? choices[0];
  if (!selected) return null;
  const { id, content, name } = selected;
  const current = state.behaviors?.media?.tracks?.find((t) => t.spriteId === id) ?? content;
  const busy = state.status !== 'running' || !!state.behaviorFault || !send;
  return (
    <div role="group" className="studio-live-tracks" aria-label="Video tracks">
      {choices.length > 1 && (
        <select value={id} aria-label="Video sprite" onChange={(e) => setChosen(e.target.value)}>
          {choices.map((t, index) => (
            <option value={t.id} key={t.id}>
              {index + 1} · {t.name}
            </option>
          ))}
        </select>
      )}
      {(['audio', 'text'] as const).map((kind) => {
        const value = kind === 'audio' ? (current.audioTrack ?? 2) : (current.textTrack ?? 0);
        if (!content.tracks?.some((t) => t.kind === kind)) return null;
        return (
          <TrackPicker
            key={kind}
            kind={kind}
            label={(kind === 'audio' ? 'Audio' : 'Captions') + ' · ' + name}
            content={content}
            value={value}
            disabled={busy}
            onPick={(track) => {
              if (track || value)
                send?.({
                  kind: 'stage-track',
                  spriteId: id,
                  track: track || value,
                  enabled: !!track,
                });
            }}
          />
        );
      })}
    </div>
  );
}
