import { useCallback, useMemo, useRef, useState } from 'react';
import type { StudioAudioClip, StudioProjectV1 } from './document';
import {
  studioMediaFrameCount,
  type StudioMediaAssetV1,
  type StudioMediaMime,
  type StudioTextCue,
} from './media-definition';
import type { VideoContent } from './media-tracks';
import { useStudioMediaUrl } from './StudioMediaPlayback';

const mediaFormats: Record<StudioMediaMime, string> = {
  'audio/wav': 'WAV audio',
  'audio/mpeg': 'MP3 audio',
  'audio/ogg': 'Ogg audio',
  'audio/flac': 'FLAC audio',
  'video/mp4': 'MP4 video',
  'video/webm': 'WebM video',
};

type ScoreMediaUse = Pick<
  StudioAudioClip,
  'id' | 'name' | 'firstFrame' | 'endFrame' | 'volume' | 'offsetFrames'
> & {
  scene: string;
  channel?: string;
};

type OriginalMediaReview = {
  asset: StudioMediaAssetV1;
  castNames: string[];
  selections: { id: string; name: string; content: VideoContent }[];
  uses: ScoreMediaUse[];
};

const volumePercent = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumSignificantDigits: 15,
});

function reviewedOriginals(project: StudioProjectV1) {
  const originals = new Map<string, OriginalMediaReview>(
    project.mediaAssets?.map((asset) => [
      asset.id,
      { asset, castNames: [], selections: [], uses: [] },
    ]),
  );
  const originalsByCast = new Map<string, OriginalMediaReview>();
  for (const { id, name, content } of project.cast) {
    if (content.kind !== 'media') continue;
    const original = originals.get(content.assetId);
    if (!original) continue;
    original.castNames.push(name);
    originalsByCast.set(id, original);
    if (
      content.tracks?.length ||
      content.audioTrack !== undefined ||
      content.textTrack !== undefined
    ) {
      original.selections.push({ id, name, content });
      content.tracks?.forEach((track, i) => {
        if (track.kind === 'audio')
          originals.get(track.assetId)?.castNames.push(`${name} · track ${i + 3} · ${track.name}`);
      });
    }
  }

  const sceneNames = new Map(project.scenes.map(({ id, name }) => [id, name]));
  for (const clip of project.audioClips ?? []) {
    const scene = sceneNames.get(clip.sceneId);
    if (scene) originalsByCast.get(clip.castId)?.uses.push({ ...clip, scene });
  }
  const sprites = new Map(project.sprites.map((sprite) => [sprite.id, sprite]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  for (const {
    id,
    channelId,
    spriteId,
    firstFrame,
    endFrame,
    mediaVolume,
    sourceOffsetFrames,
  } of project.spans) {
    const sprite = sprites.get(spriteId);
    const channel = channels.get(channelId);
    if (!sprite || !channel) continue;
    const original = originalsByCast.get(sprite.castId);
    const scene = sceneNames.get(channel.sceneId);
    if (original?.asset.kind === 'video' && scene) {
      original.uses.push({
        id,
        name: sprite.name,
        scene,
        channel: channel.name,
        firstFrame,
        endFrame,
        volume: mediaVolume ?? 1,
        offsetFrames: sourceOffsetFrames,
      });
    }
  }
  return [...originals.values()];
}

function IncludedCaptions({ name, cues }: { name: string; cues: readonly StudioTextCue[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {name} · {cues.length} {cues.length === 1 ? 'caption' : 'captions'}
      </summary>
      {open && (
        <ol className="studio-player-chart-entries" aria-label={name}>
          {cues.map(({ startMs, endMs, text }) => (
            <li key={startMs}>
              {startMs / 1000}–{endMs / 1000} s
              <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
                {text}
              </p>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

function OriginalMedia({ asset, castNames, uses, selections }: OriginalMediaReview) {
  const [open, setOpen] = useState(false);
  const url = useStudioMediaUrl(open ? asset : undefined);
  const media = useRef<HTMLMediaElement | null>(null);
  const attach = useCallback((element: HTMLMediaElement | null) => {
    if (!element) media.current?.pause();
    media.current = element;
  }, []);
  const name = castNames.length ? castNames.join(', ') : asset.id;
  const sourceFrames = studioMediaFrameCount(asset);
  const label = `Included original · ${name}`;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <strong>{name}</strong> · {mediaFormats[asset.mime]} · {asset.durationMs / 1000} s
        {asset.kind === 'video' && ` · ${asset.widthPx} × ${asset.heightPx} px`}
      </summary>
      {open &&
        selections.map(({ id, name, content }) => {
          const audio = content.audioTrack ?? 2;
          const text = content.textTrack ?? 0;
          return (
            <div key={id}>
              <strong>Tracks · {name}</strong>
              <p>
                Initial sound ·{' '}
                {audio === 0
                  ? 'Muted'
                  : audio === 2
                    ? 'Original'
                    : content.tracks?.[audio - 3].name}
              </p>
              <p>Initial captions · {text === 0 ? 'Off' : content.tracks?.[text - 3].name}</p>
              <ol start={3}>
                {content.tracks?.map((track, i) => (
                  <li key={i}>
                    {track.kind === 'text' ? (
                      <IncludedCaptions name={track.name} cues={track.cues} />
                    ) : (
                      <>{track.name} · Audio</>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      {open && uses.length > 0 && (
        <ul aria-label={asset.kind === 'audio' ? 'Score audio clips' : 'Score video spans'}>
          {uses.map(
            ({ id, name, scene, channel, firstFrame, endFrame, volume, offsetFrames = 0 }) => (
              <li key={id}>
                <strong>{name}</strong>
                <p>
                  {scene}
                  {channel && ` · ${channel}`} · Frames {firstFrame}–{endFrame - 1} · Volume{' '}
                  {volumePercent.format(volume)}
                </p>
                <p>
                  {offsetFrames >= sourceFrames
                    ? asset.kind === 'audio'
                      ? 'Past the end of the audio'
                      : 'Final video frame only'
                    : `Source frames ${offsetFrames}–${Math.min(sourceFrames, offsetFrames + (endFrame - firstFrame)) - 1} of ${sourceFrames}`}
                </p>
              </li>
            ),
          )}
        </ul>
      )}
      {open &&
        url &&
        (asset.kind === 'audio' ? (
          <audio
            ref={attach}
            className="studio-player-review-media"
            aria-label={label}
            controls
            preload="metadata"
            src={url}
          />
        ) : (
          <video
            ref={attach}
            className="studio-player-review-media"
            aria-label={label}
            controls
            playsInline
            preload="metadata"
            src={url}
          />
        ))}
    </details>
  );
}

export function StudioPlayerMediaReview({ project }: { project: StudioProjectV1 }) {
  const [open, setOpen] = useState(false);
  const originals = useMemo(() => (open ? reviewedOriginals(project) : []), [open, project]);
  const count = project.mediaAssets?.length;
  if (!count) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included audio and video originals ({count})</summary>
      <p>
        The package includes the full original files, including any embedded audio and metadata.
        Open an original to see its Score placement, source frames and volume. Scripts can play
        other parts of the file. Check any alternate audio and caption tracks before sharing. The
        package includes them even when the movie starts with sound or captions off.
      </p>
      {open && (
        <ul>
          {originals.map((original) => (
            <li key={original.asset.id}>
              <OriginalMedia {...original} />
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
