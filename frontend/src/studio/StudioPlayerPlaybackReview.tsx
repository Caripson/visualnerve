import type { SimulationModel } from '../simulation/types';
import type { StudioExplainStep, StudioProjectV1 } from './document';
import { studioPlayerStartPosition, type StudioPlayerRunOptions } from './player/document';

export function StudioPlayerPlaybackReview({
  project,
  model,
  options,
}: {
  project: StudioProjectV1;
  model?: SimulationModel;
  options: StudioPlayerRunOptions;
}) {
  const { queueSignals } = options;
  const reserveNode = queueSignals?.closeReserveNodeId;
  const reserveName =
    reserveNode && (model?.nodes.find(({ id }) => id === reserveNode)?.name ?? reserveNode);
  const modelScenario = model?.scenarios.find(({ id }) => id === options.scenarioId)?.name;
  const scoreStart = studioPlayerStartPosition(project, options.start);
  const startScene = project.scenes.find(({ id }) => id === scoreStart?.sceneId);

  return (
    <>
      <p>
        Seed {options.seed} · {options.durationSeconds} s · {modelScenario ?? 'Default scenario'}
      </p>
      {scoreStart && startScene && (
        <p>
          Score start · {startScene.name} · Frame {scoreStart.frame}
          {'name' in scoreStart && ` · Marker ${scoreStart.name}`}
        </p>
      )}
      {model && (
        <details>
          <summary>Included playback settings</summary>
          <p>Native model Behaviors · {options.useModelBehaviors ? 'Enabled' : 'Disabled'}</p>
          {queueSignals && (
            <>
              <p>
                Queue above {queueSignals.upper} · Signal{' '}
                <code style={{ whiteSpace: 'pre-wrap' }}>{queueSignals.upSignal}</code>
              </p>
              <p>
                Queue below {queueSignals.lower} · Signal{' '}
                <code style={{ whiteSpace: 'pre-wrap' }}>{queueSignals.downSignal}</code>
              </p>
              {reserveName && <p>Close reserve on return · {reserveName}</p>}
            </>
          )}
        </details>
      )}
    </>
  );
}

export function StudioPlayerExplainPlaybackReview({
  project,
  model,
  step,
}: {
  project: StudioProjectV1;
  model?: SimulationModel;
  step: StudioExplainStep;
}) {
  const { score } = step;
  const marker = score && project.markers?.find(({ id }) => id === score.markerId);
  const scene = marker && project.scenes.find(({ id }) => id === marker.sceneId);
  const reset = score?.mode === 'reset';
  const resetModel = model?.scenarios.find(({ id }) => id === score?.scenarioId)?.name;
  const resetPhysics = score?.physicsScenarioId;
  const physicsScenario =
    resetPhysics === null
      ? 'All bodies'
      : (project.physicsScenarios?.find(({ id }) => id === resetPhysics)?.name ??
        'Use playback selection');

  return (
    <>
      {step.instruction && <p style={{ whiteSpace: 'pre-wrap' }}>{step.instruction}</p>}
      <p>Pause for experiment · {step.pauseForExperiment ? 'On' : 'Off'}</p>
      {marker && scene && (
        <p>
          Score action · {reset ? 'Reset' : 'Continue'} at marker {marker.name} · {scene.name} ·
          Frame {marker.frame}
        </p>
      )}
      {reset && model && <p>Reset model scenario · {resetModel ?? 'Base scenario'}</p>}
      {reset && (project.physics || resetPhysics !== undefined) && (
        <p>Reset physics scenario · {physicsScenario}</p>
      )}
    </>
  );
}
