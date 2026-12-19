import { ArrowRight, Pause, Play } from 'lucide-react';
import { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import type { Graph } from '../model/types';
import { getStudioProject, type StudioProjectV1 } from './document';
import { projectStudioKeyframes } from './keyframes';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';
import {
  spaceToTimeStudioSpans,
  type StudioSpaceToTimeInput,
  type StudioSpaceToTimeStep,
} from './space-to-time';
import { inkTintMatrix, studioInkArtwork } from './sprite-ink-artwork';
import { matteClipPath, studioMattePath } from './sprite-matte';
import { projectStudioSpriteProperties } from './sprite-properties';
import { projectStudioStage } from './stage-projection';
import { StudioCastFrameShape } from './StudioCastFrameShape';
import { useStudioDraftSave } from './useStudioDraftSave';
import './space-to-time.css';

type Plan = ReturnType<typeof spaceToTimeStudioSpans>;
const rate = studioScoreTicksPerSecond / studioScoreFrameTicks;

interface Props {
  graph: Graph;
  sceneId: string;
  spanIds: readonly string[];
  onCancel: () => void;
  onSave: (input: StudioSpaceToTimeInput) => Promise<void>;
}

function review(graph: Graph, input: StudioSpaceToTimeInput) {
  if (!Number.isSafeInteger(input.separation) || input.separation < 0)
    return { error: 'Enter a whole number of extra frames, starting at zero.' };
  if (input.exposure !== undefined && (!Number.isSafeInteger(input.exposure) || input.exposure < 1))
    return { error: 'Choose at least one whole frame per step.' };
  try {
    return { plan: spaceToTimeStudioSpans(graph, input) };
  } catch (issue) {
    return {
      error: issue instanceof Error ? issue.message : 'These sprites cannot become one sequence.',
    };
  }
}

// Fit the selection, including artwork that starts beyond the visible Stage.
function previewScene(plan: Plan) {
  const project = getStudioProject(plan.graph)!;
  const centers = plan.steps.map(({ sprite, member }) => {
    const rendered = projectStudioSpriteProperties(sprite, member.content)!;
    const { xPx, yPx, widthPx, heightPx } = rendered.transform;
    return {
      x: xPx + widthPx / 2,
      y: yPx + heightPx / 2,
      radius: (Math.hypot(widthPx, heightPx) * rendered.scale) / 2,
    };
  });
  const x = centers.map((point) => point.x),
    y = centers.map((point) => point.y);
  const minX = Math.min(...x),
    minY = Math.min(...y);
  const pad = Math.max(...centers.map((point) => point.radius), 1) * 1.12;
  const w = Math.max(...x) - minX + 2 * pad,
    h = Math.max(...y) - minY + 2 * pad;
  const scene: StudioProjectV1 = {
    ...project,
    sprites: project.sprites.filter(({ id }) => id === plan.spriteId),
    spans: project.spans.filter(({ id }) => id === plan.spanId),
    tracks: project.tracks?.filter(({ spanId }) => spanId === plan.spanId),
  };
  return {
    scene,
    viewBox: `${minX - pad} ${minY - pad} ${w} ${h}`,
    route: centers.map(({ x, y }) => `${x},${y}`).join(' '),
    centers,
    pointSize: Math.max(w, h * 1.9) / 155,
  };
}

function FrameArtwork({
  project,
  sceneId,
  frame,
}: {
  project: StudioProjectV1;
  sceneId: string;
  frame: number;
}) {
  const id = useId();
  const cast = useMemo(() => new Map(project.cast.map((m) => [m.id, m])), [project.cast]);
  const assets = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);
  const poses = projectStudioKeyframes(project, { sceneId, frame });
  const [sprite] = projectStudioStage(project, poses).sprites;
  const member = cast.get(sprite?.castId);
  if (!sprite || !member) return null;
  const { content } = member;
  const rendered = projectStudioSpriteProperties(sprite, content, {
    animation: poses.get(sprite.id),
  });
  if (!rendered) return null;
  const { transform, scale, color, opacity } = rendered;
  const { xPx, yPx, widthPx: w, heightPx: h, rotationRad } = transform;
  const asset = content.kind === 'asset' ? assets.get(content.assetId) : undefined;
  const ink = asset && studioInkArtwork(sprite, asset, cast, assets);
  const clip = ink?.outline
    ? matteClipPath(ink.outline, w, h)
    : sprite.matte && asset && studioMattePath(asset, w, h);
  return (
    <g
      opacity={opacity}
      data-preview-cast={member.id}
      transform={`translate(${xPx + w / 2} ${yPx + h / 2}) rotate(${(rotationRad * 180) / Math.PI}) scale(${scale}) translate(${-w / 2} ${-h / 2})`}
    >
      {content.kind === 'shape' && (
        <StudioCastFrameShape
          content={content}
          width={w}
          height={h}
          color={color}
          matte={sprite.matte}
        />
      )}
      {asset && (
        <>
          <defs>
            {clip && (
              <clipPath id={id + '-clip'}>
                <path d={clip} />
              </clipPath>
            )}
            {color && (
              <filter id={id + '-tint'} colorInterpolationFilters="sRGB">
                {ink ? (
                  <feColorMatrix type="matrix" values={inkTintMatrix(color)} />
                ) : (
                  <>
                    <feFlood floodColor={color} result="tint" />
                    <feComposite in="tint" in2="SourceAlpha" operator="in" result="masked" />
                    <feBlend in="masked" in2="SourceGraphic" mode="multiply" />
                  </>
                )}
              </filter>
            )}
          </defs>
          <image
            width={w}
            height={h}
            href={`data:${asset.mime};base64,${ink?.png ?? asset.data}`}
            preserveAspectRatio="none"
            clipPath={clip ? `url(#${id}-clip)` : undefined}
            imageRendering={clip ? 'pixelated' : undefined}
            filter={color ? `url(#${id}-tint)` : undefined}
          />
        </>
      )}
    </g>
  );
}

