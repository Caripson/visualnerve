import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  emptyStudioProject,
  isStudioBackdropInk,
  studioStageFrameMaxPixels,
  type StudioFilmLoop,
  type StudioProjectV1,
} from './document';
import { studioScoreFrameTicks, studioScoreTicksPerSecond } from './score-tempo';
import { StageInkCanvas } from './StageInkCanvas';
import { StudioMediaScope, StudioMediaStatus, StudioScoreAudio } from './StudioMediaPlayback';
import { FilmLoopArtwork } from './StudioStageSprites';
import { useStageInkLayers, type LiveInkSource } from './use-stage-ink-layers';

const fps = studioScoreTicksPerSecond / studioScoreFrameTicks;
const previewId = 'film-preview';

interface Props {
  project: StudioProjectV1;
  content: StudioFilmLoop;
  frame: number;
  start: number;
  onFrame: (frame: number) => void;
  playing: boolean;
  play: (playing: boolean) => void;
  widthPx?: number;
  heightPx?: number;
}

export function StudioFilmLoopPreview({
  project,
  content,
  frame,
  start,
  onFrame,
  playing,
  play,
  widthPx = content.bounds.widthPx,
  heightPx = content.bounds.heightPx,
}: Props) {
  const cast = useMemo(
    () => new Map(project.cast.map((member) => [member.id, member])),
    [project.cast],
  );
  const assets = useMemo(
    () => new Map(project.assets.map((asset) => [asset.id, asset])),
    [project.assets],
  );
  const sounds = useMemo(
    () => new Map(project.mediaAssets?.map((asset) => [asset.id, asset])),
    [project.mediaAssets],
  );
  // Preview the draft as one isolated placement. Neither the parent Stage nor
  // the checkerboard behind this panel should participate in a layer's Ink.
  const scale = Math.min(1, studioStageFrameMaxPixels / Math.max(widthPx, heightPx));
  const source = useMemo((): LiveInkSource | undefined => {
    if (!content.source.sprites.some((sprite) => isStudioBackdropInk(sprite.ink))) return;
    const stageFrame = {
      widthPx: Math.min(studioStageFrameMaxPixels, Math.ceil(widthPx * scale)),
      heightPx: Math.min(studioStageFrameMaxPixels, Math.ceil(heightPx * scale)),
      background: 'transparent',
    };
    // Scale around the placement center to keep crop and center framing
    // independent of the canvas size limit.
    const transform = {
      xPx: (widthPx * scale - widthPx) / 2,
      yPx: (heightPx * scale - heightPx) / 2,
      widthPx,
      heightPx,
      rotationRad: 0,
    };
    const member = { id: previewId, name: 'Film Loop preview', content };
    return {
      frame: stageFrame,
      chart: { diagramName: member.name, nodeTitles: new Map() },
      project: {
        ...emptyStudioProject(),
        stageFrame,
        assets: project.assets,
        cast: [...project.cast, member],
        sprites: [
          {
            id: previewId,
            name: member.name,
            castId: member.id,
            transform,
            opacity: 1,
            filmLoop: { startFrame: frame },
          },
        ],
      },
      boundProperties:
        scale < 1 ? new Map([[previewId, { scale: { id: previewId, value: scale } }]]) : undefined,
    };
  }, [content, frame, widthPx, heightPx, scale, project.assets, project.cast]);
  const { layers, error } = useStageInkLayers(source);
  const layer = layers.get(previewId);
  const viewportScale = layer ? scale : 1;
  const count = content.source.scene.frameCount;
  const panel = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [cycle, setCycle] = useState(0);
  const currentFrame = useRef(frame);
  useLayoutEffect(() => {
    currentFrame.current = frame;
  }, [frame]);
  useLayoutEffect(() => {
    const box = panel.current!;
    const size = () =>
      setZoom(Math.min((box.clientWidth - 24) / widthPx, (box.clientHeight - 24) / heightPx, 4));
    size();
    const observer = new ResizeObserver(size);
    observer.observe(box);
    return () => observer.disconnect();
  }, [widthPx, heightPx]);
  useEffect(() => {
    if (!playing) return;
    const began = performance.now();
    const from = currentFrame.current;
    let tick = 0;
    function animate() {
      const elapsed = from + Math.floor(((performance.now() - began) * fps) / 1000);
      if (!content.loop && elapsed >= count) {
        onFrame(count - 1);
        play(false);
        return;
      }
      onFrame(elapsed % count);
      setCycle(Math.floor(elapsed / count));
      tick = requestAnimationFrame(animate);
    }
    tick = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(tick);
  }, [playing, content.loop, count, play, onFrame]);
  const audio =
    playing && content.audio
      ? content.source.audioClips.flatMap((clip) => {
          if (frame < clip.firstFrame || frame >= clip.endFrame || clip.volume === 0) return [];
          const member = cast.get(clip.castId);
          if (member?.content.kind !== 'media') return [];
          const asset = sounds.get(member.content.assetId);
          const timeSeconds = (frame - clip.firstFrame + (clip.offsetFrames ?? 0)) / fps;
          if (!asset || timeSeconds >= asset.durationMs / 1000) return [];
          return [
            {
              id: clip.id,
              name: clip.name,
              asset,
              playing: true,
              timeSeconds,
              playbackRate: 1,
              volume: clip.volume,
              seekKey: 'preview-' + cycle,
            },
          ];
        })
      : [];
  const label = playing ? 'Pause Film Loop' : 'Play Film Loop';
  return (
    <section className="film-preview" aria-label="Film Loop preview">
      <div ref={panel} className="film-screen">
        <div
          className="film-viewport"
          data-preview-frame={frame}
          style={{
            width: widthPx * viewportScale,
            height: heightPx * viewportScale,
            transform: 'translate(-50%, -50%) scale(' + zoom / viewportScale + ')',
          }}
        >
          {layer ? (
            <StageInkCanvas layer={layer} spriteId={previewId} />
          ) : (
            <FilmLoopArtwork
              loop={content}
              frame={frame}
              cast={cast}
              assets={assets}
              widthPx={widthPx}
              heightPx={heightPx}
            />
          )}
        </div>
      </div>
      {error && (
        <p className="film-warning" role="alert">
          {error}
        </p>
      )}
      <div className="film-transport">
        <button
          type="button"
          className="primary"
          aria-label={label}
          title={label}
          onClick={() => {
            if (!playing && frame === count - 1) onFrame(start);
            play(!playing);
          }}
        >
          {playing ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
        </button>
        <button
          type="button"
          aria-label="Return to first frame"
          title="Return to first frame"
          onClick={() => {
            play(false);
            onFrame(start);
          }}
        >
          <RotateCcw size={15} />
        </button>
        <input
          type="range"
          min={0}
          max={count - 1}
          aria-label="Film Loop frame"
          value={frame}
          onChange={(e) => {
            play(false);
            onFrame(Number(e.target.value));
          }}
        />
        <output aria-label="Local frame">
          Frame {frame} / {count - 1}
        </output>
      </div>
      <StudioMediaScope>
        <StudioScoreAudio clips={audio} />
        <StudioMediaStatus />
      </StudioMediaScope>
    </section>
  );
}
