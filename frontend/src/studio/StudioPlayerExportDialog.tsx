import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getBehaviorLibrary } from '../behaviors/document';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { assertExportActive, checkExportActive, type ExportGuard } from '../export/guard';
import { download, safeName } from '../export/semantic';
import type { Graph } from '../model/types';
import type { StudioSimulationStart } from '../simulation/service';
import type { WorkspaceOperation } from '../storage/contracts';
import { workspace } from '../storage/workspace';
import { useEditor } from '../state/editor';
import { getStudioProject, type StudioExploreControl, type StudioProjectV1 } from './document';
import { formatStudioExploreValue } from './explore-controls';
import type { StudioMediaMime } from './media-definition';
import {
  studioPlayerExposedControls,
  studioPlayerStartPosition,
  studioPlayerStepControls,
  type StudioPlayerRunOptions,
  type StudioPlayerSelection,
} from './player/document';
import {
  discardPreparedStudioPlayerPackage,
  getPreparedStudioPlayerPackage,
  type PreparedStudioPlayerPackage,
} from './player/preparations';
import { openStudioPlayerPreview } from './player/preview';
import { reviewStudioPlayerPackage, type ReviewedStudioPlayerPackage } from './player/review';
import { suggestedStudioScoreDurationSeconds } from './score-tempo';
import './player-export-dialog.css';

type Request = { cancel: AbortController; operation?: WorkspaceOperation };

