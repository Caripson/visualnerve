import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getBehaviorLibrary, type BehaviorDefinition } from '../behaviors/document';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import type { Graph } from '../model/types';
import { workspace, type StudioCastCollectionCatalog } from '../storage/workspace';
import {
  appendStudioCastCollection,
  createStudioCastCollection,
  matchesStudioCastMarker,
  previewStudioCastCollectionImport,
  studioCastCollectionImportReview,
  studioCastCollectionLimits,
  type StudioCastCollection,
  type StudioCastCollectionImportReview,
  type StudioCastCollectionSelection,
} from './cast-collections';
import type { CastMember, StudioMarker, StudioProjectV1 } from './document';
import { CastMediaPreview } from './StudioCastPanel';
import { StudioPanoramaReview } from './StudioPanoramaReview';
import { StudioStyledText } from './StudioStyledText';
import './cast-collections.css';

type Mode = 'save' | 'import';
type EntryKind = 'memberIds' | 'behaviorIds';
type EntryKey = { kind: EntryKind; id: string };
type Originals = Pick<StudioCastCollection, 'members' | 'assets' | 'mediaAssets' | 'markers'>;
type ImportDraft = {
  collectionId: string;
  selection: StudioCastCollectionSelection;
  markerTargets: Record<string, StudioMarker>;
};
type ImportPreview = ReturnType<typeof previewStudioCastCollectionImport>;

interface StudioCastCollectionsProps {
  graph: Graph;
  project?: StudioProjectV1;
  selectedCastId?: string;
  onImport: (
    workspaceIdentity: string,
    collection: StudioCastCollection,
    selection: StudioCastCollectionSelection,
    markerTargets: Readonly<Record<string, StudioMarker>>,
    reviewed: StudioCastCollectionImportReview,
  ) => Promise<void>;
  close: () => void;
}

const emptySelection: StudioCastCollectionSelection = { memberIds: [], behaviorIds: [] };
const memberKinds: Record<CastMember['content']['kind'], string> = {
  palette: 'Color palette',
  asset: 'Image',
  animatedGif: 'Animated GIF',
  panorama: 'Panorama',
  media: 'Audio or video',
  filmLoop: 'Film Loop',
  vector: 'Vector shape',
  shape: 'Shape',
  text: 'Text',
  button: 'Button',
  chartNode: 'Chart node',
};

function allEntries(collection: StudioCastCollection): ImportDraft {
  return {
    collectionId: collection.id,
    selection: {
      memberIds: collection.members.map(({ id }) => id),
      behaviorIds: collection.behaviors.map(({ id }) => id),
    },
    markerTargets: {},
  };
}

function issueText(error: unknown) {
  return error instanceof Error ? error.message : 'The collection could not be updated.';
}

