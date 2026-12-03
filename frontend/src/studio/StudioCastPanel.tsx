import {
  Circle,
  Image,
  ImagePlus,
  List,
  MousePointerClick,
  Pencil,
  Plus,
  Replace,
  Square,
  Trash2,
  Type,
  Workflow,
} from 'lucide-react';
import { useId, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Graph } from '../model/types';
import { studioCastBehaviors, type StudioCastBehaviorTarget } from './cast-behaviors';
import type { SpriteInstance, StudioProjectV1 } from './document';
import { isEditableStudioCastContent } from './StudioCastContentEditor';
import './cast-panel.css';

export const studioCastDragType = 'application/x-visual-nerve-studio-cast';
export type { StudioCastBehaviorTarget } from './cast-behaviors';

const rasterImages = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
const appearances = {
  asset: { icon: Image, type: 'Image' },
  ellipse: { icon: Circle, type: 'Ellipse' },
  rectangle: { icon: Square, type: 'Rectangle' },
  text: { icon: Type, type: 'Text' },
  button: { icon: MousePointerClick, type: 'Button' },
  chartNode: { icon: Workflow, type: 'Chart node' },
};
const behaviorActions: Record<StudioCastBehaviorTarget['kind'], string> = {
  library: 'Open in Behavior library',
  model: 'Review in Score',
  sprite: 'Open in Inspector',
  frame: 'Open in Code',
};
const castTypes = {
  all: 'All types',
  asset: 'Images',
  shape: 'Shapes',
  text: 'Text',
  button: 'Buttons',
  chartNode: 'Chart nodes',
  behaviors: 'Behaviors',
} as const;
const castSortOrders = {
  project: 'Project order',
  name: 'Name A–Z',
  type: 'Type',
  usage: 'Most used',
} as const;
type CastType = keyof typeof castTypes;
type CastSort = keyof typeof castSortOrders;
type CastBehavior = ReturnType<typeof studioCastBehaviors>[number];

const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function ordered<T>(
  items: readonly T[],
  order: CastSort,
  name: (item: T) => string,
  type: (item: T) => string,
  useCount: (item: T) => number,
) {
  if (order === 'project') return items;
  return [...items].sort((a, b) => {
    if (order === 'type') {
      const byType = nameOrder.compare(type(a), type(b));
      if (byType) return byType;
    }
    if (order === 'usage') {
      const byUsage = useCount(b) - useCount(a);
      if (byUsage) return byUsage;
    }
    return nameOrder.compare(name(a), name(b));
  });
}

interface StudioCastPanelProps {
  project: StudioProjectV1 | undefined;
  graph?: Graph;
  selectedCastId?: string;
  onSelect: (id: string) => void;
  onImport: (file: File) => void;
  onReplace: (id: string, file: File) => void;
  onPlace: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  onEditContent?: (id: string) => void;
  onDelete?: (id: string) => void;
  onOpenBehavior?: (id: string, target: StudioCastBehaviorTarget) => void;
  onOpenBehaviorLibrary?: () => void;
  compact?: boolean;
  busy: boolean;
  error?: string;
}

