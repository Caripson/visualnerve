import { presentationMessage } from './display-messages';
import { useI18n } from '../i18n';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Captions,
  Download,
  X,
  ListOrdered,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import { useEditor } from '../state/editor';
import type { Graph } from '../model/types';
import { simulationService } from '../simulation/service';
import { getStudioProject, type StudioExplainStep } from '../studio/document';
import { selectStudioExploreControls } from '../studio/explore-controls';
import { studioDevEnabled } from '../studio/feature';
import { StudioExploreControls } from '../studio/StudioExploreControls';
import { studioExploreReadout } from '../studio/StudioExploreReadout';
import {
  autoNumber,
  assignPresentationNumber,
  getPresentation,
  setPresentation,
} from './definition';
import { presentation, usePresentation } from './service';
import { VideoControls } from './VideoControls';
import { useVideoExport, videoExport, isVideoExporting } from './video-service';
import { explainSteps, presentationSteps, type PresentationStep } from './sequence';
import { StoryboardEditor } from './StoryboardEditor';
import { PlayerSubtitles } from './PlayerSubtitles';
import './presentation.css';
import { useCompactLayout } from '../hooks/useCompactLayout';

export { PresentationFeature } from './PresentationFeature';

function ExplainStepDetails({
  graph,
  step,
  paused,
}: {
  graph: Graph;
  step: PresentationStep;
  paused: boolean;
}) {
  useSyncExternalStore(
    simulationService.subscribe,
    simulationService.version,
    simulationService.version,
  );
  const run = simulationService.studioView(graph.diagram.id);
  const state = run?.state;
  const scenarioId = run?.options.scenarioId;
  const scenarioName =
    graph.simulation?.scenarios?.find(({ id }) => id === scenarioId)?.name ??
    run?.model.scenarios?.find(({ id }) => id === scenarioId)?.name ??
    'Base scenario';
  const position = state?.score.position;
  const scene = run?.project.scenes.find(({ id }) => id === position?.sceneId);
  const captions = useMemo(
    () => new Map(graph.nodes.map(({ id, title }) => [id, title])),
    [graph.nodes],
  );
  const explain = step.explain;
  if (!explain) return null;
  const experimentPaused =
    explain.pauseForExperiment &&
    paused &&
    (!!state || (!explain.score && !explain.exploreControlIds?.length));
  return (
    <div className="presentation-explain-details">
      {explain.instruction && (
        <p className="presentation-explain-instruction">{explain.instruction}</p>
      )}
      {experimentPaused && <p role="status">Experiment paused</p>}
      <div className="presentation-explain-options">
        {explain.view && <span>Saved {explain.view.mode.toUpperCase()} view</span>}
        {explain.score && (
          <span>{explain.score.mode === 'reset' ? 'Reset Score' : 'Continue Score'}</span>
        )}
      </div>
      {!!step.missingObjectCount && (
        <p role="status">
          {step.missingObjectCount === 1
            ? 'One referenced diagram object is missing.'
            : `${step.missingObjectCount} referenced diagram objects are missing.`}
        </p>
      )}
      {state && (
        <dl className="presentation-explain-values" aria-label="Live Studio values">
          <div>
            <dt>Scenario</dt>
            <dd>{scenarioName}</dd>
          </div>
          {position && (
            <div>
              <dt>Score frame</dt>
              <dd>
                {scene ? `${scene.name} · ` : ''}
                {position.frame}
              </dd>
            </div>
          )}
          <div>
            <dt>Simulation time</dt>
            <dd>{state.model.timeSeconds.toFixed(2)} s</dd>
          </div>
          <div>
            <dt>Queue</dt>
            <dd>{state.model.metrics.queue.current}</dd>
          </div>
          {step.nodeIds.map((id) => {
            const metric = state.model.nodes[id];
            return metric ? (
              <div key={id}>
                <dt>{captions.get(id) || metric.name}</dt>
                <dd>
                  {metric.queue.current} queued · {metric.completed} completed
                </dd>
              </div>
            ) : null;
          })}
        </dl>
      )}
    </div>
  );
}