function PickList({
  title,
  items,
  selected,
  onChange,
}: {
  title: string;
  items: readonly { id: string; label: string }[];
  selected: readonly string[];
  onChange: (selection: string[]) => void;
}) {
  if (!items.length) return null;
  return (
    <fieldset className="studio-player-export-list">
      <legend>{title}</legend>
      {items.map(({ id, label }) => (
        <label key={id} className="check-field">
          <input
            type="checkbox"
            checked={selected.includes(id)}
            onChange={(event) =>
              onChange(
                event.currentTarget.checked
                  ? [...selected, id]
                  : selected.filter((entry) => entry !== id),
              )
            }
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

function PackageData({ reviewed }: { reviewed: ReviewedStudioPlayerPackage }) {
  const [open, setOpen] = useState(false);
  const data = useMemo(() => {
    if (!open) return;
    const { content, manifest, archive } = reviewed;
    const { graph } = content;
    const project = getStudioProject(graph)!;
    return JSON.stringify(
      {
        manifest,
        archiveBytes: archive.size,
        content: {
          ...content,
          graph: {
            ...graph,
            diagram: {
              ...graph.diagram,
              settings: {
                ...graph.diagram.settings,
                studio: {
                  ...project,
                  assets: project.assets.map(({ data, ...asset }) => asset),
                  ...(project.mediaAssets
                    ? { mediaAssets: project.mediaAssets.map(({ data, ...asset }) => asset) }
                    : {}),
                },
              },
            },
          },
        },
      },
      null,
      2,
    );
  }, [open, reviewed]);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Inspect package data and manifest</summary>
      {data && <pre>{data}</pre>}
    </details>
  );
}

function PackagePhysics({
  project,
  contract,
  startScenarioId,
  exposedScenarioIds,
}: {
  project: StudioProjectV1;
  contract: ReviewedStudioPlayerPackage['manifest']['physics'];
  startScenarioId?: string;
  exposedScenarioIds?: readonly string[];
}) {
  const { physics, bodies = [], physicsScenarios = [] } = project;
  if (!physics || !contract) return null;
  const namesByBody = new Map<string, string[]>();
  for (const { bodyId, name } of project.sprites) {
    if (!bodyId) continue;
    const names = namesByBody.get(bodyId);
    if (names) names.push(name);
    else namesByBody.set(bodyId, [name]);
  }
  return (
    <>
      <details>
        <summary>Included physics bodies ({bodies.length})</summary>
        <p>
          {contract.engine} · {contract.stepTicks} ticks per physics step · {physics.pixelsPerMetre}{' '}
          px/m · Gravity {physics.gravityMps2} m/s² downward
        </p>
        {bodies.length > 0 && (
          <ul>
            {bodies.map((body) => (
              <li key={body.id}>
                <strong>
                  {namesByBody.get(body.id)?.join(', ') ?? 'Body without a published sprite'}
                </strong>
                <p>
                  {body.type} · {body.collider.kind}
                  {body.collision?.sensor ? ' sensor' : ''}
                  {body.type === 'dynamic' ? ` · ${body.massKg} kg` : ''} · <code>{body.id}</code>
                </p>
              </li>
            ))}
          </ul>
        )}
      </details>
      {physicsScenarios.length > 0 && (
        <details>
          <summary>Published physics scenarios ({physicsScenarios.length})</summary>
          <p>
            Start physics scenario ·{' '}
            {physicsScenarios.find(({ id }) => id === startScenarioId)?.name ?? 'All bodies'}
          </p>
          <ul>
            {physicsScenarios.map(({ id, name, initialBodyIds }) => (
              <li key={id}>
                <strong>{name}</strong>
                {exposedScenarioIds && !exposedScenarioIds.includes(id) && (
                  <span> · Explain only</span>
                )}
                <p>
                  {initialBodyIds.length
                    ? `Initially present · ${initialBodyIds
                        .map((bodyId) => namesByBody.get(bodyId)?.join(', ') ?? bodyId)
                        .join(', ')}`
                    : 'No bodies initially present'}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const mediaFormats: Record<StudioMediaMime, string> = {
  'audio/wav': 'WAV audio',
  'video/mp4': 'MP4 video',
  'video/webm': 'WebM video',
};

function PackageMedia({ project }: { project: StudioProjectV1 }) {
  const originals = project.mediaAssets;
  if (!originals?.length) return null;
  const namesByAsset = new Map<string, string[]>();
  for (const { content, name } of project.cast) {
    if (content.kind !== 'media') continue;
    const names = namesByAsset.get(content.assetId);
    if (names) names.push(name);
    else namesByAsset.set(content.assetId, [name]);
  }
  return (
    <details>
      <summary>Included audio and video originals ({originals.length})</summary>
      <ul>
        {originals.map((asset) => (
          <li key={asset.id}>
            <strong>{namesByAsset.get(asset.id)?.join(', ')}</strong>
            {' · '}
            {mediaFormats[asset.mime]} · {asset.durationMs / 1000} s
            {asset.kind === 'video' && ` · ${asset.widthPx} × ${asset.heightPx} px`}
          </li>
        ))}
      </ul>
    </details>
  );
}

function PackageDescriptions({ graph }: { graph: Graph }) {
  const [open, setOpen] = useState(false);
  const { diagram, nodes, edges } = graph;
  const describedNodes = nodes.filter(({ description }) => description?.trim());
  const describedEdges = edges.filter(({ description }) => description?.trim());
  if (!diagram.description?.trim() && !describedNodes.length && !describedEdges.length) return null;

  const connectionMarker = { forward: '→', backward: '←', both: '↔', none: '–' };
  const nodeTitles = open ? new Map(nodes.map(({ id, title }) => [id, title])) : undefined;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included descriptions</summary>
      {nodeTitles && (
        <dl style={{ whiteSpace: 'pre-wrap' }}>
          {diagram.description?.trim() && (
            <div>
              <dt>
                <strong>Diagram · {diagram.name}</strong>
              </dt>
              <dd>{diagram.description}</dd>
            </div>
          )}
          {describedNodes.map(({ id, title, description }) => (
            <div key={id}>
              <dt>
                <strong>Chart node · {title}</strong>
              </dt>
              <dd>{description}</dd>
            </div>
          ))}
          {describedEdges.map(
            ({ id, label, sourceNodeId, targetNodeId, direction, description }) => (
              <div key={id}>
                <dt>
                  <strong>
                    Chart connection · {label?.trim() ? `${label} · ` : ''}
                    {nodeTitles.get(sourceNodeId)} {connectionMarker[direction]}{' '}
                    {nodeTitles.get(targetNodeId)}
                  </strong>
                </dt>
                <dd>{description}</dd>
              </div>
            ),
          )}
        </dl>
      )}
    </details>
  );
}

function PackageExploreValues({
  scope,
  controls,
}: {
  scope: 'Viewer' | 'Internal';
  controls: readonly StudioExploreControl[];
}) {
  if (!controls.length) return null;
  return (
    <details>
      <summary>
        {scope} controls · {controls.map(({ label }) => label).join(', ')}
      </summary>
      <p>
        {scope === 'Internal'
          ? 'Starting values applied internally when a run starts.'
          : 'Starting values for a fresh run.'}
      </p>
      <dl>
        {controls.map((control) => (
          <div key={control.id}>
            <dt>{control.label}</dt>
            <dd>{formatStudioExploreValue(control, control.input.initial)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function StudioPlayerExportDialog({
  graph,
  initial = {},
  preparation,
  close,
}: {
  graph: Graph;
  initial?: StudioSimulationStart;
  preparation?: PreparedStudioPlayerPackage;
  close: () => void;
}) {
  const project = getStudioProject(preparation?.reviewed.content.graph ?? graph)!;
  const [selection, setSelection] = useState<StudioPlayerSelection>(() => ({
    sceneIds: project.scenes[0] ? [project.scenes[0].id] : [],
    explainStepIds: [],
    controlIds: [],
  }));
  const [scenarioId, setScenarioId] = useState(initial.scenarioId ?? '');
  const [physicsScenarioId, setPhysicsScenarioId] = useState(initial.physicsScenarioId ?? '');
  const [markerId, setMarkerId] = useState('');
  const [useModelBehaviors, setUseModelBehaviors] = useState(initial.useModelBehaviors ?? false);
  const [seed, setSeed] = useState(String(initial.seed ?? graph.simulation?.defaults.seed ?? 42));
  const [duration, setDuration] = useState(
    String(
      initial.durationSeconds ??
        graph.simulation?.defaults.durationSeconds ??
        suggestedStudioScoreDurationSeconds(project.scenes, project.tempoPoints),
    ),
  );
  const [reviewed, setReviewed] = useState<ReviewedStudioPlayerPackage>();
  const [activity, setActivity] = useState<'review' | 'preview' | 'download'>();
  const busy = activity !== undefined;
  const [error, setError] = useState('');
  const request = useRef<Request | undefined>(undefined);
  const reviewRegion = useRef<HTMLElement>(null);

  function cancel() {
    const active = request.current;
    request.current = undefined;
    active?.cancel.abort();
    active?.operation?.dispose();
  }
  function closeDialog() {
    cancel();
    close();
  }
  function finishReview() {
    if (!preparation || !discardPreparedStudioPlayerPackage(preparation.summary.id)) closeDialog();
  }
  useLayoutEffect(() => cancel, []);
  useLayoutEffect(() => {
    if (!preparation) return;
    if (preparation.signal.aborted) {
      closeDialog();
      return;
    }
    preparation.signal.addEventListener('abort', closeDialog, { once: true });
    void review();
    return () => preparation.signal.removeEventListener('abort', closeDialog);
  }, [preparation]);
  useLayoutEffect(() => {
    if (reviewed) reviewRegion.current?.focus();
  }, [reviewed]);

  function guardFor(active: Request, operation: WorkspaceOperation): ExportGuard {
    const signals = [operation.signal, active.cancel.signal];
    if (preparation) signals.push(preparation.signal);
    return {
      signal: AbortSignal.any(signals),
      check: async () => {
        await operation.check();
        await preparation?.check();
      },
      assertCurrent: () => {
        if (
          request.current !== active ||
          useEditor.getState().graph?.diagram.id !== graph.diagram.id ||
          (preparation && getPreparedStudioPlayerPackage() !== preparation)
        )
          throw new DOMException('Player export cancelled.', 'AbortError');
      },
    };
  }

  async function review() {
    if (request.current) return;
    const active: Request = { cancel: new AbortController() };
    request.current = active;
    setActivity('review');
    setError('');
    try {
      const operation = await workspace.repo.db.captureOperation();
      if (request.current !== active) {
        operation.dispose();
        return;
      }
      active.operation = operation;
      const guard = guardFor(active, operation);
      if (preparation) {
        await checkExportActive(guard);
        setReviewed(preparation.reviewed);
        return;
      }
      await workspace.settled();
      await checkExportActive(guard);
      const saved = await operation.storage.graph(graph.diagram.id);
      if (!saved) throw new Error('The saved Studio project is unavailable.');
      const queueSignals = initial.queueSignals;
      const options: StudioPlayerRunOptions = {
        seed: seed.trim() ? Number(seed) : Number.NaN,
        durationSeconds: duration.trim() ? Number(duration) : Number.NaN,
        ...(scenarioId ? { scenarioId } : {}),
        ...(physicsScenarioId ? { physicsScenarioId } : {}),
        ...(markerId ? { start: { markerId } } : {}),
        ...(useModelBehaviors ? { useModelBehaviors } : {}),
        ...(queueSignals
          ? {
              queueSignals: {
                upper: queueSignals.upper,
                lower: queueSignals.lower,
                upSignal: queueSignals.upSignal,
                downSignal: queueSignals.downSignal,
                ...(useModelBehaviors && queueSignals.closeReserveNodeId
                  ? { closeReserveNodeId: queueSignals.closeReserveNodeId }
                  : {}),
              },
            }
          : {}),
      };
      const result = await reviewStudioPlayerPackage(saved, selection, options, guard);
      await checkExportActive(guard);
      setReviewed(result);
    } catch (cause) {
      if (request.current === active) {
        setError(
          cause instanceof Error ? cause.message : 'The Player package could not be prepared.',
        );
        cancel();
      }
    } finally {
      if (request.current === active || request.current === undefined) setActivity(undefined);
    }
  }

  async function preview() {
    const active = request.current;
    if (busy || !reviewed || !active?.operation) return;
    const guard = guardFor(active, active.operation);
    setActivity('preview');
    setError('');
    try {
      assertExportActive(guard);
      await openStudioPlayerPreview(reviewed.archive, () => checkExportActive(guard), guard.signal);
    } catch (cause) {
      if (request.current === active)
        setError(
          cause instanceof Error ? cause.message : 'The audience preview could not be opened.',
        );
    } finally {
      if (request.current === active) setActivity(undefined);
    }
  }

  async function exportPackage() {
    const active = request.current;
    if (busy || !reviewed || !active?.operation) return;
    const guard = guardFor(active, active.operation);
    setActivity('download');
    setError('');
    try {
      await checkExportActive(guard);
      download(`${safeName(reviewed.content.graph.diagram.name)}-player.zip`, reviewed.archive);
      finishReview();
    } catch (cause) {
      if (request.current === active)
        setError(
          cause instanceof Error ? cause.message : 'The Player package could not be exported.',
        );
    } finally {
      if (request.current === active) setActivity(undefined);
    }
  }

  const prepared = reviewed && getStudioProject(reviewed.content.graph)!;
  const scripts = reviewed ? getBehaviorLibrary(reviewed.content.graph).definitions : [];
  const exposed = studioPlayerExposedControls(
    prepared?.exploreControls,
    reviewed?.content.exposedControlIds ?? [],
  );
  const viewerControls = [...exposed.values()];
  const internalControls = prepared?.exploreControls?.filter(({ id }) => !exposed.has(id)) ?? [];
  const model = reviewed?.content.graph.simulation;
  const modelAssumptions = model?.description?.trim();
  const scoreStart =
    reviewed && prepared && studioPlayerStartPosition(prepared, reviewed.content.options.start);
  const startScene = prepared && prepared.scenes.find(({ id }) => id === scoreStart?.sceneId);

  return (
    <Modal
      title={preparation ? 'Review prepared Player package' : 'Export Player package'}
      wide={!!reviewed}
      close={closeDialog}
    >
      <form
        className="studio-player-export"
        onSubmit={(event) => {
          event.preventDefault();
          if (reviewed) void exportPackage();
          else if (!busy && !preparation) void review();
        }}
      >
        {reviewed && prepared ? (
          <section ref={reviewRegion} aria-label="Package content" tabIndex={-1}>
            <h3>{reviewed.content.graph.diagram.name}</h3>
            <p>Saved revision {reviewed.manifest.revision.version}</p>
            {preparation && graph.diagram.version !== preparation.summary.baseVersion && (
              <p>Current project revision {graph.diagram.version}</p>
            )}
            {!!prepared.scenes.length && (
              <p>Scenes included · {prepared.scenes.map(({ name }) => name).join(', ')}</p>
            )}
            {reviewed.dependencies.addedSceneIds.length > 0 && (
              <p>
                Referenced scenes included ·{' '}
                {prepared.scenes
                  .filter(({ id }) => reviewed.dependencies.addedSceneIds.includes(id))
                  .map(({ name }) => name)
                  .join(', ')}
              </p>
            )}
            {!!prepared.explainSteps?.length && (
              <details>
                <summary>Explain steps and Explore controls</summary>
                <ul>
                  {prepared.explainSteps.map((step) => {
                    const shown = studioPlayerStepControls(exposed, step);
                    const configured = step.exploreControlIds;
                    const retainedInternal = configured
                      ? internalControls.filter(({ id }) => configured.includes(id))
                      : [];
                    const hidden = configured
                      ? viewerControls.filter(({ id }) => !configured.includes(id))
                      : [];
                    const resetPhysics = step.score?.physicsScenarioId;
                    return (
                      <li key={step.id}>
                        <strong>{step.title}</strong>
                        {resetPhysics !== undefined && (
                          <p>
                            Reset physics scenario ·{' '}
                            {resetPhysics === null
                              ? 'All bodies'
                              : prepared.physicsScenarios?.find(({ id }) => id === resetPhysics)
                                  ?.name}
                          </p>
                        )}
                        <p>
                          {shown.length
                            ? `Explore controls and readout · ${shown.map(({ label }) => label).join(', ')}`
                            : 'No viewer Explore controls'}
                        </p>
                        {retainedInternal.length > 0 && (
                          <p>
                            Retained as internal controls ·{' '}
                            {retainedInternal.map(({ label }) => label).join(', ')}
                          </p>
                        )}
                        {hidden.length > 0 && (
                          <p>Hidden in this step · {hidden.map(({ label }) => label).join(', ')}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
            {model && (
              <p>
                Model included · {model.nodes.length} nodes, {model.edges.length} connections
                {model.scenarios.length > 0 &&
                  ` · ${model.scenarios.map(({ name }) => name).join(', ')}`}
              </p>
            )}
            <PackageDescriptions graph={reviewed.content.graph} />
            {modelAssumptions && (
              <details>
                <summary>Model assumptions</summary>
                <p>{modelAssumptions}</p>
              </details>
            )}
            <PackageExploreValues scope="Viewer" controls={viewerControls} />
            <PackageExploreValues scope="Internal" controls={internalControls} />
            {!!prepared.assets.length && (
              <p>
                Images included · {prepared.assets.length} ·{' '}
                {prepared.cast
                  .filter(({ content }) => content.kind === 'asset')
                  .map(({ name }) => name)
                  .join(', ')}
              </p>
            )}
            <PackageMedia project={prepared} />
            <PackagePhysics
              project={prepared}
              contract={reviewed.manifest.physics}
              startScenarioId={reviewed.content.options.physicsScenarioId}
              exposedScenarioIds={reviewed.content.exposedPhysicsScenarioIds}
            />
            <p>
              Seed {reviewed.content.options.seed} · {reviewed.content.options.durationSeconds} s
              {' · '}
              {model?.scenarios.find(({ id }) => id === reviewed.content.options.scenarioId)
                ?.name ?? 'Default scenario'}
            </p>
            {scoreStart && startScene && (
              <p>
                Score start · {startScene.name} · Frame {scoreStart.frame}
                {'name' in scoreStart && ` · Marker ${scoreStart.name}`}
              </p>
            )}
            {!!scripts.length && (
              <details>
                <summary>Included Behavior sources</summary>
                {scripts.map(({ id, name, version, source }) => (
                  <details key={id}>
                    <summary>
                      {name} · Version {version}
                    </summary>
                    <pre>{source}</pre>
                  </details>
                ))}
              </details>
            )}
            <PackageData reviewed={reviewed} />
          </section>
        ) : !preparation ? (
          <fieldset
            disabled={busy}
            className="studio-player-export-selection"
            aria-label="Package selection"
          >
            <PickList
              title="Score scenes"
              items={project.scenes.map(({ id, name }) => ({ id, label: name }))}
              selected={selection.sceneIds}
              onChange={(sceneIds) => setSelection({ ...selection, sceneIds })}
            />
            <PickList
              title="Explain steps"
              items={(project.explainSteps ?? []).map(({ id, title }) => ({ id, label: title }))}
              selected={selection.explainStepIds}
              onChange={(explainStepIds) => setSelection({ ...selection, explainStepIds })}
            />
            <PickList
              title="Viewer controls"
              items={project.exploreControls ?? []}
              selected={selection.controlIds}
              onChange={(controlIds) => setSelection({ ...selection, controlIds })}
            />
            <div className="studio-player-run-options">
              <Field title="Seed">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={seed}
                  onChange={(event) => setSeed(event.currentTarget.value)}
                />
              </Field>
              <Field title="Duration (seconds)">
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  value={duration}
                  onChange={(event) => setDuration(event.currentTarget.value)}
                />
              </Field>
            </div>
            {!!project.markers?.length && (
              <Field title="Start marker">
                <select
                  value={markerId}
                  onChange={(event) => setMarkerId(event.currentTarget.value)}
                >
                  <option value="">Start of selected scenes</option>
                  {project.markers.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!!graph.simulation?.scenarios.length && (
              <Field title="Start scenario">
                <select
                  value={scenarioId}
                  onChange={(event) => setScenarioId(event.currentTarget.value)}
                >
                  <option value="">Default model</option>
                  {graph.simulation.scenarios.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!!project.physicsScenarios?.length && (
              <Field title="Start physics scenario">
                <select
                  value={physicsScenarioId}
                  onChange={(event) => setPhysicsScenarioId(event.currentTarget.value)}
                >
                  <option value="">All bodies</option>
                  {project.physicsScenarios.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <PickList
              title="Additional physics scenarios"
              items={(project.physicsScenarios ?? [])
                .filter(({ id }) => id !== physicsScenarioId)
                .map(({ id, name }) => ({ id, label: name }))}
              selected={selection.physicsScenarioIds ?? []}
              onChange={(physicsScenarioIds) => setSelection({ ...selection, physicsScenarioIds })}
            />
            {getBehaviorLibrary(graph).bindings.length > 0 && (
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={useModelBehaviors}
                  onChange={(event) => setUseModelBehaviors(event.currentTarget.checked)}
                />{' '}
                Include saved model Behaviors
              </label>
            )}
          </fieldset>
        ) : null}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {activity && (
          <p role="status">
            {activity === 'review'
              ? preparation
                ? 'Opening prepared package…'
                : 'Preparing package for review…'
              : activity === 'preview'
                ? 'Connecting to the Player tab…'
                : 'Preparing download…'}
          </p>
        )}
        <div className="modal-actions">
          {reviewed && !preparation && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                cancel();
                setReviewed(undefined);
                setError('');
              }}
            >
              Change selection
            </button>
          )}
          {preparation && (
            <button type="button" onClick={finishReview}>
              Discard prepared package
            </button>
          )}
          <button type="button" onClick={closeDialog}>
            Cancel
          </button>
          {reviewed && (
            <button type="button" disabled={busy} onClick={() => void preview()}>
              Open audience preview
            </button>
          )}
          {(reviewed || !preparation) && (
            <button type="submit" className="primary" disabled={busy}>
              {reviewed ? 'Download Player package' : 'Review package'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
