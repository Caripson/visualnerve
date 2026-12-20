import { useStageWaitInput } from '../stage-wait-input';
import { Pause, Play, RotateCcw, SkipBack, SkipForward, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { BehaviorSourceCode } from '../../behaviors/BehaviorSource';
import type { BehaviorSource } from '../../behaviors/source-tools';
import { PresentationPlayer } from '../../presentation/runtime';
import type { PresentationStep } from '../../presentation/sequence';
import { NarrationClipStore } from '../../presentation/speech/clip-store';
import type { StudioBehaviorFault } from '../behavior-runtime';
import type { StudioProjectV1 } from '../document';
import { projectStudioMedia } from '../media-projection';
import { StudioExploreControls } from '../StudioExploreControls';
import { StudioExploreReadout, studioExploreReadout } from '../StudioExploreReadout';
import { StudioTrackControls } from '../StudioTrackControls';
import { StudioMediaScope, StudioMediaStatus, StudioScoreAudio } from '../StudioMediaPlayback';
import { studioScoreTicksPerSecond } from '../score-runtime';
import { scoreCueLabels, scoreInputLabel } from '../score-cue-labels';
import { studioKeyWarning, studioPointerWarning } from '../../simulation/studio-input-limits';
import { useStageKeyboard } from '../stage-keyboard';
import { useStageFields } from '../stage-fields';
import { studioPanoramaRoute } from '../panorama';
import { studioStagePointers } from '../stage-pointer';
import { studioPlayerStartPosition } from './document';
import type { OpenedStudioPlayerPackage } from './package';
import { PlayerCharts, PlayerStage } from './PlayerStage';
import { StudioPlayerRuntime, type PlayerRunSelection } from './runtime';
import './player.css';

const noAudio = () => {};
const disabledAudio = async (): Promise<never> => {
  throw new Error('Audio narration is unavailable in this player.');
};
const statusNames = {
  paused: 'Paused',
  running: 'Playing',
  completed: 'Completed',
  failed: 'Failed',
} as const;

function PlayerBehaviorFault({
  fault,
  project,
  source,
}: {
  fault: StudioBehaviorFault;
  project: StudioProjectV1;
  source?: BehaviorSource;
}) {
  const [inspect, setInspect] = useState(false);
  const { event, name, line, column } = fault;
  const location = useMemo(() => ({ line, column }), [line, column]);
  const scene = project.scenes.find(({ id }) => id === event.sceneId)?.name ?? event.sceneId;
  const sprite =
    'spriteId' in event
      ? (project.sprites.find(({ id }) => id === event.spriteId)?.name ?? event.spriteId)
      : undefined;
  const prefix = `${name} (${line}:${column}): `;
  const message = fault.message.startsWith(prefix)
    ? fault.message.slice(prefix.length)
    : fault.message;
  return (
    <section
      className="standalone-player-source standalone-player-behavior-fault"
      aria-label="Behavior fault"
    >
      <div role="alert">
        <p>
          <strong>{name}</strong> · Line {line}, column {column}
        </p>
        <p className="standalone-player-error">{message}</p>
      </div>
      <p>
        {scene} · Frame {event.frame}
        {sprite && ` · ${sprite}`} · Tick {event.tick}
      </p>
      <p>
        Event <code>{event.kind}</code> · Attachment <code>{fault.instanceId}</code>
      </p>
      {source && (
        <details onToggle={(change) => setInspect(change.currentTarget.open)}>
          <summary>Inspect fault source</summary>
          {inspect && <BehaviorSourceCode source={source} location={location} />}
        </details>
      )}
    </section>
  );
}

function PlayerSession({
  content,
  identity,
  runtime,
}: OpenedStudioPlayerPackage & {
  runtime: StudioPlayerRuntime;
}) {
  const { graph, options } = content;
  const { project } = runtime;
  const canPlayFree = !!(project.scenes.length || project.exploreControls?.length);
  const [focus, setFocus] = useState<PresentationStep>();
  const [selection, setSelection] = useState<PlayerRunSelection>({});
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<'free' | 'explain'>(canPlayFree ? 'free' : 'explain');
  const sourceListSummary = useRef<HTMLElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const playbackControls = useRef<HTMLDivElement>(null);
  const explainStepPicker = useRef<HTMLSelectElement>(null);
  const focusPlayAfterStop = useRef(false);
  const presentation = useMemo(
    () =>
      new PresentationPlayer({
        graph: () => graph,
        voice: disabledAudio,
        prepare: disabledAudio,
        preloadVoice: disabledAudio,
        clipStore: () =>
          new NarrationClipStore({
            origin: 'https://player.invalid',
            memoryBytes: 0,
            spillBytes: 0,
          }),
        focus: async () => {},
        focusStep: async (step, signal) => {
          signal.throwIfAborted();
          setFocus(step);
        },
        cancelCamera: noAudio,
        releaseHighlight: () => setFocus(undefined),
        explainHost: () => runtime.explainHost,
        narration: {
          unlock: async () => {},
          play: async () => 0,
          pause: noAudio,
          resume: noAudio,
          stop: noAudio,
          dispose: noAudio,
        },
      }),
    [graph, runtime],
  );
  const player = useSyncExternalStore(presentation.subscribe, presentation.getState);
  const state = useSyncExternalStore(runtime.subscribe, runtime.getState);
  const trustNeeded = runtime.sources.some(({ id }) => !state.approved.has(id));
  useEffect(
    () => () => {
      presentation.close();
      runtime.clear();
    },
    [presentation, runtime],
  );
  useEffect(() => {
    if (!canPlayFree && !trustNeeded && !presentation.getState().open) {
      presentation.open('explain');
    }
  }, [canPlayFree, presentation, trustNeeded]);

  const live = state.live;
  const hasStageCanvas =
    !!live?.score.inputWait ||
    project.stageFrame !== undefined ||
    project.sprites.length > 0 ||
    !!live?.behaviors?.drawings?.length ||
    !!live?.behaviors?.runtimeSprites?.length ||
    !!live?.behaviors?.inactivity ||
    !!live?.behaviors?.observeKeyActivity ||
    !!live?.behaviors?.pointerTargets?.length ||
    !!live?.behaviors?.keyTargets?.length;
  const score = live?.score;
  const cueLabels = useMemo(() => scoreCueLabels(project), [project]);
  const waitSignals = [...new Set(score?.waits.map(({ signal }) => signal))];
  const scoreAdvancing =
    live?.status === 'running' &&
    score?.started &&
    !score.mediaWait &&
    !score.timeWait &&
    !score.paletteWait &&
    !score.inputWait &&
    score.nextBoundaryTick !== undefined;
  const behaviorFault = live?.behaviorFault;
  const explain = panel === 'explain';
  const replaying = !!state.replaying;
  const resetting = !!state.resetting;
  const moving = !!state.initializing || (explain && player.status === 'moving');
  const playbackBusy = moving || replaying || resetting;
  const canActivate =
    !trustNeeded &&
    !playbackBusy &&
    !behaviorFault &&
    !live?.preview &&
    live?.status !== 'completed' &&
    live?.status !== 'failed';
  const running = live ? live.status === 'running' : explain && player.status === 'playing';
  const canPlay = !trustNeeded && !playbackBusy && !running && !behaviorFault;
  const canPause = running && !playbackBusy;
  const canReset =
    !trustNeeded &&
    !replaying &&
    !resetting &&
    (!!behaviorFault || (!moving && (explain ? player.open : !!live)));
  const canStop = !!(
    live ||
    state.initializing ||
    replaying ||
    resetting ||
    (explain && player.open)
  );
  useEffect(() => {
    if (!focusPlayAfterStop.current || canStop || !canPlay) return;
    focusPlayAfterStop.current = false;
    playButton.current?.focus();
  }, [canPlay, canStop]);
  const canVerifyReplay =
    !trustNeeded &&
    !playbackBusy &&
    live?.score.started &&
    (live.status === 'paused' || live.status === 'completed');
  const errorText =
    error || state.error || (explain && player.status === 'error' ? player.message : '');
  const start = selection.start ?? options.start;
  const selectedPosition = studioPlayerStartPosition(project, start);
  const position = live?.score.position ?? selectedPosition;
  const media = projectStudioMedia(project, { position, state: live });
  const pickedScenario = Object.hasOwn(selection, 'scenarioId')
    ? selection.scenarioId
    : options.scenarioId;
  const activeScenario = graph.simulation?.scenarios.find(
    ({ id }) => id === (live ? runtime.currentScenario() : pickedScenario),
  );
  const physicsScenario = runtime.currentPhysicsScenario();
  const initialPhysics = useMemo(() => {
    if (!physicsScenario) return;
    const active = new Set(physicsScenario.initialBodyIds);
    return {
      tick: 0,
      bodies: (project.bodies ?? [])
        .filter(({ id }) => active.has(id))
        .map((body) => ({
          id: body.id,
          pose: body.pose,
          velocity: body.type === 'static' ? { xMps: 0, yMps: 0, angularRadps: 0 } : body.velocity,
        })),
    };
  }, [physicsScenario, project.bodies]);
  const steps = project.explainSteps ?? [];
  const currentStep = steps.find(({ id }) => id === player.explainStepId);
  const stepId = currentStep?.id;
  const controls = useMemo(
    () => (explain && !stepId ? [] : runtime.controlsForStep(explain ? stepId : undefined)),
    [explain, runtime, stepId],
  );
  const readout = studioExploreReadout(controls, runtime.currentModel(), live);
  const showReadout =
    !explain ||
    (currentStep && (currentStep.exploreControlIds === undefined || controls.length > 0));
  // A standalone movie or chart has no simulated deliveries to report.
  const exploreFacts = showReadout && (graph.simulation || controls.length) ? readout.facts : [];
  const modelAssumptions = graph.simulation?.description?.trim();
  const explainPaused = explain && player.status === 'paused';
  const ready = live?.status === 'paused' && !live.score.started && !explainPaused;
  const pointerWarning = studioPointerWarning(live);
  const keyWarning = studioKeyWarning(live);
  const liveStatus = live && (ready ? 'Ready' : statusNames[live.status]);
  const status = state.stopping
    ? 'Stopping…'
    : resetting
      ? 'Resetting…'
      : behaviorFault
        ? 'Paused on Behavior fault'
        : moving
          ? 'Preparing'
          : (liveStatus ?? (running ? 'Playing' : explainPaused ? 'Paused' : 'Ready'));

  async function act(action: () => unknown) {
    setError('');
    try {
      await action();
    } catch (issue) {
      if (!(issue instanceof DOMException && issue.name === 'AbortError'))
        setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function chooseMode(mode: typeof panel) {
    const active = runtime.getState();
    if (mode === panel || active.replaying || active.resetting || active.live?.behaviorFault)
      return;
    void act(() => {
      runtime.clear();
      presentation.close();
      setPanel(mode);
      if (mode === 'explain') presentation.open('explain');
    });
  }

  function selectRun(pick: PlayerRunSelection) {
    const active = runtime.getState();
    if (active.replaying || active.resetting || active.live?.behaviorFault) return;
    runtime.clear();
    setError('');
    setSelection({ ...selection, ...pick });
  }

  function play() {
    if (runtime.getState().resetting) return;
    if (!explain) return runtime.play(selection);
    if (!player.open) return presentation.open('explain');
    return presentation.play();
  }

  function skipExplainStep(
    { currentTarget, detail }: MouseEvent<HTMLButtonElement>,
    offset: -1 | 1,
  ) {
    if (runtime.getState().resetting) return;
    const destination = player.index + offset;
    // Keep keyboard focus in the step controls when the invoking button will become disabled.
    if (
      detail === 0 &&
      currentTarget === currentTarget.ownerDocument.activeElement &&
      (destination === 0 || destination === player.total - 1)
    )
      explainStepPicker.current?.focus();
    void act(() => presentation.skip(offset));
  }

  async function reset() {
    const active = runtime.getState();
    if (active.resetting) return;
    if (explain && !active.live?.behaviorFault) return presentation.restart();
    await runtime.reset();
    if (explain) presentation.close();
  }

  function stop() {
    focusPlayAfterStop.current = true;
    void act(async () => {
      await runtime.stop();
      presentation.close();
    });
  }

  async function inAudienceView(change: (signal: AbortSignal) => Promise<void>) {
    const isCurrent = () => {
      if (runtime.getState().resetting) return false;
      const active = presentation.getState();
      return explain
        ? !!stepId && active.open && active.explainStepId === stepId && active.status !== 'moving'
        : !active.open;
    };
    if (!isCurrent()) return false;
    const lifetime = new AbortController();
    const off = presentation.subscribe(() => {
      if (!isCurrent()) lifetime.abort();
    });
    try {
      await change(lifetime.signal);
      return !lifetime.signal.aborted;
    } catch (issue) {
      if (issue instanceof DOMException && issue.name === 'AbortError') return false;
      throw issue;
    } finally {
      off();
    }
  }

  function setExploreControl(id: string, value: boolean | number) {
    return inAudienceView((signal) =>
      runtime.setControl(id, value, selection, {
        explainStepId: explain ? stepId : undefined,
        signal,
      }),
    );
  }

  async function activateInAudience(change: (signal: AbortSignal) => Promise<void>) {
    const resumeStep = explain && presentation.getState().status === 'paused';
    const activated = await inAudienceView(change);
    const active = presentation.getState();
    if (
      activated &&
      resumeStep &&
      active.open &&
      active.explainStepId === stepId &&
      active.status === 'paused'
    )
      await presentation.play();
  }

  const scene = project.scenes.find(({ id }) => id === position?.sceneId);
  const stageRef = useRef<HTMLElement>(null);
  const stageWait = useStageWaitInput(
    stageRef,
    canActivate ? live : undefined,
    state.exploreRevision,
    (intent) => void act(() => runtime.respondToWait(intent, state.exploreRevision)),
  );
  const stageFields = useStageFields(
    canActivate ? live : undefined,
    (intent) => void act(() => runtime.stageActivity(intent)),
    state.exploreRevision,
  );
  const stageKeyboard = useStageKeyboard(
    canActivate ? live : undefined,
    (intent) => void act(() => runtime.stageActivity(intent)),
    state.exploreRevision,
    stageFields?.editor,
  );
  const stagePointers = studioStagePointers(
    canActivate ? live : undefined,
    (intent) => void act(() => runtime.stageActivity(intent)),
    // The package session remounts on switch. Each new run or confirmed reset
    // advances this revision for both Explore controls and Stage gestures.
    state.exploreRevision,
    stageFields?.editor,
  );
  return (
    <section className="standalone-player" aria-label="Studio Player">
      <StudioScoreAudio
        clips={media.audio}
        soundAssets={
          live?.behaviors && (live.status === 'running' || live.status === 'paused')
            ? project?.mediaAssets
            : undefined
        }
      />
      <StudioMediaStatus focusFallback={playbackControls} />
      <header className="standalone-player-title">
        <div>
          <h1>{graph.diagram.name}</h1>
          <p>Saved revision {identity.revision}</p>
        </div>
        <StudioTrackControls
          project={project}
          state={live}
          send={canActivate ? (intent) => void act(() => runtime.stageActivity(intent)) : undefined}
        />
        {canPlayFree && steps.length > 0 && (
          <div className="standalone-player-tools" role="group" aria-label="Player mode">
            <button
              type="button"
              aria-pressed={!explain}
              disabled={explain && (!!behaviorFault || replaying || resetting)}
              onClick={() => chooseMode('free')}
            >
              Free play
            </button>
            <button
              type="button"
              aria-pressed={explain}
              disabled={!explain && (trustNeeded || !!behaviorFault || replaying || resetting)}
              onClick={() => chooseMode('explain')}
            >
              Explain
            </button>
          </div>
        )}
      </header>
      {runtime.sources.length > 0 && (
        <section className="standalone-player-source" aria-label="Behavior sources">
          <details open={trustNeeded || undefined}>
            <summary ref={sourceListSummary}>Behavior sources</summary>
            {trustNeeded && <p>Review and allow the included Behavior sources before playing.</p>}
            {runtime.sources.map((definition) => (
              <details key={definition.id}>
                <summary>
                  {definition.name} · v{definition.version}
                </summary>
                <pre aria-label={`Source for ${definition.name}`}>
                  <code>{definition.source}</code>
                </pre>
                {state.approved.has(definition.id) ? (
                  <p>Allowed for this session</p>
                ) : (
                  <button
                    type="button"
                    aria-label={`Allow ${definition.name}`}
                    onClick={({ currentTarget }) =>
                      void act(() => {
                        const hadFocus = currentTarget === document.activeElement;
                        // The source list closes after the last approval.
                        const summary =
                          state.approved.size + 1 === runtime.sources.length
                            ? sourceListSummary.current
                            : currentTarget.closest('details')?.querySelector('summary');
                        runtime.approve(definition.id, definition.version, definition.source);
                        if (hadFocus) summary?.focus();
                      })
                    }
                  >
                    Allow source
                  </button>
                )}
              </details>
            ))}
          </details>
        </section>
      )}
      {behaviorFault && (
        <PlayerBehaviorFault
          key={behaviorFault.instanceId}
          fault={behaviorFault}
          project={project}
          source={runtime.sources.find(({ id }) => id === behaviorFault.definitionId)}
        />
      )}
      {errorText && errorText !== behaviorFault?.message && (
        <p className="standalone-player-error" role="alert">
          {errorText}
        </p>
      )}
      <div
        ref={playbackControls}
        tabIndex={-1}
        className="standalone-player-transport"
        role="group"
        aria-label="Playback"
      >
        <div className="standalone-player-tools">
          {/* Keep focus on the last action as it becomes unavailable, while skipping it on Tab. */}
          <button
            ref={playButton}
            type="button"
            className="standalone-player-action-icon"
            aria-label="Play"
            title="Play"
            aria-disabled={!canPlay}
            tabIndex={canPlay ? undefined : -1}
            onClick={() => {
              if (canPlay) void act(play);
            }}
          >
            <Play size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="standalone-player-action-icon"
            aria-label="Pause"
            title="Pause"
            aria-disabled={!canPause}
            tabIndex={canPause ? undefined : -1}
            onClick={() => {
              if (canPause) void act(() => (explain ? presentation.pause() : runtime.pause()));
            }}
          >
            <Pause size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="standalone-player-action-icon"
            aria-label="Reset"
            title="Reset"
            aria-disabled={!canReset}
            tabIndex={canReset ? undefined : -1}
            onClick={() => {
              if (canReset) void act(reset);
            }}
          >
            <RotateCcw size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!replaying && !canVerifyReplay}
            onClick={() =>
              void act(() => (replaying ? runtime.cancelReplay() : runtime.verifyReplay()))
            }
          >
            {replaying ? 'Cancel replay' : 'Verify replay'}
          </button>
          <button
            type="button"
            className="standalone-player-action-icon"
            aria-label="Stop run"
            title="Stop run"
            disabled={!canStop || state.stopping}
            onClick={stop}
          >
            <Square size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="standalone-player-tools">
          {explain ? (
            <>
              <button
                type="button"
                className="standalone-player-action-icon"
                aria-label="Previous step"
                title="Previous step"
                disabled={!!behaviorFault || replaying || resetting || player.index <= 0}
                onClick={(event) => skipExplainStep(event, -1)}
              >
                <SkipBack size={18} aria-hidden="true" />
              </button>
              <label>
                Explain step
                <select
                  ref={explainStepPicker}
                  value={player.explainStepId ?? ''}
                  disabled={
                    trustNeeded || !player.open || !!behaviorFault || replaying || resetting
                  }
                  onChange={(event) => {
                    if (!runtime.getState().resetting)
                      void act(() => presentation.seekStep(event.currentTarget.value));
                  }}
                >
                  {steps.map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="standalone-player-action-icon"
                aria-label="Next step"
                title="Next step"
                disabled={
                  !!behaviorFault || replaying || resetting || player.index + 1 >= player.total
                }
                onClick={(event) => skipExplainStep(event, 1)}
              >
                <SkipForward size={18} aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              {project.scenes.length > 1 && (
                <label>
                  Start scene
                  <select
                    value={selectedPosition?.sceneId ?? ''}
                    disabled={playbackBusy || !!behaviorFault}
                    onChange={(event) =>
                      selectRun({ start: { sceneId: event.currentTarget.value, frame: 0 } })
                    }
                  >
                    {project.scenes.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {runtime.viewerScenarios.length > 0 && (
                <label>
                  Scenario
                  <select
                    value={pickedScenario ?? ''}
                    disabled={playbackBusy || !!behaviorFault}
                    onChange={(event) =>
                      selectRun({ scenarioId: event.currentTarget.value || undefined })
                    }
                  >
                    <option value="">Base scenario</option>
                    {runtime.viewerScenarios.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {runtime.viewerPhysicsScenarios.length > 0 && (
                <label>
                  Physics scenario
                  <select
                    value={physicsScenario?.id ?? ''}
                    disabled={playbackBusy || !!behaviorFault}
                    onChange={(event) => {
                      const active = runtime.getState();
                      if (active.replaying || active.resetting) return;
                      setError('');
                      runtime.selectPhysicsScenario(event.currentTarget.value || undefined);
                    }}
                  >
                    <option value="">All bodies</option>
                    {runtime.viewerPhysicsScenarios.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
        </div>
      </div>
      <div className="standalone-player-live" aria-label="Playback state">
        {pointerWarning && <span role="status">{pointerWarning}</span>}
        {keyWarning && <span role="status">{keyWarning}</span>}
        {stageFields?.warning && <span role="status">{stageFields.warning}</span>}
        <output aria-label="Playback status">{replaying ? 'Verifying replay…' : status}</output>
        <span>Simulation {((live?.tick ?? 0) / studioScoreTicksPerSecond).toFixed(3)} s</span>
        {graph.simulation && (
          <span aria-label="Active scenario">{activeScenario?.name ?? 'Base scenario'}</span>
        )}
        {(!!project.physicsScenarios?.length || currentStep?.score?.physicsScenarioId === null) && (
          <span aria-label="Active physics scenario">{physicsScenario?.name ?? 'All bodies'}</span>
        )}
        {scene && <span aria-label="Live scene">{scene.name}</span>}
        {position && <span>Live frame {position.frame}</span>}
        {score?.scriptTempoFps !== undefined && (
          <span>Script tempo {score.scriptTempoFps} fps</span>
        )}
        {score?.sequenceDepth && <span>Sequence depth {score.sequenceDepth}</span>}
        <span
          className="standalone-player-score-status"
          role="status"
          aria-label="Score status"
          aria-atomic="true"
        >
          {score?.held && <span>Score held</span>}
          {score?.held &&
            (waitSignals.length > 0 || score.mediaWait || score.inputWait || score.timeWait) &&
            ' · '}
          {waitSignals.length > 0 && (
            <>
              <span>Score waiting</span> ·{' '}
              {waitSignals.map((signal, index) => (
                <span key={signal}>
                  {index > 0 && (index === waitSignals.length - 1 ? ' or ' : ', ')}
                  <code>{signal}</code>
                </span>
              ))}
            </>
          )}
          {score?.mediaWait && (
            <>
              {waitSignals.length > 0 && ' · '}
              <span>Score waiting for {cueLabels.media(score.position, score.mediaWait)}</span>
            </>
          )}
          {score?.inputWait && (
            <>
              {(waitSignals.length > 0 || score.mediaWait) && ' · '}
              <span>Score waiting for {scoreInputLabel(score.inputWait.device)} on Stage</span>
            </>
          )}
          {score?.timeWait && (
            <>
              {(waitSignals.length > 0 || score.mediaWait || score.inputWait) && ' · '}
              <span>
                Score waiting for{' '}
                {(score.timeWait.untilTick - score.timeWait.fromTick) / studioScoreTicksPerSecond} s
              </span>
            </>
          )}
          {score?.paletteWait && (
            <>
              {(score.held ||
                waitSignals.length > 0 ||
                score.mediaWait ||
                score.inputWait ||
                score.timeWait) &&
                ' · '}
              <span>
                Changing palette ·{' '}
                {(score.paletteWait.untilTick - score.paletteWait.fromTick) /
                  studioScoreTicksPerSecond}{' '}
                s
              </span>
            </>
          )}
          {!score?.held && !waitSignals.length && scoreAdvancing && 'Score advancing'}
        </span>
        {state.lastReplay && (
          <span role="status">
            Replay verified at {(state.lastReplay.tick / studioScoreTicksPerSecond).toFixed(3)} s
          </span>
        )}
      </div>
      {currentStep && (
        <section className="standalone-explain-step" aria-label="Current Explain step">
          <h2>{currentStep.title}</h2>
          {!!currentStep.instruction && <p>{currentStep.instruction}</p>}
          {currentStep.pauseForExperiment && player.status === 'paused' && !behaviorFault && (
            <p>Experiment paused</p>
          )}
          {currentStep.view?.mode === '3d' && <p>Showing these Chart objects in 2D.</p>}
        </section>
      )}
      <div className="standalone-player-surfaces">
        {(hasStageCanvas || controls.length > 0) && (
          <section
            aria-label="Stage"
            className="standalone-player-pane"
            data-studio-stage-focus-boundary
            ref={stageRef}
            tabIndex={stageKeyboard.focusStage || stageWait.focusStage ? 0 : -1}
            {...stageKeyboard.events}
            onPointerDownCapture={(event) => {
              stageWait.down(event);
              stageKeyboard.events?.onPointerDownCapture?.(event);
            }}
            onClick={stageWait.click}
            onKeyDown={stageWait.press}
          >
            <h2>Stage</h2>
            {hasStageCanvas && (
              <PlayerStage
                graph={graph}
                project={project}
                position={position}
                state={live}
                initialPhysics={initialPhysics}
                media={media.videos}
                spriteActivationIndex={runtime.spriteActivationIndex}
                pointers={stagePointers}
                panoramaRoute={studioPanoramaRoute(
                  live,
                  canActivate
                    ? (intent) => void act(() => runtime.stageActivity(intent))
                    : undefined,
                )}
                keyTargets={stageKeyboard.targets}
                fields={stageFields}
                enabled={canActivate}
                onActivate={(id, input) =>
                  void act(() =>
                    activateInAudience((signal) =>
                      runtime.activateSprite(id, input, selection, signal),
                    ),
                  )
                }
              />
            )}
            <StudioExploreReadout surface="Stage" facts={exploreFacts} />
          </section>
        )}
        {!!graph.nodes.length && (
          <section aria-label="Charts" className="standalone-player-pane">
            <h2>Charts</h2>
            <PlayerCharts
              graph={graph}
              focus={explain ? focus : undefined}
              state={live}
              edgeEnabled={readout.edgeEnabled}
              chartActivationIds={runtime.chartActivationIds}
              enabled={canActivate}
              onActivate={(id) =>
                void act(() =>
                  activateInAudience((signal) => runtime.activateChart(id, selection, signal)),
                )
              }
            />
            <StudioExploreReadout surface="Charts" facts={exploreFacts} />
          </section>
        )}
      </div>
      {modelAssumptions && (
        <details className="studio-explore-disclosure">
          <summary>Model assumptions</summary>
          <p>{modelAssumptions}</p>
        </details>
      )}
      {controls.length > 0 && (
        <StudioExploreControls
          key={explain ? stepId : 'free'}
          resetRevision={state.exploreRevision}
          controls={controls}
          values={live?.explore?.values}
          status={
            controls.some(({ id }) => Object.hasOwn(live?.explore?.pendingValues ?? {}, id))
              ? 'Applying change'
              : undefined
          }
          disabled={
            trustNeeded ||
            playbackBusy ||
            !!behaviorFault ||
            live?.status === 'completed' ||
            live?.status === 'failed'
          }
          onChange={setExploreControl}
        />
      )}
      <details className="standalone-player-package-details">
        <summary>Package details</summary>
        <dl>
          <dt>Content SHA-256</dt>
          <dd>
            <code>{identity.contentSha256}</code>
          </dd>
        </dl>
      </details>
    </section>
  );
}

export function StudioStandalonePlayer({ content, identity }: OpenedStudioPlayerPackage) {
  const session = useMemo(
    () => ({ id: crypto.randomUUID(), runtime: new StudioPlayerRuntime(content) }),
    [content],
  );
  return (
    <StudioMediaScope key={session.id}>
      <PlayerSession content={content} identity={identity} runtime={session.runtime} />
    </StudioMediaScope>
  );
}
