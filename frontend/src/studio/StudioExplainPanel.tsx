import { ArrowDown, ArrowUp, Camera, Play, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Field } from '../components/Field';
import { stableJson } from '../history/codec';
import type { Graph } from '../model/types';
import {
  STORYBOARD_NARRATION_LIMIT,
  STORYBOARD_SCENE_LIMIT,
  type StoryboardView,
} from '../presentation/storyboard';
import type { Scene, StudioExplainStep, StudioExploreControl, StudioMarker } from './document';
import type { StudioExplainEdit } from './explain-step-authoring';
import type { StudioPhysicsScenario } from './physics-definition';
import { useStudioDraftSave } from './useStudioDraftSave';
import './explain-panel.css';

type ExplainMove = Extract<StudioExplainEdit, { kind: 'move' }>;
type ChartSelection = {
  nodeIds: readonly string[];
  edgeIds: readonly string[];
};

interface StudioExplainPanelProps {
  graph: Graph;
  steps: readonly StudioExplainStep[];
  markers?: readonly StudioMarker[];
  scenes?: readonly Pick<Scene, 'id' | 'name'>[];
  exploreControls?: readonly StudioExploreControl[];
  physicsScenarios?: readonly StudioPhysicsScenario[];
  selection?: ChartSelection;
  getView?: () => StoryboardView | undefined | Promise<StoryboardView | undefined>;
  onEdit: (edit: StudioExplainEdit) => void | Promise<void>;
  onPreview?: (id: string) => void | Promise<void>;
  disabled?: boolean;
}

type Objects = { id: string; label: string }[];
const searchPageSize = 25;

