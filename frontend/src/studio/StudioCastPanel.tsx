import { Circle, Image, ImagePlus, Plus, Replace, Square, Type, Workflow } from 'lucide-react';
import { useId, useRef, useState, type DragEvent } from 'react';
import type { StudioProjectV1 } from './document';
import './cast-panel.css';

export const studioCastDragType = 'application/x-visual-nerve-studio-cast';

const rasterImages = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
const appearances = {
  asset: { icon: Image, type: 'Image' },
  ellipse: { icon: Circle, type: 'Ellipse' },
  rectangle: { icon: Square, type: 'Rectangle' },
  text: { icon: Type, type: 'Text' },
  chartNode: { icon: Workflow, type: 'Chart node' },
};

interface StudioCastPanelProps {
  project: StudioProjectV1 | undefined;
  selectedCastId?: string;
  onSelect: (id: string) => void;
  onImport: (file: File) => void;
  onReplace: (id: string, file: File) => void;
  onPlace: (id: string) => void;
  busy: boolean;
  error?: string;
}

export function StudioCastPanel({
  project,
  selectedCastId,
  onSelect,
  onImport,
  onReplace,
  onPlace,
  busy,
  error,
}: StudioCastPanelProps) {
  const heading = useId();
  const importInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string>(undefined);
  const dragDepth = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropError, setDropError] = useState('');
  const members = project?.cast ?? [];
  const selected = members.find((member) => member.id === selectedCastId);
  const assets = new Map(project?.assets.map((asset) => [asset.id, asset]));
  const uses = new Map<string, number>();
  for (const { castId } of project?.sprites ?? []) uses.set(castId, (uses.get(castId) ?? 0) + 1);

  const acceptsDrop = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const claimDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const dragStarted = (event: DragEvent, id: string) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(studioCastDragType, id);
  };

  return (
    <aside
      aria-labelledby={heading}
      className="studio-cast-panel"
      data-dropping={draggingFiles && !busy}
      onDragEnter={(event) => {
        if (!acceptsDrop(event)) return;
        claimDrop(event);
        dragDepth.current++;
        setDraggingFiles(true);
      }}
      onDragOver={(event) => {
        if (!acceptsDrop(event)) return;
        claimDrop(event);
        event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
      }}
      onDragLeave={(event) => {
        if (dragDepth.current === 0) return;
        event.stopPropagation();
        dragDepth.current--;
        if (dragDepth.current === 0) setDraggingFiles(false);
      }}
      onDrop={(event) => {
        const files = event.dataTransfer.files;
        if (!acceptsDrop(event) && files.length === 0) return;
        claimDrop(event);
        dragDepth.current = 0;
        setDraggingFiles(false);
        if (busy) return;
        if (files.length !== 1) {
          setDropError('Drop one image at a time.');
          return;
        }
        setDropError('');
        onImport(files[0]);
      }}
    >
      <header className="studio-cast-header">
        <h2 id={heading}>Cast</h2>
        <button type="button" disabled={busy} onClick={() => importInput.current?.click()}>
          <ImagePlus size={16} aria-hidden="true" />
          Add image
        </button>
        <input
          aria-label="Import image to Cast"
          accept={rasterImages}
          ref={importInput}
          type="file"
          disabled={busy}
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file || busy) return;
            setDropError('');
            onImport(file);
          }}
        />
      </header>
      <p className="studio-cast-drop">Drop a PNG, JPEG or WebP here</p>
      <ul className="studio-cast-list" aria-label="Cast members" aria-busy={busy}>
        {members.map((member) => {
          const { content } = member;
          const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
          const { icon: ThumbnailIcon, type } =
            appearances[content.kind === 'shape' ? content.shape : content.kind];
          const count = uses.get(member.id) ?? 0;
          const descriptionId = `${heading}-${member.id}`;
          return (
            <li key={member.id}>
              <button
                type="button"
                className="studio-cast-member"
                aria-label={member.name}
                aria-describedby={descriptionId}
                aria-pressed={member.id === selectedCastId}
                disabled={busy}
                draggable={!busy}
                onClick={() => onSelect(member.id)}
                onDragStart={(event) => dragStarted(event, member.id)}
              >
                <span className="studio-cast-thumbnail">
                  {asset ? (
                    <img
                      alt=""
                      className="studio-cast-image"
                      decoding="async"
                      draggable={false}
                      loading="lazy"
                      src={`data:${asset.mime};base64,${asset.data}`}
                    />
                  ) : (
                    <ThumbnailIcon size={20} strokeWidth={1.6} aria-hidden="true" />
                  )}
                </span>
                <span className="studio-cast-member-text">
                  <strong title={member.name}>{member.name}</strong>
                  <small id={descriptionId}>
                    {asset?.mime ?? type} · {count} {count === 1 ? 'use' : 'uses'}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {(dropError || error) && (
        <p className="studio-cast-error" role="alert">
          {dropError || error}
        </p>
      )}
      {busy && (
        <p className="studio-cast-status" role="status">
          Updating Cast…
        </p>
      )}
      {members.length > 0 && (
        <footer className="studio-cast-actions">
          <button
            type="button"
            disabled={busy || selected?.content.kind !== 'asset'}
            onClick={() => {
              replaceTarget.current = selected?.id;
              replaceInput.current?.click();
            }}
          >
            <Replace size={15} aria-hidden="true" />
            Replace
          </button>
          <input
            aria-label="Replacement Cast image"
            accept={rasterImages}
            ref={replaceInput}
            type="file"
            disabled={busy}
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              const target = replaceTarget.current;
              replaceTarget.current = undefined;
              if (!file || busy || !target || !members.some((item) => item.id === target)) return;
              setDropError('');
              onReplace(target, file);
            }}
          />
          <button
            type="button"
            className="primary"
            disabled={busy || !selected}
            onClick={() => {
              if (!selected) return;
              setDropError('');
              onPlace(selected.id);
            }}
          >
            <Plus size={15} aria-hidden="true" />
            Place on Stage
          </button>
        </footer>
      )}
    </aside>
  );
}
