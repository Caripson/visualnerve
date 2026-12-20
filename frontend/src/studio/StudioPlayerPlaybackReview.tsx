import { useState } from 'react';
import type { SimulationModel } from '../simulation/types';
import type { ScoreChannel, StudioExplainStep, StudioProjectV1 } from './document';
import { studioPlayerStartPosition, type StudioPlayerRunOptions } from './player/document';
import { studioTransitionLabels } from './score-transitions';
import type { StudioScoreEffect } from './score-effects';
import { scoreCueLabels, scoreInputLabel } from './score-cue-labels';

function scorePointsByScene<T extends { sceneId: string; frame: number }>(
  points: readonly T[] = [],
) {
  const grouped = new Map<string, T[]>();
  for (const point of points) {
    const scenePoints = grouped.get(point.sceneId);
    if (scenePoints) scenePoints.push(point);
    else grouped.set(point.sceneId, [point]);
  }
  for (const scenePoints of grouped.values()) scenePoints.sort((a, b) => a.frame - b.frame);
  return grouped;
}

const effectLabels: Record<StudioScoreEffect, string> = {
  tempo: 'Tempo',
  palette: 'Palette',
  cues: 'Cues',
  frameCode: 'Frame code',
  audio: 'Score audio',
  transition: 'Transitions',
};

export function StudioPlayerScoreReview({ project }: { project: StudioProjectV1 }) {
  const [open, setOpen] = useState(false);
  if (!project.scenes.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included Score scenes and timing</summary>
      {open && <ScoreSceneDetails project={project} />}
    </details>
  );
}

