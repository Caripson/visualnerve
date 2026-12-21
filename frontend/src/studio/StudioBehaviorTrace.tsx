import type { StudioBehaviorTrace as TraceRow } from './behavior-runtime';
import type { StudioProjectV1 } from './document';

export function SpriteHitDetails({ hits }: { hits: NonNullable<TraceRow['spriteHits']> }) {
  return (
    <details>
      <summary>Sprite hits ({hits.length})</summary>
      {hits.map(({ firstId, secondId, matte, intersects, within }) => (
        <small key={firstId + ':' + secondId}>
          {firstId} → {secondId} · {matte ? 'Matte' : 'Rotated bounds'} · Intersects{' '}
          {String(intersects)} · Within {String(within)}
        </small>
      ))}
    </details>
  );
}

export function GeometryTraceDetails({
  entries,
}: {
  entries: NonNullable<TraceRow['spriteGeometry']>;
}) {
  return (
    <details>
      <summary>Sprite geometry ({entries.length})</summary>
      {entries.map(
        ({ spriteId, x, y, left, right, top, bottom, channel, moveable, constraintId }) => (
          <small key={spriteId}>
            {spriteId} · Registration ({x}, {y}) px · Bounds ({left}, {top}) to ({right}, {bottom})
            px
            {channel !== undefined && ` · Channel ${channel}`}
            {moveable !== undefined && ` · Moveable ${moveable}`}
            {constraintId && ` · Constraint ${constraintId}`}
          </small>
        ),
      )}
    </details>
  );
}

export function FieldTraceDetails({ fields }: { fields: NonNullable<TraceRow['fields']> }) {
  return (
    <details>
      <summary>Text fields ({fields.values.length})</summary>
      <small>Focus · {fields.focus}</small>
      {fields.values.map(
        ({
          spriteId,
          text,
          start,
          end,
          style,
          runs,
          editable,
          scrollTop,
          scrollMeasured,
          layout,
        }) => (
          <small key={spriteId}>
            {spriteId} · Selection {start}–{end} · <code>{JSON.stringify(text)}</code>
            {editable === false && ' · Read-only'}
            {scrollTop !== undefined &&
              (scrollMeasured === false
                ? ' · Waiting for layout'
                : ' · Scroll top ' + scrollTop + ' px')}
            {layout && (
              <>
                {' '}
                · {layout.lineTops.length} visual {layout.lineTops.length === 1 ? 'line' : 'lines'}{' '}
                · Page height {layout.height} px
                {layout.glyphs && ' · ' + layout.glyphs.length / 5 + ' measured characters'}
              </>
            )}
            {start !== end && (
              <>
                {' '}
                · Selected <code>{JSON.stringify(text.slice(start, end))}</code>
              </>
            )}
            {style && (
              <>
                {' '}
                · Base style <code>{JSON.stringify(style)}</code>
              </>
            )}
            {runs && (
              <>
                {' '}
                · Formatting <code>{JSON.stringify(runs)}</code>
              </>
            )}
          </small>
        ),
      )}
    </details>
  );
}

export function KeyboardTraceDetails({
  keyboard,
}: {
  keyboard: NonNullable<TraceRow['keyboard']>;
}) {
  const key = keyboard.lastKey === ' ' ? 'Space' : keyboard.lastKey;
  const held = keyboard.heldCodes.map((code, index) => {
    const value = keyboard.heldKeys?.[index];
    return value && value !== code ? `${code} (${value === ' ' ? 'Space' : value})` : code;
  });
  return (
    <small>
      Held · {held.join(' + ') || 'None'} · Last press ·{' '}
      {key ? `${key} (${keyboard.lastCode})` : 'None'}
      {keyboard.commandModifier && ` · Command modifier · ${keyboard.commandModifier}`}
    </small>
  );
}

