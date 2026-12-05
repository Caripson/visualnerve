import { useMemo, useState } from 'react';
import type { StudioAssetV1, StudioProjectV1 } from './document';

function OriginalImage({ asset, name }: { asset: StudioAssetV1; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {name} · {asset.mime} · {asset.widthPx} × {asset.heightPx} px
      </summary>
      {open && (
        <img
          className="studio-player-review-image"
          src={`data:${asset.mime};base64,${asset.data}`}
          alt={`Included original · ${name}`}
          decoding="async"
        />
      )}
    </details>
  );
}

export function StudioPlayerImageReview({ project }: { project: StudioProjectV1 }) {
  const [open, setOpen] = useState(false);
  const namesByAsset = useMemo(() => {
    const names = new Map<string, string[]>();
    if (!open) return names;
    for (const { content, name } of project.cast) {
      if (content.kind !== 'asset') continue;
      const current = names.get(content.assetId);
      if (current) current.push(name);
      else names.set(content.assetId, [name]);
    }
    return names;
  }, [open, project.cast]);
  if (!project.assets.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included image originals ({project.assets.length})</summary>
      <p>The package includes the original files and their embedded metadata.</p>
      {open && (
        <ul>
          {project.assets.map((asset) => (
            <li key={asset.id}>
              <OriginalImage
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