export function StudioCastPanel({
  project,
  graph,
  selectedCastId,
  onSelect,
  onImport,
  onReplace,
  onPlace,
  onRename,
  onEditContent,
  onDelete,
  onOpenBehavior,
  onOpenBehaviorLibrary,
  compact,
  busy,
  error,
}: StudioCastPanelProps) {
  const heading = useId();
  const importInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string>(undefined);
  const renameButton = useRef<HTMLButtonElement>(null);
  const revealSelection = useRef<string>(undefined);
  const dragDepth = useRef(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropError, setDropError] = useState('');
  const [rename, setRename] = useState<{ id: string; name: string }>();
  const [query, setQuery] = useState('');
  const [castType, setCastType] = useState<CastType>('all');
  const [sort, setSort] = useState<CastSort>('project');
  const [compactRows, setCompactRows] = useState(false);
  const members = project?.cast ?? [];
  const behaviors = useMemo(
    () => (graph ? studioCastBehaviors(graph, project) : []),
    [graph, project],
  );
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
  const search = query.trim().toLocaleLowerCase();
  const matchesName = (name: string) => name.toLocaleLowerCase().includes(search);
  const showMembers = castType !== 'behaviors';
  const showBehaviors = !!graph && (castType === 'all' || castType === 'behaviors');
  const visibleMembers = ordered(
    members.filter(
      ({ name, content }) => matchesName(name) && (castType === 'all' || content.kind === castType),
    ),
    sort,
    ({ name }) => name,
    ({ content }) => castTypes[content.kind],
    ({ id }) => uses.get(id)?.length ?? 0,
  );
  const visibleBehaviors = ordered(
    behaviors.filter(({ definition }) => matchesName(definition.name)),
    sort,
    ({ definition }) => definition.name,
    ({ type }) => type,
    ({ uses }) => uses.length,
  );
  const searchShowsBehaviors = !!search && showBehaviors && visibleBehaviors.length > 0;
  const selectionHidden = selected && !visibleMembers.some(({ id }) => id === selected.id);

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
      data-compact-rows={compactRows || undefined}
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
      {(members.length > 0 || behaviors.length > 0) && (
        <div className="studio-cast-discovery" role="group" aria-label="Find Cast entries">
          <div className="studio-cast-search-row">
            <input
              type="search"
              aria-label="Search Cast by name"
              placeholder="Search Cast"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
            {showMembers && (
              <button
                type="button"
                aria-label="Compact Cast rows"
                aria-pressed={compactRows}
                title={compactRows ? 'Show previews' : 'Show compact list'}
                onClick={() => setCompactRows(!compactRows)}
              >
                <List size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="studio-cast-filter-row">
            <select
              aria-label="Cast type"
              value={castType}
              onChange={(event) => setCastType(event.currentTarget.value as CastType)}
            >
              {Object.entries(castTypes).map(([value, name]) =>
                value === 'behaviors' && !graph ? null : (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ),
              )}
            </select>
            <select
              aria-label="Sort Cast"
              value={sort}
              onChange={(event) => setSort(event.currentTarget.value as CastSort)}
            >
              {Object.entries(castSortOrders).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {showMembers && (!compact || !members.length) && (
        <p className="studio-cast-drop">Drop a PNG, JPEG or WebP here</p>
      )}
      {showMembers && (visibleMembers.length > 0 || !searchShowsBehaviors) && (
        <ul className="studio-cast-list" aria-label="Cast members" aria-busy={busy}>
          {visibleMembers.length === 0 &&
            (search || castType !== 'all') &&
            !(showBehaviors && visibleBehaviors.length > 0) && (
              <li className="studio-cast-no-results">No matching Cast members.</li>
            )}
          {visibleMembers.map((member) => {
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
                  ref={
                    member.id === selectedCastId
                      ? (button) => {
                          if (button && revealSelection.current === member.id) {
                            revealSelection.current = undefined;
                            button.focus();
                          }
                        }
                      : undefined
                  }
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
                  {!compactRows && (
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
                      ) : (content.kind === 'text' || content.kind === 'button') &&
                        content.text.trim() ? (
                        <span
                          className={
                            content.kind === 'button'
                              ? 'studio-cast-text-preview studio-cast-button-preview'
                              : 'studio-cast-text-preview'
                          }
                          aria-hidden="true"
                          style={
                            content.kind === 'text'
                              ? {
                                  color: content.style?.color,
                                  fontWeight: content.style?.fontWeight,
                                  fontStyle: content.style?.fontStyle,
                                }
                              : undefined
                          }
                        >
                          {content.text}
                        </span>
                      ) : (
                        <ThumbnailIcon size={20} strokeWidth={1.6} aria-hidden="true" />
                      )}
                    </span>
                  )}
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
      )}
      {showMembers && selectionHidden && (
        <div className="studio-cast-hidden-selection">
          <span>
            Selected outside filters: <strong>{selected.name}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              revealSelection.current = selected.id;
              setQuery('');
              setCastType('all');
            }}
          >
            Show selection
          </button>
        </div>
      )}
      {showMembers && onDelete && selectedUses && (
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
      {showMembers && onRename && selected && rename?.id === selected.id && (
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
      {showBehaviors && (castType === 'behaviors' || !search || visibleBehaviors.length > 0) && (
        <CastBehaviors
          behaviors={visibleBehaviors}
          reveal={castType === 'behaviors' || !!search}
          searching={!!search}
          onOpenBehavior={onOpenBehavior}
          onOpenBehaviorLibrary={onOpenBehaviorLibrary}
        />
      )}
      {showMembers && members.length > 0 && (
        <footer className="studio-cast-actions">
          {onEditContent && selected && isEditableStudioCastContent(selected.content) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRename(undefined);
                onEditContent(selected.id);
              }}
            >
              <Pencil size={15} aria-hidden="true" />
              Edit content
            </button>
          )}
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

function CastBehaviors({
  behaviors,
  reveal,
  searching,
  onOpenBehavior,
  onOpenBehaviorLibrary,
}: Pick<StudioCastPanelProps, 'onOpenBehavior' | 'onOpenBehaviorLibrary'> & {
  behaviors: readonly CastBehavior[];
  reveal: boolean;
  searching: boolean;
}) {
  return (
    <details
      className="studio-cast-behaviors"
      data-reveal={reveal || undefined}
      open={reveal || undefined}
    >
      <summary>Behaviors ({behaviors.length})</summary>
      <div className="studio-cast-behaviors-content">
        {onOpenBehaviorLibrary && (
          <button type="button" onClick={onOpenBehaviorLibrary}>
            Open Behavior library
          </button>
        )}
        {behaviors.length ? (
          <ul aria-label="Behavior definitions" className="studio-cast-behaviors-list">
            {behaviors.map(({ definition, type, uses, target }) => (
              <li key={definition.id}>
                <strong>{definition.name}</strong>
                <small>
                  v{definition.version} · {type}
                </small>
                {uses.length ? (
                  <details className="studio-cast-behavior-uses">
                    <summary>
                      {uses.length} {uses.length === 1 ? 'use' : 'uses'}
                    </summary>
                    <ul aria-label={`Uses of ${definition.name}`}>
                      {uses.map(({ id, label, enabled }) => (
                        <li key={id}>
                          {label}
                          {!enabled && ' · Disabled'}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <small>Unused</small>
                )}
                {onOpenBehavior && target && (
                  <button
                    type="button"
                    aria-label={`${behaviorActions[target.kind]} · ${definition.name}`}
                    onClick={() => onOpenBehavior(definition.id, target)}
                  >
                    {behaviorActions[target.kind]}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>{searching ? 'No matching Behaviors.' : 'No Behaviors in this diagram.'}</p>
        )}
      </div>
    </details>
  );
}