export function TimeoutTraceDetails({
  timeoutState,
  live = false,
}: {
  timeoutState: NonNullable<TraceRow['timeoutState']>;
  live?: boolean;
}) {
  const { timeoutLapsed, timeoutLength, timeoutScript, timeoutPlay, pauseState } = timeoutState;
  return (
    <small>
      {live ? 'Inactivity clock' : 'Inactivity at handler entry'} · {timeoutLapsed} /{' '}
      {timeoutLength} ticks (60 per second) · Handler {timeoutScript || 'timeOut'} ·{' '}
      {timeoutPlay ? 'Counts during script pause' : 'Freezes during script pause'}
      {pauseState && ' · Script paused'}
    </small>
  );
}

export function InputTraceDetails({
  inputState,
  tick,
  live = false,
}: {
  inputState: NonNullable<TraceRow['inputState']>;
  tick: number;
  live?: boolean;
}) {
  const {
    inside,
    x,
    y,
    button,
    spriteId,
    castId,
    clickSpriteId,
    clickCastId,
    clickX,
    clickY,
    clickTick,
    rollTick,
    keyTick,
  } = inputState;
  return (
    <details>
      <summary>
        {live ? 'Latest input' : 'Input at handler entry'} · ({x}, {y}) px ·{' '}
        {button === 'none' ? 'Released' : `Held ${button}`}
      </summary>
      <div>
        <small>
          {!inside
            ? 'Outside Stage'
            : spriteId
              ? `Hit sprite ${spriteId} · Cast ${castId}`
              : 'Stage background'}
          {inputState.charIndex !== undefined && (
            <>
              {' '}
              · Character {inputState.charIndex} · Word {inputState.wordIndex} · Line{' '}
              {inputState.lineIndex}
            </>
          )}
        </small>
      </div>
      <div>
        <small>
          {clickTick || clickSpriteId || clickX || clickY
            ? `Last press at (${clickX}, ${clickY}) px · ${clickSpriteId ? `Sprite ${clickSpriteId} · Cast ${clickCastId}` : 'Stage background'}`
            : 'No recorded press'}
        </small>
      </div>
      <small>
        Elapsed ticks · Press {tick - clickTick} · Movement {tick - rollTick} · Key {tick - keyTick}
        {' · Latest '}
        {tick - Math.max(clickTick, rollTick, keyTick)}
      </small>
    </details>
  );
}

export function StageInputDetails({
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
      {event.phase} ·{' '}
      {'code' in event
        ? event.phase === 'cancel'
          ? 'All keys released'
          : `${event.key === ' ' ? 'Space' : event.key} (${event.code})${event.repeat ? ' · Repeat' : ''}`
        : `${event.pointerType} · ${event.button} · (${event.x}, ${event.y}) px`}
      {modifiers.length > 0 && ` · ${modifiers.join(' + ')}`}
      {(event.kind === 'primaryPointer' || event.kind === 'primaryKey') &&
        ` · Primary handler · ${event.handler ?? event.kind}`}
      {'charIndex' in event &&
        event.charIndex > 0 &&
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
                spriteHits,
                keyboard,
                inputState,
                timeoutState,
                fields,
                editShortCutsEnabled,
                itemDelimiter,
              },
              index,
            ) => (
              <li key={index} data-outcome={outcome}>
                <strong>{name}</strong>
                {' · '}
                {'spriteId' in event
                  ? (sprites.get(event.spriteId) ?? (event.spriteId || 'Stage background'))
                  : event.kind === 'timeOut'
                    ? 'Movie'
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
                {'phase' in event && <StageInputDetails event={event} />}
                {keyboard && <KeyboardTraceDetails keyboard={keyboard} />}
                {inputState && <InputTraceDetails inputState={inputState} tick={event.tick} />}
                {event.kind === 'timeOut' && (
                  <small>
                    Inactivity · {event.activity} · Handler {event.handler ?? event.kind}
                  </small>
                )}
                {timeoutState && <TimeoutTraceDetails timeoutState={timeoutState} />}
                {fields && <FieldTraceDetails fields={fields} />}
                {itemDelimiter !== undefined && (
                  <small>Item delimiter at handler entry · {JSON.stringify(itemDelimiter)}</small>
                )}
                {editShortCutsEnabled !== undefined && (
                  <small>Clipboard at handler entry · {editShortCutsEnabled ? 'On' : 'Off'}</small>
                )}
                {!!spriteHits?.length && <SpriteHitDetails hits={spriteHits} />}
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
