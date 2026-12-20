import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Braces, GripVertical } from 'lucide-react';
import { useStore } from 'zustand';
import { ToolbarMenu } from '../components/ToolbarMenu';
import { useEditor } from '../state/editor';
import type { Graph } from '../model/types';
import {
  reviewStudioBehaviorRemoval,
  studioBehaviorDefinitionRemovalBlocker,
  type StudioBehaviorRemovalReview,
} from '../studio/behavior-authoring';
import { getStudioProject } from '../studio/document';
import { StudioBehaviorRemovalImpact } from '../studio/StudioBehaviorRemovalImpact';
import {
  behaviorDocumentLimits,
  getBehaviorLibrary,
  removeBehaviorDefinition,
  saveBehaviorDefinition,
  type BehaviorDefinition,
} from './document';
import {
  BEHAVIOR_DEVELOPMENT_VERSION,
  BEHAVIOR_WORKFLOW_VERSION,
  compileBehavior,
  type BehaviorLocation,
} from './language';
import { BehaviorDiagnosticMessage } from './BehaviorDiagnosticMessage';
import {
  BehaviorCodeEditor,
  BehaviorSourceCode,
  BehaviorSourceLocationButton,
  type BehaviorSourceEditorHandle,
} from './BehaviorSource';
import {
  behaviorLanguageContract,
  behaviorLanguageContracts,
  BEHAVIOR_STUDIO_VERSION,
} from './language-contract';
import type { BehaviorSourceSelection } from './source-tools';
import { BehaviorProgramDetails, BehaviorTemplates } from './BehaviorTemplates';
import {
  allowReviewedBehaviorSource,
  attachBehavior,
  behaviorEditAllowed,
  canAttachBehavior,
  editBehaviors,
  endBehaviorDrag,
  startBehaviorDrag,
} from './interaction';
import { behaviorTrust, canRunBehavior, revokeBehaviorSource } from './trust';
import { WorkflowRunPanel } from './WorkflowRunPanel';
import {
  behaviorTemplateCategories,
  behaviorTemplateCategory,
  copyBehaviorTemplate,
  starterBehaviorSource,
} from './templates';
import './behaviors.css';

const starterWorkflowSource = 'on run\n  set diagram "grid" to true\nend';

export interface BehaviorLibraryRequest {
  diagramId: string;
  definitionId?: string;
}