function ExplainStepControls({
  graph,
  step,
  ready,
}: {
  graph: Graph;
  step: StudioExplainStep;
  ready: boolean;
}) {
  const run = useSyncExternalStore(simulationService.subscribe, () =>
    simulationService.studioView(graph.diagram.id),
  );
  const captured = run?.project;
  const controls = useMemo(() => {
    const project = captured ?? getStudioProject(graph);
    const byId = new Map(project?.exploreControls?.map((control) => [control.id, control]));
    return selectStudioExploreControls(byId, step.exploreControlIds ?? []);
  }, [captured, graph, step.exploreControlIds]);
  const state = run?.state;
  const ended = state?.status === 'completed' || state?.status === 'failed';
  const unavailable = controls.length < (step.exploreControlIds?.length ?? 0);
  const results = state
    ? studioExploreReadout(controls, run.model, state).facts.filter(
        ({ id }) => !controls.some((control) => control.id === id),
      )
    : [];
  return (
    <div className="presentation-explain-controls">
      {results.length > 0 && (
        <dl className="presentation-explain-values" aria-label="Experiment results">
          {results.map(({ id, label, value }) => (
            <div key={id}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <StudioExploreControls
        key={`${step.id}:${run?.id ?? 'waiting'}`}
        controls={controls}
        values={state?.explore?.values}
        resetRevision={run?.resetRevision}
        error={
          run?.error ??
          (unavailable
            ? 'Some selected controls are newer than this run. Stop the run and reopen this step.'
            : ready && state?.status === 'completed'
              ? 'Choose Replay to start this run again.'
              : ready && ended
                ? 'Restart Explain to start the experiment again.'
                : undefined)
        }
        disabled={
          !ready || !state || ended || !!state.behaviorFault || !!state.preview || !!run?.error
        }
        onChange={(controlId, value) =>
          run
            ? presentation.setExplainControl(step.id, run.id, {
                kind: 'explore-set',
                controlId,
                value,
              })
            : false
        }
      />
    </div>
  );
}

/** Optional player UI; graph and privacy lifecycle belong to its always-mounted controller. */
export function PresentationPlayerView() {
  const { t } = useI18n();
  const graph = useEditor((state) => state.graph);
  const player = usePresentation();
  const behaviorFault = useSyncExternalStore(simulationService.subscribe, () =>
    player.source === 'explain' && graph
      ? simulationService.studioView(graph.diagram.id)?.state?.behaviorFault
      : undefined,
  );
  const completedExplainRun = useSyncExternalStore(simulationService.subscribe, () => {
    if (player.source !== 'explain' || !graph) return false;
    const run = simulationService.studioView(graph.diagram.id);
    return run?.state?.status === 'completed' && !run.error;
  });
  const video = useVideoExport();
  const exporting = isVideoExporting();
  const [ordering, setOrdering] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const compact = useCompactLayout();
  const minimized = player.minimized && player.total > 0 && !exporting;
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = layer.current;
    const canvas = element?.parentElement;
    if (!element || !canvas || !minimized || !player.open) return;
    const playerElement = element.querySelector('.presentation-player');
    const captions = element.querySelector('.presentation-subtitles-overlay');
    const position = () => {
      const top = (captions ?? playerElement ?? element).getBoundingClientRect().top;
      const clearance = canvas.getBoundingClientRect().bottom - top + 12;
      canvas.style.setProperty('--presentation-controls-offset', `${clearance}px`);
    };
    position();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position);
    observer?.observe(element);
    observer?.observe(canvas);
    if (playerElement) observer?.observe(playerElement);
    if (captions) observer?.observe(captions);
    window.addEventListener('resize', position);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', position);
      canvas.style.removeProperty('--presentation-controls-offset');
    };
  }, [minimized, player.open, player.diagramId, player.subtitles, player.narration, player.source]);
  useEffect(
    () => setPage((previous) => Math.min(previous, Math.max(0, Math.ceil(player.total / 25) - 1))),
    [player.total],
  );

  if (!graph || !player.open || graph.diagram.id !== player.diagramId) return null;
  const definition = getPresentation(graph);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const source = exporting ? video.source : player.source;
  const explain = source === 'explain';
  const steps = presentationSteps(graph, source);
  const current = steps[exporting ? video.nodeIndex : player.index];
  const total = exporting ? video.total : player.total;
  const status =
    completedExplainRun && (player.status === 'playing' || player.status === 'paused')
      ? 'ended'
      : player.status;
  const running = ['loading', 'moving', 'playing'].includes(status);
  const run = async (action: () => unknown) => {
    try {
      setError('');
      await action();
    } catch (error) {
      setError((error as Error).message);
    }
  };
  const number = (selected = false) => {
    void run(() => {
      useEditor
        .getState()
        .command('Number walkthrough nodes', (current) =>
          autoNumber(current, selected ? useEditor.getState().selectedNodes : undefined),
        );
      setPage(0);
    });
  };
  const changeTiming = (key: 'secondsPerNode' | 'transitionMs', value: number) =>
    run(() =>
      useEditor
        .getState()
        .command('Walkthrough timing', (current) =>
          setPresentation(current, { ...getPresentation(current), [key]: value }),
        ),
    );
  return (
    <div className="presentation-layer" ref={layer}>
      <section
        className="presentation-player"
        aria-label={t('presentation.playerRegion')}
        data-status={behaviorFault ? 'paused' : status}
        data-minimized={minimized}
      >
        <div className="presentation-heading">
          <ListOrdered size={16} />
          <strong>
            {explain
              ? 'Explain'
              : compact
                ? t('presentation.walkthroughCompactTitle')
                : t('presentation.walkthroughTitle')}
          </strong>
          <span>
            {total
              ? t('presentation.stepCounter', {
                  current: (exporting ? Math.max(0, video.nodeIndex) : player.index) + 1,
                  total,
                })
              : explain
                ? 'No Explain steps'
                : source === 'storyboard'
                  ? t('presentation.noScenes')
                  : t('presentation.noNumberedNodes')}
          </span>
          {player.total > 0 && !exporting && (
            <button
              className="icon-button"
              aria-label={
                minimized ? t('presentation.expandPlayer') : t('presentation.minimizePlayer')
              }
              aria-expanded={!minimized}
              title={minimized ? t('presentation.expandPlayer') : t('presentation.minimizePlayer')}
              onClick={() => presentation.options({ minimized: !minimized })}
            >
              {minimized ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          )}
          <button
            className="icon-button"
            aria-label={t('presentation.closePlayer')}
            onClick={() => {
              videoExport.cancel();
              presentation.close();
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div
          className="presentation-order-actions presentation-secondary"
          aria-label={t('presentation.walkthroughSource')}
        >
          <button
            disabled={exporting}
            aria-pressed={source === 'nodes'}
            onClick={() => void run(() => presentation.open('nodes'))}
          >
            {t('presentation.numberedNodesSource')}
          </button>
          <button
            disabled={exporting}
            aria-pressed={source === 'storyboard'}
            onClick={() => void run(() => presentation.open('storyboard'))}
          >
            {t('presentation.storyboardSource')}
          </button>
          {(explain || (studioDevEnabled && explainSteps(graph).length > 0)) && (
            <button
              disabled={exporting}
              aria-pressed={explain}
              onClick={() => void run(() => presentation.open('explain'))}
            >
              Explain
            </button>
          )}
        </div>
        <div className="presentation-current" title={current?.name}>
          <strong>
            {current?.name ??
              (explain
                ? 'Create a step in Studio Explain.'
                : source === 'storyboard'
                  ? t('presentation.createStoryboardHint')
                  : t('presentation.chooseOrderHint'))}
          </strong>
        </div>
        {explain && current && (
          <ExplainStepDetails graph={graph} step={current} paused={status === 'paused'} />
        )}
        {!explain && !minimized && player.subtitles && current?.narration && (
          <div className="presentation-subtitle" aria-label={t('presentation.subtitlesRegion')}>
            {current.narration}
          </div>
        )}
        <fieldset className="presentation-control-fieldset" disabled={exporting || !!behaviorFault}>
          <div className="presentation-controls">
            <button
              aria-label={explain ? 'Previous Explain step' : t('presentation.rewindAction')}
              disabled={!player.total || player.index <= 0}
              onClick={() => void run(() => presentation.skip(-1))}
            >
              <SkipBack size={18} />
            </button>
            <button
              className="primary"
              aria-label={
                running
                  ? t('presentation.pauseAction')
                  : explain && status === 'ended'
                    ? t('presentation.replay')
                    : t('presentation.playAction')
              }
              disabled={!player.total}
              onClick={() => void run(() => (running ? presentation.pause() : presentation.play()))}
            >
              {running ? (
                <Pause size={18} aria-hidden="true" />
              ) : (
                <Play size={18} aria-hidden="true" />
              )}
              <span>
                {running
                  ? t('presentation.pause')
                  : status === 'ended'
                    ? t('presentation.replay')
                    : t('presentation.play')}
              </span>
            </button>
            <button
              aria-label={explain ? 'Next Explain step' : t('presentation.forwardAction')}
              disabled={!player.total || player.index + 1 >= player.total}
              onClick={() => void run(() => presentation.skip(1))}
            >
              <SkipForward size={18} />
            </button>
            {explain && (
              <button
                aria-label="Restart Explain"
                title="Restart Explain"
                disabled={!player.total}
                onClick={() => void run(() => presentation.restart())}
              >
                <RotateCcw size={16} />
              </button>
            )}
            {!explain && (
              <>
                <button
                  aria-label={t('presentation.audioToggle')}
                  title={t('presentation.audioToggleHint')}
                  aria-pressed={player.audio}
                  onClick={() => presentation.options({ audio: !player.audio })}
                >
                  {player.audio ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>
                <button
                  aria-label={t('presentation.subtitlesToggle')}
                  title={t('presentation.subtitlesToggleHint')}
                  aria-pressed={player.subtitles}
                  onClick={() => presentation.options({ subtitles: !player.subtitles })}
                >
                  <Captions size={18} />
                </button>
                <button
                  className="presentation-secondary"
                  aria-label={t('presentation.preloadAction')}
                  title={t('presentation.preloadHint')}
                  aria-pressed={player.preload}
                  disabled={!player.total}
                  onClick={() =>
                    void run(() =>
                      player.preload
                        ? presentation.options({ preload: false })
                        : presentation.preload(),
                    )
                  }
                >
                  <Download size={16} />
                  <span>{t('presentation.preload')}</span>
                </button>
                <button
                  className="presentation-secondary"
                  aria-expanded={ordering}
                  onClick={() => setOrdering(!ordering)}
                >
                  {t('presentation.orderTab')}
                </button>
              </>
            )}
          </div>
        </fieldset>
        {explain && current && (
          <label className="presentation-explain-jump">
            Jump to Explain step
            <select
              value={current.id}
              disabled={!!behaviorFault}
              onChange={(event) => void run(() => presentation.seekStep(event.currentTarget.value))}
            >
              {steps.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {explain && !!current?.explain?.exploreControlIds?.length && (
          <ExplainStepControls
            graph={graph}
            step={current.explain}
            ready={player.status === 'playing' || player.status === 'paused'}
          />
        )}
        {!explain && <VideoControls disabled={!player.total} />}
        {!explain && (player.audio || player.preload) && (
          <small className="muted presentation-secondary">{t('presentation.localVoiceHint')}</small>
        )}
        {!explain &&
          (player.message.startsWith('Preload ') ||
            (player.status === 'loading' && player.audio)) && (
            <div className="presentation-preparation">
              <span>
                {player.message.startsWith('Preload ')
                  ? t('presentation.preloadPercent', { percent: Math.floor(player.progress * 100) })
                  : t('presentation.voicePreparation')}
              </span>
              <progress
                aria-label={
                  player.message.startsWith('Preload ')
                    ? t('presentation.preloadProgress')
                    : t('presentation.preparationProgress')
                }
                max="1"
                value={
                  player.message.startsWith('Preload ') || player.progress > 0
                    ? player.progress
                    : undefined
                }
              />
            </div>
          )}
        {behaviorFault && (
          <p className="presentation-message" role="status">
            Paused on Behavior fault
          </p>
        )}
        {!behaviorFault && (error || player.message) && (
          <p
            className="presentation-message"
            role={error || player.status === 'error' ? 'alert' : 'status'}
          >
            {presentationMessage(error || player.message, t)}
          </p>
        )}
        {source === 'storyboard' && (ordering || !player.total) && (
          <StoryboardEditor disabled={exporting} />
        )}
        {!exporting && source === 'nodes' && (ordering || !player.total) && (
          <div className="presentation-order">
            <div className="presentation-order-actions">
              <button onClick={() => number()}>{t('presentation.numberAllAction')}</button>
              <button
                disabled={!useEditor.getState().selectedNodes.length}
                onClick={() => number(true)}
              >
                {t('presentation.numberSelectionAction')}
              </button>
              <button
                disabled={!player.total}
                onClick={() =>
                  useEditor
                    .getState()
                    .command('Clear walkthrough', (current) =>
                      setPresentation(current, { ...getPresentation(current), nodeIds: [] }),
                    )
                }
              >
                {t('presentation.clear')}
              </button>
            </div>
            <div className="presentation-timing">
              <label>
                {t('presentation.secondsPerNode')}
                <input
                  aria-label={t('presentation.secondsPerNode')}
                  type="number"
                  min="2"
                  max="600"
                  key={`seconds:${definition.secondsPerNode}`}
                  defaultValue={definition.secondsPerNode}
                  onBlur={(event) =>
                    void changeTiming('secondsPerNode', Number(event.target.value))
                  }
                />
              </label>
              <label>
                {t('presentation.cameraMovementField')}
                <input
                  aria-label={t('presentation.cameraMovementAria')}
                  type="number"
                  min="0"
                  max="10000"
                  key={`transition:${definition.transitionMs}`}
                  defaultValue={definition.transitionMs}
                  onBlur={(event) => void changeTiming('transitionMs', Number(event.target.value))}
                />
              </label>
            </div>
            <small className="muted">{t('presentation.audioAdvanceHint')}</small>
            <ol start={page * 25 + 1}>
              {definition.nodeIds.slice(page * 25, page * 25 + 25).map((id, offset) => (
                <li key={id}>
                  <span>{byId.get(id)?.title}</span>
                  <button
                    aria-label={t('presentation.moveEarlier', { title: byId.get(id)?.title ?? '' })}
                    disabled={page * 25 + offset === 0}
                    onClick={() =>
                      useEditor
                        .getState()
                        .command('Reorder walkthrough', (current) =>
                          assignPresentationNumber(current, id, page * 25 + offset),
                        )
                    }
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    aria-label={t('presentation.moveLater', { title: byId.get(id)?.title ?? '' })}
                    disabled={page * 25 + offset + 1 >= player.total}
                    onClick={() =>
                      useEditor
                        .getState()
                        .command('Reorder walkthrough', (current) =>
                          assignPresentationNumber(current, id, page * 25 + offset + 2),
                        )
                    }
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    aria-label={t('presentation.removeStep', { title: byId.get(id)?.title ?? '' })}
                    onClick={() =>
                      useEditor
                        .getState()
                        .command('Remove walkthrough node', (current) =>
                          assignPresentationNumber(current, id, null),
                        )
                    }
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ol>
            {definition.nodeIds.length > 25 && (
              <div className="presentation-order-actions">
                <button disabled={!page} onClick={() => setPage(page - 1)}>
                  {t('presentation.previousPage')}
                </button>
                <span>
                  {t('presentation.orderPageCounter', {
                    current: page + 1,
                    total: Math.ceil(definition.nodeIds.length / 25),
                  })}
                </span>
                <button
                  disabled={(page + 1) * 25 >= definition.nodeIds.length}
                  onClick={() => setPage(page + 1)}
                >
                  {t('presentation.nextPage')}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
      {!explain && minimized && player.subtitles && current?.narration && (
        <PlayerSubtitles
          narration={current.narration}
          stepId={current.id}
          status={player.status}
          getPlaybackTime={presentation.getPlaybackTime}
        />
      )}
    </div>
  );
}
