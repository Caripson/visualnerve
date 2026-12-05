import { useMemo, useState } from 'react';
import type { CastContent, CastMember, SpriteInstance, StudioProjectV1 } from './document';
import { stageSpriteIntersectsFrame } from './stage-sprite-rendering';

type TextMember = CastMember & { content: Extract<CastContent, { kind: 'text' | 'button' }> };

function isTextMember(member: CastMember): member is TextMember {
  return member.content.kind === 'text' || member.content.kind === 'button';
}

function textPlacements(project: StudioProjectV1) {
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
  const positions = new Map<string, { id: string; label: string }[]>();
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

export function StudioPlayerStageTextReview({ project }: { project: StudioProjectV1 }) {
  const [open, setOpen] = useState(false);
  const members = project.cast.filter(isTextMember);
  const placements = useMemo(() => (open ? textPlacements(project) : undefined), [open, project]);
  if (!members.length) return null;

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Included Stage text ({members.length})</summary>
      {placements &&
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
              {placements.sprites.get(id)?.map((sprite) => {
                const { stageFrame } = project;
                const outside =
                  stageFrame && !stageSpriteIntersectsFrame(stageFrame, sprite.transform, 1);
                const spans = placements.positions.get(sprite.id);
                return (
                  <li key={sprite.id}>
                    <strong>{sprite.name}</strong>
                    {outside && <p>Saved position outside Stage frame</p>}
                    {spans ? (
                      <ul>
                        {spans.map(({ id: spanId, label }) => (
                          <li key={spanId}>{label}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>Untimed Stage placement</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
    </details>
  );
}