function ScoreSceneDetails({ project }: { project: StudioProjectV1 }) {
  const { channels, cues, markers, scenes, spans, tempoPoints, transitionPoints } = project;
  const channelsByScene = new Map<string, ScoreChannel[]>();
  for (const channel of channels) {
    const sceneChannels = channelsByScene.get(channel.sceneId);
    if (sceneChannels) sceneChannels.push(channel);
    else channelsByScene.set(channel.sceneId, [channel]);
  }
  const placementsByChannel = new Map<string, number>();
  for (const { channelId } of spans) {
    placementsByChannel.set(channelId, (placementsByChannel.get(channelId) ?? 0) + 1);
  }

  const sceneNames = new Map(scenes.map(({ id, name }) => [id, name]));
  const destinations = new Map(
    markers?.map(({ id, name, sceneId, frame }) => [
      id,
      `${name} · ${sceneNames.get(sceneId) ?? sceneId} · Frame ${frame}`,
    ]),
  );
  const cuesByScene = scorePointsByScene(cues);
  const labels = scoreCueLabels(project);
  const markersByScene = scorePointsByScene(markers);
  const tempoByScene = scorePointsByScene(tempoPoints);
  const palettesByScene = scorePointsByScene(project.palettePoints);
  const paletteNames = new Map(
    project.cast
      .filter(({ content }) => content.kind === 'palette')
      .map(({ id, name }) => [id, name]),
  );
  const transitionsByScene = scorePointsByScene(transitionPoints);

  return (
    <>
      {!!project.disabledScoreEffects?.length && (
        <p>
          Off for all scenes ·{' '}
          {project.disabledScoreEffects.map((effect) => effectLabels[effect]).join(', ')}
        </p>
      )}
      {project.paletteCastId && <p>Movie palette · {paletteNames.get(project.paletteCastId)}</p>}
      {cues?.some(({ action }) => action.kind === 'wait') && (
        <p>
          In Player, a signal wait responds to a matching signal from the published model or
          Behaviors.
        </p>
      )}
      {cues?.some(({ action }) => action.kind === 'waitMedia') && (
        <p>During a media wait, the selected clip keeps playing until its cue point or end.</p>
      )}
      {scenes.map(({ id, name, frameCount }) => {
        const sceneChannels = channelsByScene.get(id);
        const sceneCues = cuesByScene.get(id);
        const sceneMarkers = markersByScene.get(id);
        const sceneTempo = tempoByScene.get(id);
        const scenePalettes = palettesByScene.get(id);
        const sceneTransitions = transitionsByScene.get(id);
        return (
          <div key={id} role="region" aria-label={name}>
            <h4>{name}</h4>
            <p>{frameCount === 1 ? 'Frame 0' : `Frames 0–${frameCount - 1}`}</p>
            {sceneChannels ? (
              <ol aria-label={`${name} Score channels`}>
                {sceneChannels.map(({ id: channelId, name: channelName }) => {
                  const placements = placementsByChannel.get(channelId) ?? 0;
                  return (
                    <li key={channelId}>
                      {channelName} · {placements} {placements === 1 ? 'placement' : 'placements'}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p>No Score channels</p>
            )}
            {sceneMarkers && (
              <ul aria-label={`${name} markers`}>
                {sceneMarkers.map(({ id, name: markerName, frame }) => (
                  <li key={id}>
                    Frame {frame} · Marker {markerName}
                  </li>
                ))}
              </ul>
            )}
            {sceneCues && (
              <ul aria-label={`${name} cues`}>
                {sceneCues.map((point) => {
                  const { id, frame, action } = point;
                  const destination =
                    action.markerId === undefined
                      ? undefined
                      : (destinations.get(action.markerId) ?? action.markerId);
                  return (
                    <li key={id}>
                      Frame {frame} ·{' '}
                      {action.kind !== 'loop' && action.kind !== 'goto' ? (
                        <>
                          {action.kind === 'wait' ? (
                            <>
                              Wait for signal{' '}
                              <code style={{ whiteSpace: 'pre-wrap' }}>{action.signal}</code>
                            </>
                          ) : action.kind === 'waitInput' ? (
                            <>Wait for {scoreInputLabel(action.device)}</>
                          ) : action.kind === 'waitTime' ? (
                            <>Wait for {action.durationMs / 1000} s</>
                          ) : (
                            action.kind === 'waitMedia' && (
                              <>Wait for {labels.media(point, action)}</>
                            )
                          )}
                          {destination ? ` · Then go to marker ${destination}` : ' · Then continue'}
                        </>
                      ) : (
                        <>
                          {action.kind === 'loop' ? 'Loop to marker' : 'Go to marker'} {destination}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {sceneTempo && (
              <ul aria-label={`${name} tempo`}>
                {sceneTempo.map(({ id, frame, rate, fps }) => (
                  <li key={id}>
                    Frame {frame} · {fps !== undefined ? `${fps} fps` : `${rate}× Score speed`}
                  </li>
                ))}
              </ul>
            )}
            {scenePalettes && (
              <ul aria-label={`${name} palettes`}>
                {scenePalettes.map(({ id, frame, castId, fadeFrames, cycle }) => (
                  <li key={id}>
                    Frame {frame} · {paletteNames.get(castId)}
                    {fadeFrames
                      ? ` · Fade over ${fadeFrames} ${fadeFrames === 1 ? 'frame' : 'frames'}`
                      : cycle
                        ? ` · Cycle ${cycle.first}–${cycle.last} every ${cycle.intervalFrames} ${cycle.intervalFrames === 1 ? 'frame' : 'frames'}${cycle.reverse ? ' in reverse' : ''}`
                        : ' · Switch'}
                  </li>
                ))}
              </ul>
            )}
            {sceneTransitions && (
              <ul aria-label={`${name} transitions`}>
                {sceneTransitions.map(
                  ({ id, frame, kind, durationFrames, direction, from, area }) => (
                    <li key={id}>
                      Frame {frame} · {studioTransitionLabels[kind]} over {durationFrames}{' '}
                      {durationFrames === 1 ? 'frame' : 'frames'}
                      {(kind === 'wipe' || kind === 'push') && ` · ${direction ?? 'left'}`}
                      {from && ` · From ${sceneNames.get(from.sceneId)}, frame ${from.frame}`}
                      {area && ` · ${area.width}% × ${area.height}% at ${area.x}%, ${area.y}%`}
                    </li>
                  ),
                )}
              </ul>
            )}
          </div>
        );
      })}
    </>
  );
}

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
      {step.view?.mode === '2d' && <p>Chart view · Saved 2D viewport</p>}
      {step.view?.mode === '3d' && <p>Chart view · Player uses a 2D overview</p>}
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