export function BehaviorLibrary({
  request,
  onRequestHandled,
}: {
  request?: BehaviorLibraryRequest;
  onRequestHandled?: (request: BehaviorLibraryRequest) => void;
} = {}) {
  const graph = useEditor((state) => state.graph);
  const selected = useEditor((state) => state.selectedNodes);
  const trace = useEditor((state) => state.behaviorTrace);
  const scope = useStore(behaviorTrust, (state) => state.scope);
  const [draft, setDraft] = useState<{ scope: symbol; definition: BehaviorDefinition }>();
  const [dragging, setDragging] = useState(false);
  const [filterTrace, setFilterTrace] = useState(false);
  const [traceSource, setTraceSource] = useState<{
    scope: symbol;
    selection: BehaviorSourceSelection;
  }>();
  const traceSourceTrigger = useRef<HTMLButtonElement>(null);
  const lastRequest = useRef<BehaviorLibraryRequest>(undefined);
  const newBehavior = useRef<HTMLButtonElement>(null);
  const removalFocusScope = useRef<symbol>(undefined);
  const diagramId = graph?.diagram.id;
  const matchingRequest = request?.diagramId === diagramId ? request : undefined;
  const editable = diagramId ? behaviorEditAllowed(diagramId) : false;
  const library = graph ? getBehaviorLibrary(graph) : undefined;
  const editing = draft?.scope === scope ? draft.definition : undefined;
  useLayoutEffect(() => {
    if (!matchingRequest || lastRequest.current === matchingRequest) return;
    lastRequest.current = matchingRequest;
    if (editable) {
      const definition = library?.definitions.find(
        ({ id, version }) =>
          id === matchingRequest.definitionId && version !== BEHAVIOR_STUDIO_VERSION,
      );
      setDraft((current) => {
        if (!definition) return undefined;
        if (current?.scope === scope && current.definition.id === definition.id) return current;
        return { scope, definition };
      });
    }
    onRequestHandled?.(matchingRequest);
  }, [editable, library, matchingRequest, onRequestHandled, scope]);
  useLayoutEffect(() => {
    if (editing || removalFocusScope.current === undefined) return;
    const removedFrom = removalFocusScope.current;
    removalFocusScope.current = undefined;
    if (removedFrom === scope) newBehavior.current?.focus({ preventScroll: true });
  }, [editing, scope]);

  if (!graph || !library) return null;
  const capturedSource = traceSource?.scope === scope ? traceSource.selection : undefined;
  const setEditing = (definition?: BehaviorDefinition) =>
    setDraft(definition ? { scope, definition } : undefined);
  if (!editable) {
    return (
      <ToolbarMenu
        label="Behavior library"
        icon={<Braces size={17} />}
        openRequest={matchingRequest}
      >
        <p>
          Behavior execution is available in local diagrams. This diagram has an active
          collaboration session.
        </p>
      </ToolbarMenu>
    );
  }
  const selectedNode =
    selected.length === 1 ? graph.nodes.find((node) => node.id === selected[0]) : undefined;
  const selectedTrace =
    filterTrace && selectedNode
      ? trace.filter(
          ({ sourceNodeId, targetNodeId }) =>
            sourceNodeId === selectedNode.id || targetNodeId === selectedNode.id,
        )
      : trace;
  return (
    <ToolbarMenu
      label="Behavior library"
      icon={<Braces size={17} />}
      closeOnAction={false}
      openRequest={matchingRequest}
    >
      <div className="behavior-library" data-dragging={dragging || undefined}>
        <div className="behavior-library-header">
          <h3>Behavior library</h3>
          <a href="/help/behaviors/" target="_blank" rel="noreferrer">
            Behavior guide
          </a>
          <a href="/help/visual-nerve-script/" target="_blank" rel="noreferrer">
            Language reference
          </a>
          {!editing && (
            <button
              ref={newBehavior}
              type="button"
              disabled={library.definitions.length >= behaviorDocumentLimits.definitions}
              onClick={() =>
                setEditing({
                  id: crypto.randomUUID(),
                  name: '',
                  version: BEHAVIOR_DEVELOPMENT_VERSION,
                  source: '',
                  draftSource: starterBehaviorSource,
                })
              }
            >
              New behavior
            </button>
          )}
        </div>
        {editing ? (
          <BehaviorSourceEditor
            key={editing.id}
            definition={editing}
            setDefinition={setEditing}
            graph={graph}
            scope={scope}
            close={() => setEditing(undefined)}
            onStudioRemoval={() => {
              removalFocusScope.current = scope;
              setEditing(undefined);
            }}
          />
        ) : (
          <>
            <BehaviorTemplates
              diagramId={graph.diagram.id}
              scope={scope}
              action={{
                copyDisabled: library.definitions.length >= behaviorDocumentLimits.definitions,
                copy: (template, revision) => {
                  if (behaviorTrust.getState().scope !== scope) return;
                  const copied = copyBehaviorTemplate(template.name, revision);
                  editBehaviors(graph.diagram.id, 'Copy Behavior template', (current) =>
                    saveBehaviorDefinition(current, copied),
                  );
                  const current = useEditor.getState().graph;
                  if (
                    current &&
                    getBehaviorLibrary(current).definitions.some(({ id }) => id === copied.id)
                  )
                    setEditing(copied);
                },
              }}
            />
            {library.definitions.length === 0 ? (
              <p>No behaviors in this diagram yet.</p>
            ) : (
              <p>Run a manual workflow here or drag an active behavior to a compatible card.</p>
            )}
            {library.definitions.map((definition) => (
              <BehaviorDefinitionRow
                key={definition.id}
                graph={graph}
                definition={definition}
                selectedNodeId={selectedNode?.id}
                edit={() => setEditing(definition)}
                onDragging={setDragging}
              />
            ))}
          </>
        )}
        {!!trace.length && (
          <details className="behavior-trace" key={graph.diagram.id}>
            <summary>Behavior trace ({trace.length})</summary>
            <label className="behavior-checkbox">
              <input
                type="checkbox"
                checked={!!selectedNode && filterTrace}
                disabled={!selectedNode}
                onChange={(event) => setFilterTrace(event.target.checked)}
              />
              Selected card only
            </label>
            {selectedTrace.length === 0 && <p>No traces for this card.</p>}
            {capturedSource && (
              <section aria-label="Captured editor source" className="behavior-trace-source">
                <strong>{capturedSource.name}</strong>
                <p>Captured editor source · Language version {capturedSource.version}</p>
                <BehaviorSourceCode source={capturedSource} location={capturedSource.location} />
                <button
                  type="button"
                  onClick={() => {
                    setTraceSource(undefined);
                    traceSourceTrigger.current?.focus();
                  }}
                >
                  Close source
                </button>
              </section>
            )}
            <ol>
              {selectedTrace.map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.definitionName}</strong>
                  {' · '}
                  <BehaviorSourceLocationButton
                    location={entry}
                    sourceName={`${entry.definitionName} captured editor source`}
                    onClick={(event) => {
                      traceSourceTrigger.current = event.currentTarget;
                      setTraceSource({
                        scope,
                        selection: {
                          ...entry.source,
                          location: { line: entry.line, column: entry.column },
                        },
                      });
                    }}
                  />
                  {entry.field !== 'script' && (
                    <div>
                      {entry.field === 'status' && 'Status: '}
                      {(entry.field === 'status'
                        ? entry.previousValue || 'None'
                        : entry.previousValue) ?? ''}
                      {entry.proposedValue === undefined
                        ? ''
                        : ` → ${entry.field === 'status' ? entry.proposedValue || 'None' : entry.proposedValue}`}
                    </div>
                  )}
                  <div>
                    {entry.outcome}
                    {entry.message ? ` · ${entry.message}` : ''}
                  </div>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </ToolbarMenu>
  );
}

function BehaviorDefinitionRow({
  graph,
  definition,
  selectedNodeId,
  edit,
  onDragging,
}: {
  graph: Graph;
  definition: BehaviorDefinition;
  selectedNodeId?: string;
  edit: () => void;
  onDragging: (dragging: boolean) => void;
}) {
  const previewDetails = useRef<HTMLDetailsElement>(null);
  const [location, setLocation] = useState<BehaviorLocation>();
  const compiled = useMemo(
    () => compileBehavior(definition.source, definition.version),
    [definition.source, definition.version],
  );
  const approved = useStore(behaviorTrust, () => canRunBehavior(graph.diagram.id, definition));
  const active = compiled.ok && approved;
  const attachable = active && compiled.program.handlers.some(({ kind }) => kind !== 'run');
  const workflow = active && compiled.program.handlers.some(({ kind }) => kind === 'run');
  const unsupported = !compiled.ok && compiled.error.code === 'version';
  const context = compiled.ok
    ? [
        ...new Set(
          compiled.program.handlers.map(({ kind }) =>
            kind === 'run'
              ? 'Editing · Manual workflow'
              : kind === 'connectionAdded'
                ? 'Editing · Cards'
                : 'Simulation · Work nodes',
          ),
        ),
      ].join(' / ')
    : unsupported
      ? 'Unsupported language version'
      : 'Draft only';
  const previewSource = definition.source || definition.draftSource;
  const preview = useMemo(
    () =>
      previewSource === definition.source
        ? compiled
        : compileBehavior(previewSource ?? '', definition.version),
    [compiled, definition.source, definition.version, previewSource],
  );
  const openPreview = (location: BehaviorLocation) => {
    if (previewDetails.current) previewDetails.current.open = true;
    setLocation({ line: location.line, column: location.column });
  };
  return (
    <article className="behavior-definition" aria-label={definition.name}>
      <div
        className={attachable ? 'behavior-drag-handle' : undefined}
        draggable={attachable}
        data-behavior-drag={attachable ? definition.id : undefined}
        onDragStart={(event) => {
          if (!attachable) return;
          startBehaviorDrag(event.dataTransfer, {
            diagramId: graph.diagram.id,
            definitionId: definition.id,
          });
          onDragging(true);
        }}
        onDragEnd={() => {
          endBehaviorDrag();
          onDragging(false);
        }}
      >
        {attachable && <GripVertical size={14} aria-hidden="true" />}
        <strong>{definition.name}</strong>
      </div>
      <p>
        Language version {definition.version} · <span>{context}</span>
        {active && (definition.draftSource === undefined ? ' · Active' : ' · Active, draft saved')}
        {compiled.ok && !approved && ' · Review required'}
      </p>
      {unsupported && (
        <BehaviorDiagnosticMessage
          diagnostic={compiled.error}
          sourceLink={
            previewSource
              ? {
                  name: `${definition.name} source`,
                  open: () => openPreview(compiled.error),
                }
              : undefined
          }
        />
      )}
      {previewSource && (
        <details ref={previewDetails}>
          <summary>Parameters and source</summary>
          {preview.ok && (
            <BehaviorProgramDetails
              program={preview.program}
              category={behaviorTemplateCategories[behaviorTemplateCategory(preview.program)]}
            />
          )}
          {!preview.ok && !unsupported && (
            <BehaviorDiagnosticMessage
              diagnostic={preview.error}
              sourceLink={{
                name: `${definition.name} source`,
                open: () => openPreview(preview.error),
              }}
            />
          )}
          <BehaviorSourceCode
            source={{ ...definition, source: previewSource }}
            location={location}
          />
        </details>
      )}
      {workflow && (
        <WorkflowRunPanel
          key={definition.source}
          graph={graph}
          definition={definition}
          program={compiled.program}
        />
      )}
      <div className="behavior-actions">
        <button type="button" aria-label={`Edit ${definition.name}`} onClick={edit}>
          Edit
        </button>
        {selectedNodeId &&
          (!compiled.ok || compiled.program.handlers.some(({ kind }) => kind !== 'run')) && (
            <button
              type="button"
              disabled={!canAttachBehavior(graph, selectedNodeId, definition)}
              onClick={() => attachBehavior(graph.diagram.id, selectedNodeId, definition.id)}
            >
              Add to selected node
            </button>
          )}
      </div>
    </article>
  );
}

function BehaviorSourceEditor({
  definition,
  setDefinition,
  graph,
  scope,
  close,
  onStudioRemoval,
}: {
  definition: BehaviorDefinition;
  setDefinition: (definition: BehaviorDefinition) => void;
  graph: Graph;
  scope: symbol;
  close: () => void;
  onStudioRemoval: () => void;
}) {
  const diagnosticId = useId();
  const documentSession = useEditor((state) => state.documentSession);
  const form = useRef<HTMLFormElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const codeEditor = useRef<BehaviorSourceEditorHandle>(null);
  useEffect(() => nameInput.current?.focus({ preventScroll: true }), []);
  const { name } = definition;
  const source = definition.draftSource ?? definition.source;
  const [confirmRemove, setConfirmRemove] = useState<
    true | { documentSession: number; review: StudioBehaviorRemovalReview }
  >();
  const reviewedRemoval =
    confirmRemove !== true && confirmRemove?.documentSession === documentSession
      ? confirmRemove.review
      : undefined;
  const deletion = useRef(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const keepDefinition = useRef<HTMLButtonElement>(null);
  const deleteDefinition = useRef<HTMLButtonElement>(null);
  const compiled = useMemo(
    () => compileBehavior(source, definition.version),
    [source, definition.version],
  );
  const diagnostic = compiled.ok ? undefined : compiled.error;
  const existing = getBehaviorLibrary(graph).definitions.find((item) => item.id === definition.id);
  const studioDefinition = existing?.version === BEHAVIOR_STUDIO_VERSION;
  const removal = useMemo(() => {
    if (!reviewedRemoval) return;
    return studioBehaviorDefinitionRemovalBlocker(graph, getStudioProject(graph), definition.id);
  }, [reviewedRemoval, graph, definition.id]);
  useLayoutEffect(() => {
    if (reviewedRemoval) keepDefinition.current?.focus();
  }, [reviewedRemoval]);
  const approved = useStore(behaviorTrust, () =>
    existing ? canRunBehavior(graph.diagram.id, existing) : false,
  );
  const canRevoke = useStore(
    behaviorTrust,
    (state) => state.diagramId === graph.diagram.id && state.grants.has(definition.id),
  );
  const savedRunnable = useMemo(
    () => !!existing && compileBehavior(existing.source, existing.version).ok,
    [existing?.source, existing?.version],
  );
  const relatedBindings = getBehaviorLibrary(graph).bindings.filter(
    (binding) => binding.definitionId === definition.id,
  ).length;
  const save = (activate: boolean) => {
    if (deletion.current || !name.trim() || (activate && !compiled.ok)) return;
    const next: BehaviorDefinition = {
      id: definition.id,
      version: definition.version,
      name: name.trim(),
      source: activate ? source : (existing?.source ?? ''),
      ...(activate ? {} : { draftSource: source }),
    };
    editBehaviors(
      graph.diagram.id,
      activate ? 'Activate behavior source' : 'Save behavior draft',
      (current) => saveBehaviorDefinition(current, next),
    );
    const current = useEditor.getState().graph;
    const saved =
      current && getBehaviorLibrary(current).definitions.find((item) => item.id === next.id);
    if (
      saved?.name === next.name &&
      saved?.version === next.version &&
      saved?.source === next.source &&
      saved?.draftSource === next.draftSource
    ) {
      if (activate && !allowReviewedBehaviorSource(graph.diagram.id, next)) {
        setError(
          'The source could not be allowed to run. Open the saved definition and review it again.',
        );
        return;
      }
      close();
    } else setError('The behavior could not be saved.');
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(false);
  };
  const confirmDeletion = async () => {
    if (deletion.current || removal || !confirmRemove) return;
    if (confirmRemove === true) {
      editBehaviors(graph.diagram.id, 'Delete behavior', (current) =>
        removeBehaviorDefinition(current, definition.id),
      );
      close();
      return;
    }
    if (!reviewedRemoval) return;
    deletion.current = true;
    setRemoving(true);
    setError('');
    try {
      const { workspace } = await import('../storage/workspace');
      await workspace.deleteStudioBehavior(
        { diagramId: graph.diagram.id, documentSession },
        reviewedRemoval,
      );
      if (form.current?.isConnected) onStudioRemoval();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The Behavior could not be deleted.');
    } finally {
      deletion.current = false;
      setRemoving(false);
    }
  };
  return (
    <form ref={form} className="behavior-source-form" onSubmit={submit}>
      <a href="/help/visual-nerve-script/#source-and-identifiers" target="_blank" rel="noreferrer">
        Visual Nerve Script reference
      </a>
      {existing ? (
        <p>
          <span>Language version {definition.version}</span> ·{' '}
          {behaviorLanguageContract(definition.version) ? 'Supported' : 'Unsupported'}
        </p>
      ) : (
        <label>
          Language version
          <select
            value={definition.version}
            onChange={(event) => {
              const version = Number(event.target.value);
              setDefinition({
                ...definition,
                version,
                ...(source === starterBehaviorSource || source === starterWorkflowSource
                  ? {
                      draftSource:
                        version === BEHAVIOR_WORKFLOW_VERSION
                          ? starterWorkflowSource
                          : starterBehaviorSource,
                    }
                  : {}),
              });
            }}
          >
            {behaviorLanguageContracts().map(({ version }) => (
              <option key={version} value={version}>
                {version}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Behavior name
        <input
          ref={nameInput}
          required
          disabled={removing}
          value={name}
          maxLength={behaviorDocumentLimits.name}
          onChange={(event) => setDefinition({ ...definition, name: event.target.value })}
        />
      </label>
      <div>
        <strong>Working draft</strong>
        <BehaviorCodeEditor
          ref={codeEditor}
          value={source}
          version={definition.version}
          maxLength={behaviorDocumentLimits.source}
          diagnosticId={diagnostic ? diagnosticId : undefined}
          onChange={(draftSource) => {
            if (!deletion.current) setDefinition({ ...definition, draftSource });
          }}
        />
      </div>
      <div id={diagnosticId} aria-live="polite">
        {diagnostic ? (
          <BehaviorDiagnosticMessage
            diagnostic={diagnostic}
            sourceLink={{
              name: 'working draft',
              open: () => codeEditor.current?.goTo(diagnostic),
            }}
          />
        ) : (
          <p>Activating lets this code run in this tab while this diagram is open.</p>
        )}
      </div>
      <BehaviorTemplates
        diagramId={graph.diagram.id}
        scope={scope}
        action={{
          editing: definition,
          canSave: !removing && !!name.trim() && compiled.ok,
          draft: (source) => {
            if (!deletion.current) setDefinition({ ...definition, draftSource: source });
          },
        }}
      />
      {existing?.source && (
        <details>
          <summary>{approved ? 'Active source' : 'Saved source'}</summary>
          <BehaviorSourceCode source={existing} />
          {savedRunnable && !approved && (
            <button
              type="button"
              disabled={removing}
              onClick={() => {
                if (allowReviewedBehaviorSource(graph.diagram.id, existing)) close();
                else setError('The saved source changed. Open the definition and review it again.');
              }}
            >
              Allow saved source
            </button>
          )}
        </details>
      )}
      {error && (
        <p className="behavior-diagnostic" role="alert">
          {error}
        </p>
      )}
      <div className="behavior-actions">
        <button type="submit" disabled={removing || !name.trim()}>
          Save draft
        </button>
        <button
          type="button"
          disabled={removing || !name.trim() || !!diagnostic}
          onClick={() => save(true)}
        >
          Activate source
        </button>
        <button type="button" disabled={removing} onClick={close}>
          Cancel
        </button>
      </div>
      {existing &&
        (confirmRemove === true || reviewedRemoval ? (
          <div>
            {reviewedRemoval ? (
              <>
                <p>
                  Delete <strong>{reviewedRemoval.definition.name}</strong> and its attachments from
                  this project?
                </p>
                <StudioBehaviorRemovalImpact review={reviewedRemoval} />
                {removal && (
                  <p className="behavior-diagnostic" role="alert">
                    {removal}
                  </p>
                )}
              </>
            ) : (
              <p>Delete this definition and its {relatedBindings} bindings?</p>
            )}
            <div className="behavior-actions">
              <button
                type="button"
                disabled={!!removal}
                aria-disabled={removing || undefined}
                onClick={confirmDeletion}
              >
                Confirm deletion
              </button>
              <button
                ref={keepDefinition}
                type="button"
                disabled={removing}
                onClick={() => {
                  setConfirmRemove(undefined);
                  setError('');
                  if (reviewedRemoval)
                    requestAnimationFrame(() => deleteDefinition.current?.focus());
                }}
              >
                Keep definition
              </button>
            </div>
            {removing && <p role="status">Deleting Behavior…</p>}
          </div>
        ) : (
          <button
            ref={deleteDefinition}
            type="button"
            onClick={() => {
              setError('');
              if (!studioDefinition) setConfirmRemove(true);
              else {
                const review = reviewStudioBehaviorRemoval(graph, definition.id);
                if (review) setConfirmRemove({ documentSession, review });
              }
            }}
          >
            Delete definition
          </button>
        ))}
      {canRevoke && (
        <button
          type="button"
          disabled={removing}
          onClick={() => revokeBehaviorSource(graph.diagram.id, definition.id)}
        >
          Revoke execution trust
        </button>
      )}
    </form>
  );
}
