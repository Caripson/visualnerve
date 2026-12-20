import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getBehaviorLibrary } from '../behaviors/document';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { assertExportActive, checkExportActive, type ExportGuard } from '../export/guard';
import { download, safeName } from '../export/semantic';
import type { Graph, GraphEdge } from '../model/types';
import type { StudioSimulationStart } from '../simulation/service';
import type { WorkspaceOperation } from '../storage/contracts';
import { workspace } from '../storage/workspace';
import { useEditor } from '../state/editor';
import {
  getStudioProject,
  type StudioExplainStep,
  type StudioExploreControl,
  type StudioProjectV1,
} from './document';
import { formatStudioExploreValue } from './explore-controls';
import {
  studioPhysicsDefaultCollision,
  studioPhysicsDefaultImpactThresholdNs,
  type StudioPhysicsBody,
} from './physics-definition';
import {
  studioPlayerExposedControls,
  studioPlayerExposedScenarios,
  studioPlayerStepControls,
  type StudioPlayerRunOptions,
  type StudioPlayerSelection,
} from './player/document';
import { studioPlayerChartHighlights } from './player/chart-focus';
import {
  discardPreparedStudioPlayerPackage,
  getPreparedStudioPlayerPackage,
  type PreparedStudioPlayerPackage,
} from './player/preparations';
import { openStudioPlayerPreview } from './player/preview';
import { reviewStudioPlayerPackage, type ReviewedStudioPlayerPackage } from './player/review';
import { suggestedStudioPlaybackSeconds } from './score-duration';
import { StudioPlayerBehaviorReview } from './StudioPlayerBehaviorReview';
import { StudioPlayerCapacityReview } from './StudioPlayerCapacityReview';
import { StudioPlayerEconomicsReview } from './StudioPlayerEconomicsReview';
import { StudioPlayerImageReview } from './StudioPlayerImageReview';
import { StudioPlayerMediaReview } from './StudioPlayerMediaReview';
import { StudioPlayerModelContentReview } from './StudioPlayerModelContentReview';
import { StudioPlayerModelRulesReview } from './StudioPlayerModelRulesReview';
import { StudioPlayerParticleAttributesReview } from './StudioPlayerParticleAttributesReview';
import {
  StudioPlayerExplainPlaybackReview,
  StudioPlayerPlaybackReview,
  StudioPlayerScoreReview,
} from './StudioPlayerPlaybackReview';
import { StudioObjectChoices, studioChartObjectChoices } from './StudioObjectChoices';
import { StudioPlayerPropertyBindingReview } from './StudioPlayerPropertyBindingReview';
import { StudioPlayerRoutingReview } from './StudioPlayerRoutingReview';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';
import './player-export-dialog.css';

const StudioPlayerStageReview = lazy(() =>
  import('./StudioPlayerStageReview').then(({ StudioPlayerStageReview }) => ({
    default: StudioPlayerStageReview,
  })),
);

type Request = { cancel: AbortController; operation?: WorkspaceOperation };

type ChartSelectionField = 'nodeIds' | 'edgeIds';

