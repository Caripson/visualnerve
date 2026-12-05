import { useI18n } from '../i18n';
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useCompactLayout } from '../hooks/useCompactLayout';
import { useEditor } from '../state/editor';
import { workspace } from '../storage/workspace';
import { getSpatialView } from '../spatial/types';
import { behaviorsEnabled } from '../behaviors/feature';
import { getBehaviorLibrary } from '../behaviors/document';
import { behaviorTrust, canRunBehavior } from '../behaviors/trust';
import { collaborationPermissions } from '../collaboration/access';
import { captureSimulationBehaviors } from './behaviors';
import { setSimulationModel } from './document';
import { simulationService } from './service';
import { useSimulationCanvasLifecycle } from './useSimulationCanvasLifecycle';
import { SimulationModelDialogs } from './SimulationModelDialogs';
import { SimulationDesktopPanel } from './SimulationDesktopPanel';
import { ScenarioControls } from './ScenarioControls';
import { cloneScenario } from './scenario-patch';
import type { SimulationSpeed } from './protocol';
import {
  SimulationActions,
  SimulationDock,
  SimulationRunSettings,
  SimulationStopActions,
} from './SimulationControls';
import { simulationSetupEvent, simulationAssumptionsEvent } from './setup-event';
import { SimulationUIActions, type SimulationUIAction } from './ui-action';
import './simulation.css';

const MetricsDashboard = lazy(() =>
  import('./MetricsDashboard').then((module) => ({ default: module.MetricsDashboard })),
);
const SimulationWorkbench = lazy(() =>
  import('./SimulationWorkbench').then((module) => ({ default: module.SimulationWorkbench })),
);

const SimulationResults = lazy(() =>
  import('./SimulationResults').then((module) => ({ default: module.SimulationResults })),
);

