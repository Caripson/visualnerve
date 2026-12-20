import { useMemo, useState } from 'react';
import { backdropInkLabels, isStudioBackdropInk } from './ink-modes';
import type { GraphNode } from '../model/types';
import {
  getStudioStageLayerOrder,
  studioFilmLoopCastIds,
  type CastContent,
  type CastMember,
  type SpriteInstance,
  type StudioKeyframe,
  type StudioProjectV1,
  type StudioTextStyle,
  type StudioTrack,
} from './document';
import { isStudioDirectToStage } from './direct-to-stage';
import { studioGifPlays } from './gif-time';
import { StudioPanoramaReview } from './StudioPanoramaReview';
import { isSpriteEdgeOn, registeredTransform, spriteRegistration } from './sprite-registration';
import { stageSpriteIntersectsFrame } from './stage-sprite-rendering';
import { studioKeyframeEasingLabels, studioKeyframePropertyLabels } from './StudioKeyframesPanel';
import {
  StudioPlayerReviewPagePicker,
  studioPlayerReviewPageSize,
} from './StudioPlayerReviewPagePicker';

type TextMember = CastMember & { content: Extract<CastContent, { kind: 'text' | 'button' }> };
type ArtworkMember = CastMember & { content: Exclude<CastContent, TextMember['content']> };
type Placement = {
  id: string;
  label: string;
  firstFrame: number;
  channelRow?: number;
  tracks?: StudioTrack[];
};
type SavedStageLayer = {
  sprite: SpriteInstance;
  layer: number;
  nodeTitle?: string;
  inkLabel?: string;
  spans?: Placement[];
};
type ChartNodeTitle = Pick<GraphNode, 'id' | 'title'>;

const opacityPercent = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumSignificantDigits: 15,
});

function isTextMember(member: CastMember): member is TextMember {
  return member.content.kind === 'text' || member.content.kind === 'button';
}

function isArtworkMember(member: CastMember): member is ArtworkMember {
  return !isTextMember(member);
}

function inkLabel({ ink, matte }: SpriteInstance, names: ReadonlyMap<string, string>) {
  if (matte) return 'Matte';
  if (isStudioBackdropInk(ink)) return backdropInkLabels[ink.kind];
  switch (ink?.kind) {
    case 'mask':
      return `${ink.colorMode ? 'RGB mask' : 'Mask'} · ${names.get(ink.castId) ?? ink.castId}`;
    case 'lighten':
    case 'darken':
      return `${ink.kind === 'lighten' ? 'Lighten' : 'Darken'} · ${ink.foreground} / ${ink.background}`;
    case 'notCopy':
      return 'Not Copy';
    case 'backgroundTransparent':
      return `Background Transparent · ${ink.color}`;
    case 'blend':
      return 'Blend';
  }
}

