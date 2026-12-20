import { useMemo, useState } from 'react';
import { studioCastImageIds, type StudioAssetV1, type StudioProjectV1 } from './document';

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
      for (const [i, id] of studioCastImageIds(content).entries()) {
        const label =
          content.kind === 'animatedGif'
            ? name + ' · frame ' + (i + 1)
            : content.kind === 'panorama'
              ? name + ' · ' + content.nodes[i].name
              : name;
        const current = names.get(id);
        if (current) current.push(label);
        else names.set(id, [label]);
      }
    }
    return names;
  }, [open, project.cast]);
  if (!project.assets.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included image originals ({project.assets.length})</summary>
      {project.cast.some(({ content }) => content.kind === 'asset') && (
        <p>The package includes the original files and their embedded metadata.</p>
      )}
      {project.cast.some(({ content }) => content.kind === 'animatedGif') && (
        <p>Animated GIFs share individual PNG frames. The package omits the original GIF file.</p>
      )}
      {project.cast.some(({ content }) => content.kind === 'panorama') && (
        <p>
          Panoramas include every full 360° image and its metadata. Converted views omit the
          QuickTime VR file.
        </p>
      )}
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