function ChartPackageChoices({
  graph,
  selection,
  onToggle,
}: {
  graph: Graph;
  selection: StudioPlayerSelection;
  onToggle: (field: ChartSelectionField, id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const objects = useMemo(
    () => (open ? studioChartObjectChoices(graph.nodes, graph.edges) : undefined),
    [open, graph.nodes, graph.edges],
  );
  const { nodeIds = [], edgeIds = [] } = selection;
  if (!graph.nodes.length) return null;

  return (
    <details
      className="studio-player-chart-selection"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Additional Chart content</summary>
      {!open && nodeIds.length + edgeIds.length > 0 && (
        <small>{nodeIds.length + edgeIds.length} selected</small>
      )}
      {objects && (
        <>
          <p>
            Include Chart objects alongside the selected scenes and steps. A connection includes
            both its endpoints.
          </p>
          <StudioObjectChoices
            label="Chart nodes"
            objects={objects.nodes}
            selected={nodeIds}
            onToggle={(id) => onToggle('nodeIds', id)}
          />
          {objects.edges.length > 0 && (
            <StudioObjectChoices
              label="Chart connections"
              objects={objects.edges}
              selected={edgeIds}
              onToggle={(id) => onToggle('edgeIds', id)}
            />
          )}
        </>
      )}
    </details>
  );
}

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

function PackageModelScenarios({ content }: Pick<ReviewedStudioPlayerPackage, 'content'>) {
  const [open, setOpen] = useState(false);
  const scenarios = content.graph.simulation?.scenarios;
  if (!scenarios?.length) return null;
  const start = scenarios.find(({ id }) => id === content.options.scenarioId);
  const exposed = open ? new Set(studioPlayerExposedScenarios(content).map(({ id }) => id)) : null;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Published model scenarios ({scenarios.length})</summary>
      {exposed && (
        <>
          <p>Start model scenario · {start?.name ?? 'Base scenario'}</p>
          <ul>
            {scenarios.map(({ id, name }) => (
              <li key={id}>
                <strong>{name}</strong> · {exposed.has(id) ? 'Free play' : 'Explain only'}
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

function PackagePhysicsBodySettings({ body }: { body: StudioPhysicsBody }) {
  const [open, setOpen] = useState(false);
  const { pose, collider, restitution, friction } = body;
  const collision = body.collision ?? studioPhysicsDefaultCollision;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Body settings</summary>
      {open && (
        <dl className="studio-player-review-values">
          <div>
            <dt>Saved pose</dt>
            <dd>
              X {pose.xM} m · Y {pose.yM} m · Rotation {pose.rotationRad} rad
            </dd>
          </div>
          <div>
            <dt>Collider size</dt>
            <dd>
              {collider.kind === 'circle'
                ? `Radius ${collider.radiusM} m`
                : `${collider.widthM} × ${collider.heightM} m`}
            </dd>
          </div>
          <div>
            <dt>Restitution (bounce)</dt>
            <dd>{restitution}</dd>
          </div>
          <div>
            <dt>Friction</dt>
            <dd>{friction}</dd>
          </div>
          <div>
            <dt>Collision filter</dt>
            <dd>
              Category bits {collision.categoryBits} · Mask bits {collision.maskBits}
            </dd>
          </div>
          <div>
            <dt>Sensor</dt>
            <dd>{collision.sensor ? 'On' : 'Off'}</dd>
          </div>
          {body.type !== 'static' && (
            <div>
              <dt>Initial velocity</dt>
              <dd>
                X {body.velocity.xMps} m/s · Y {body.velocity.yMps} m/s · Angular{' '}
                {body.velocity.angularRadps} rad/s
              </dd>
            </div>
          )}
          {body.type === 'dynamic' && (
            <div>
              <dt>Damping</dt>
              <dd>
                Linear {body.linearDamping} · Angular {body.angularDamping}
              </dd>
            </div>
          )}
        </dl>
      )}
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
        <p>
          Impact threshold · {physics.impactThresholdNs ?? studioPhysicsDefaultImpactThresholdNs}{' '}
          N·s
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
                <PackagePhysicsBodySettings body={body} />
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

const connectionMarker = { forward: '→', backward: '←', both: '↔', none: '–' } as const;

function packageChartConnectionLabel(
  edge: Pick<GraphEdge, 'label' | 'sourceNodeId' | 'targetNodeId' | 'direction'>,
  titles: ReadonlyMap<string, string>,
) {
  const { label, sourceNodeId, targetNodeId, direction } = edge;
  const endpoints = `${titles.get(sourceNodeId) ?? sourceNodeId} ${connectionMarker[direction]} ${titles.get(targetNodeId) ?? targetNodeId}`;
  return label?.trim() ? `${label} · ${endpoints}` : endpoints;
}

function PackageExplainChartHighlights({
  step,
  nodeTitles,
  edges,
}: {
  step: StudioExplainStep;
  nodeTitles: ReadonlyMap<string, string>;
  edges: ReadonlyMap<string, GraphEdge>;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const highlights = useMemo(() => {
    if (!open) return [];
    const { nodeIds, edgeIds } = studioPlayerChartHighlights(edges, step);
    return [
      ...Array.from(nodeIds, (id) => ({ kind: 'node' as const, id })),
      ...Array.from(edgeIds, (id) => ({ kind: 'edge' as const, id })),
    ];
  }, [open, step, edges]);
  if (!step.nodeIds.length && !step.edgeIds.length) return null;
  const first = page * studioPlayerReviewPageSize;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Chart highlights</summary>
      {open && (
        <>
          <StudioPlayerReviewPagePicker
            label="Chart highlight entries"
            count={highlights.length}
            page={page}
            onChange={setPage}
          />
          <ul aria-label="Chart highlights">
            {highlights.slice(first, first + studioPlayerReviewPageSize).map(({ kind, id }) => {
              const edge = kind === 'edge' ? edges.get(id) : undefined;
              return (
                <li key={`${kind}:${id}`}>
                  {kind === 'node'
                    ? `Node · ${nodeTitles.get(id) ?? id}`
                    : `Connection · ${edge ? packageChartConnectionLabel(edge, nodeTitles) : id}`}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </details>
  );
}

type ChartReviewEntry = { id: string; label: string; description?: string };

function PackageChartEntries({
  kind,
  entries,
}: {
  kind: 'node' | 'connection';
  entries: readonly ChartReviewEntry[];
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const normalized = query.trim().toLocaleLowerCase();
  const matches = useMemo(
    () =>
      normalized
        ? entries.filter(({ id, label, description }) =>
            [id, label, description].some((value) =>
              value?.toLocaleLowerCase().includes(normalized),
            ),
          )
        : entries,
    [entries, normalized],
  );
  const first = page * studioPlayerReviewPageSize;
  const name = `Chart ${kind}s`;

  return (
    <div>
      <h4>{kind === 'node' ? 'Nodes' : 'Connections'}</h4>
      <Field title={`Search included ${name}`}>
        <input
          type="search"
          value={query}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
          }}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setPage(0);
          }}
        />
      </Field>
      <p role="status">
        {normalized &&
          (matches.length
            ? `${matches.length} of ${entries.length} ${name}.`
            : `No matching ${name}.`)}
      </p>
      <StudioPlayerReviewPagePicker
        label={`Chart ${kind} page`}
        count={matches.length}
        page={page}
        onChange={setPage}
      />
      {matches.length > 0 && (
        <ul
          key={`${normalized}:${page}`}
          className="studio-player-chart-entries"
          aria-label={`Included ${name}`}
          tabIndex={0}
        >
          {matches
            .slice(first, first + studioPlayerReviewPageSize)
            .map(({ id, label, description }) => (
              <li key={id}>
                <strong>{label}</strong> · <code>{id}</code>
                {description?.trim() && <p>{description}</p>}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function PackageChartContent({ graph }: { graph: Graph }) {
  const [open, setOpen] = useState(false);
  const { diagram, nodes, edges } = graph;
  const entries = useMemo(() => {
    if (!open) return;
    const nodeTitles = new Map(nodes.map(({ id, title }) => [id, title]));
    return {
      nodes: nodes.map(({ id, title, description }) => ({ id, label: title, description })),
      edges: edges.map((edge) => ({
        id: edge.id,
        label: packageChartConnectionLabel(edge, nodeTitles),
        description: edge.description,
      })),
    };
  }, [open, nodes, edges]);
  if (!diagram.description?.trim() && !nodes.length && !edges.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included Chart content</summary>
      {entries && (
        <div className="studio-player-chart-review">
          {diagram.description?.trim() && (
            <div>
              <h4>Diagram description</h4>
              <p>{diagram.description}</p>
            </div>
          )}
          {entries.nodes.length > 0 && <PackageChartEntries kind="node" entries={entries.nodes} />}
          {entries.edges.length > 0 && (
            <PackageChartEntries kind="connection" entries={entries.edges} />
          )}
        </div>
      )}
    </details>
  );
}

function PackageChartActions({ graph, project }: { graph: Graph; project: StudioProjectV1 }) {
  const [open, setOpen] = useState(false);
  const { chartBindings, markers, scenes } = project;
  if (!chartBindings?.length) return null;

  const titles = new Map(open ? graph.nodes.map(({ id, title }) => [id, title]) : []);
  const markersById = new Map(open ? markers?.map((marker) => [marker.id, marker]) : []);
  const scenesById = new Map(open ? scenes.map(({ id, name }) => [id, name]) : []);
  return (
    <details
      className="studio-player-chart-review"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Chart actions</summary>
      {open && (
        <ul aria-label="Included Chart actions">
          {chartBindings.map(({ id, nodeId, action: { markerId } }) => {
            const marker = markersById.get(markerId);
            const scene = marker && scenesById.get(marker.sceneId);
            return (
              <li key={id}>
                <strong>{titles.get(nodeId) ?? nodeId}</strong>
                <p>
                  On click · Go to marker {marker?.name ?? markerId}
                  {marker && scene && ` · ${scene} · Frame ${marker.frame}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

const exploreTargetLabels = {
  'edge-enabled': 'Connection toggle',
  'source-rate': 'Arrival rate',
  'work-capacity': 'Work capacity',
} satisfies Record<StudioExploreControl['target']['kind'], string>;

function packageExploreTargets({ simulation, edges }: Graph) {
  const nodes = new Map(simulation?.nodes.map(({ id, name }) => [id, name]));
  const labels = new Map(edges.map(({ id, label }) => [id, label]));
  const routes = new Map(
    simulation?.edges.map((edge) => [
      edge.id,
      packageChartConnectionLabel(
        { ...edge, direction: 'forward', label: labels.get(edge.id) },
        nodes,
      ),
    ]),
  );
  return { nodes, routes };
}

function PackageExploreValues({
  scope,
  controls,
  graph,
}: {
  scope: 'Viewer' | 'Internal';
  controls: readonly StudioExploreControl[];
  graph: Graph;
}) {
  const [open, setOpen] = useState(false);
  const targets = useMemo(() => (open ? packageExploreTargets(graph) : undefined), [graph, open]);
  if (!controls.length) return null;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {scope} controls · {controls.map(({ label }) => label).join(', ')}
      </summary>
      {targets && (
        <>
          <p>
            {scope === 'Internal'
              ? 'Starting values applied internally when a run starts.'
              : 'Starting values for a fresh run.'}
          </p>
          <dl className="studio-player-review-values">
            {controls.map((control) => {
              const { input, label, help, target } = control;
              const targetId = target.kind === 'edge-enabled' ? target.edgeId : target.nodeId;
              const targetName =
                target.kind === 'edge-enabled'
                  ? targets.routes.get(targetId)
                  : targets.nodes.get(targetId);
              const unit = control.unit ? ` ${control.unit}` : '';
              return (
                <div key={control.id}>
                  <dt>{label}</dt>
                  <dd>
                    <p>
                      Starting value ·{' '}
                      <span>{formatStudioExploreValue(control, input.initial)}</span>
                    </p>
                    <p>
                      {exploreTargetLabels[target.kind]}
                      {targetName && ` · ${targetName}`} · <code>{targetId}</code>
                    </p>
                    {help && <p className="studio-player-control-help">{help}</p>}
                    {input.kind === 'number' && (
                      <p>
                        Range · {input.min}
                        {unit} to {input.max}
                        {unit} · Increment {input.step}
                        {unit}
                      </p>
                    )}
                    {input.kind === 'choice' && (
                      <ul aria-label={`${label} choices`}>
                        {input.options.map(({ label, value }) => (
                          <li key={value}>
                            {label} ({value}
                            {unit})
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      )}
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

  function toggleChartObject(field: ChartSelectionField, id: string) {
    setSelection((current) => {
      const selected = current[field] ?? [];
      return {
        ...current,
        [field]: selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id],
      };
    });
  }
  const [scenarioId, setScenarioId] = useState(initial.scenarioId ?? '');
  const [physicsScenarioId, setPhysicsScenarioId] = useState(initial.physicsScenarioId ?? '');
  const [scoreStart, setScoreStart] = useState(() => {
    const start = initial.start;
    if (!start) return '';
    return 'markerId' in start ? `marker:${start.markerId}` : `scene:${start.sceneId}`;
  });
  const [startFrame, setStartFrame] = useState(
    initial.start && 'sceneId' in initial.start ? String(initial.start.frame) : '0',
  );
  const startSceneId = scoreStart.startsWith('scene:') ? scoreStart.slice('scene:'.length) : '';
  const startScene = project.scenes.find(({ id }) => id === startSceneId);
  const startMarkerId = scoreStart.startsWith('marker:') ? scoreStart.slice('marker:'.length) : '';
  const [useModelBehaviors, setUseModelBehaviors] = useState(initial.useModelBehaviors ?? false);
  const [seed, setSeed] = useState(String(initial.seed ?? graph.simulation?.defaults.seed ?? 42));
  const [duration, setDuration] = useState(
    String(
      initial.durationSeconds ??
        graph.simulation?.defaults.durationSeconds ??
        suggestedStudioPlaybackSeconds(project),
    ),
  );
  const [reviewed, setReviewed] = useState<ReviewedStudioPlayerPackage>();
  const [activity, setActivity] = useState<'review' | 'preview' | 'zip' | 'html'>();
  const busy = activity !== undefined;
  const [error, setError] = useState('');
  const request = useRef<Request | undefined>(undefined);
  const reviewRegion = useRef<HTMLElement>(null);
  const selectionRegion = useRef<HTMLFieldSetElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const returnToSelection = useRef(false);
  const restorePreviewFocus = useRef(false);

  function cancel() {
    const active = request.current;
    request.current = undefined;
    restorePreviewFocus.current = false;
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
    else if (returnToSelection.current) {
      returnToSelection.current = false;
      const selection = selectionRegion.current;
      const firstOption = selection?.querySelector<HTMLElement>('input:enabled, select:enabled');
      (firstOption ?? selection)?.focus();
    }
  }, [reviewed]);
  useLayoutEffect(() => {
    const trigger = previewButton.current;
    if (activity || !trigger || !restorePreviewFocus.current) return;
    const doc = trigger.ownerDocument;
    const restore = () => {
      restorePreviewFocus.current = false;
      if (doc.activeElement === doc.body) trigger.focus({ preventScroll: true });
    };
    if (doc.hasFocus()) {
      restore();
      return;
    }
    const authorWindow = doc.defaultView;
    authorWindow?.addEventListener('focus', restore, { once: true });
    return () => authorWindow?.removeEventListener('focus', restore);
  }, [activity, reviewed]);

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
      const operation = await (preparation
        ? workspace.repo.db.captureOperation()
        : workspace.captureStudioPlayerReviewOperation());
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
      const start = startSceneId
        ? { sceneId: startSceneId, frame: startFrame.trim() ? Number(startFrame) : Number.NaN }
        : startMarkerId
          ? { markerId: startMarkerId }
          : undefined;
      const options: StudioPlayerRunOptions = {
        seed: seed.trim() ? Number(seed) : Number.NaN,
        durationSeconds: duration.trim() ? Number(duration) : Number.NaN,
        ...(scenarioId ? { scenarioId } : {}),
        ...(physicsScenarioId ? { physicsScenarioId } : {}),
        ...(start ? { start } : {}),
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
    const trigger = previewButton.current;
    const doc = trigger?.ownerDocument;
    restorePreviewFocus.current =
      !!doc && (doc.activeElement === trigger || doc.activeElement === doc.body);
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

  async function exportPackage(format: 'zip' | 'html') {
    const active = request.current;
    if (busy || !reviewed || !active?.operation) return;
    const guard = guardFor(active, active.operation);
    setActivity(format);
    setError('');
    try {
      await checkExportActive(guard);
      let file = reviewed.archive;
      if (format === 'html') {
        const { buildStudioPlayerHTML } = await import('./player/html');
        assertExportActive(guard);
        file = await buildStudioPlayerHTML(reviewed, guard.signal);
        await checkExportActive(guard);
      }
      download(`${safeName(reviewed.content.graph.diagram.name)}-player.${format}`, file);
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
  const exposed = studioPlayerExposedControls(
    prepared?.exploreControls,
    reviewed?.content.exposedControlIds ?? [],
  );
  const viewerControls = [...exposed.values()];
  const internalControls = prepared?.exploreControls?.filter(({ id }) => !exposed.has(id)) ?? [];
  const model = reviewed?.content.graph.simulation;
  const modelAssumptions = model?.description?.trim();
  const explainChart = prepared?.explainSteps?.length ? reviewed?.content.graph : undefined;
  const explainChartIndex = useMemo(
    () =>
      explainChart && {
        nodeTitles: new Map(explainChart.nodes.map(({ id, title }) => [id, title])),
        edges: new Map(explainChart.edges.map((edge) => [edge.id, edge])),
      },
    [explainChart],
  );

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
          if (reviewed) void exportPackage('zip');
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
            <StudioPlayerScoreReview project={prepared} />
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
                    return (
                      <li key={step.id}>
                        <strong>{step.title}</strong>
                        <StudioPlayerExplainPlaybackReview
                          project={prepared}
                          model={model}
                          step={step}
                        />
                        {explainChartIndex && (
                          <PackageExplainChartHighlights step={step} {...explainChartIndex} />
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
            <PackageChartContent graph={reviewed.content.graph} />
            <PackageChartActions graph={reviewed.content.graph} project={prepared} />
            {modelAssumptions && (
              <details>
                <summary>Model assumptions</summary>
                <p>{modelAssumptions}</p>
              </details>
            )}
            <PackageModelScenarios content={reviewed.content} />
            {model && (
              <StudioPlayerCapacityReview model={model} controls={prepared.exploreControls} />
            )}
            {model && <StudioPlayerRoutingReview model={model} />}
            {model && <StudioPlayerModelRulesReview model={model} />}
            <StudioPlayerModelContentReview graph={reviewed.content.graph} />
            {model && <StudioPlayerEconomicsReview model={model} />}
            {model && <StudioPlayerParticleAttributesReview model={model} />}
            <PackageExploreValues
              scope="Viewer"
              controls={viewerControls}
              graph={reviewed.content.graph}
            />
            <PackageExploreValues
              scope="Internal"
              controls={internalControls}
              graph={reviewed.content.graph}
            />
            <Suspense fallback={<p role="status">Loading Stage details…</p>}>
              <StudioPlayerStageReview project={prepared} nodes={reviewed.content.graph.nodes} />
            </Suspense>
            <StudioPlayerImageReview project={prepared} />
            <StudioPlayerMediaReview project={prepared} />
            <StudioPlayerPropertyBindingReview project={prepared} model={model} />
            <PackagePhysics
              project={prepared}
              contract={reviewed.manifest.physics}
              startScenarioId={reviewed.content.options.physicsScenarioId}
              exposedScenarioIds={reviewed.content.exposedPhysicsScenarioIds}
            />
            <StudioPlayerPlaybackReview
              project={prepared}
              model={model}
              options={reviewed.content.options}
            />
            <StudioPlayerBehaviorReview graph={reviewed.content.graph} project={prepared} />
            <PackageData reviewed={reviewed} />
          </section>
        ) : !preparation ? (
          <fieldset
            ref={selectionRegion}
            disabled={busy}
            className="studio-player-export-selection"
            aria-label="Package selection"
            tabIndex={-1}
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
            <ChartPackageChoices graph={graph} selection={selection} onToggle={toggleChartObject} />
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
            {!!project.scenes.length && (
              <div className="studio-player-run-options">
                <Field title="Score start">
                  <select
                    value={scoreStart}
                    onChange={(event) => setScoreStart(event.currentTarget.value)}
                  >
                    <option value="">Start of selected scenes</option>
                    <optgroup label="Score scenes">
                      {project.scenes.map(({ id, name }) => (
                        <option key={id} value={`scene:${id}`}>
                          {name}
                        </option>
                      ))}
                    </optgroup>
                    {!!project.markers?.length && (
                      <optgroup label="Score markers">
                        {project.markers.map(({ id, name }) => (
                          <option key={id} value={`marker:${id}`}>
                            {name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </Field>
                {startSceneId && (
                  <Field title="Start frame">
                    <input
                      type="number"
                      min="0"
                      max={startScene ? startScene.frameCount - 1 : undefined}
                      step="1"
                      value={startFrame}
                      onChange={(event) => setStartFrame(event.currentTarget.value)}
                      required
                    />
                  </Field>
                )}
              </div>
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
            <PickList
              title="Additional model scenarios"
              items={(graph.simulation?.scenarios ?? [])
                .filter(({ id }) => id !== scenarioId)
                .map(({ id, name }) => ({ id, label: name }))}
              selected={selection.scenarioIds ?? []}
              onChange={(scenarioIds) => setSelection({ ...selection, scenarioIds })}
            />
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
                : activity === 'html'
                  ? 'Preparing offline HTML…'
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
                returnToSelection.current = true;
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
            <>
              <button
                ref={previewButton}
                type="button"
                disabled={busy}
                onClick={() => void preview()}
              >
                Open audience preview
              </button>
              <button
                type="button"
                title="Save one HTML file to open offline in a browser"
                disabled={busy}
                onClick={() => void exportPackage('html')}
              >
                Download HTML
              </button>
            </>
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