function stagePlacements(project: StudioProjectV1, nodes: readonly ChartNodeTitle[]) {
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  const nodeTitles = new Map(nodes.map(({ id, title }) => [id, title]));
  const rows = new Map<string, number>();
  if (getStudioStageLayerOrder(project) === 'score') {
    const sceneRows = new Map<string, number>();
    for (const { id, sceneId } of project.channels) {
      const row = (sceneRows.get(sceneId) ?? 0) + 1;
      sceneRows.set(sceneId, row);
      rows.set(id, row);
    }
  }
  const markers = new Map(
    (project.markers ?? []).map(({ id, name, sceneId, frame }) => [
      id,
      `${name} · ${scenes.get(sceneId) ?? sceneId} · Frame ${frame}`,
    ]),
  );
  const tracksBySpan = new Map<string, StudioTrack[]>();
  for (const track of project.tracks ?? []) {
    const current = tracksBySpan.get(track.spanId);
    if (current) current.push(track);
    else tracksBySpan.set(track.spanId, [track]);
  }
  const savedMembers = new Map(project.sprites.map(({ id, castId }) => [id, castId]));
  const positions = new Map<string, Map<string, Placement[]>>();
  for (const {
    id,
    channelId,
    spriteId,
    firstFrame,
    endFrame,
    castFrames,
    sourceOffsetFrames,
  } of project.spans) {
    const channel = channels.get(channelId);
    const saved = savedMembers.get(spriteId);
    if (!channel || !saved) continue;
    // Keep repeated uses of one image together. Track times are relative
    // to the original span even when this image first appears partway in.
    const ranges = new Map<string, string[]>();
    let active = saved,
      from = firstFrame;
    function record(until: number) {
      const entries = ranges.get(active) ?? [];
      if (from < until) entries.push(`${from}–${until - 1}`);
      ranges.set(active, entries);
    }
    for (const change of castFrames ?? []) {
      if (change.castId === active) continue;
      record(firstFrame + change.frame);
      active = change.castId;
      from = firstFrame + change.frame;
    }
    record(endFrame);
    const members = positions.get(spriteId) ?? new Map<string, Placement[]>();
    positions.set(spriteId, members);
    for (const [castId, intervals] of ranges) {
      const when = intervals.length
        ? 'Frames ' + intervals.join(', ')
        : 'Base image replaced for this span';
      const entries = members.get(castId) ?? [];
      entries.push({
        id,
        label:
          `${scenes.get(channel.sceneId) ?? channel.sceneId} · ${channel.name} · ${when}` +
          (sourceOffsetFrames ? ` · Source offset ${sourceOffsetFrames} frames` : ''),
        firstFrame,
        channelRow: rows.get(channelId),
        tracks: tracksBySpan.get(id),
      });
      members.set(castId, entries);
    }
  }
  const sprites = new Map<string, SavedStageLayer[]>();
  const names = new Map(project.cast.map(({ id, name }) => [id, name]));
  const masks = new Map<string, string[]>();
  const loopOriginals = new Set<string>();
  function recordMask({ name, ink }: SpriteInstance, loop?: string) {
    if (ink?.kind !== 'mask') return;
    const uses = masks.get(ink.castId) ?? [];
    uses.push(loop ? `${loop} / ${name}` : name);
    masks.set(ink.castId, uses);
  }
  for (const { name, content } of project.cast) {
    if (content.kind !== 'filmLoop') continue;
    for (const id of studioFilmLoopCastIds(content.source)) loopOriginals.add(id);
    for (const sprite of content.source.sprites) recordMask(sprite, name);
  }
  for (const [index, sprite] of project.sprites.entries()) {
    recordMask(sprite);
    const layer = index + 1;
    const nodeTitle = sprite.nodeId ? nodeTitles.get(sprite.nodeId) : undefined;
    const members = positions.get(sprite.id);
    for (const castId of members?.keys() ?? [sprite.castId]) {
      const current = sprites.get(castId) ?? [];
      current.push({
        sprite,
        layer,
        nodeTitle,
        inkLabel: inkLabel(sprite, names),
        spans: members?.get(castId),
      });
      sprites.set(castId, current);
    }
  }
  return { markers, sprites, masks, loopOriginals };
}

function keyframeValue(property: StudioTrack['property'], value: StudioKeyframe['value']) {
  if (typeof value === 'object') return `X ${value.xPx} px · Y ${value.yPx} px`;
  if (property === 'rotation') return `${value} rad`;
  if (property === 'scale') return `${value}×`;
  return value;
}

