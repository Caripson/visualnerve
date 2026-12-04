import type { StudioBehaviorTrace as TraceRow } from './behavior-runtime';
import type { StudioProjectV1 } from './document';

export function StudioBehaviorTrace({
  rows,
  project,
}: {
  rows: readonly TraceRow[];
  project: StudioProjectV1;
}) {
  const sprites = new Map(project.sprites.map(({ id, name }) => [id, name]));
  const scenes = new Map(project.scenes.map(({ id, name }) => [id, name]));
  return (
    <details className="studio-behavior-trace">
      <summary>Behavior trace ({rows.length})</summary>
      <ol aria-label="Behavior trace">
        {rows
          .slice(-40)
          .map(({ event, name, instanceId, outcome, line, column, detail, message }, index) => (
            <li key={index} data-outcome={outcome}>
              <strong>{name}</strong>
              {' · '}
              {'spriteId' in event ? (sprites.get(event.spriteId) ?? event.spriteId) : 'Frame'}
              {' · '}
              {event.kind} at {scenes.get(event.sceneId) ?? event.sceneId}, frame {event.frame},
              tick {event.tick}
              {' · '}
              <code>
                {line}:{column}
              </code>
              {' · '}
              {outcome}
              {detail ? ` · ${detail}` : ''}
              <small>Instance {instanceId}</small>
              {event.kind === 'spriteActivated' && <small>Input {event.input}</small>}
              {message && (
                <small>
                  Message {message.name} to{' '}
                  {sprites.get(message.recipientSpriteId) ?? message.recipientSpriteId} ·{' '}
                  {message.outcome} · Due tick {message.dueTick}
                </small>
              )}
              {'contactId' in event && (
                <small>
                  {event.bodyId} · {event.otherBodyId} · {event.contactKind}
                  {event.normalImpulseMilliNs !== undefined && event.normalImpulseMilliNs > 0
                    ? ` · ${event.normalImpulseMilliNs / 1000} N·s`
                    : ''}
                </small>
              )}
            </li>
          ))}
      </ol>
    </details>
  );
}
