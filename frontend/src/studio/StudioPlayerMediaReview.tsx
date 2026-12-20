import { useCallback, useMemo, useRef, useState } from 'react';
import type { StudioAudioClip, StudioProjectV1 } from './document';
import {
  studioMediaFrameCount,
  type StudioMediaAssetV1,
  type StudioMediaMime,
} from './media-definition';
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
  uses: ScoreMediaUse[];
};

const volumePercent = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumSignificantDigits: 15,
});

function reviewedOriginals(project: StudioProjectV1) {
  const originals = new Map<string, OriginalMediaReview>(
    project.mediaAssets?.map((asset) => [asset.id, { asset, castNames: [], uses: [] }]),
  );
  const originalsByCast = new Map<string, OriginalMediaReview>();
  for (const { id, name, content } of project.cast) {
    if (content.kind !== 'media') continue;
    const original = originals.get(content.assetId);
    if (!original) continue;
    original.castNames.push(name);
    originalsByCast.set(id, original);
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

function OriginalMedia({ asset, castNames, uses }: OriginalMediaReview) {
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
        other parts of the file.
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
