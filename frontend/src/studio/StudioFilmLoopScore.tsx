import { useMemo, useState } from 'react';
import { blankGraph, type Graph } from '../model/types';
import { updateStudioKeyframe, updateStudioSprite, withStudioProject } from './authoring';
import {
  getStudioProject,
  supportsStudioInk,
  type StudioFilmLoopSource,
  type StudioProjectV1,
} from './document';
import { applyStudioKeyframeEdit } from './keyframe-authoring';
import { applyStudioScoreSpanEdit } from './score-authoring';
import { StudioKeyframeDialog, type StudioKeyframeRequest } from './StudioKeyframeDialog';
import { StudioScore } from './StudioScore';

interface Props {
  project: StudioProjectV1;
  source: StudioFilmLoopSource;
  frame: number;
  seek: (frame: number) => void;
  onChange: (source: StudioFilmLoopSource) => void;
  request?: StudioKeyframeRequest;
  open: (request?: StudioKeyframeRequest) => void;
}

// The nested Score edits a private working copy. A normal Score command must
// never write to the outer scene, even when both sets of IDs still coincide.
export function StudioFilmLoopScore({
  project,
  source,
  frame,
  seek,
  onChange,
  request,
  open,
}: Props) {
  const [picked, setPicked] = useState(source.spans[0].id);
  const selected = source.spans.find((s) => s.id === picked) ?? source.spans[0];
  const sprite = source.sprites.find((s) => s.id === selected.spriteId)!;
  const [warning, setWarning] = useState('');
  const graph = useMemo(() => {
    const { scene, ...layers } = source;
    const cast = project.cast.filter(
      ({ content }) =>
        content.kind === 'asset' ||
        content.kind === 'shape' ||
        content.kind === 'vector' ||
        (content.kind === 'text' && content.editable === undefined) ||
        content.kind === 'media',
    );
    const graph = blankGraph('Film Loop', 'freeform');
    graph.diagram.settings.studio = {
      schemaVersion: 1,
      ...layers,
      cast,
      scenes: [scene],
      assets: project.assets,
      ...(project.mediaAssets && { mediaAssets: project.mediaAssets }),
    };
    return graph;
  }, [source, project]);
  const local = useMemo(() => getStudioProject(graph)!, [graph]);
  function accept(g: Graph) {
    const changed = getStudioProject(g)!;
    setWarning('');
    onChange({
      ...source,
      spans: changed.spans,
      tracks: changed.tracks ?? [],
      sprites: changed.sprites,
    });
  }
  function change(edit: () => Graph) {
    try {
      accept(edit());
    } catch (e) {
      setWarning(e instanceof Error ? e.message : 'Check the layer settings.');
    }
  }
  const clips = source.audioClips;
  const sequence = source.spans.some(
    (span) => span.spriteId === sprite.id && span.castFrames?.length,
  );
  const ink = sprite.ink?.kind === 'blend' ? undefined : sprite.ink;
  const mask = ink?.kind === 'mask' ? ink.castId : undefined;
  const assets = new Map(local.assets.map((item) => [item.id, item]));
  const png = local.cast.filter(({ content }) =>
    supportsStudioInk(content, content.kind === 'asset' ? assets.get(content.assetId) : undefined),
  );
  const originals = new Set([sprite.castId]);
  if (mask)
    for (const span of source.spans)
      if (span.spriteId === sprite.id)
        for (const { castId } of span.castFrames ?? []) originals.add(castId);
  return (
    <section className="film-score" aria-label="Film Loop Score">
      <div className="film-layer-tools">
        <strong>{sprite.name}</strong>
        {sequence ? (
          <span>Use Exchange Cast Member on the span to change a frame.</span>
        ) : (
          <label>
            Layer original
            <select
              value={sprite.castId}
              onChange={(e) => {
                const castId = e.target.value;
                change(() => updateStudioSprite(graph, sprite.id, { castId }));
              }}
            >
              {(ink ? png : local.cast)
                .filter((m) => m.content.kind !== 'media' && m.id !== mask)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {ink?.kind === 'mask' && (
          <label>
            Layer mask
            <select
              value={mask}
              onChange={(event) => {
                const castId = event.target.value;
                change(() =>
                  withStudioProject(graph, {
                    ...local,
                    sprites: local.sprites.map((s) => {
                      if (s.id !== sprite.id) return s;
                      const next = { ...s };
                      if (castId) next.ink = { ...ink, castId };
                      else delete next.ink;
                      return next;
                    }),
                  }),
                );
              }}
            >
              <option value="">None</option>
              {png
                .filter(({ id }) => !originals.has(id))
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {local.cast.some((m) => m.id === sprite.castId && m.content.kind === 'vector') && (
          <label>
            <input
              type="checkbox"
              checked={!!sprite.directToStage}
              onChange={(e) => {
                const directToStage = e.target.checked;
                change(() => updateStudioSprite(graph, sprite.id, { directToStage }));
              }}
            />
            Direct to Stage
          </label>
        )}
        <label>
          Layer opacity (%)
          <input
            type="number"
            min="0"
            max="100"
            step="1"
            value={+(sprite.opacity * 100).toFixed(2)}
            onChange={(event) => {
              const opacity = Number(event.target.value) / 100;
              change(() =>
                withStudioProject(graph, {
                  ...local,
                  sprites: local.sprites.map((s) => (s.id === sprite.id ? { ...s, opacity } : s)),
                }),
              );
            }}
          />
        </label>
      </div>
      {warning && <p role="alert">{warning}</p>}
      <StudioScore
        project={local}
        allowMoveable={false}
        sceneId={source.scene.id}
        selectedSpanId={selected.id}
        selectedSpriteId={sprite.id}
        playheadFrame={frame}
        previewFrame={frame}
        onSelect={(_, spanId) => {
          setPicked(spanId);
          const span = source.spans.find((s) => s.id === spanId);
          if (span && (frame < span.firstFrame || frame >= span.endFrame)) seek(span.firstFrame);
        }}
        onPreviewFrame={seek}
        onEditSpans={async (change) => {
          if (change.edits.some((edit) => edit.moveable))
            throw new Error('Movement by the audience belongs on the outer sprite.');
          accept(applyStudioScoreSpanEdit(graph, change));
        }}
        onEditKeyframe={(spanId, property, keyframeId, sceneFrame) => {
          seek(sceneFrame ?? frame);
          open({
            origin: 'score',
            spanId,
            sceneId: source.scene.id,
            sceneFrame: sceneFrame ?? frame,
            property,
            keyframeId,
          });
        }}
        onMoveKeyframe={(trackId, keyId, next) => {
          const key = source.tracks
            .find((t) => t.id === trackId)
            ?.keyframes.find((k) => k.id === keyId);
          if (key)
            change(() => updateStudioKeyframe(graph, trackId, keyId, { ...key, frame: next }));
        }}
        onDropCast={() =>
          setWarning('Choose a layer original or use Exchange Cast Member on this span.')
        }
      />
      {clips.length > 0 && (
        <div className="film-audio-mix">
          {clips.map((clip) => (
            <label key={clip.id}>
              {clip.name}
              <input
                type="range"
                min="0"
                max="100"
                value={clip.volume * 100}
                aria-label={'Volume for ' + clip.name}
                onChange={(event) =>
                  onChange({
                    ...source,
                    audioClips: clips.map((c) =>
                      c === clip ? { ...c, volume: Number(event.target.value) / 100 } : c,
                    ),
                  })
                }
              />
              {Math.round(clip.volume * 100)}%
            </label>
          ))}
        </div>
      )}
      {request && (
        <StudioKeyframeDialog
          project={local}
          request={request}
          close={() => open()}
          edit={async (target, input) => accept(applyStudioKeyframeEdit(graph, target, input))}
        />
      )}
    </section>
  );
}
