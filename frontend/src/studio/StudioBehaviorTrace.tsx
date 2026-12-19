import type { StudioBehaviorTrace as TraceRow } from './behavior-runtime';
import type { StudioProjectV1 } from './document';

export function GeometryTraceDetails({
  entries,
}: {
  entries: NonNullable<TraceRow['spriteGeometry']>;
}) {
  return (
    <details>
      <summary>Sprite geometry ({entries.length})</summary>
      {entries.map(({ spriteId, x, y, left, right, top, bottom }) => (
        <small key={spriteId}>
          {spriteId} · Registration ({x}, {y}) px · Bounds ({left}, {top}) to ({right}, {bottom}) px
        </small>
      ))}
    </details>
  );
}

export function PointerTraceDetails({
  event,
  target,
}: {
  event: Extract<TraceRow['event'], { phase: string }>;
  target?: string;
}) {
  const modifiers = [
    event.shift && 'Shift',
    event.ctrl && 'Ctrl',
    event.alt && 'Alt',
    event.meta && 'Meta',
  ].filter(Boolean);
  return (
    <small>
      {target && `${target} · `}
      {event.phase} · {event.pointerType} · {event.button} · ({event.x}, {event.y}) px
      {modifiers.length > 0 && ` · ${modifiers.join(' + ')}`}
      {event.charIndex > 0 &&
        ` · Character ${event.charIndex} · Word ${event.wordIndex} · Line ${event.lineIndex}`}
    </small>
  );
}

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
          .map(
            (
              {
                event,
                name,
                instanceId,
                outcome,
                line,
                column,
                detail,
                message,
                propagation,
                spriteGeometry,
              },
              index,
            ) => (
              <li key={index} data-outcome={outcome}>
                <strong>{name}</strong>
                {' · '}
                {'spriteId' in event
                  ? (sprites.get(event.spriteId) ?? (event.spriteId || 'Stage background'))
                  : 'Frame'}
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
                {'phase' in event && <PointerTraceDetails event={event} />}
                {!!spriteGeometry?.length && <GeometryTraceDetails entries={spriteGeometry} />}
                {propagation && <small>Propagation · {propagation}</small>}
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
            ),
          )}
      </ol>
    </details>
  );
}