function EntryList({
  kind,
  entries,
  picked,
  checkedIds,
  labels,
  toggle,
  inspect,
}: {
  kind: EntryKind;
  entries: readonly { id: string; name: string; detail: string }[];
  picked?: EntryKey;
  checkedIds: readonly string[];
  labels?: ReadonlyMap<string, string>;
  toggle: (kind: EntryKind, id: string, checked: boolean) => void;
  inspect: (entry: EntryKey) => void;
}) {
  if (!entries.length) return null;
  const checked = new Set(checkedIds);
  return (
    <fieldset className="studio-cast-collection-entries">
      <legend>{kind === 'memberIds' ? 'Cast members' : 'Behavior definitions'}</legend>
      <ul>
        {entries.map(({ id, name, detail }) => {
          const importedName = labels?.get(id);
          return (
            <li key={id}>
              <input
                type="checkbox"
                aria-label={`Include ${name}`}
                checked={checked.has(id)}
                onChange={(event) => toggle(kind, id, event.currentTarget.checked)}
              />
              <button
                type="button"
                className="studio-cast-collection-entry"
                aria-label={`Preview ${name}`}
                aria-pressed={picked?.kind === kind && picked.id === id}
                onClick={() => inspect({ kind, id })}
              >
                <strong>{name}</strong>
                <small>{detail}</small>
                {importedName && importedName !== name && <small>Imports as {importedName}</small>}
              </button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

function MemberArtwork({ member, originals }: { member: CastMember; originals: Originals }) {
  const { content, name } = member;
  if (content.kind === 'palette')
    return (
      <div
        className="studio-cast-collection-palette"
        role="img"
        aria-label={`${name}, ${content.colors.length} colors`}
      >
        {content.colors.map((backgroundColor, index) => (
          <span
            key={backgroundColor}
            style={{ backgroundColor }}
            title={`${index} · ${backgroundColor}`}
          />
        ))}
      </div>
    );
  if (content.kind === 'panorama') {
    const first = content.nodes.find((node) => node.id === content.startNodeId);
    const image = originals.assets.find(({ id }) => id === first?.assetId);
    return (
      <>
        {image && (
          <div className="studio-cast-collection-artwork">
            <img src={`data:${image.mime};base64,${image.data}`} alt={first?.name ?? name} />
          </div>
        )}
        <StudioPanoramaReview content={content} />
      </>
    );
  }
  if (content.kind === 'asset' || content.kind === 'animatedGif') {
    const assetId = content.kind === 'asset' ? content.assetId : content.frames[0].assetId;
    const asset = originals.assets.find(({ id }) => id === assetId);
    return asset ? (
      <div className="studio-cast-collection-artwork">
        <img src={`data:${asset.mime};base64,${asset.data}`} alt={name} />
        <small>
          {asset.widthPx} × {asset.heightPx} px
          {content.kind === 'animatedGif' && ' · ' + content.frames.length + ' GIF frames'}
        </small>
      </div>
    ) : (
      <p>Image original unavailable.</p>
    );
  }
  if (content.kind === 'media') {
    const asset = originals.mediaAssets.find(({ id }) => id === content.assetId);
    return asset ? (
      <CastMediaPreview
        asset={asset}
        content={content}
        project={{ cast: originals.members, mediaAssets: originals.mediaAssets }}
      />
    ) : (
      <p>Media original unavailable.</p>
    );
  }
  if (content.kind === 'shape')
    return (
      <div className="studio-cast-collection-artwork">
        <span
          data-shape={content.shape}
          title={content.shape === 'ellipse' ? 'Ellipse' : 'Rectangle'}
          style={{
            background: content.style?.fill,
            borderColor: content.style?.stroke,
            borderWidth: content.style?.strokeWidthPx,
          }}
        />
      </div>
    );
  if (content.kind === 'text')
    return (
      <pre
        className="studio-cast-collection-text"
        style={{
          backgroundColor: content.style?.background,
          color: content.style?.color,
          fontWeight: content.style?.fontWeight,
          fontStyle: content.style?.fontStyle,
          textAlign: content.style?.textAlign,
          fontSize: content.style?.fontSizePx,
        }}
      >
        <StudioStyledText text={content.text} runs={content.runs} />
      </pre>
    );
  if (content.kind === 'button') {
    const markerId = content.action?.markerId;
    const marker = originals.markers.find(({ id }) => id === markerId);
    return (
      <>
        <strong>{content.text}</strong>
        {markerId && <p>Source marker {marker?.name ?? markerId}</p>}
      </>
    );
  }
  return <p>Choose a Chart node when placing this member.</p>;
}

function CollectionPreview({
  member,
  behavior,
  originals,
}: {
  member?: CastMember;
  behavior?: BehaviorDefinition;
  originals: Originals;
}) {
  return (
    <section className="studio-cast-collection-preview" aria-label="Collection preview">
      <h3>{member?.name ?? behavior?.name ?? 'Preview'}</h3>
      {member && <MemberArtwork member={member} originals={originals} />}
      {behavior && (
        <>
          <p>Visual Nerve Script v{behavior.version}</p>
          <details open>
            <summary>Source</summary>
            <pre>{behavior.source}</pre>
          </details>
          {behavior.draftSource !== undefined && (
            <details>
              <summary>Draft source</summary>
              <pre>{behavior.draftSource}</pre>
            </details>
          )}
        </>
      )}
      {!member && !behavior && <p>Choose a member or Behavior to preview it.</p>}
    </section>
  );
}

const referenceNames: Record<string, string> = {
  node: 'Chart or model node',
  resource: 'Model resource',
  marker: 'Score marker',
  body: 'Physics body',
  collider: 'Physics collider',
  control: 'Explore control',
  sprite: 'Stage sprite',
  cast: 'Cast member',
  scene: 'Score scene',
  span: 'Score span',
  attachment: 'Behavior attachment',
  unknown: 'Source diagnostic',
};

function ImportReferences({
  preview,
  project,
  targets,
  assign,
}: {
  preview: ImportPreview;
  project?: StudioProjectV1;
  targets: Readonly<Record<string, StudioMarker>>;
  assign: (id: string, marker: StudioMarker | undefined) => void;
}) {
  const markers = project?.markers ?? [];
  const buttons = preview.members.filter(({ marker }) => marker);
  const behaviors = preview.behaviors.filter(({ references }) => references.length);
  if (!buttons.length && !behaviors.length) return null;
  return (
    <section className="studio-cast-collection-references" aria-label="References to review">
      <h3>References to review</h3>
      {buttons.map(({ source, marker }) => {
        const target = targets[source.id];
        const stale =
          target &&
          !matchesStudioCastMarker(
            markers.find(({ id }) => id === target.id),
            target,
          );
        return (
          <Field key={source.id} title={`Destination marker for ${source.name}`}>
            <select
              aria-label={`Destination marker for ${source.name}`}
              aria-invalid={stale || undefined}
              value={stale ? '' : (target?.id ?? '')}
              onChange={(event) => {
                const { value } = event.currentTarget;
                assign(
                  source.id,
                  markers.find(({ id }) => id === value),
                );
              }}
              disabled={!markers.length}
              required
            >
              <option value="">
                {markers.length
                  ? 'Choose a destination marker'
                  : 'Add a marker to this project first'}
              </option>
              {markers.map(({ id, name, sceneId, frame }) => (
                <option key={id} value={id}>
                  {name} · {project?.scenes.find((scene) => scene.id === sceneId)?.name} · Frame{' '}
                  {frame}
                </option>
              ))}
            </select>
            <small>Source marker {marker?.name}</small>
            {stale && (
              <small role="status">
                The destination Score marker for “{source.name}” changed. Choose it again.
              </small>
            )}
          </Field>
        );
      })}
      {behaviors.length > 0 && (
        <>
          <p>
            Set reference parameters when attaching the Behavior. Update IDs written in the source
            in Code.
          </p>
          {behaviors.map(({ source, references, name }) => (
            <div key={source.id} className="studio-cast-collection-behavior-references">
              <h4>{name}</h4>
              <ul>
                {references.map(({ kind, name: label, value, draft, missing }, index) => (
                  <li key={`${kind}/${label}/${index}`}>
                    {referenceNames[kind] ?? kind}
                    {label === value ? '' : ` · ${label}`}
                    {draft ? ' · Draft' : ''}
                    {value !== undefined && (
                      <>
                        {' '}
                        · <code>{value}</code>
                      </>
                    )}
                    {missing ? ' · Missing in destination' : ''}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

export function StudioCastCollections({
  graph,
  project,
  selectedCastId,
  close,
  onImport,
}: StudioCastCollectionsProps) {
  const [catalog, setCatalog] = useState<StudioCastCollectionCatalog>();
  const [modeChoice, setMode] = useState<Mode>();
  const [pickedCollection, setPickedCollection] = useState<string>();
  const [savedSelection, setSavedSelection] = useState<StudioCastCollectionSelection>(() => ({
    ...emptySelection,
    memberIds:
      selectedCastId && project?.cast.some(({ id }) => id === selectedCastId)
        ? [selectedCastId]
        : [],
  }));
  const [draft, setDraft] = useState<ImportDraft>();
  const [picked, setPicked] = useState<EntryKey>();
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [savedName, setSavedName] = useState('');

  useEffect(() => {
    let active = true;
    void workspace.readStudioCastCollections().then(
      (saved) => {
        if (active) setCatalog(saved);
      },
      (cause) => {
        if (active) setError(issueText(cause));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const collections = catalog?.collections;
  const mode = modeChoice ?? (collections?.length ? 'import' : 'save');
  const collection = collections?.find(({ id }) => id === pickedCollection) ?? collections?.[0];
  const importDraft = useMemo(
    () =>
      collection
        ? draft?.collectionId === collection.id
          ? draft
          : allEntries(collection)
        : undefined,
    [collection, draft],
  );
  const selection = mode === 'save' ? savedSelection : (importDraft?.selection ?? emptySelection);
  const count = selection.memberIds.length + selection.behaviorIds.length;
  const candidates = mode === 'save' ? (project?.cast ?? []) : (collection?.members ?? []);
  const definitions =
    mode === 'save' ? getBehaviorLibrary(graph).definitions : (collection?.behaviors ?? []);
  const originals =
    mode === 'import' && collection
      ? collection
      : {
          members: candidates,
          assets: project?.assets ?? [],
          mediaAssets: project?.mediaAssets ?? [],
          markers: project?.markers ?? [],
        };
  const { preview, previewIssue } = useMemo(() => {
    if (mode === 'save' || !collection || !count) return {};
    try {
      return { preview: previewStudioCastCollectionImport(graph, collection, selection) };
    } catch (issue) {
      return { previewIssue: issueText(issue) };
    }
  }, [collection, count, graph, mode, selection]);
  const memberNames =
    preview && new Map(preview.members.map(({ source, name }) => [source.id, name]));
  const behaviorNames =
    preview && new Map(preview.behaviors.map(({ source, name }) => [source.id, name]));
  const targets = importDraft?.markerTargets ?? {};
  const reviewedTargets: Record<string, StudioMarker> = {};
  let unresolved = false;
  for (const { source, marker } of preview?.members ?? []) {
    if (!marker) continue;
    const target = targets[source.id];
    const saved = target && project?.markers?.find(({ id }) => id === target.id);
    if (target && matchesStudioCastMarker(saved, target)) reviewedTargets[source.id] = target;
    else unresolved = true;
  }
  const preferredMember = selection.memberIds[0] ?? candidates[0]?.id;
  const currentEntry =
    picked ??
    (preferredMember
      ? { kind: 'memberIds', id: preferredMember }
      : { kind: 'behaviorIds', id: selection.behaviorIds[0] ?? definitions[0]?.id });
  const pickedMember =
    currentEntry.kind === 'memberIds'
      ? candidates.find(({ id }) => id === currentEntry.id)
      : undefined;
  const pickedBehavior =
    currentEntry.kind === 'behaviorIds'
      ? definitions.find(({ id }) => id === currentEntry.id)
      : undefined;

  function chooseMode(next: Mode) {
    setMode(next);
    setPicked(undefined);
    setError('');
    setSavedName('');
  }

  function toggle(kind: EntryKind, id: string, checked: boolean) {
    const next = {
      ...selection,
      [kind]: checked ? [...selection[kind], id] : selection[kind].filter((value) => value !== id),
    };
    if (mode === 'save') setSavedSelection(next);
    else if (importDraft) setDraft({ ...importDraft, selection: next });
    setError('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!count || submitting || !catalog) return;
    setError('');
    setSavedName('');
    setSubmitting(true);
    try {
      const saved = createStudioCastCollection(graph, name, selection);
      const collections = await workspace.updateStudioCastCollections(
        catalog.workspaceIdentity,
        (current) => appendStudioCastCollection(current, saved),
      );
      setCatalog({ ...catalog, collections });
      setMode('save');
      setPickedCollection(saved.id);
      setName('');
      setSavedName(saved.name);
    } catch (issue) {
      setError(issueText(issue));
    } finally {
      setSubmitting(false);
    }
  }

  async function importSelection(event: FormEvent) {
    event.preventDefault();
    if (!catalog || !collection || !preview || unresolved || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      await onImport(
        catalog.workspaceIdentity,
        collection,
        selection,
        reviewedTargets,
        studioCastCollectionImportReview(preview),
      );
      close();
    } catch (issue) {
      setError(issueText(issue));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title="Cast collections"
      close={close}
      wide
      dismissible={!submitting}
      className="studio-cast-collections"
    >
      {collections ? (
        <>
          <div className="studio-cast-collection-modes" role="group" aria-label="Collection action">
            <button
              type="button"
              aria-pressed={mode === 'import'}
              disabled={submitting}
              onClick={() => chooseMode('import')}
            >
              Import from collection
            </button>
            <button
              type="button"
              aria-pressed={mode === 'save'}
              disabled={submitting}
              onClick={() => chooseMode('save')}
            >
              Save selection
            </button>
          </div>
          {mode === 'import' && !collection ? (
            <p>Save a selection to start your first Cast collection.</p>
          ) : (
            <form onSubmit={mode === 'save' ? save : importSelection}>
              {mode === 'save' ? (
                <Field title="Collection name">
                  <input
                    value={name}
                    onChange={(event) => setName(event.currentTarget.value)}
                    maxLength={studioCastCollectionLimits.name}
                    disabled={submitting}
                    required
                  />
                </Field>
              ) : (
                <Field title="Collection">
                  <select
                    value={collection?.id}
                    disabled={submitting}
                    onChange={(event) => {
                      setPickedCollection(event.currentTarget.value);
                      setDraft(undefined);
                      setPicked(undefined);
                      setError('');
                    }}
                  >
                    {collections.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {candidates.length || definitions.length ? (
                <div className="studio-cast-collection-browser">
                  <div className="studio-cast-collection-lists" inert={submitting || undefined}>
                    <EntryList
                      kind="memberIds"
                      entries={candidates.map((entry) => ({
                        ...entry,
                        detail: memberKinds[entry.content.kind],
                      }))}
                      picked={pickedMember && { kind: 'memberIds', id: pickedMember.id }}
                      checkedIds={selection.memberIds}
                      labels={memberNames}
                      toggle={toggle}
                      inspect={setPicked}
                    />
                    <EntryList
                      kind="behaviorIds"
                      entries={definitions.map((entry) => ({
                        ...entry,
                        detail: `Visual Nerve Script v${entry.version}`,
                      }))}
                      picked={pickedBehavior && { kind: 'behaviorIds', id: pickedBehavior.id }}
                      checkedIds={selection.behaviorIds}
                      labels={behaviorNames}
                      toggle={toggle}
                      inspect={setPicked}
                    />
                  </div>
                  <CollectionPreview
                    member={pickedMember}
                    behavior={pickedBehavior}
                    originals={originals}
                  />
                </div>
              ) : (
                <p>Add Cast members or Behaviors to this project to save a selection.</p>
              )}
              {preview && importDraft && (
                <ImportReferences
                  preview={preview}
                  project={project}
                  targets={targets}
                  assign={(id, marker) => {
                    const markerTargets = { ...targets };
                    if (marker) markerTargets[id] = marker;
                    else delete markerTargets[id];
                    setDraft({ ...importDraft, markerTargets });
                    setError('');
                  }}
                />
              )}
              {selection.behaviorIds.length > 0 && (
                <p>
                  Referenced modules and parents are included automatically, even for saved drafts.
                  {mode === 'import' && ' Copied Behaviors use source review in this project.'}
                </p>
              )}
              {(error || previewIssue) && (
                <p role="alert" className="studio-cast-error">
                  {error || previewIssue}
                </p>
              )}
              {savedName && <p role="status">Saved {savedName}.</p>}
              <div className="studio-cast-collection-actions">
                <span>{count} selected</span>
                <button
                  className="primary"
                  type="submit"
                  disabled={
                    submitting ||
                    (mode === 'save' ? !count || !name.trim() : !preview || unresolved)
                  }
                >
                  {mode === 'save'
                    ? submitting
                      ? 'Saving collection…'
                      : 'Save collection'
                    : submitting
                      ? 'Importing…'
                      : 'Import selected'}
                </button>
              </div>
            </form>
          )}
        </>
      ) : (
        <p role={error ? 'alert' : 'status'}>{error || 'Loading Cast collections…'}</p>
      )}
    </Modal>
  );
}