function AnimationTrackReview({ track, firstFrame }: { track: StudioTrack; firstFrame: number }) {
  const [page, setPage] = useState(0);
  const keys = useMemo(
    () => [...track.keyframes].sort((a, b) => a.frame - b.frame),
    [track.keyframes],
  );
  const label = studioKeyframePropertyLabels[track.property];
  const start = page * studioPlayerReviewPageSize;
  return (
    <div>
      <p>
        <strong>{label}</strong> · {keys.length} {keys.length === 1 ? 'keyframe' : 'keyframes'}
      </p>
      {track.reversedSampling && (
        <p>
          Reversed sampling · Holds the first key before its frame and uses the saved value after
          the last key.
        </p>
      )}
      <StudioPlayerReviewPagePicker
        label={`${label} keyframe page`}
        count={keys.length}
        page={page}
        onChange={setPage}
      />
      {keys.length > 0 && (
        <ul aria-label={`${label} keyframes`}>
          {keys
            .slice(start, start + studioPlayerReviewPageSize)
            .map(({ id, frame, value, easing }, index) => (
              <li key={id}>
                Frame {firstFrame + frame} · {keyframeValue(track.property, value)}
                {start + index < keys.length - 1
                  ? ` · ${studioKeyframeEasingLabels[easing ?? 'linear']} to next key`
                  : easing && ` · Saved easing ${studioKeyframeEasingLabels[easing]}`}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function ScorePlacementReview({ placement }: { placement: Placement }) {
  const [open, setOpen] = useState(false);
  const { label, firstFrame, channelRow, tracks } = placement;
  return (
    <li>
      <span>{label}</span>
      {channelRow !== undefined && <span> · Score row {channelRow}</span>}
      {tracks?.length ? (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary>Animation tracks ({tracks.length})</summary>
          {open &&
            tracks.map((track) => (
              <AnimationTrackReview key={track.id} track={track} firstFrame={firstFrame} />
            ))}
        </details>
      ) : null}
    </li>
  );
}

function StagePlacement({
  saved,
  frame,
  spans,
  artwork,
}: {
  saved: SavedStageLayer;
  frame: StudioProjectV1['stageFrame'];
  spans?: Placement[];
  artwork?: ArtworkMember['content'];
}) {
  const { sprite, layer, nodeTitle } = saved;
  const { xPx, yPx, widthPx, heightPx, rotationRad } = sprite.transform;
  const registration = spriteRegistration(sprite, artwork);
  const outside =
    frame &&
    !stageSpriteIntersectsFrame(frame, registeredTransform(sprite.transform, 1, registration), 1);
  const shape = artwork?.kind === 'shape' ? artwork : undefined;
  const color = sprite.color ?? shape?.style?.fill;
  const { stroke, strokeWidthPx } = shape?.style ?? {};
  const plays = artwork?.kind === 'animatedGif' ? studioGifPlays(artwork, sprite.gif) : undefined;
  return (
    <li>
      <strong>{sprite.name}</strong>
      {sprite.editable !== undefined && (
        <p>Playback editing override · {sprite.editable ? 'Editable' : 'Read-only'}</p>
      )}
      {artwork?.kind === 'animatedGif' && (
        <p>
          {sprite.gif?.mode === 'lockStep'
            ? 'One per Score frame'
            : sprite.gif?.mode === 'fixed'
              ? `${sprite.gif.fixedRate ?? 12} fps`
              : 'GIF delays'}
          {' · Start at image '}
          {(sprite.gif?.startFrame ?? 0) + 1} of {artwork.frames.length}
          {' · '}
          {plays === Infinity ? 'Loop forever' : plays === 1 ? 'Play once' : `Play ${plays} times`}
          {sprite.gif?.paused && ' · Starts paused'}
        </p>
      )}
      {sprite.nodeId && (
        <p>
          Linked Chart node · {nodeTitle && `${nodeTitle} · `}
          <code>{sprite.nodeId}</code>
        </p>
      )}
      <p>
        Saved size · {widthPx} × {heightPx} px
        {color && ` · ${shape ? 'Fill' : 'Tint'} ${color}`}
      </p>
      <p>
        Saved pose · X {xPx} px · Y {yPx} px · Rotation {rotationRad} rad
        {sprite.transform.flipH && ' · Flip horizontal'}
        {sprite.transform.flipV && ' · Flip vertical'}
        {sprite.transform.quad && ' · Distorted corners'}
        {!!sprite.transform.skewDeg && ` · Skew ${sprite.transform.skewDeg}°`}
      </p>
      <p>
        Saved layer {layer} · Opacity {opacityPercent.format(sprite.opacity)}
        {artwork &&
          isStudioDirectToStage(artwork, sprite) &&
          ' · Direct to Stage overrides the layer, Ink and Opacity'}
        {saved.inkLabel && ` · Ink · ${saved.inkLabel}`}
        {sprite.trails && ' · Trails'}
        {registration &&
          ` · ${sprite.pivot ? 'Sprite pivot' : 'Cast registration'} ${opacityPercent.format(registration.point.x)}, ${opacityPercent.format(registration.point.y)}`}
      </p>
      {(stroke || strokeWidthPx !== undefined) && (
        <p>
          Saved outline
          {stroke && ` · ${stroke}`}
          {strokeWidthPx !== undefined && ` · ${strokeWidthPx} px`}
        </p>
      )}
      {isSpriteEdgeOn(sprite.transform) ? (
        <p>Edge-on at this skew</p>
      ) : (
        outside && <p>Saved position outside Stage frame</p>
      )}
      {spans ? (
        <ul>
          {spans.map((placement) => (
            <ScorePlacementReview key={placement.id} placement={placement} />
          ))}
        </ul>
      ) : (
        <p>Untimed Stage placement</p>
      )}
    </li>
  );
}

function describeTextStyle({
  color,
  fontSizePx,
  fontWeight,
  fontStyle,
  textAlign,
  background,
}: StudioTextStyle) {
  return [
    color && `Color ${color}`,
    fontSizePx !== undefined && `Font size ${fontSizePx} px`,
    fontWeight && `Weight ${fontWeight}`,
    fontStyle && `Style ${fontStyle}`,
    textAlign && `Alignment ${textAlign}`,
    background && `Background ${background}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function SavedTextStyle({ content }: { content: Extract<CastContent, { kind: 'text' }> }) {
  const [expanded, setExpanded] = useState(false);
  const { style, runs, editable, autoTab } = content;
  const base = style && describeTextStyle(style);
  return (
    <>
      {base && <p>Saved typography · {base}</p>}
      {editable === false && <p>Read-only during playback by default</p>}
      {editable && (
        <p>
          Editable during playback ·{' '}
          {autoTab === false ? 'Tab inserts a tab' : 'Tab moves to the next field'}
        </p>
      )}
      {runs && (
        <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary>Inline styles ({runs.length})</summary>
          {expanded && (
            <ul>
              {runs.map((run) => (
                <li key={run.start}>
                  <code>{JSON.stringify(content.text.slice(run.start, run.end))}</code> ·{' '}
                  {run.start}–{run.end} · {describeTextStyle(run)}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </>
  );
}

function artworkKind(content: ArtworkMember['content']) {
  switch (content.kind) {
    case 'panorama':
      return 'Panorama';
    case 'animatedGif':
      return 'Animated GIF';
    case 'vector':
      return 'Vector shape';
    case 'filmLoop':
      return 'Film Loop';
    case 'shape':
      return content.shape === 'rectangle' ? 'Rectangle' : 'Ellipse';
    case 'asset':
      return 'Image';
    case 'media':
      return 'Video';
    case 'chartNode':
      return 'Chart object';
  }
}

function StageMemberPlacements({
  member,
  frame,
  placements,
}: {
  member: CastMember;
  frame: StudioProjectV1['stageFrame'];
  placements: ReturnType<typeof stagePlacements>;
}) {
  const saved = placements.sprites.get(member.id);
  const masks = placements.masks.get(member.id);
  const maskUse = masks && <p>Mask for {masks.join(', ')} · Original PNG included</p>;
  if (!saved) {
    const style = member.content.kind === 'shape' && member.content.style;
    return (
      <>
        {maskUse ?? (
          <p>
            {placements.loopOriginals.has(member.id)
              ? 'Film Loop original'
              : 'Referenced by a script'}{' '}
            · No saved Stage placement
          </p>
        )}
        {style && (
          <p>
            Cast style
            {style.fill && ` · Fill ${style.fill}`}
            {style.stroke && ` · Outline ${style.stroke}`}
            {style.strokeWidthPx !== undefined && ` · ${style.strokeWidthPx} px`}
          </p>
        )}
      </>
    );
  }
  return (
    <>
      {maskUse}
      <ul>
        {saved.map((placement) => (
          <StagePlacement
            key={placement.sprite.id}
            saved={placement}
            frame={frame}
            spans={placement.spans}
            artwork={isArtworkMember(member) ? member.content : undefined}
          />
        ))}
      </ul>
    </>
  );
}

function ArtworkCastReview({
  member,
  frame,
  placements,
}: {
  member: ArtworkMember;
  frame: StudioProjectV1['stageFrame'];
  placements: ReturnType<typeof stagePlacements>;
}) {
  const [open, setOpen] = useState(false);
  const { name, content } = member;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {artworkKind(content)} · {name}
      </summary>
      {open && content.kind === 'panorama' && <StudioPanoramaReview content={content} />}
      {open && <StageMemberPlacements member={member} frame={frame} placements={placements} />}
    </details>
  );
}

export function StudioPlayerStageReview({
  project,
  nodes,
}: {
  project: StudioProjectV1;
  nodes: readonly ChartNodeTitle[];
}) {
  const [textOpen, setTextOpen] = useState(false);
  const [artworkOpen, setArtworkOpen] = useState(false);
  const members = project.cast.filter(isTextMember);
  const artwork = useMemo(() => {
    const placed = new Set(project.sprites.map(({ castId }) => castId));
    // Audio clips share the media Cast kind with Stage video.
    return project.cast
      .filter(isArtworkMember)
      .filter(({ id, content }) => content.kind !== 'media' || placed.has(id));
  }, [project.cast, project.sprites]);
  const reviewOpen = textOpen || artworkOpen;
  const placements = useMemo(
    () => (reviewOpen ? stagePlacements(project, nodes) : undefined),
    [reviewOpen, project, nodes],
  );
  const frame = project.stageFrame;
  const scoreLayers = getStudioStageLayerOrder(project) === 'score';

  return (
    <>
      {frame && (
        <p>
          Stage frame · {frame.widthPx} × {frame.heightPx} px · Background{' '}
          <code>{frame.background}</code>
        </p>
      )}
      {project.sprites.length > 0 && (
        <p>
          {scoreLayers
            ? 'Stage layer order · Lower active Score rows appear in front. Untimed sprites keep their saved layers.'
            : 'Stage layer order · Higher saved layer numbers appear in front.'}
        </p>
      )}
      {members.length > 0 && (
        <details onToggle={(event) => setTextOpen(event.currentTarget.open)}>
          <summary>Included Stage text ({members.length})</summary>
          {textOpen &&
            placements &&
            members.map((member) => (
              <details key={member.id}>
                <summary>
                  {member.content.kind === 'button' ? 'Button title' : 'Cast text'} · {member.name}
                </summary>
                <pre className="studio-player-stage-text-value">{member.content.text}</pre>
                {member.content.kind === 'text' && <SavedTextStyle content={member.content} />}
                {member.content.kind === 'button' && member.content.action && (
                  <p>
                    Go to marker ·{' '}
                    {placements.markers.get(member.content.action.markerId) ??
                      member.content.action.markerId}
                  </p>
                )}
                <StageMemberPlacements member={member} frame={frame} placements={placements} />
              </details>
            ))}
        </details>
      )}
      {artwork.length > 0 && (
        <details onToggle={(event) => setArtworkOpen(event.currentTarget.open)}>
          <summary>Included Stage artwork ({artwork.length})</summary>
          {artworkOpen &&
            placements &&
            artwork.map((member) => (
              <ArtworkCastReview
                key={member.id}
                member={member}
                frame={frame}
                placements={placements}
              />
            ))}
        </details>
      )}
    </>
  );
}
