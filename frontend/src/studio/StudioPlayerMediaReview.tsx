import { useCallback, useMemo, useRef, useState } from 'react';
import type { StudioProjectV1 } from './document';
import type { StudioMediaAssetV1, StudioMediaMime } from './media-definition';
import { useStudioMediaUrl } from './StudioMediaPlayback';

const mediaFormats: Record<StudioMediaMime, string> = {
  'audio/wav': 'WAV audio',
  'video/mp4': 'MP4 video',
  'video/webm': 'WebM video',
};

function OriginalMedia({ asset, name }: { asset: StudioMediaAssetV1; name: string }) {
  const [open, setOpen] = useState(false);
  const url = useStudioMediaUrl(open ? asset : undefined);
  const media = useRef<HTMLMediaElement | null>(null);
  const attach = useCallback((element: HTMLMediaElement | null) => {
    if (!element) media.current?.pause();
    media.current = element;
  }, []);
  const label = `Included original · ${name}`;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <strong>{name}</strong> · {mediaFormats[asset.mime]} · {asset.durationMs / 1000} s
        {asset.kind === 'video' && ` · ${asset.widthPx} × ${asset.heightPx} px`}
      </summary>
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
  const namesByAsset = useMemo(() => {
    const names = new Map<string, string[]>();
    if (!open) return names;
    for (const { content, name } of project.cast) {
      if (content.kind !== 'media') continue;
      const current = names.get(content.assetId);
      if (current) current.push(name);
      else names.set(content.assetId, [name]);
    }
    return names;
  }, [open, project.cast]);
  const originals = project.mediaAssets;
  if (!originals?.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included audio and video originals ({originals.length})</summary>
      <p>
        The package includes the full original files, including any embedded audio and metadata.
        Score trims and volume settings apply in Player.
      </p>
      {open && (
        <ul>
          {originals.map((asset) => (
            <li key={asset.id}>
              <OriginalMedia
                asset={asset}
                name={namesByAsset.get(asset.id)?.join(', ') ?? asset.id}
              />
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