export { simulationTime } from './SimulationControls';
export function SimulationFeature() {
  const { t } = useI18n();
  const graph = useEditor((state) => state.graph);
  const panelCollapsed = useEditor((state) => state.simulationPanelCollapsed);
  useSyncExternalStore(behaviorTrust.subscribe, behaviorTrust.getState);
  const {
    view,
    resultsView,
    topologyChanged,
    error: topologyError,
  } = useSimulationCanvasLifecycle(
    graph?.simulation ? graph.diagram.id : undefined,
    graph?.simulation,
  );
  const compact = useCompactLayout();
  const [settings, setSettings] = useState(false);
  const [details, setDetails] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(true);
  const [setup, setSetup] = useState(false);
  const offeredSetup = useRef(new Set<string>());
  const [scenarioId, setScenarioId] = useState('');
  const [speed, setSpeed] = useState<SimulationSpeed>(10);
  const [duration, setDuration] = useState(86400);
  const [seed, setSeed] = useState(42);
  const [untilComplete, setUntilComplete] = useState(false);
  const [error, setError] = useState('');
  const [busy, setCommandBusy] = useState(false);
  const [pacingBusy, setPacingBusy] = useState(false);
  const [, setControlsRevision] = useState(0);
  const [runs, setRuns] = useState<Awaited<ReturnType<typeof simulationService.list>>>([]);
  const uiActions = useMemo(
    () =>
      new SimulationUIActions(
        () => workspace.repo.db,
        () => useEditor.getState().graph?.diagram.id,
      ),
    [],
  );
  useLayoutEffect(() => {
    const unmount = uiActions.mount();
    // Observe intermediate navigation/lock states even if React batches a same-ID reopen.
    const unsubscribe = useEditor.subscribe(() => {
      const previous = uiActions.revision;
      uiActions.observeDiagram();
      if (uiActions.revision !== previous) {
        setControlsRevision(uiActions.revision);
        setPacingBusy(false);
      }
    });
    return () => {
      unsubscribe();
      unmount();
    };
  }, [uiActions]);
  const sameModel = useMemo(
    () => !view || JSON.stringify(graph?.simulation) === JSON.stringify(view.run.model),
    [graph?.simulation, view?.run.model],
  );
  useEffect(() => {
    setSettings(false);
    setScenarioId('');
    setError('');
    setCommandBusy(false);
    setPacingBusy(false);
    setRuns([]);
    setDetails(false);
    setMetricsOpen(true);
    setSetup(false);
    setUntilComplete(false);
    if (graph?.simulation) {
      setDuration(graph.simulation.defaults.durationSeconds);
      setSeed(graph.simulation.defaults.seed);
    }
  }, [graph?.diagram.id]);
  useEffect(() => {
    if (!graph?.simulation || !uiActions.isCurrent(graph.diagram.id)) return;
    const empty = graph.simulation.nodes.length === 0;
    if (empty && !offeredSetup.current.has(graph.diagram.id)) {
      offeredSetup.current.add(graph.diagram.id);
      setSetup(true);
    }
    const openSetup = () => {
      if (!useEditor.getState().graph?.simulation?.nodes.length) setSetup(true);
    };
    const openAssumptions = () => setSettings(true);
    window.addEventListener(simulationSetupEvent, openSetup);
    window.addEventListener(simulationAssumptionsEvent, openAssumptions);
    return () => {
      window.removeEventListener(simulationSetupEvent, openSetup);
      window.removeEventListener(simulationAssumptionsEvent, openAssumptions);
    };
  }, [graph?.diagram.id, graph?.simulation?.nodes.length]);
  useEffect(() => {
    if (!graph?.simulation || !uiActions.isCurrent(graph.diagram.id)) return;
    const action = uiActions.begin(graph.diagram.id, 'read');
    void (async () => {
      await action.check();
      const saved = await simulationService.list(graph.diagram.id);
      await action.check();
      setRuns(saved);
    })()
      .catch((failure) => {
        if (action.isCurrent()) setError((failure as Error).message);
      })
      .finally(action.dispose);
    return action.dispose;
  }, [graph?.diagram.id, resultsView?.run.status, resultsView?.run.id]);
  if (!graph?.simulation || graph.diagram.type !== 'process-simulator') return null;
  const diagramId = graph.diagram.id;
  const model = graph.simulation;
  const library = getBehaviorLibrary(graph);
  const overrides = model.scenarios.find(({ id }) => id === scenarioId)?.overrides.behaviors;
  const enabledDefinitionIds = new Set(
    library.bindings
      .filter((binding) =>
        overrides && Object.hasOwn(overrides, binding.id)
          ? (overrides[binding.id].enabled ?? binding.enabled)
          : binding.enabled,
      )
      .map((binding) => binding.definitionId),
  );
  const collaborationRole = collaborationPermissions.role(diagramId);
  const behaviorNotice =
    behaviorsEnabled && enabledDefinitionIds.size > 0
      ? collaborationRole
        ? 'Simulation skips Behaviors during live collaboration.'
        : library.definitions.some(
              (definition) =>
                enabledDefinitionIds.has(definition.id) &&
                !!definition.source &&
                !canRunBehavior(diagramId, definition),
            )
          ? 'Simulation skips saved Behavior sources until you review and allow them in the Behavior library.'
          : ''
      : '';
  const visibleError = error || topologyError;
  const active = view?.run.status === 'running' || view?.run.status === 'paused';
  const paused = view?.run.status === 'paused';
  const sameRunSettings =
    !view ||
    ((view.run.options.scenarioId ?? '') === scenarioId &&
      view.run.options.seed === seed &&
      view.run.options.durationSeconds === duration &&
      !!view.run.options.untilComplete === untilComplete);
  const canResume = paused && view?.replayTimeSeconds === undefined && sameModel && sameRunSettings;
  const reserveSlots =
    behaviorsEnabled && !collaborationRole && active && view?.replayTimeSeconds === undefined
      ? Object.entries(view?.state?.reserveSlots ?? {})
      : [];
  const revision = uiActions.revision;
  const changeControls = (change: () => void) => {
    if (!uiActions.isCurrent(graph.diagram.id, revision)) return false;
    uiActions.cancelPending();
    // Selecting the same value can make every assumption setter a React no-op.
    // The rendered callbacks must still receive the newly invalidated revision.
    setControlsRevision(uiActions.revision);
    setCommandBusy(false);
    change();
    return true;
  };
  async function perform(
    action: (job: SimulationUIAction) => Promise<unknown>,
    actionRevision = revision,
    kind: 'command' | 'pacing' = 'command',
  ) {
    if (!uiActions.isCurrent(diagramId, actionRevision)) return;
    const job = uiActions.begin(diagramId, kind);
    const setBusy = kind === 'pacing' ? setPacingBusy : setCommandBusy;
    setError('');
    setBusy(true);
    try {
      await job.check();
      await action(job);
      await job.check();
    } catch (failure) {
      if (job.isCurrent()) setError((failure as Error).message);
    } finally {
      if (job.isCurrent()) setBusy(false);
      job.dispose();
    }
  }
  const play = () =>
    perform(async (job) => {
      if (!useEditor.getState().graph?.simulation?.nodes.length) {
        setSetup(true);
        return;
      }
      await workspace.settled();
      await job.check();
      const saved = useEditor.getState().graph!;
      const savedId = saved.diagram.id;
      const behaviors =
        behaviorsEnabled && !collaborationPermissions.role(savedId)
          ? captureSimulationBehaviors(
              saved,
              (definition) => canRunBehavior(savedId, definition),
              scenarioId || undefined,
            )
          : undefined;
      if (
        canResume &&
        view &&
        JSON.stringify(saved.simulation) === JSON.stringify(view.run.model) &&
        JSON.stringify(behaviors?.definitions) ===
          JSON.stringify(view.run.options.behaviors?.definitions) &&
        JSON.stringify(behaviors?.bindings) === JSON.stringify(view.run.options.behaviors?.bindings)
      ) {
        await simulationService.control(view.run.id, 'resume', {
          origin: 'ui',
          beforeWrite: job.check,
        });
        return;
      }
      if (active && view) {
        await simulationService.control(view.run.id, 'stop', {
          origin: 'ui',
          beforeWrite: job.check,
        });
        await job.check();
      }
      await simulationService.start(saved.diagram.id, saved.simulation!, {
        durationSeconds: duration,
        seed,
        scenarioId: scenarioId || undefined,
        untilComplete,
        speed,
        animated: speed !== 'max',
        origin: 'ui',
        beforeWrite: job.check,
        ...(behaviors ? { behaviors } : {}),
      });
    });
  const createScenario = () => {
    if (!changeControls(() => {})) return;
    const name = window
      .prompt(
        t('simulator.scenario.scenarioName'),
        `Scenario ${String.fromCharCode(65 + model.scenarios.length)}`,
      )
      ?.trim();
    if (!name) return;
    const id = crypto.randomUUID();
    useEditor.getState().command('Create simulation scenario', (current) =>
      setSimulationModel(current, {
        ...current.simulation!,
        scenarios: [
          ...current.simulation!.scenarios,
          cloneScenario(current.simulation!, scenarioId, name, id),
        ],
      }),
    );
    setScenarioId(id);
  };
  const actions = {
    busy,
    pacingBusy,
    active,
    paused,
    canResume,
    hasRun: !!view,
    play,
    pause: () =>
      view &&
      void perform((job) =>
        simulationService.control(view.run.id, 'pause', { origin: 'ui', beforeWrite: job.check }),
      ),
    stop: () => {
      if (!view || !uiActions.isCurrent(diagramId, revision)) return;
      uiActions.cancelPending('pacing');
      setPacingBusy(false);
      void perform((job) =>
        simulationService.control(view.run.id, 'stop', { origin: 'ui', beforeWrite: job.check }),
      );
    },
    reset: () =>
      view &&
      void perform((job) =>
        simulationService.control(view.run.id, 'reset', { origin: 'ui', beforeWrite: job.check }),
      ),
  };
  const runSettings = (
    <SimulationRunSettings
      model={model}
      speed={speed}
      setSpeed={(next) => {
        if (!changeControls(() => setSpeed(next))) return;
        if (view && active)
          void perform(
            (job) => simulationService.setSpeed(view.run.id, next, job.check, job.assertCurrent),
            uiActions.revision,
            'pacing',
          );
      }}
      duration={duration}
      setDuration={(next) => changeControls(() => setDuration(next))}
      seed={seed}
      setSeed={(next) => changeControls(() => setSeed(next))}
      untilComplete={untilComplete}
      setUntilComplete={(next) => changeControls(() => setUntilComplete(next))}
      scenarioId={scenarioId}
      setScenarioId={(next) => changeControls(() => setScenarioId(next))}
      createScenario={createScenario}
      configure={() => {
        changeControls(() => {
          setDetails(false);
          setSettings(true);
        });
      }}
    />
  );
  const notices = (
    <>
      {getSpatialView(graph).mode === '3d' && (
        <p className="simulation-notice">
          {t('simulator.feature.use2dViewToSeeLiveParticlesQueuesAndCapacityUnitsMetrics')}
        </p>
      )}
      {topologyChanged && (
        <p className="simulation-notice" role="status">
          {t('simulator.feature.theProcessStructureHasChangedThePreviousRunIsKeptInResults')}
        </p>
      )}
      {view && (!sameModel || !sameRunSettings) && (
        <p className="simulation-notice">
          {t('simulator.feature.theAssumptionsHaveChangedPlayStartsANewRunTheDisplayedMetrics')}
        </p>
      )}
      {behaviorNotice && (
        <p className="simulation-notice" role="status">
          {behaviorNotice}
        </p>
      )}
      {view && reserveSlots.length > 0 && (
        <div className="simulation-row" aria-label="Reserve slots">
          {reserveSlots.map(([nodeId, slot]) => {
            const name = view.run.model.nodes.find((node) => node.id === nodeId)?.name ?? nodeId;
            return slot.status === 'closing' ? (
              <span key={nodeId} role="status">
                Closing reserve slot for {name} after the current item
              </span>
            ) : (
              <button
                type="button"
                key={nodeId}
                disabled={busy}
                onClick={() =>
                  void perform((job) =>
                    simulationService.closeReserveSlot(view.run.id, nodeId, job.check),
                  )
                }
              >
                Close reserve slot for {name}
              </button>
            );
          })}
        </div>
      )}
      {(visibleError || view?.run.error || view?.state?.message) && (
        <p role="alert" className="error-notice">
          {visibleError || view?.run.error || view?.state?.message}
        </p>
      )}
    </>
  );
  const metrics = view?.state && (
    <Suspense
      fallback={
        <p className="simulation-notice" role="status">
          {t('simulator.feature.loadingMetrics')}
        </p>
      }
    >
      <MetricsDashboard state={view.state} currency={view.run.model.currency} compact={compact} />
    </Suspense>
  );
  const results = (
    <Suspense
      fallback={
        <p className="simulation-notice" role="status">
          {t('simulator.feature.loadingReplayAndComparisonControls')}
        </p>
      }
    >
      <SimulationResults
        key={graph.diagram.id}
        model={model}
        view={resultsView}
        runs={runs}
        busy={busy}
        perform={perform}
        compact={compact}
      />
    </Suspense>
  );
  return (
    <section
      className={`simulation-feature${compact ? ' simulation-feature-compact' : panelCollapsed ? ' simulation-feature-collapsed' : ''}`}
      aria-label={t('simulator.feature.processSimulator')}
    >
      {compact ? (
        <>
          <SimulationDock
            {...actions}
            seconds={view?.state?.timeSeconds ?? 0}
            status={view?.run.status ?? 'ready'}
            openDetails={() => changeControls(() => setDetails(true))}
          />
          {!details && topologyChanged && (
            <p className="simulation-notice" role="status">
              {t('simulator.feature.processStructureChangedPreviousRunKeptInResultsPlayToRunThe')}
            </p>
          )}
          {!details && (visibleError || view?.run.error || view?.state?.message) && (
            <p role="alert" className="simulation-dock-error">
              {visibleError || view?.run.error || view?.state?.message}
            </p>
          )}
          {details && (
            <Suspense
              fallback={
                <p className="simulation-notice" role="status">
                  {t('simulator.feature.loadingDetails')}
                </p>
              }
            >
              <SimulationWorkbench
                close={() => changeControls(() => setDetails(false))}
                busy={busy || pacingBusy}
                play={play}
                runSettings={
                  <>
                    <div className="simulation-run-settings">{runSettings}</div>
                    <ScenarioControls
                      graph={graph}
                      id={scenarioId}
                      select={(next) => changeControls(() => setScenarioId(next))}
                    />
                  </>
                }
                metrics={metrics}
                results={results}
                notices={notices}
                stopActions={<SimulationStopActions {...actions} />}
              />
            </Suspense>
          )}
        </>
      ) : (
        <SimulationDesktopPanel
          collapsed={panelCollapsed}
          toggle={() =>
            useEditor.setState((state) => ({
              simulationPanelCollapsed: !state.simulationPanelCollapsed,
            }))
          }
          playback={<SimulationActions {...actions} condensed={panelCollapsed} />}
          seconds={view?.state?.timeSeconds ?? 0}
          status={view?.run.status ?? 'ready'}
          runSettings={runSettings}
          notices={notices}
          metricsToggle={
            view?.state && (
              <button
                aria-label={t(
                  metricsOpen ? 'simulator.run.metrics.hide' : 'simulator.run.metrics.show',
                )}
                aria-pressed={metricsOpen}
                title={t('simulator.feature.showOrHideLiveMetricsToGiveTheProcessCanvasMoreSpace')}
                onClick={() => setMetricsOpen((open) => !open)}
              >
                {t('simulator.feature.metrics')}
              </button>
            )
          }
        >
          <ScenarioControls
            graph={graph}
            id={scenarioId}
            select={(next) => changeControls(() => setScenarioId(next))}
          />
          {metricsOpen && metrics}
          {results}
        </SimulationDesktopPanel>
      )}
      {settings && (
        <SimulationModelDialogs
          kind="settings"
          graph={graph}
          scenarioId={scenarioId || undefined}
          close={() => changeControls(() => setSettings(false))}
        />
      )}
      {setup && graph.simulation.nodes.length === 0 && (
        <SimulationModelDialogs
          kind="setup"
          graph={graph}
          close={() => changeControls(() => setSetup(false))}
          created={(options) => {
            setDuration(options.durationSeconds);
            setSeed(graph.simulation!.defaults.seed);
            setUntilComplete(options.untilComplete);
            useEditor.setState((state) => ({ viewportRequest: state.viewportRequest + 1 }));
          }}
        />
      )}
    </section>
  );
}
