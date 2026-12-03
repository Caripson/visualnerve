import {
  Circle,
  Image,
  ImagePlus,
  Pencil,
  Plus,
  Replace,
  Square,
  Trash2,
  Type,
  Workflow,
} from 'lucide-react';
import { useId, useRef, useState, type DragEvent } from 'react';
import type { SpriteInstance, StudioProjectV1 } from './document';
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
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  compact?: boolean;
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
  onRename,
  onDelete,
  compact,
  busy,
  error,
}: StudioCastPanelProps) {
  const heading = useId();
  const importInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string>(undefined);
  const renameButton = useRef<HTMLButtonElement>(null);
  const dragDepth = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropError, setDropError] = useState('');
  const [rename, setRename] = useState<{ id: string; name: string }>();
  const members = project?.cast ?? [];
  const selected = members.find((member) => member.id === selectedCastId);
  const assets = new Map(project?.assets.map((asset) => [asset.id, asset]));
  const uses = new Map<string, SpriteInstance[]>();
  for (const sprite of project?.sprites ?? []) {
    const instances = uses.get(sprite.castId);
    if (instances) instances.push(sprite);
    else uses.set(sprite.castId, [sprite]);
  }
  const selectedUses = selected ? uses.get(selected.id) : undefined;
  const usageId = `${heading}-usage`;

  const closeRename = () => {
    setRename(undefined);
    renameButton.current?.focus();
  };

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
      data-compact={compact || undefined}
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
      {(!compact || !members.length) && (
        <p className="studio-cast-drop">Drop a PNG, JPEG or WebP here</p>
      )}
      <ul className="studio-cast-list" aria-label="Cast members" aria-busy={busy}>
        {members.map((member) => {
          const { content } = member;
          const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
          const { icon: ThumbnailIcon, type } =
            appearances[content.kind === 'shape' ? content.shape : content.kind];
          const count = uses.get(member.id)?.length ?? 0;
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
                onClick={() => {
                  setRename(undefined);
                  onSelect(member.id);
                }}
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
                  ) : content.kind === 'text' && content.text.trim() ? (
                    <span className="studio-cast-text-preview" aria-hidden="true">
                      {content.text}
                    </span>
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
      {onDelete && selectedUses && (
        <details className="studio-cast-usage" key={selected?.id}>
          <summary id={usageId}>
            Used by {selectedUses.length} {selectedUses.length === 1 ? 'sprite' : 'sprites'}
          </summary>
          <ul aria-label="Sprites using this Cast member">
            {selectedUses.map(({ id, name }) => (
              <li key={id}>{name}</li>
            ))}
          </ul>
        </details>
      )}
      {onRename && selected && rename?.id === selected.id && (
        <form
          className="studio-cast-rename"
          aria-label="Rename Cast member"
          onSubmit={(event) => {
            event.preventDefault();
            const name = rename.name.trim();
            if (!busy && name) {
              setDropError('');
              onRename(selected.id, name);
              closeRename();
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            closeRename();
          }}
        >
          <label>
            Cast member name
            <input
              value={rename.name}
              onChange={(event) => setRename({ id: selected.id, name: event.currentTarget.value })}
              required
              autoFocus
              disabled={busy}
            />
          </label>
          <div>
            <button type="submit" disabled={busy || !rename.name.trim()}>
              Save name
            </button>
            <button type="button" onClick={closeRename}>
              Cancel
            </button>
          </div>
        </form>
      )}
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
          {onRename && (
            <button
              ref={renameButton}
              type="button"
              disabled={busy || !selected}
              onClick={() => selected && setRename({ id: selected.id, name: selected.name })}
            >
              <Pencil size={15} aria-hidden="true" />
              Rename
            </button>
          )}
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
          {onDelete && (
            <button
              type="button"
              disabled={busy || !selected || !!selectedUses?.length}
              aria-describedby={selectedUses?.length ? usageId : undefined}
              onClick={() => {
                if (!selected || selectedUses?.length) return;
                setRename(undefined);
                setDropError('');
                onDelete(selected.id);
              }}
            >
              <Trash2 size={15} aria-hidden="true" />
              Delete
            </button>
          )}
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