const Steps = memo(function Steps({
  steps,
  active,
  jump,
}: {
  steps: readonly StudioSpaceToTimeStep[];
  active: number;
  jump: (frame: number) => void;
}) {
  return (
    <div className="space-time-list">
      <table aria-label="Source order">
        <thead>
          <tr>
            <th>Channel</th>
            <th>Sprite</th>
            <th>Cast member</th>
            <th>Score frames</th>
          </tr>
        </thead>
        <tbody>
          {steps.map(({ span, sprite, channel, member, firstFrame, endFrame }, index) => (
            <tr key={span.id} aria-current={index === active ? 'step' : undefined}>
              <td title={channel.name}>
                {index + 1}. {channel.name}
              </td>
              <td title={sprite.name}>{sprite.name}</td>
              <td title={member.name}>{member.name}</td>
              <td>
                <button
                  type="button"
                  aria-label={`Preview step ${index + 1}`}
                  onClick={() => jump(firstFrame)}
                >
                  {endFrame - firstFrame === 1 ? firstFrame : `${firstFrame}–${endFrame - 1}`}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

function Preview({ plan, sceneId, busy }: { plan: Plan; sceneId: string; busy: boolean }) {
  const { firstFrame, endFrame, steps } = plan;
  const [frame, setFrame] = useState(firstFrame);
  const [playing, setPlaying] = useState(false);
  const { scene, viewBox, route, centers, pointSize } = useMemo(() => previewScene(plan), [plan]);
  const jump = useCallback((at: number) => {
    setPlaying(false);
    setFrame(at);
  }, []);
  const next = steps.findIndex((step) => step.firstFrame > frame);
  const active = next === -1 ? steps.length - 1 : next - 1;
  useEffect(() => {
    if (!playing || busy) return;
    const timer = window.setInterval(
      () => setFrame((value) => (value + 1 < endFrame ? value + 1 : firstFrame)),
      1000 / rate,
    );
    return () => window.clearInterval(timer);
  }, [playing, busy, firstFrame, endFrame]);
  return (
    <>
      <div className="space-time-preview">
        <svg
          viewBox={viewBox}
          aria-label="Motion preview"
          role="img"
          style={{
            background:
              scene.stageFrame?.background === 'transparent'
                ? undefined
                : scene.stageFrame?.background,
          }}
        >
          <polyline
            points={route}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          {centers.map(({ x, y }, i) => (
            <circle key={i} cx={x} cy={y} r={pointSize} fill="currentColor" />
          ))}
          <FrameArtwork project={scene} sceneId={sceneId} frame={frame} />
        </svg>
        <div>
          <button
            type="button"
            className="primary"
            aria-label={playing ? 'Pause preview' : 'Play preview'}
            onClick={() => setPlaying(!playing)}
          >
            {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
          </button>
          <input
            type="range"
            min={firstFrame}
            max={endFrame - 1}
            aria-label="Preview frame"
            value={frame}
            onChange={(event) => jump(+event.target.value)}
          />
          <span>Frame {frame}</span>
        </div>
      </div>
      <Steps steps={steps} active={active} jump={jump} />
    </>
  );
}

export default function StudioSpaceToTime({ graph, sceneId, spanIds, onSave, onCancel }: Props) {
  const [separation, setSeparation] = useState('0');
  const [exposure, setExposure] = useState('original');
  const [length, setLength] = useState('1');
  const input = useMemo<StudioSpaceToTimeInput>(
    () => ({
      sceneId,
      spanIds,
      separation: separation === '' ? NaN : +separation,
      ...(exposure === 'fixed' && { exposure: +length }),
    }),
    [sceneId, spanIds, separation, exposure, length],
  );
  const { plan, error: warning } = useMemo(() => review(graph, input), [graph, input]);
  const { save, saving, error, clearError, alert } = useStudioDraftSave(
    'The sequence could not be saved.',
  );
  const total = plan ? plan.endFrame - plan.firstFrame : 0;
  return createPortal(
    <Modal
      title="Space to Time"
      close={onCancel}
      dismissible={!saving}
      className="space-time-dialog"
    >
      <form
        noValidate
        aria-busy={saving}
        onChange={clearError}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (plan && !saving)
            void save(
              () => onSave(input),
              () => {},
            );
        }}
      >
        <fieldset className="space-time-layout" disabled={saving} data-preview={!!plan}>
          <div className="space-time-settings">
            <strong>
              {spanIds.length} sprites <ArrowRight size={14} aria-hidden="true" /> 1 animated sprite
            </strong>
            <p>
              Replaces the selected sprites in channel order. Cast originals and channels stay in
              the project.
            </p>
            <Field title="Separation (frames)">
              <input
                data-modal-initial-focus
                type="number"
                min={0}
                value={separation}
                onChange={(event) => setSeparation(event.target.value)}
              />
            </Field>
            <p>Add extra frames to move between positions. Zero switches instantly.</p>
            <Field title="Exposure">
              <select value={exposure} onChange={(event) => setExposure(event.target.value)}>
                <option value="original">Keep original lengths</option>
                <option value="fixed">Fixed length</option>
              </select>
            </Field>
            {exposure === 'fixed' && (
              <Field title="Frames per step">
                <input
                  type="number"
                  min={1}
                  value={length}
                  onChange={(event) => setLength(event.target.value)}
                />
              </Field>
            )}
            {plan && (
              <p>
                {total} Score frames · {(total / rate).toFixed(2)} s at {rate} fps
              </p>
            )}
          </div>
          {plan && (
            <Preview
              key={`${separation}-${exposure}-${length}`}
              plan={plan}
              sceneId={sceneId}
              busy={saving}
            />
          )}
        </fieldset>
        {(error || warning) && (
          <p role="alert" ref={alert} tabIndex={-1}>
            {error || warning}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" disabled={!plan || saving} className="primary">
            {saving ? 'Saving…' : 'Space to Time'}
          </button>
        </div>
      </form>
    </Modal>,
    document.fullscreenElement ?? document.body,
  );
}