function ObjectChoices({
  label,
  objects,
  selected,
  onToggle,
}: {
  label: string;
  objects: Objects;
  selected: readonly string[];
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(searchPageSize);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = useMemo(
    () =>
      objects.filter(({ id, label }) => `${label} ${id}`.toLocaleLowerCase().includes(normalized)),
    [objects, normalized],
  );
  const picked = new Set(selected);
  return (
    <div className="studio-explain-objects">
      <Field title={`Search ${label}`}>
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(searchPageSize);
          }}
        />
      </Field>
      <small>{selected.length} selected</small>
      {matches.length ? (
        <ul aria-label={label}>
          {matches.slice(0, limit).map(({ id, label }) => (
            <li key={id}>
              <label>
                <input type="checkbox" checked={picked.has(id)} onChange={() => onToggle(id)} />
                <span>{label}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p>No matching {label.toLocaleLowerCase()}.</p>
      )}
      {matches.length > limit && (
        <button type="button" onClick={() => setLimit(limit + searchPageSize)}>
          Show more {label.toLocaleLowerCase()}
        </button>
      )}
    </div>
  );
}

export function StudioExplainPanel({
  graph,
  steps,
  markers = [],
  scenes = [],
  exploreControls = [],
  physicsScenarios,
  selection,
  getView,
  onEdit,
  onPreview,
  disabled,
}: StudioExplainPanelProps) {
  const titleId = useId();
  const [chosenId, setChosenId] = useState('');
  const [draft, setDraft] = useState<{ step: StudioExplainStep; base?: StudioExplainStep }>();
  const [removal, setRemoval] = useState<StudioExplainStep>();
  const [moveDraft, setMoveDraft] = useState<ExplainMove>();
  const {
    alert,
    clearError,
    error,
    save: commit,
    saving: busy,
  } = useStudioDraftSave('The Explain change could not be saved.');
  const instructionTitle = useRef<HTMLInputElement>(null);
  const cancelRemove = useRef<HTMLButtonElement>(null);
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const stepPicker = useRef<HTMLSelectElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<'picker' | 'remove'>(undefined);
  const captureScope = useRef<symbol>(undefined);
  const chosen = steps.find(({ id }) => id === chosenId) ?? steps[0];
  const step = draft?.step ?? removal ?? chosen;
  const saved = step && steps.find(({ id }) => id === step.id);
  const savedFingerprint = useMemo(() => (saved ? stableJson(saved) : ''), [saved]);
  const savedIndex = saved ? steps.indexOf(saved) : -1;
  const newStep = !!draft && !draft.base;
  const changedBase =
    !busy && !!draft?.base && draft.base !== saved && stableJson(draft.base) !== savedFingerprint;
  const removalChanged = !busy && !!removal && stableJson(removal) !== savedFingerprint;
  const message =
    changedBase && !moveDraft ? 'The saved step changed while you were editing.' : error;
  const nodeNames = useMemo(
    () => new Map(graph.nodes.map(({ id, title }) => [id, title || 'Untitled node'])),
    [graph.nodes],
  );
  const nodes = useMemo(() => [...nodeNames].map(([id, label]) => ({ id, label })), [nodeNames]);
  const edges = useMemo(
    () =>
      graph.edges.map(({ id, sourceNodeId, targetNodeId, label }) => {
        const endpoints = `${nodeNames.get(sourceNodeId) ?? 'Missing node'} → ${nodeNames.get(targetNodeId) ?? 'Missing node'}`;
        return { id, label: label ? `${label} · ${endpoints}` : endpoints };
      }),
    [graph.edges, nodeNames],
  );
  const edgeIds = useMemo(() => new Set(edges.map(({ id }) => id)), [edges]);
  const missingNodes = step?.nodeIds.filter((id) => !nodeNames.has(id)) ?? [];
  const missingEdges = step?.edgeIds.filter((id) => !edgeIds.has(id)) ?? [];
  const controlChoices = useMemo(
    () => exploreControls.map(({ id, label }) => ({ id, label })),
    [exploreControls],
  );
  const score = step?.score;
  const markerAvailable = score && markers.some(({ id }) => id === score.markerId);
  const scenarios = graph.simulation?.scenarios ?? [];
  const sceneNames = new Map(scenes.map(({ id, name }) => [id, name]));
  const markerCounts = new Map<string, number>();
  for (const { name } of markers) markerCounts.set(name, (markerCounts.get(name) ?? 0) + 1);
  const scenarioMissing = score?.scenarioId && !scenarios.some(({ id }) => id === score.scenarioId);
  const physicsScenarioId = score?.physicsScenarioId;
  const physicsScenarioMissing =
    physicsScenarioId && !physicsScenarios?.some(({ id }) => id === physicsScenarioId);

  useLayoutEffect(() => {
    if (newStep) instructionTitle.current?.focus();
  }, [newStep]);

  useLayoutEffect(() => {
    if (removal) cancelRemove.current?.focus();
  }, [removal]);

  useLayoutEffect(() => {
    if (busy || !restoreFocus.current) return;
    const target = restoreFocus.current === 'remove' ? removeTrigger.current : stepPicker.current;
    restoreFocus.current = undefined;
    (target ?? stepPicker.current ?? addButton.current)?.focus();
  }, [busy, moveDraft, removal, steps.length]);

  useLayoutEffect(() => {
    captureScope.current = Symbol();
    return () => {
      captureScope.current = undefined;
    };
  }, [disabled, draft, savedFingerprint, step?.id]);

  const perform = (action: () => void | Promise<void>, success?: () => void) => {
    if (disabled) return;
    void commit(
      async () => action(),
      () => success?.(),
    );
  };

  const choose = (id: string) => {
    setChosenId(id);
    setDraft(undefined);
    setRemoval(undefined);
    setMoveDraft(undefined);
    clearError();
  };

  const update = (patch: Partial<StudioExplainStep>) => {
    if (!step) return;
    setDraft({ base: draft ? draft.base : saved, step: { ...step, ...patch } });
    clearError();
  };

  const toggle = (field: 'nodeIds' | 'edgeIds' | 'exploreControlIds', id: string) => {
    if (!step) return;
    const values = step[field] ?? [];
    update({
      [field]: values.includes(id) ? values.filter((value) => value !== id) : [...values, id],
    });
  };

  const captureView = async () => {
    const scope = captureScope.current;
    if (!scope || !getView) return;
    try {
      const view = await getView();
      if (scope !== captureScope.current) return;
      if (!view) throw new Error('No Chart view is available to capture.');
      update({ view: structuredClone(view) });
    } catch (cause) {
      if (scope === captureScope.current) throw cause;
    }
  };

  function move(change: ExplainMove) {
    perform(
      async () => {
        setMoveDraft(change);
        await onEdit(change);
      },
      () => {
        restoreFocus.current = 'picker';
        setMoveDraft(undefined);
      },
    );
  }

  function moveToNeighbor(direction: -1 | 1) {
    const neighbor = steps[savedIndex + direction];
    if (saved && neighbor)
      move({ kind: 'move', stepId: saved.id, neighborId: neighbor.id, direction });
  }

  return (
    <section
      className="studio-explain-panel"
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
    >
      <h2 id={titleId}>Explain</h2>
      <fieldset disabled={disabled || busy} className="studio-explain-fieldset">
        <div className="studio-explain-picker">
          {(steps.length > 0 || newStep) && (
            <Field title="Explain step">
              <select
                ref={stepPicker}
                value={step?.id ?? ''}
                onChange={(event) => choose(event.currentTarget.value)}
              >
                {steps.map(({ id, title }) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
                {newStep && <option value={step?.id}>New step</option>}
                {(changedBase || removalChanged) && !saved && (
                  <option value={step?.id}>Removed step</option>
                )}
              </select>
            </Field>
          )}
          <button
            ref={addButton}
            type="button"
            className="studio-action-icon"
            aria-label="Add step"
            title="Add step"
            disabled={steps.length >= STORYBOARD_SCENE_LIMIT}
            onClick={() => {
              setRemoval(undefined);
              setMoveDraft(undefined);
              clearError();
              setDraft({
                step: {
                  id: crypto.randomUUID(),
                  title: `Step ${steps.length + 1}`,
                  instruction: '',
                  nodeIds: [],
                  edgeIds: [],
                  exploreControlIds: [],
                  pauseForExperiment: false,
                },
              });
            }}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
        {message && !removalChanged && (
          <p ref={alert} role="alert" tabIndex={-1} className="studio-explain-error">
            {message}
          </p>
        )}
        {step && (
          <form
            aria-label="Explain step settings"
            className="studio-explain-form"
            inert={!!moveDraft || !!removal}
            onSubmit={(event) => {
              event.preventDefault();
              if (!draft || changedBase || moveDraft || removal || !step.title.trim()) return;
              const { view, score, ...base } = step;
              const authored = {
                ...base,
                title: base.title.trim(),
                ...(view ? { view } : {}),
                ...(score ? { score } : {}),
              };
              if (saved && stableJson(authored) === stableJson(saved)) {
                stepPicker.current?.focus();
                choose(saved.id);
                return;
              }
              perform(
                () => onEdit({ kind: 'save', step: authored, original: draft.base }),
                () => {
                  restoreFocus.current = 'picker';
                  choose(authored.id);
                },
              );
            }}
          >
            <Field title="Step title">
              <input
                ref={instructionTitle}
                value={step.title}
                required
                maxLength={200}
                onChange={(event) => update({ title: event.currentTarget.value })}
              />
            </Field>
            <Field title="Instructions">
              <textarea
                rows={3}
                maxLength={STORYBOARD_NARRATION_LIMIT}
                value={step.instruction}
                onChange={(event) => update({ instruction: event.currentTarget.value })}
              />
            </Field>
            <label className="studio-explain-check">
              <input
                type="checkbox"
                checked={step.pauseForExperiment}
                onChange={(event) => update({ pauseForExperiment: event.currentTarget.checked })}
              />
              Pause for experiment
            </label>
            {(controlChoices.length > 0 || step.exploreControlIds === undefined) && (
              <details className="studio-explain-focus" key={step.id}>
                <summary>
                  Experiment controls · {step.exploreControlIds?.length ?? 0} selected
                </summary>
                {step.exploreControlIds === undefined && (
                  <>
                    <p>Player uses its package selection for this step.</p>
                    <button type="button" onClick={() => update({ exploreControlIds: [] })}>
                      Use no controls
                    </button>
                  </>
                )}
                {controlChoices.length > 0 && (
                  <ObjectChoices
                    label="Explore controls"
                    objects={controlChoices}
                    selected={step.exploreControlIds ?? []}
                    onToggle={(id) => toggle('exploreControlIds', id)}
                  />
                )}
              </details>
            )}
            {(missingNodes.length > 0 || missingEdges.length > 0) && (
              <div
                role="group"
                aria-label="Missing Chart references"
                className="studio-explain-missing"
              >
                <p>Some highlighted objects are missing from Charts.</p>
                {missingNodes.map((id) => (
                  <div key={id}>
                    <span>Missing node {id}</span>
                    <button
                      type="button"
                      aria-label={`Remove missing node ${id}`}
                      onClick={() => toggle('nodeIds', id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                {missingEdges.map((id) => (
                  <div key={id}>
                    <span>Missing link {id}</span>
                    <button
                      type="button"
                      aria-label={`Remove missing link ${id}`}
                      onClick={() => toggle('edgeIds', id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <details className="studio-explain-focus">
              <summary>
                Chart objects · {step.nodeIds.length} nodes, {step.edgeIds.length} links
              </summary>
              {selection && (
                <button
                  type="button"
                  disabled={!selection.nodeIds.length && !selection.edgeIds.length}
                  onClick={() =>
                    update({
                      nodeIds: [...new Set(selection.nodeIds.filter((id) => nodeNames.has(id)))],
                      edgeIds: [...new Set(selection.edgeIds.filter((id) => edgeIds.has(id)))],
                    })
                  }
                >
                  Use Chart selection
                </button>
              )}
              <ObjectChoices
                label="Chart nodes"
                objects={nodes}
                selected={step.nodeIds}
                onToggle={(id) => toggle('nodeIds', id)}
              />
              <ObjectChoices
                label="Chart links"
                objects={edges}
                selected={step.edgeIds}
                onToggle={(id) => toggle('edgeIds', id)}
              />
            </details>
            {(getView || step.view) && (
              <div className="studio-explain-actions">
                {step.view && <small>Saved {step.view.mode.toUpperCase()} Chart view</small>}
                {getView && (
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label="Capture Chart view"
                    title="Capture Chart view"
                    onClick={() => perform(captureView)}
                  >
                    <Camera size={16} aria-hidden="true" />
                  </button>
                )}
                {step.view && (
                  <button
                    type="button"
                    className="studio-action-icon"
                    aria-label="Clear Chart view"
                    title="Clear Chart view"
                    onClick={() => update({ view: undefined })}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
            <Field title="Score marker">
              <select
                value={score?.markerId ?? ''}
                onChange={(event) => {
                  const markerId = event.currentTarget.value;
                  update({
                    score: markerId
                      ? { ...score, markerId, mode: score?.mode ?? 'continue' }
                      : undefined,
                  });
                }}
              >
                <option value="">No Score action</option>
                {score && !markerAvailable && (
                  <option value={score.markerId} disabled>
                    Missing Score marker · {score.markerId}
                  </option>
                )}
                {markers.map(({ id, name, sceneId, frame }) => (
                  <option value={id} key={id}>
                    {(markerCounts.get(name) ?? 0) > 1
                      ? `${name} · ${sceneNames.get(sceneId) ?? 'Scene'} · Frame ${frame}`
                      : name}
                  </option>
                ))}
              </select>
            </Field>
            {score && (
              <>
                <Field title="Score transition">
                  <select
                    value={score.mode}
                    onChange={(event) => {
                      const mode = event.currentTarget.value === 'reset' ? 'reset' : 'continue';
                      if (mode !== score.mode)
                        update({ score: { markerId: score.markerId, mode } });
                    }}
                  >
                    <option value="continue">Continue current run</option>
                    <option value="reset">Reset to scenario</option>
                  </select>
                </Field>
                {score.mode === 'reset' && (graph.simulation || score.scenarioId) && (
                  <Field title="Simulation scenario">
                    <select
                      value={score.scenarioId ?? ''}
                      onChange={(event) => {
                        const { scenarioId: _scenarioId, ...reset } = score;
                        const scenarioId = event.currentTarget.value;
                        update({
                          score: { ...reset, ...(scenarioId ? { scenarioId } : {}) },
                        });
                      }}
                    >
                      <option value="">Base scenario</option>
                      {scenarioMissing && (
                        <option value={score.scenarioId} disabled>
                          Missing scenario · {score.scenarioId}
                        </option>
                      )}
                      {scenarios.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {score.mode === 'reset' &&
                  (physicsScenarios || physicsScenarioId !== undefined) && (
                    <Field title="Physics scenario">
                      <select
                        value={physicsScenarioId === null ? 'all' : (physicsScenarioId ?? '')}
                        onChange={(event) => {
                          const { physicsScenarioId: _physicsScenarioId, ...reset } = score;
                          const selection = event.currentTarget.value;
                          update({
                            score: {
                              ...reset,
                              ...(selection
                                ? { physicsScenarioId: selection === 'all' ? null : selection }
                                : {}),
                            },
                          });
                        }}
                      >
                        <option value="">Use playback selection</option>
                        <option value="all">All bodies</option>
                        {physicsScenarioMissing && (
                          <option value={physicsScenarioId} disabled>
                            Missing physics scenario · {physicsScenarioId}
                          </option>
                        )}
                        {physicsScenarios?.map(({ id, name }) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
              </>
            )}
            <div className="studio-explain-actions">
              <button type="submit" disabled={!draft || changedBase || !step.title.trim()}>
                Save step
              </button>
              {draft && (
                <button
                  type="button"
                  onClick={() => {
                    if (steps.length) stepPicker.current?.focus();
                    else addButton.current?.focus();
                    choose(saved?.id ?? chosen?.id ?? '');
                  }}
                >
                  {changedBase ? 'Reload step' : 'Discard changes'}
                </button>
              )}
            </div>
          </form>
        )}
        {saved && (
          <div className="studio-explain-actions" role="group" aria-label="Explain step actions">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Move step earlier"
              title="Move step earlier"
              disabled={savedIndex <= 0 || !!moveDraft || !!removal}
              onClick={() => moveToNeighbor(-1)}
            >
              <ArrowUp size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Move step later"
              title="Move step later"
              disabled={savedIndex >= steps.length - 1 || !!moveDraft || !!removal}
              onClick={() => moveToNeighbor(1)}
            >
              <ArrowDown size={16} aria-hidden="true" />
            </button>
            {onPreview && (
              <button
                type="button"
                className="studio-action-icon"
                aria-label="Preview saved step"
                title="Preview saved step"
                disabled={!!draft || !!moveDraft || !!removal}
                onClick={() => perform(() => onPreview(saved.id))}
              >
                <Play size={16} aria-hidden="true" />
              </button>
            )}
            <button
              ref={removeTrigger}
              type="button"
              className="studio-action-icon"
              aria-label="Remove step"
              title="Remove step"
              disabled={changedBase || !!moveDraft || !!removal}
              onClick={() => {
                clearError();
                setRemoval(saved);
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {moveDraft && error && (
          <div className="studio-explain-actions">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Retry step move"
              title="Retry step move"
              onClick={() => move(moveDraft)}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Discard step move"
              title="Discard step move"
              onClick={() => {
                restoreFocus.current = 'picker';
                setMoveDraft(undefined);
                clearError();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {removal && (
          <div className="studio-explain-remove" role="group" aria-label="Remove Explain step">
            {removalChanged ? (
              <p ref={alert} role="alert" tabIndex={-1} className="studio-explain-error">
                The saved Explain step changed. Review it again before removing it.
              </p>
            ) : (
              <p>Remove “{removal.title}”?</p>
            )}
            <div className="studio-explain-actions">
              <button
                type="button"
                disabled={removalChanged}
                onClick={() =>
                  perform(
                    () => onEdit({ kind: 'remove', step: removal }),
                    () => {
                      restoreFocus.current = 'picker';
                      choose((steps[savedIndex + 1] ?? steps[savedIndex - 1])?.id ?? '');
                    },
                  )
                }
              >
                Confirm step removal
              </button>
              <button
                ref={cancelRemove}
                type="button"
                onClick={() => {
                  restoreFocus.current = 'remove';
                  setRemoval(undefined);
                  clearError();
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </section>
  );
}
