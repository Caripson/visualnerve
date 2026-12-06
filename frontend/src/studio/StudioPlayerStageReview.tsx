import { useMemo, useState } from 'react';
import type { CastContent, CastMember, SpriteInstance, StudioProjectV1 } from './document';
import { stageSpriteIntersectsFrame } from './stage-sprite-rendering';

type TextMember = CastMember & { content: Extract<CastContent, { kind: 'text' | 'button' }> };
type ArtworkMember = CastMember & { content: Exclude<CastContent, TextMember['content']> };
type Placement = { id: string; label: string };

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
  const positions = new Map<string, Placement[]>();
  for (const { id, channelId, spriteId, firstFrame, endFrame } of project.spans) {
    const channel = channels.get(channelId);
    if (!channel) continue;
    const item = {
      id,
      label: `${scenes.get(channel.sceneId) ?? channel.sceneId} · ${channel.name} · Frames ${firstFrame}–${endFrame - 1}`,
    };
    const current = positions.get(spriteId);
    if (current) current.push(item);
    else positions.set(spriteId, [item]);
  }
  return { markers, sprites, positions };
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
          {spans.map(({ id, label }) => (
            <li key={id}>{label}</li>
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
