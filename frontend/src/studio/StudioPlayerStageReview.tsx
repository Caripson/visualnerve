import { useMemo, useState } from 'react';
import { Field } from '../components/Field';
import type {
  CastContent,
  CastMember,
  SpriteInstance,
  StudioKeyframe,
  StudioProjectV1,
  StudioTrack,
} from './document';
import { stageSpriteIntersectsFrame } from './stage-sprite-rendering';
import { studioKeyframeEasingLabels, studioKeyframePropertyLabels } from './StudioKeyframesPanel';

type TextMember = CastMember & { content: Extract<CastContent, { kind: 'text' | 'button' }> };
type ArtworkMember = CastMember & { content: Exclude<CastContent, TextMember['content']> };
type Placement = { id: string; label: string; firstFrame: number; tracks?: StudioTrack[] };
const keysPerPage = 100;

function isTextMember(member: CastMember): member is TextMember {
  return member.content.kind === 'text' || member.content.kind === 'button';
}

function isArtworkMember(member: CastMember): member is ArtworkMember {
  return !isTextMember(member);
}

function stagePlacements(project: StudioProjectV1) {
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  const channels = new Map(project.channels.map((channel) => [channel.id, channel]));
  const markers = new Map(
    (project.markers ?? []).map(({ id, name, sceneId, frame }) => [
      id,
      `${name} · ${scenes.get(sceneId) ?? sceneId} · Frame ${frame}`,
    ]),
  );
  const sprites = new Map<string, SpriteInstance[]>();
  for (const sprite of project.sprites) {
    const current = sprites.get(sprite.castId);
    if (current) current.push(sprite);
    else sprites.set(sprite.castId, [sprite]);
  }
  const tracksBySpan = new Map<string, StudioTrack[]>();
  for (const track of project.tracks ?? []) {
    const current = tracksBySpan.get(track.spanId);
    if (current) current.push(track);
    else tracksBySpan.set(track.spanId, [track]);
  }
  const positions = new Map<string, Placement[]>();
  for (const { id, channelId, spriteId, firstFrame, endFrame } of project.spans) {
    const channel = channels.get(channelId);
    if (!channel) continue;
    const item = {
      id,
      label: `${scenes.get(channel.sceneId) ?? channel.sceneId} · ${channel.name} · Frames ${firstFrame}–${endFrame - 1}`,
      firstFrame,
      tracks: tracksBySpan.get(id),
    };
    const current = positions.get(spriteId);
    if (current) current.push(item);
    else positions.set(spriteId, [item]);
  }
  return { markers, sprites, positions };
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
  const start = page * keysPerPage;
  const pageCount = Math.ceil(keys.length / keysPerPage);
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
      {pageCount > 1 && (
        <Field title={`${label} keyframe page`}>
          <select value={page} onChange={(event) => setPage(Number(event.currentTarget.value))}>
            {Array.from({ length: pageCount }, (_, index) => (
              <option key={index} value={index}>
                {index * keysPerPage + 1}–{Math.min((index + 1) * keysPerPage, keys.length)} of{' '}
                {keys.length}
              </option>
            ))}
          </select>
        </Field>
      )}
      {keys.length > 0 && (
        <ul aria-label={`${label} keyframes`}>
          {keys.slice(start, start + keysPerPage).map(({ id, frame, value, easing }, index) => (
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
  const { label, firstFrame, tracks } = placement;
  return (
    <li>
      <span>{label}</span>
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
  sprite,
  frame,
  spans,
  artwork,
}: {
  sprite: SpriteInstance;
  frame: StudioProjectV1['stageFrame'];
  spans?: Placement[];
  artwork?: ArtworkMember['content'];
}) {
  const { widthPx, heightPx } = sprite.transform;
  const outside = frame && !stageSpriteIntersectsFrame(frame, sprite.transform, 1);
  const shape = artwork?.kind === 'shape' ? artwork : undefined;
  const color = sprite.color ?? shape?.style?.fill;
  return (
    <li>
      <strong>{sprite.name}</strong>
      {artwork && (
        <p>
          Saved size · {widthPx} × {heightPx} px
          {color && ` · ${shape ? 'Fill' : 'Tint'} ${color}`}
        </p>
      )}
      {outside && <p>Saved position outside Stage frame</p>}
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

function artworkKind(content: ArtworkMember['content']) {
  switch (content.kind) {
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
  const { id, name, content } = member;
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {artworkKind(content)} · {name}
      </summary>
      {open && (
        <ul>
          {placements.sprites.get(id)?.map((sprite) => (
            <StagePlacement
              key={sprite.id}
              sprite={sprite}
              frame={frame}
              spans={placements.positions.get(sprite.id)}
              artwork={content}
            />
          ))}
        </ul>
      )}
    </details>
  );
}

export function StudioPlayerStageReview({ project }: { project: StudioProjectV1 }) {
  const [textOpen, setTextOpen] = useState(false);
  const [artworkOpen, setArtworkOpen] = useState(false);
  const members = project.cast.filter(isTextMember);
  const artwork = useMemo(() => {
    const placed = new Set(project.sprites.map(({ castId }) => castId));
    return project.cast.filter(isArtworkMember).filter(({ id }) => placed.has(id));
  }, [project.cast, project.sprites]);
  const reviewOpen = textOpen || artworkOpen;
  const placements = useMemo(
    () => (reviewOpen ? stagePlacements(project) : undefined),
    [reviewOpen, project],
  );

  return (
    <>
      {members.length > 0 && (
        <details onToggle={(event) => setTextOpen(event.currentTarget.open)}>
          <summary>Included Stage text ({members.length})</summary>
          {textOpen &&
            placements &&
            members.map(({ id, name, content }) => (
              <details key={id}>
                <summary>
                  {content.kind === 'button' ? 'Button title' : 'Cast text'} · {name}
                </summary>
                <pre className="studio-player-stage-text-value">{content.text}</pre>
                {content.kind === 'button' && content.action && (
                  <p>
                    Go to marker ·{' '}
                    {placements.markers.get(content.action.markerId) ?? content.action.markerId}
                  </p>
                )}
                <ul>
                  {placements.sprites.get(id)?.map((sprite) => (
                    <StagePlacement
                      key={sprite.id}
                      sprite={sprite}
                      frame={project.stageFrame}
                      spans={placements.positions.get(sprite.id)}
                    />
                  ))}
                </ul>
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
                frame={project.stageFrame}
                placements={placements}
              />
            ))}
        </details>
      )}
    </>
  );
}
