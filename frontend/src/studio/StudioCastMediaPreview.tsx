import { useCallback, useContext, useMemo, useRef } from 'react';
import type { EmbeddedTrack } from './embedded-tracks';
import { CastVideo } from './StudioCastVideoTracks';
import type { CastContent, StudioProjectV1 } from './document';
import type { StudioMediaAssetV1 } from './media-definition';
import StudioCastCuePoints from './StudioCastCuePoints';
import { StudioDockPanelVisibility } from './StudioDock';
import { useStudioMediaUrl } from './StudioMediaPlayback';

type MediaContent = Extract<CastContent, { kind: 'media' }>;
export default function StudioCastMediaPreview({
  asset,
  project,
  content,
  disabled,
  onSave,
  onAddTracks,
}: {
  asset: StudioMediaAssetV1;
  project?: Pick<StudioProjectV1, 'cast' | 'mediaAssets'>;
  content: MediaContent;
  disabled?: boolean;
  onAddTracks?: (original: MediaContent, tracks: EmbeddedTrack[]) => Promise<void>;
  onSave?: (original: MediaContent, edited: MediaContent) => Promise<void>;
}) {
  // Keep the playhead in place across content saves and Undo with unchanged bytes.
  const original = useMemo(() => asset, [asset.id, asset.sha256, asset.mime]);
  const url = useStudioMediaUrl(original);
  const player = useRef<HTMLMediaElement | null>(null);
  const visible = useContext(StudioDockPanelVisibility);
  const media = useCallback(
    (element: HTMLMediaElement | null) => {
      if (!element) return;
      player.current = element;
      if (!visible) element.pause();
      return () => {
        player.current = null;
        element.pause();
      };
    },
    [visible],
  );
  return (
    <>
      {asset.kind === 'audio' ? (
        <audio ref={media} aria-label="Cast audio preview" controls src={url} preload="metadata" />
      ) : (
        <CastVideo
          asset={asset}
          onAddTracks={onAddTracks}
          media={media}
          player={player}
          url={url}
          project={project}
          content={content}
          disabled={disabled}
          onSave={onSave}
        />
      )}
      {(onSave || !!content.cuePoints?.length) && (
        <StudioCastCuePoints
          content={content}
          durationMs={asset.durationMs}
          player={player}
          disabled={disabled}
          onSave={onSave}
        />
      )}
    </>
  );
}
