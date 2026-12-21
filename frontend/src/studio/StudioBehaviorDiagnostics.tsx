import { Plus, X } from 'lucide-react';
import {
  STUDIO_DEFAULT_FLOAT_PRECISION,
  STUDIO_FIELD_SCROLL_LIMIT,
  STUDIO_DEFAULT_TRACE_SETTINGS,
  type StudioTraceSettings,
} from '../behaviors/language-contract';
import { directorCommandModifier } from '../behaviors/director-keys';
import { initialFieldValue } from '../behaviors/field-text';
import { editTextRunsForChange } from '../behaviors/text-runs';
import { timerRemainingMs } from '../behaviors/timer-objects';
import { defaultStudioTimeoutState, type StudioTimeoutState } from '../behaviors/timeout-state';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BehaviorDiagnosticMessage } from '../behaviors/BehaviorDiagnosticMessage';
import { BehaviorSourceCode } from '../behaviors/BehaviorSource';
import { studioScriptClosure, studioScriptKind } from '../behaviors/studio-scripts';
import type { BehaviorDefinition } from '../behaviors/document';
import {
  compileStudioBehavior,
  defaultStudioInputState,
  isStudioSpriteId,
  isStudioKeyCode,
  type BehaviorParameterType,
  type BehaviorStudioEvent,
  type BehaviorStudioScope,
  type StudioMessagePayload,
  type StudioFieldState,
  type StudioInputState,
  type StudioSpriteHit,
} from '../behaviors/language';
import {
  BEHAVIOR_LIMITS,
  BEHAVIOR_STUDIO_VERSION,
  studioKeyPhasesFor,
  studioPointerButtons,
  studioPointerPhases,
  studioPointerTypes,
  studioPrimarySlots,
  studioTimeoutActivities,
} from '../behaviors/language-contract';
import type { StudioSimulationView } from '../simulation/service';
import {
  defaultStudioBehaviorTrialEvent,
  evaluateStudioBehaviorTrial,
  parseStudioBehaviorTrialEvent,
  studioBehaviorEventScope,
  studioBehaviorTracePointsToSender,
  studioBehaviorTraceTrialSeed,
  studioBehaviorTrialEventKinds,
  trialGeometryFields,
  type StudioBehaviorTrialResult,
  type StudioBehaviorTrialSeed as TrialSeed,
} from './behavior-diagnostics';
import type { StudioBehaviorTrace } from './behavior-runtime';
import { spriteRegistration } from './sprite-registration';
import { measureStudioSprite } from './behavior-sprite-geometry';
import {
  GeometryTraceDetails,
  SpriteHitDetails,
  FieldTraceDetails,
  StageInputDetails,
  KeyboardTraceDetails,
  InputTraceDetails,
  TimeoutTraceDetails,
} from './StudioBehaviorTrace';
import {
  matchingStudioCastTargets,
  studioCastBindingTargets,
  studioScriptScope,
  studioScopeLabels,
  type StudioCastBehaviorTarget,
} from './cast-behaviors';
import { studioFieldCastIds, type StudioProjectV1 } from './document';
import { StudioTextPointProbe } from './StudioTextPointProbe';
import { StudioFieldLayoutTrial } from './StudioFieldLayoutTrial';
import { StudioHitTrial } from './StudioHitTrial';
import { StudioTimerTrial } from './StudioTimerTrial';
import type { StudioTimerSnapshot } from './timers';
import './behavior-diagnostics.css';

type Inspection = {
  seed: TrialSeed;
  row: StudioBehaviorTrace;
  trigger: HTMLButtonElement;
};
type TraceTarget = { id: string; label: string };
type TrialValueType = 'number' | 'boolean' | 'text';
type PayloadType = StudioMessagePayload['type'] | 'none';
type ArgumentDraft = { type: StudioMessagePayload['type']; value: string };
type GeometryDraft = Partial<
  Record<(typeof trialGeometryFields)[number] | 'channel' | 'moveable' | 'constraintId', string>
>;

function geometryFieldType(field: string): TrialValueType {
  if (field === 'moveable') return 'boolean';
  return field === 'constraintId' ? 'text' : 'number';
}
const payloadDefaults: Record<PayloadType, string> = {
  none: '',
  number: '0',
  decimal: '0',
  text: '',
  boolean: 'false',
};

const rowsPerPage = 80;
const traceLabels: Record<string, string> = {
  sceneId: 'Scene ID',
  spriteId: 'Sprite ID',
  castId: 'Cast member ID',
  spanId: 'Span ID',
  bodyId: 'Body ID',
  colliderId: 'Collider ID',
  otherBodyId: 'Other body ID',
  otherColliderId: 'Other collider ID',
  contactId: 'Contact ID',
  contactKind: 'Contact kind',
  normalImpulseMilliNs: 'Normal impulse (mN·s)',
  arrivalOrdinal: 'Arrival ordinal',
  frame: 'Frame',
  tick: 'Tick',
  input: 'Input',
  message: 'Message name',
  senderSpriteId: 'Sender sprite ID',
  senderBindingId: 'Sender binding ID',
  timerName: 'Timer name',
  handler: 'Timer handler',
  instance: 'Child instance',
  periodMs: 'Period (ms)',
  dueTick: 'Due tick',
  iteration: 'Iteration',
  repeating: 'Repeating',
  persistent: 'Persistent',
  activity: 'Activity',
  panoramaNode: 'Panorama node ID',
  targetNodeId: 'Destination node ID',
  hotspotId: 'Hotspot ID',
  pan: 'Pan (°)',
  tilt: 'Tilt (°)',
  fieldOfView: 'Field of view (°)',
  mediaKind: 'Media type',
  channel: 'Channel',
  timeMs: 'Source time (ms)',
  cuePointNumber: 'Cue number',
  cuePointName: 'Cue name',
  phase: 'Phase',
  key: 'Key',
  code: 'Physical code',
  repeat: 'Auto-repeat',
  pointerType: 'Pointer type',
  button: 'Button',
  x: 'Stage X (px)',
  y: 'Stage Y (px)',
  shift: 'Shift',
  ctrl: 'Ctrl',
  alt: 'Alt',
  meta: 'Meta',
  charIndex: 'Character index',
  wordIndex: 'Word index',
  lineIndex: 'Line index',
};
const fieldOptions: Partial<Record<string, readonly string[]>> = {
  mediaKind: ['audio', 'video'],
  input: ['pointer', 'touch', 'keyboard', 'api'],
  contactKind: ['begin', 'impact', 'end'],
  activity: studioTimeoutActivities,
  phase: studioPointerPhases,
  pointerType: studioPointerTypes,
  button: studioPointerButtons,
};
const timeoutLabels: Record<keyof StudioTimeoutState, string> = {
  timeoutLength: 'Timeout length (ticks)',
  timeoutLapsed: 'Elapsed inactivity (ticks)',
  timeoutScript: 'Timeout script name',
  timeoutMouse: 'Reset on pointer press',
  timeoutKeyDown: 'Reset on key press',
  timeoutPlay: 'Count during script pause',
  pauseState: 'Script paused',
};
const inputLabels: Record<keyof StudioInputState, string> = {
  x: 'Pointer X (px)',
  y: 'Pointer Y (px)',
  inside: 'Inside Stage',
  button: 'Held button',
  spriteId: 'Hit sprite ID',
  castId: 'Hit Cast member ID',
  charIndex: 'Hit character number',
  wordIndex: 'Hit word number',
  lineIndex: 'Hit line number',
  clickX: 'Press X (px)',
  clickY: 'Press Y (px)',
  clickSpriteId: 'Pressed sprite ID',
  clickCastId: 'Pressed Cast member ID',
  clickTick: 'Last press tick',
  rollTick: 'Last movement tick',
  keyTick: 'Last key tick',
};

function traceTarget(
  event: BehaviorStudioEvent,
  sprites: ReadonlyMap<string, string>,
  members: ReadonlyMap<string, string>,
  scenes: ReadonlyMap<string, string>,
  spans: ReadonlyMap<string, { firstFrame: number; endFrame: number }>,
): TraceTarget {
  const scene = scenes.get(event.sceneId) ?? event.sceneId;
  if ('instance' in event && event.instance) return { id: 'movie', label: 'Movie' };
  const scope = studioBehaviorEventScope(event.kind);
  if ('castId' in event && scope === 'cast')
    return {
      id: `cast:${event.castId}`,
      label: `Cast · ${members.get(event.castId) ?? event.castId}`,
    };
  if ('spriteId' in event && scope === 'sprite') {
    const sprite = sprites.get(event.spriteId) ?? event.spriteId;
    const span = spans.get(event.spanId);
    return {
      id: event.spanId ? `span:${event.spanId}` : `sprite:${event.spriteId}`,
      label: span
        ? `${sprite} · ${scene} · frames ${span.firstFrame} through ${span.endFrame - 1}`
        : sprite,
    };
  }
  if (scope === 'movie') return { id: 'movie', label: 'Movie' };
  if (scope === 'scene') return { id: `scene:${event.sceneId}`, label: `Scene · ${scene}` };
  return {
    id: `frame:${event.sceneId}:${event.frame}`,
    label: `${scene} · Frame ${event.frame}`,
  };
}

function ValueField({
  label,
  type,
  value,
  onChange,
  options,
  list,
}: {
  label: string;
  type: TrialValueType;
  value: string;
  onChange: (raw: string) => void;
  options?: readonly string[];
  list?: string;
}) {
  const choices = options ?? (type === 'boolean' ? ['true', 'false'] : undefined);
  return (
    <label>
      {label}
      {choices ? (
        <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
          <option value="">Choose a value</option>
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          list={list}
          step={type === 'number' ? 'any' : undefined}
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      )}
    </label>
  );
}

function trialValue(value: string, type: TrialValueType) {
  if (type === 'boolean' && value) return value === 'true';
  return type === 'number' && value.trim() ? Number(value) : value;
}

function trialField<T extends string>(name: T, initial: unknown, edit?: string) {
  const type: TrialValueType =
    typeof initial === 'number' ? 'number' : typeof initial === 'boolean' ? 'boolean' : 'text';
  return { name, type, value: edit ?? String(initial ?? '') };
}

function trialParameterType(type: BehaviorParameterType): TrialValueType {
  if (type === 'decimal') return 'number';
  return type === 'number' || type === 'boolean' ? type : 'text';
}

function PayloadFields({
  type,
  value,
  index,
  multiple,
  onChange,
}: {
  type: PayloadType;
  value: string;
  index: number;
  multiple: boolean;
  onChange: (type: PayloadType, value: string) => void;
}) {
  const label = index ? `Argument ${index + 1}` : 'Payload';
  return (
    <div className="studio-diagnostics-fields">
      <label>
        {label} type
        <select
          value={type}
          onChange={(event) => {
            const next = event.currentTarget.value as PayloadType;
            onChange(next, payloadDefaults[next]);
          }}
        >
          {Object.keys(payloadDefaults)
            .filter((name) => !multiple || name !== 'none')
            .map((name) => (
              <option key={name}>{name}</option>
            ))}
        </select>
      </label>
      {type !== 'none' && (
        <label>
          {label} value
          {type === 'text' ? (
            <textarea
              rows={2}
              maxLength={BEHAVIOR_LIMITS.sourceLength}
              value={value}
              onChange={(event) => onChange(type, event.currentTarget.value)}
            />
          ) : type === 'boolean' ? (
            <select value={value} onChange={(event) => onChange(type, event.currentTarget.value)}>
              <option>false</option>
              <option>true</option>
            </select>
          ) : (
            <input
              type="number"
              step="any"
              value={value}
              onChange={(event) => onChange(type, event.currentTarget.value)}
            />
          )}
        </label>
      )}
      {multiple && (
        <button
          type="button"
          className="studio-action-icon"
          aria-label={`Remove argument ${index + 1}`}
          title={`Remove argument ${index + 1}`}
          onClick={() => onChange('none', '')}
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ArgumentFields({
  values,
  onChange,
}: {
  values: ArgumentDraft[];
  onChange: (items: ArgumentDraft[]) => void;
}) {
  return (
    <>
      {Array.from({ length: Math.max(1, values.length) }, (_, index) => (
        <PayloadFields
          key={index}
          index={index}
          multiple={values.length > 1}
          type={values[index]?.type ?? 'none'}
          value={values[index]?.value ?? ''}
          onChange={(type, value) => {
            const next = values.slice();
            if (type === 'none') next.splice(index, 1);
            else next[index] = { type, value };
            onChange(next);
          }}
        />
      ))}
      <div className="studio-diagnostics-tabs">
        <button
          type="button"
          aria-label="Add argument"
          title="Add argument"
          className="studio-action-icon"
          disabled={values.length >= BEHAVIOR_LIMITS.spriteMessageArguments}
          onClick={() => onChange([...values, { type: 'number', value: '0' }])}
        >
          <Plus size={15} aria-hidden="true" />
        </button>
        <small>
          {values.length} / {BEHAVIOR_LIMITS.spriteMessageArguments} arguments
        </small>
      </div>
    </>
  );
}

function TraceArguments({
  message,
  incoming,
}: {
  message: { payload?: StudioMessagePayload; args?: readonly StudioMessagePayload[] };
  incoming?: boolean;
}) {
  if (message.args)
    return message.args.map(({ type, value }, index) => (
      <small key={index}>
        {incoming ? 'Event argument' : 'Argument'} {index + 1} · {type} · {JSON.stringify(value)}
      </small>
    ));
  return (
    message.payload && (
      <small>
        {incoming ? 'Event payload' : 'Payload'} · {message.payload.type} ·{' '}
        {JSON.stringify(message.payload.value)}
      </small>
    )
  );
}

interface RunCapture {
  capture?: StudioSimulationView;
  live: boolean;
}

function CaptureStatus({ capture, live, subject }: RunCapture & { subject: string }) {
  const state = capture?.state;
  if (!capture || !state) return <p>Play the project to inspect {subject}.</p>;
  return (
    <p>
      {live && (state.status === 'running' || state.status === 'paused') ? 'Live run' : 'Last run'}
      {' · '}
      {state.status} · Saved revision {capture.diagramVersion} · Tick {state.tick}
    </p>
  );
}

function KeyboardCapture({ capture }: { capture: StudioSimulationView }) {
  const { keyboard, keyTargets } = capture.state?.behaviors ?? {};
  if (!keyboard || !keyTargets?.length) return null;
  const names = new Map(capture.project.sprites.map(({ id, name }) => [id, name]));
  return (
    <details className="studio-pointer-capture">
      <summary>Keyboard input</summary>
      <KeyboardTraceDetails keyboard={keyboard} />
      <p>Focus a target during playback. Leaving the Stage releases held keys.</p>
      <ul aria-label="Keyboard targets">
        {keyTargets.map((id) => (
          <li key={id}>{id ? (names.get(id) ?? id) : 'Stage background'}</li>
        ))}
      </ul>
    </details>
  );
}

function PointerCapture({ capture }: { capture: StudioSimulationView }) {
  const targets = capture.state?.behaviors?.pointerTargets;
  const phases = capture.state?.behaviors?.pointerPhases;
  if (!targets?.length) return null;
  const names = new Map(capture.project.sprites.map(({ id, name }) => [id, name]));
  return (
    <details className="studio-pointer-capture">
      <summary>Pointer input</summary>
      {phases?.length ? <p>Phases · {phases.join(', ')}</p> : null}
      {targets.includes('') ? (
        <p>All sprites and Stage background</p>
      ) : (
        <ul aria-label="Pointer targets">
          {targets.map((id) => (
            <li key={id}>{names.get(id) ?? id}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

function PrimaryCapture({ capture }: { capture: StudioSimulationView }) {
  const scripts = capture.state?.behaviors?.primaryScripts;
  const flushed = capture.state?.inputs?.reduce((count, row) => count + (row.flushed ? 1 : 0), 0);
  if (!scripts && !flushed) return null;
  return (
    <details className="studio-pointer-capture">
      <summary>Primary handlers</summary>
      {scripts && (
        <ul aria-label="Current primary handlers">
          {studioPrimarySlots.map((slot) => (
            <li key={slot}>
              <code>{slot}</code> · {scripts[slot] || 'Disconnected'}
            </li>
          ))}
        </ul>
      )}
      {!!flushed && <p>Flushed inputs · {flushed}</p>}
    </details>
  );
}

function RunTimers({ capture, live }: RunCapture) {
  const [query, setQuery] = useState('');
  const state = capture?.state;
  const timers = state?.behaviors?.timers ?? [];
  const timeout = state?.behaviors?.inactivity;
  const timeoutState = state?.behaviors?.timeoutState;
  const sprites = useMemo(
    () => new Map(capture?.project?.sprites.map(({ id, name }) => [id, name])),
    [capture?.project],
  );
  const search = query.trim().toLowerCase();
  const matches = timers.flatMap((timer) => {
    const target = timer.spriteId
      ? (sprites.get(timer.spriteId) ?? timer.spriteId)
      : timer.instance
        ? `Instance · ${timer.instance}`
        : 'Movie';
    const handler = timer.handler ?? (timer.spriteId ? 'spriteTimer' : 'timer');
    return [timer.name, target, handler].some((value) => value.toLowerCase().includes(search))
      ? [{ timer, target, handler }]
      : [];
  });
  return (
    <section className="studio-diagnostics-timers" aria-label="Run timers">
      <CaptureStatus capture={capture} live={live} subject="timers" />
      {state && (
        <>
          <section aria-label="Inactivity timeout">
            <h4>Inactivity timeout</h4>
            {timeout ? (
              <p>
                Activity · {timeout.activity} · {timeout.periodMs} ms · Due tick {timeout.dueTick}
                {' · '}Next iteration {timeout.iteration}
              </p>
            ) : (
              <p>No inactivity timeout set.</p>
            )}
            {timeoutState && <TimeoutTraceDetails timeoutState={timeoutState} live />}
          </section>
          <div className="studio-diagnostics-fields">
            <label>
              Search timers
              <input
                type="search"
                placeholder="Name, target or handler"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
          </div>
          {matches.length ? (
            <ul className="studio-diagnostics-rows" aria-label="Active timers">
              {matches.map(({ timer, target, handler }) => (
                <li key={timer.name}>
                  <strong>
                    {timer.name} · {target}
                  </strong>
                  <small>Handler · {handler}</small>
                  {timer.instance && <small>Binding {timer.senderBindingId}</small>}
                  <p>
                    {timer.repeating ? 'Every' : 'After'} {timer.periodMs} ms
                    {timer.persistent && ' · Persistent'}
                  </p>
                  <small>
                    Due tick {timer.dueTick} · Next iteration {timer.iteration}
                    {' · '}
                    {timerRemainingMs(timer.dueTick, state.tick)} ms remaining
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status">
              {timers.length ? 'No timers match your search.' : 'No active timers.'}
            </p>
          )}
        </>
      )}
      <p>
        Only persistent timers survive Stop. Reset clears all timers and the inactivity timeout.
      </p>
    </section>
  );
}

function GlobalVariables({ capture, live }: RunCapture) {
  const [query, setQuery] = useState('');
  const state = capture?.state;
  const globals = state?.behaviors?.globals;
  const rows = useMemo(
    () =>
      Object.entries(globals ?? {}).map(([name, value]) => [name, JSON.stringify(value)] as const),
    [globals],
  );
  const search = query.trim().toLowerCase();
  const matching = rows.filter(
    ([name, value]) => name.toLowerCase().includes(search) || value.toLowerCase().includes(search),
  );
  return (
    <section className="studio-diagnostics-globals" aria-label="Global variables">
      <CaptureStatus capture={capture} live={live} subject="global variables" />
      <div className="studio-diagnostics-fields">
        <label>
          Search globals
          <input
            type="search"
            placeholder="Name or value"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
      </div>
      {matching.length ? (
        <table aria-label="Global values">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {matching.map(([name, value]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>
                  <code>{value}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        state && (
          <p role="status">
            {rows.length ? 'No globals match your search.' : 'No globals in this run.'}
          </p>
        )
      )}
      <p>
        Use <code>clearGlobals</code> in a handler or parent method to reset all globals to their
        declared initial values.
      </p>
    </section>
  );
}

const traceLoadLabels = ['Off', 'Cast member names', 'Names, frame and movie'] as const;

function describeTrace(settings: StudioTraceSettings) {
  const { trace, traceLoad, traceLogFile } = settings;
  return [trace ? 'Statements on' : 'Statements off', 'Loads ' + traceLoad, traceLogFile]
    .filter(Boolean)
    .join(' · ');
}

function TrialTraceSettings({
  settings,
  onChange,
}: {
  settings: StudioTraceSettings;
  onChange: (settings: StudioTraceSettings) => void;
}) {
  return (
    <details>
      <summary>Trace settings at handler entry · {describeTrace(settings)}</summary>
      <fieldset>
        <legend>Trace settings</legend>
        <label>
          <input
            type="checkbox"
            checked={settings.trace}
            onChange={(event) => onChange({ ...settings, trace: event.currentTarget.checked })}
          />
          Trace statements
        </label>
        <div className="studio-diagnostics-fields">
          <label>
            Trace load level
            <select
              value={settings.traceLoad}
              onChange={(event) =>
                onChange({
                  ...settings,
                  traceLoad: Number(event.currentTarget.value) as StudioTraceSettings['traceLoad'],
                })
              }
            >
              {traceLoadLabels.map((label, level) => (
                <option key={level} value={level}>
                  {level} · {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trace log file name
            <input
              type="text"
              maxLength={128}
              placeholder="Run.txt"
              value={settings.traceLogFile}
              onChange={(event) =>
                onChange({ ...settings, traceLogFile: event.currentTarget.value })
              }
            />
          </label>
        </div>
        <small>Trials keep messages in memory and skip Cast loading.</small>
      </fieldset>
    </details>
  );
}

function TrialResult({ result }: { result: StudioBehaviorTrialResult }) {
  if (!result.ok)
    return (
      <section aria-label="Trial result">
        <p role="status">Trial stopped during {result.stage}.</p>
        {result.path && <p>{result.path}</p>}
        <BehaviorDiagnosticMessage diagnostic={result.diagnostic} studio />
      </section>
    );
  return (
    <section aria-label="Trial result">
      <p role="status">
        {result.suspendedAtLine
          ? `Trial stopped at play on line ${result.suspendedAtLine}. Use Play to run the sequence and continue this handler.`
          : `Handler completed at line ${result.handler.line}, column ${result.handler.column}.`}
      </p>
      {result.propagation && <p>Propagation · {result.propagation}</p>}
      {result.output && (
        <>
          <h4>Message output</h4>
          <ol aria-label="Trial messages">
            {result.output.map(
              ({ text, line, column, category, logFile, functionName, sourceId }, index) => (
                <li key={index}>
                  <strong>
                    {category === 'statement' ? 'Statement' : category === 'load' ? 'Load' : 'Put'}
                  </strong>
                  {' · '}
                  <span>
                    Line {line}, column {column}
                  </span>
                  {functionName && ` · ${functionName}()`}
                  {sourceId && ` · ${sourceId}`}
                  {logFile && ` · ${logFile}`}
                  <pre>{text}</pre>
                </li>
              ),
            )}
          </ol>
          {result.outputTruncated && <p>Output shortened for this handler.</p>}
        </>
      )}
      {result.nextRandomSeed !== undefined && <p>Next random seed · {result.nextRandomSeed}</p>}
      {result.nextFloatPrecision !== undefined && (
        <p>Next float precision · {result.nextFloatPrecision}</p>
      )}
      {result.nextTraceSettings && (
        <p>Next trace settings · {describeTrace(result.nextTraceSettings)}</p>
      )}
      {result.effects.length > 0 ? (
        <ol aria-label="Proposed effects">
          {result.effects.map(({ kind, ...effect }, index) => (
            <li key={index}>
              <strong>{kind}</strong>
              <pre>{JSON.stringify(effect, null, 2)}</pre>
            </li>
          ))}
        </ol>
      ) : (
        <p>No effects proposed.</p>
      )}
      {Object.keys(result.initialProperties).length > 0 && (
        <div className="studio-diagnostics-property-values">
          <div>
            <h4>Initial properties</h4>
            <pre>{JSON.stringify(result.initialProperties, null, 2)}</pre>
          </div>
          <div>
            <h4>Resulting properties</h4>
            <pre>{JSON.stringify(result.properties, null, 2)}</pre>
          </div>
        </div>
      )}
      {result.initialGlobals && result.globals && (
        <div className="studio-diagnostics-property-values">
          <div>
            <h4>Initial globals</h4>
            <pre>{JSON.stringify(result.initialGlobals, null, 2)}</pre>
          </div>
          <div>
            <h4>Resulting globals</h4>
            <pre>{JSON.stringify(result.globals, null, 2)}</pre>
          </div>
        </div>
      )}
      <details>
        <summary>Resolved trial inputs</summary>
        <pre>
          {JSON.stringify(
            {
              event: result.event,
              parameters: result.parameters,
              listenerSpriteIds: result.listenerSpriteIds,
              spriteGeometry: result.spriteGeometry,
              spriteHits: result.spriteHits,
              keyboard: result.keyboard,
              inputState: result.inputState,
              fields: result.fields,
              editShortCutsEnabled: result.editShortCutsEnabled,
              itemDelimiter: result.itemDelimiter,
              randomSeed: result.randomSeed,
              floatPrecision: result.floatPrecision,
              traceSettings: result.traceSettings,
              clock: result.clock,
              timerStartTick: result.timerStartTick,
              frameTempo: result.frameTempo,
              authoredFrameTempo: result.authoredFrameTempo,
              timers: result.timers,
              timeoutState: result.timeoutState,
            },
            null,
            2,
          )}
        </pre>
      </details>
    </section>
  );
}

function SharedSources({
  source,
  definitions,
}: {
  source: BehaviorDefinition;
  definitions?: readonly BehaviorDefinition[];
}) {
  if (!definitions?.length) return null;
  const used = studioScriptClosure(definitions, [source.id]);
  return definitions
    .filter(({ id }) => id !== source.id && used.has(id))
    .map((dependency) => (
      <details key={dependency.id}>
        <summary>Shared script · {dependency.name}</summary>
        <p>{dependency.id}</p>
        <BehaviorSourceCode source={dependency} />
      </details>
    ));
}

function HandlerTrial({
  definitions,
  seed,
  project,
}: {
  definitions: readonly BehaviorDefinition[];
  seed?: TrialSeed;
  project?: StudioProjectV1;
}) {
  const [sourceId, setSourceId] = useState(seed ? 'captured' : '');
  const [scope, setScope] = useState<BehaviorStudioScope>(seed?.scope ?? 'sprite');
  const [handlerKind, setHandlerKind] = useState<BehaviorStudioEvent['kind'] | ''>(
    seed?.event.kind ?? '',
  );
  const [eventEdits, setEventEdits] = useState<Record<string, string>>({});
  const [parameterEdits, setParameterEdits] = useState<Record<string, string>>({});
  const [argumentEdits, setArgumentEdits] = useState<ArgumentDraft[]>();
  const [listenerEdits, setListenerEdits] = useState<string>();
  const [fieldEdits, setFieldEdits] = useState<StudioFieldState>();
  const [tempoEdits, setTempoEdits] = useState<{
    frameTempo?: string;
    authoredFrameTempo?: string;
  }>({});
  const [randomSeedEdit, setRandomSeedEdit] = useState<string>();
  const [precisionEdit, setPrecisionEdit] = useState<string>();
  const [traceEdit, setTraceEdit] = useState<StudioTraceSettings>();
  const [delimiterEdit, setDelimiterEdit] = useState<string>();
  const [clipboardEdit, setClipboardEdit] = useState<boolean>();
  const [timerEdits, setTimerEdits] = useState<StudioTimerSnapshot[]>();
  const [timeoutEdits, setTimeoutEdits] = useState<
    Partial<Record<keyof StudioTimeoutState, string>>
  >({});
  const [inputEdits, setInputEdits] = useState<Partial<Record<keyof StudioInputState, string>>>({});
  const spriteList = useId();
  const panoramaList = useId();
  const [keyboardEdits, setKeyboardEdits] = useState<
    Partial<Record<'heldCodes' | 'lastKey' | 'lastCode' | 'commandModifier', string>>
  >({});
  const [heldKeyEdits, setHeldKeyEdits] = useState<Record<string, string>>({});
  const [hitEdits, setHitEdits] = useState<StudioSpriteHit[]>();
  const [geometryEdits, setGeometryEdits] = useState<Record<string, GeometryDraft>>({});
  const [result, setResult] = useState<StudioBehaviorTrialResult>();
  const fromCapture = sourceId === 'captured' ? seed : undefined;
  const source = fromCapture?.source ?? definitions.find(({ id }) => `saved:${id}` === sourceId);
  const library = fromCapture ? fromCapture.definitions : definitions;
  const compiled = useMemo(
    () => source && compileStudioBehavior(source.source, source.version, scope, library),
    [scope, source, library],
  );
  const program = compiled?.ok ? compiled.program : undefined;
  const kinds = studioBehaviorTrialEventKinds(scope).filter((kind) =>
    program?.handlers.some((handler) => handler.kind === kind),
  );
  // An instance callback lives in the parent script, outside the movie's own handlers.
  if (
    program &&
    fromCapture &&
    scope === 'movie' &&
    'instance' in fromCapture.event &&
    fromCapture.event.instance &&
    !kinds.includes(fromCapture.event.kind)
  )
    kinds.push(fromCapture.event.kind);
  const kind = handlerKind && kinds.includes(handlerKind) ? handlerKind : kinds[0];
  const classicPhases = program?.handlers.flatMap((handler) =>
    handler.kind !== 'message' && handler.kind === kind && handler.keyPhase
      ? [handler.keyPhase]
      : [],
  );
  const baseEvent = kind
    ? fromCapture?.event.kind === kind
      ? fromCapture.event
      : defaultStudioBehaviorTrialEvent(kind)
    : undefined;
  if (baseEvent && 'code' in baseEvent && fromCapture?.event.kind !== kind && classicPhases?.length)
    baseEvent.phase = classicPhases[0];
  const panoramaTrial =
    baseEvent && 'panoramaNode' in baseEvent && fromCapture?.event.kind !== kind;
  const panoramaProject = fromCapture?.project ?? project;
  const panoramas = useMemo(() => {
    if (!panoramaTrial || !panoramaProject) return [];
    const members = new Map(panoramaProject.cast.map((member) => [member.id, member.content]));
    return panoramaProject.sprites.flatMap((sprite) => {
      const content = members.get(sprite.castId);
      if (content?.kind !== 'panorama') return [];
      const node = content.nodes.find(({ id }) => id === content.startNodeId);
      return node ? [{ sprite, node }] : [];
    });
  }, [panoramaTrial, panoramaProject]);
  const tour =
    eventEdits.spriteId === undefined
      ? panoramas[0]
      : panoramas.find(({ sprite }) => sprite.id === eventEdits.spriteId);
  let initialEvent = baseEvent;
  if (tour && baseEvent && 'panoramaNode' in baseEvent) {
    const { node, sprite } = tour;
    const link = node.hotspots.find((h) => !h.disabled) ?? node.hotspots[0];
    const enter = kind === 'nodeEnter' || kind === 'spriteNodeEnter';
    const exit = kind === 'nodeExit' || kind === 'spriteNodeExit';
    initialEvent = {
      ...baseEvent,
      spriteId: sprite.id,
      castId: sprite.castId,
      panoramaNode: node.id,
      hotspotId: enter ? 0 : (link?.id ?? (exit ? 0 : 1)),
      targetNodeId: enter ? node.id : (link?.targetNodeId ?? node.id),
      pan: node.pan,
      tilt: node.tilt,
      fieldOfView: node.fieldOfView,
    };
  }
  const primary = kind === 'primaryKey' || kind === 'primaryPointer';
  const media = initialEvent && 'mediaKind' in initialEvent ? initialEvent : undefined;
  const audio = (eventEdits.mediaKind ?? media?.mediaKind) === 'audio';
  const handlerOptions =
    (primary || kind === 'timer' || kind === 'spriteTimer' || kind === 'timeOut') &&
    initialEvent &&
    !('instance' in initialEvent)
      ? program?.handlers.flatMap((handler) => {
          if (handler.kind !== kind) return [];
          const name = primary ? handler.primaryHandler : handler.timerHandler;
          return [name ?? handler.kind];
        })
      : undefined;
  const eventFields = Object.entries({
    ...(handlerOptions?.length && {
      handler: fromCapture?.event.kind === kind ? kind : handlerOptions[0],
    }),
    ...initialEvent,
  })
    .filter(
      ([name]) =>
        name !== 'kind' &&
        name !== 'payload' &&
        name !== 'args' &&
        !(audio && ['spriteId', 'spanId', 'bodyId'].includes(name)),
    )
    .map(([name, value]) => trialField(name, value, eventEdits[name]));
  const message = initialEvent && 'message' in initialEvent ? initialEvent : undefined;
  const eventValues = Object.fromEntries(
    eventFields.map(({ name, value, type }) => [name, trialValue(value, type)]),
  );
  if (audio) Object.assign(eventValues, { spriteId: '', spanId: '', bodyId: '' });
  if (eventValues.handler === kind && initialEvent && !('handler' in initialEvent))
    delete eventValues.handler;
  const capturedInput = fromCapture?.event.kind === kind ? fromCapture?.inputState : undefined;
  // Saved trials follow event edits until an observation is explicitly overridden.
  const sample =
    initialEvent && program?.usesInputState && !capturedInput
      ? parseStudioBehaviorTrialEvent({ ...initialEvent, ...eventValues }, scope)
      : undefined;
  const inputState =
    capturedInput ??
    (sample && initialEvent
      ? defaultStudioInputState(sample.ok ? sample.event : initialEvent)
      : undefined);
  const inputFields =
    inputState &&
    (Object.keys(inputLabels) as (keyof StudioInputState)[]).map((name) =>
      trialField(name, inputState[name] ?? 0, inputEdits[name]),
    );
  const editInput = (name: keyof StudioInputState, value: string) => {
    const edits = { ...inputEdits, [name]: value };
    if (name === 'inside' && value === 'false') {
      edits.spriteId = '';
      edits.castId = '';
    }
    if (name === 'spriteId' || name === 'clickSpriteId') {
      const sprite = project?.sprites.find(({ id }) => id === value);
      if (sprite || !value)
        edits[name === 'spriteId' ? 'castId' : 'clickCastId'] = sprite?.castId ?? '';
      if (name === 'spriteId' && value) edits.inside = 'true';
    }
    if (name === 'spriteId' || (name === 'inside' && value === 'false'))
      edits.charIndex = edits.wordIndex = edits.lineIndex = '0';
    setInputEdits(edits);
    setResult(undefined);
  };
  const initialArgs = message?.args ?? (message?.payload ? [message.payload] : []);
  const argumentValues =
    argumentEdits ?? initialArgs.map(({ type, value }) => ({ type, value: String(value) }));
  const listeners = listenerEdits ?? fromCapture?.listenerSpriteIds?.join('\n') ?? '';
  const initialParameters = fromCapture?.parameters ?? {};
  const keyEvent = initialEvent && 'code' in initialEvent ? initialEvent : undefined;
  const keyboard = fromCapture?.event.kind === kind ? fromCapture?.keyboard : undefined;
  const capturedFields = fromCapture?.event.kind === kind ? fromCapture?.fields : undefined;
  const capturedTiming = fromCapture?.event.kind === kind ? fromCapture : undefined;
  const timeoutState =
    capturedTiming?.timeoutState ??
    (kind && program?.usesTimeout ? defaultStudioTimeoutState() : undefined);
  const timeoutFields =
    timeoutState &&
    (Object.keys(timeoutLabels) as (keyof StudioTimeoutState)[]).map((name) =>
      trialField(name, timeoutState[name], timeoutEdits[name]),
    );
  const traceSettings = traceEdit ?? capturedTiming?.traceSettings;
  const floatPrecision =
    kind && (program?.usesFloatPrecision || capturedTiming?.floatPrecision !== undefined)
      ? (precisionEdit ?? String(capturedTiming?.floatPrecision ?? STUDIO_DEFAULT_FLOAT_PRECISION))
      : undefined;
  const randomSeed =
    kind && (program?.usesRandom || capturedTiming?.randomSeed !== undefined)
      ? (randomSeedEdit ?? String(capturedTiming?.randomSeed ?? 1))
      : undefined;
  const tempoFields =
    kind && (program?.usesFrameTempo || capturedTiming?.frameTempo !== undefined)
      ? [
          trialField('frameTempo', capturedTiming?.frameTempo ?? 30, tempoEdits.frameTempo),
          trialField(
            'authoredFrameTempo',
            capturedTiming?.authoredFrameTempo ?? 30,
            tempoEdits.authoredFrameTempo,
          ),
        ]
      : [];
  const capturedDelimiter =
    fromCapture?.event.kind === kind ? fromCapture?.itemDelimiter : undefined;
  const itemDelimiter =
    kind && (capturedDelimiter !== undefined || program?.itemDelimiterReaderEvents?.includes(kind))
      ? (delimiterEdit ?? capturedDelimiter ?? ',')
      : undefined;
  const capturedClipboard =
    fromCapture?.event.kind === kind ? fromCapture?.editShortCutsEnabled : undefined;
  const editShortCutsEnabled =
    kind && (capturedClipboard !== undefined || program?.editShortCutsReaderEvents?.includes(kind))
      ? (clipboardEdit ?? capturedClipboard ?? true)
      : undefined;
  const timers = timerEdits ?? (fromCapture?.event.kind === kind ? fromCapture?.timers : undefined);
  const fields = useMemo((): StudioFieldState | undefined => {
    if (fieldEdits || capturedFields) return fieldEdits ?? capturedFields;
    if (!kind || !program?.fieldReaderEvents?.includes(kind)) return;
    const cast = new Map(project?.cast.map(({ id, content }) => [id, content]));
    const fieldIds = project && studioFieldCastIds(project);
    return {
      focus: 'score',
      values:
        project?.sprites.flatMap(({ id, castId, editable }) => {
          const content = cast.get(castId);
          return content?.kind === 'text' && fieldIds?.has(castId)
            ? [initialFieldValue(id, content, editable ?? content.editable ?? false)]
            : [];
        }) ?? [],
    };
  }, [capturedFields, fieldEdits, kind, program, project]);
  const phase = eventEdits.phase ?? keyEvent?.phase;
  const key = eventEdits.key ?? keyEvent?.key ?? '';
  const code = eventEdits.code ?? keyEvent?.code ?? '';
  const keyboardFields =
    keyEvent || (kind && program?.keyboardReaderEvents?.includes(kind)) || keyboard
      ? {
          heldCodes:
            keyboardEdits.heldCodes ??
            (keyboard?.heldCodes ?? (phase === 'down' ? [code] : [])).join(' '),
          lastKey: keyboardEdits.lastKey ?? keyboard?.lastKey ?? key,
          lastCode: keyboardEdits.lastCode ?? keyboard?.lastCode ?? code,
          ...((program?.usesCommandModifier || keyboard?.commandModifier) && {
            commandModifier:
              keyboardEdits.commandModifier ??
              keyboard?.commandModifier ??
              directorCommandModifier(),
          }),
        }
      : undefined;
  const heldCodes = keyboardFields?.heldCodes.split(/[\s,]+/).filter(Boolean) ?? [];
  const heldKeys = heldCodes.map((held) => {
    if (held === keyboardFields?.lastCode) return keyboardFields.lastKey;
    if (!isStudioKeyCode(held)) return '';
    return (
      heldKeyEdits[held] ??
      keyboard?.heldKeys?.[keyboard.heldCodes.indexOf(held)] ??
      (held === keyboard?.lastCode ? keyboard.lastKey : '')
    );
  });
  const hits =
    hitEdits ?? (fromCapture?.event.kind === kind ? fromCapture?.spriteHits : undefined) ?? [];
  const geometryParameters = program?.spriteGeometryParameters ?? [];
  // Two parameters can refer to one sprite. Keep edits with its ID across binding changes.
  const geometryRows = new Map<string, { name: string; values: GeometryDraft }>();
  const eventSpriteId =
    program?.eventSpriteGeometry && eventFields.find(({ name }) => name === 'spriteId')?.value;
  const geometryTargets = geometryParameters.map((name) => ({
    name,
    spriteId: parameterEdits[name] ?? initialParameters[name],
  }));
  if (eventSpriteId !== undefined)
    geometryTargets.push({ name: 'event.spriteId', spriteId: eventSpriteId });
  for (const { name, spriteId } of geometryTargets) {
    if (!isStudioSpriteId(spriteId) || geometryRows.has(spriteId)) continue;
    const captured = fromCapture?.spriteGeometry?.find((entry) => entry.spriteId === spriteId);
    const values: GeometryDraft = {};
    for (const field of trialGeometryFields)
      values[field] = geometryEdits[spriteId]?.[field] ?? String(captured?.[field] ?? '');
    if (program?.eventSpriteChannel || captured?.channel !== undefined)
      values.channel = geometryEdits[spriteId]?.channel ?? String(captured?.channel ?? '');
    if (program?.usesMoveableSprite || captured?.moveable !== undefined)
      values.moveable = geometryEdits[spriteId]?.moveable ?? String(captured?.moveable ?? '');
    if (program?.usesSpriteConstraint || captured?.constraintId !== undefined)
      values.constraintId = geometryEdits[spriteId]?.constraintId ?? captured?.constraintId ?? '';
    geometryRows.set(spriteId, { name, values });
  }
  const loadSavedSprite = (name: string, spriteId: string) => {
    const sprite = project?.sprites.find(({ id }) => id === spriteId);
    if (!sprite) return;
    const member = project?.cast.find(({ id }) => id === sprite.castId);
    const geometry = measureStudioSprite(
      {
        transform: sprite.transform,
        scale: 1,
        pivot: spriteRegistration(sprite, member?.content)?.point,
      },
      member?.content.kind === 'asset' || member?.content.kind === 'vector',
    )?.geometry;
    const values = Object.fromEntries(
      trialGeometryFields.map((field) => [field, String(geometry?.[field] ?? '')]),
    );
    if (name === 'event.spriteId') setEventEdits((before) => ({ ...before, spriteId }));
    else setParameterEdits((before) => ({ ...before, [name]: spriteId }));
    // A saved layout has no runtime channel, effective drag permission or active constraint.
    setGeometryEdits((before) => ({
      ...before,
      [spriteId]: { ...values, channel: '', moveable: '', constraintId: '' },
    }));
    setResult(undefined);
  };
  const resetInputs = () => {
    setHandlerKind('');
    setEventEdits({});
    setParameterEdits({});
    setArgumentEdits(undefined);
    setListenerEdits(undefined);
    setHitEdits(undefined);
    setGeometryEdits({});
    setKeyboardEdits({});
    setHeldKeyEdits({});
    setInputEdits({});
    setFieldEdits(undefined);
    setClipboardEdit(undefined);
    setRandomSeedEdit(undefined);
    setTraceEdit(undefined);
    setDelimiterEdit(undefined);
    setTempoEdits({});
    setTimerEdits(undefined);
    setTimeoutEdits({});
    setResult(undefined);
  };
  return (
    <form
      className="studio-diagnostics-form"
      aria-label="Handler trial"
      onSubmit={(event) => {
        event.preventDefault();
        if (!source || !kind || !program) return;
        const args = message
          ? argumentValues.map(({ type, value }) => ({
              type,
              value: trialValue(value, trialParameterType(type)),
            }))
          : [];
        const parameters = Object.fromEntries(
          program.parameters.flatMap(({ name, type }) => {
            const raw = parameterEdits[name];
            if (raw === undefined)
              return Object.hasOwn(initialParameters, name)
                ? [[name, initialParameters[name]]]
                : [];
            if (raw === '' && type !== 'text') return [];
            return [[name, trialValue(raw, trialParameterType(type))]];
          }),
        );
        setResult(
          evaluateStudioBehaviorTrial({
            project: fromCapture?.project ?? project,
            source,
            definitions: library,
            scope,
            event: {
              kind,
              ...eventValues,
              ...(args.length === 1 && { payload: args[0] }),
              ...(args.length > 1 && { args }),
            },
            parameters,
            fields,
            editShortCutsEnabled,
            itemDelimiter,
            randomSeed: randomSeed === undefined ? undefined : trialValue(randomSeed, 'number'),
            floatPrecision:
              floatPrecision === undefined ? undefined : trialValue(floatPrecision, 'number'),
            traceSettings,
            clock: capturedTiming?.clock,
            timerStartTick: capturedTiming?.timerStartTick,
            ...Object.fromEntries(
              tempoFields.map(({ name, value, type }) => [name, trialValue(value, type)]),
            ),
            timers,
            timeoutState:
              timeoutFields &&
              Object.fromEntries(
                timeoutFields.map(({ name, value, type }) => [name, trialValue(value, type)]),
              ),
            timerBindingId: fromCapture?.timerBindingId,
            directToStageSamples:
              fromCapture?.event.kind === kind ? fromCapture.directToStageSamples : undefined,
            runtimeGifSamples:
              fromCapture?.event.kind === kind ? fromCapture.runtimeGifSamples : undefined,
            spriteDirectToStageSamples:
              fromCapture?.event.kind === kind ? fromCapture.spriteDirectToStageSamples : undefined,
            panoramaSamples:
              fromCapture?.event.kind === kind ? fromCapture.panoramaSamples : undefined,
            mediaTrackSamples:
              fromCapture?.event.kind === kind ? fromCapture.mediaTrackSamples : undefined,
            mediaCuePositions:
              fromCapture?.event.kind === kind ? fromCapture.mediaCuePositions : undefined,
            inputState:
              inputFields &&
              Object.fromEntries(
                inputFields.flatMap(({ name, value, type }) => {
                  const parsed = trialValue(value, type);
                  return parsed === 0 &&
                    (name === 'charIndex' || name === 'wordIndex' || name === 'lineIndex')
                    ? []
                    : [[name, parsed]];
                }),
              ),
            keyboard: keyboardFields && {
              ...keyboardFields,
              heldCodes,
              ...(heldKeys.some(
                (value, i) => value && heldCodes[i] !== keyboardFields.lastCode,
              ) && { heldKeys }),
            },
            spriteHits: hits,
            spriteGeometry: [...geometryRows].flatMap(([spriteId, { values }]) =>
              Object.values(values).some(Boolean)
                ? [
                    {
                      spriteId,
                      ...Object.fromEntries(
                        Object.entries(values)
                          .filter(
                            ([field, value]) =>
                              !!value || trialGeometryFields.some((key) => key === field),
                          )
                          .map(([field, value]) => [
                            field,
                            trialValue(value, geometryFieldType(field)),
                          ]),
                      ),
                    },
                  ]
                : [],
            ),
            listenerSpriteIds: listeners
              .split(/\r\n|\r|\n/u)
              .map((id) => id.trim())
              .filter(Boolean),
          }),
        );
      }}
    >
      <p>
        Trials start with fresh properties and show proposed effects without changing the project or
        the live run.
      </p>
      <div className="studio-diagnostics-fields">
        <label>
          Trial source
          <select
            value={source ? sourceId : ''}
            onChange={(event) => {
              const id = event.currentTarget.value;
              setSourceId(id);
              resetInputs();
              if (id === 'captured' && seed) {
                setScope(seed.scope);
                setHandlerKind(seed.event.kind);
              } else {
                const next = definitions.find((definition) => `saved:${definition.id}` === id);
                const inferred = next && studioScriptScope(next, definitions);
                if (inferred) setScope(inferred);
              }
            }}
          >
            <option value="">Choose saved source</option>
            {seed && (
              <option value="captured">
                {seed.source.name} · captured revision {seed.revision}
              </option>
            )}
            {definitions
              .filter(({ source }) => !studioScriptKind(source))
              .map(({ id, name }) => (
                <option value={`saved:${id}`} key={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Trial scope
          <select
            value={scope}
            onChange={(event) => {
              setScope(event.currentTarget.value as BehaviorStudioScope);
              resetInputs();
            }}
          >
            {Object.entries(studioScopeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Trial event
          <select
            value={kind ?? ''}
            disabled={!kinds.length}
            onChange={(event) => {
              setHandlerKind(event.currentTarget.value as BehaviorStudioEvent['kind']);
              setKeyboardEdits({});
              setHeldKeyEdits({});
              setInputEdits({});
              setFieldEdits(undefined);
              setClipboardEdit(undefined);
              setRandomSeedEdit(undefined);
              setTraceEdit(undefined);
              setDelimiterEdit(undefined);
              setTempoEdits({});
              setTimerEdits(undefined);
              setTimeoutEdits({});
              setEventEdits({});
              setArgumentEdits(undefined);
              setResult(undefined);
            }}
          >
            {!kinds.length && <option value="">No matching handler</option>}
            {kinds.map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
        </label>
      </div>
      {compiled && !compiled.ok && <BehaviorDiagnosticMessage diagnostic={compiled.error} studio />}
      {source && <SharedSources source={source} definitions={library} />}
      {eventFields.length > 0 && (
        <fieldset>
          <legend>Event values</legend>
          {media && (
            <small>
              {audio
                ? 'Choose sound channel 1–8. Audio events identify the Cast member directly.'
                : 'Enter both the sprite and Cast member IDs. Use channel 0 for an untimed video.'}
              {'cuePointNumber' in media && ' Cue numbers start at 1. The name can be empty.'}
            </small>
          )}
          {initialEvent && 'phase' in initialEvent && (
            <small>
              {scope === 'movie' || scope === 'frame'
                ? 'Leave all target IDs empty for the Stage background. '
                : 'Enter both the sprite and Cast member IDs. '}
              {keyEvent
                ? 'Use a key such as a and its physical code KeyA.'
                : 'Text hits use one-based character, word and line indices. Set all three to zero for a miss.'}
              {keyEvent &&
                !!classicPhases?.length &&
                (scope === 'sprite' || scope === 'cast') &&
                ' During playback, these classic handlers run only on a focused, editable text field.'}
              {keyEvent &&
                !classicPhases?.length &&
                (scope === 'movie' || scope === 'frame') &&
                ' Cancel uses empty target IDs, empty key values and all flags off.'}
            </small>
          )}
          {panoramas.length > 0 && (
            <datalist id={panoramaList}>
              {panoramas.map(({ sprite }) => (
                <option key={sprite.id} value={sprite.id} label={sprite.name} />
              ))}
            </datalist>
          )}
          <div className="studio-diagnostics-fields">
            {eventFields.map(({ name, type, value }) => (
              <ValueField
                key={name}
                label={
                  name === 'handler' && primary
                    ? 'Primary handler'
                    : name === 'handler' && kind === 'timeOut'
                      ? 'Timeout handler'
                      : (traceLabels[name] ?? name)
                }
                list={name === 'spriteId' && panoramas.length ? panoramaList : undefined}
                type={type}
                value={value}
                options={
                  name === 'phase' && keyEvent
                    ? classicPhases?.length
                      ? classicPhases
                      : studioKeyPhasesFor(keyEvent.kind)
                    : name === 'mediaKind' && scope === 'sprite'
                      ? ['video']
                      : name === 'handler'
                        ? handlerOptions
                        : fieldOptions[name]
                }
                onChange={(raw) => {
                  setEventEdits((before) => {
                    if (name === 'spriteId' && panoramas.some(({ sprite }) => sprite.id === raw)) {
                      // Switching cameras replaces the target and angles, but keeps Score timing.
                      const next: Record<string, string> = { spriteId: raw };
                      for (const field of ['sceneId', 'frame', 'tick', 'arrivalOrdinal'])
                        if (Object.hasOwn(before, field)) next[field] = before[field];
                      return next;
                    }
                    if (name !== 'mediaKind' || !media) return { ...before, [name]: raw };
                    const channel = Number(before.channel ?? media.channel);
                    return {
                      ...before,
                      mediaKind: raw,
                      ...(raw === 'audio' && (channel < 1 || channel > 8) && { channel: '1' }),
                      ...(raw === 'video' &&
                        !before.spriteId &&
                        !media.spriteId && { spriteId: 'test-sprite' }),
                    };
                  });
                  setResult(undefined);
                }}
              />
            ))}
          </div>
          {message && (
            <ArgumentFields
              values={argumentValues}
              onChange={(next) => {
                setArgumentEdits(next);
                setResult(undefined);
              }}
            />
          )}
        </fieldset>
      )}
      {!!program?.parameters.length && (
        <fieldset>
          <legend>Parameter values</legend>
          <div className="studio-diagnostics-fields">
            {program.parameters.map(({ name, type, defaultValue }) => (
              <ValueField
                key={name}
                label={`Parameter ${name}`}
                type={trialParameterType(type)}
                value={
                  parameterEdits[name] ?? String(initialParameters[name] ?? defaultValue ?? '')
                }
                onChange={(raw) => {
                  setParameterEdits((before) => ({ ...before, [name]: raw }));
                  setResult(undefined);
                }}
              />
            ))}
          </div>
        </fieldset>
      )}
      {tempoFields.map(({ name, value, type }) => (
        <ValueField
          key={name}
          label={
            name === 'frameTempo' ? 'Live tempo at handler entry (fps)' : 'Saved Score tempo (fps)'
          }
          type={type}
          value={value}
          onChange={(value) => {
            setTempoEdits((before) => ({ ...before, [name]: value }));
            setResult(undefined);
          }}
        />
      ))}
      {kind && (
        <TrialTraceSettings
          settings={traceSettings ?? STUDIO_DEFAULT_TRACE_SETTINGS}
          onChange={(settings) => {
            setTraceEdit(settings);
            setResult(undefined);
          }}
        />
      )}
      {floatPrecision !== undefined && (
        <ValueField
          label="Float precision at handler entry"
          type="number"
          value={floatPrecision}
          onChange={(value) => {
            setPrecisionEdit(value);
            setResult(undefined);
          }}
        />
      )}
      {randomSeed !== undefined && (
        <ValueField
          label="Random seed at handler entry"
          type="number"
          value={randomSeed}
          onChange={(value) => {
            setRandomSeedEdit(value);
            setResult(undefined);
          }}
        />
      )}
      {itemDelimiter !== undefined && (
        <ValueField
          label="Item delimiter at handler entry"
          type="text"
          value={itemDelimiter}
          onChange={(value) => {
            setDelimiterEdit(value);
            setResult(undefined);
          }}
        />
      )}
      {editShortCutsEnabled !== undefined && (
        <label>
          <input
            type="checkbox"
            checked={editShortCutsEnabled}
            onChange={(event) => {
              setClipboardEdit(event.currentTarget.checked);
              setResult(undefined);
            }}
          />
          Allow cut, copy and paste at handler entry
        </label>
      )}
      {fields && (
        <fieldset>
          <legend>Text fields at handler entry</legend>
          <small>
            Selection offsets start at zero and count UTF-16 units. The end is excluded.
          </small>
          <label>
            Field focus
            <select
              value={fields.focus}
              onChange={(event) => {
                setFieldEdits({ ...fields, focus: event.currentTarget.value });
                setResult(undefined);
              }}
            >
              <option value="score">Score</option>
              <option value="disabled">Input disabled</option>
              {[...new Set([...fields.values.map((f) => f.spriteId), fields.focus])]
                .filter((id) => id !== 'score' && id !== 'disabled')
                .map((id) => (
                  <option key={id} value={id}>
                    {project?.sprites.find((sprite) => sprite.id === id)?.name ?? id}
                  </option>
                ))}
            </select>
          </label>
          {fields.values.map((field) => {
            const name =
              project?.sprites.find((sprite) => sprite.id === field.spriteId)?.name ??
              field.spriteId;
            const update = (patch: Partial<typeof field>) => {
              setFieldEdits({
                ...fields,
                values: fields.values.map((value) => {
                  if (value !== field) return value;
                  const edited = { ...value, ...patch };
                  if (!edited.runs) delete edited.runs;
                  if (!edited.layout) delete edited.layout;
                  if (edited.text !== value.text && value.layout) {
                    delete edited.layout;
                    edited.scrollMeasured = false;
                    edited.scrollTop = 0;
                  }
                  return edited;
                }),
              });
              setResult(undefined);
            };
            return (
              <details key={field.spriteId}>
                <summary>
                  {name} · {field.start}–{field.end}
                </summary>
                <small>{field.spriteId}</small>
                <label>
                  <input
                    type="checkbox"
                    checked={field.editable !== false}
                    onChange={(event) => update({ editable: event.currentTarget.checked })}
                  />
                  Editable during playback
                </label>
                <label>
                  Text in {name}
                  <textarea
                    rows={2}
                    value={field.text}
                    onChange={(event) => {
                      const text = event.currentTarget.value;
                      update({
                        text,
                        runs: editTextRunsForChange(
                          field.text,
                          text,
                          field.runs,
                          event.currentTarget.selectionStart,
                        ),
                        start: Math.min(text.length, field.start),
                        end: Math.min(text.length, field.end),
                      });
                    }}
                  />
                </label>
                {field.layout?.glyphs && (
                  <StudioTextPointProbe field={field} delimiter={itemDelimiter} />
                )}
                {(program?.usesFieldScroll || field.layout) && (
                  <StudioFieldLayoutTrial
                    key={JSON.stringify([sourceId, scope, kind, field.text])}
                    name={name}
                    field={field}
                    update={update}
                  />
                )}
                <div className="studio-diagnostics-fields">
                  {(program?.usesFieldScroll || field.scrollTop !== undefined) && (
                    <label>
                      Scroll top in {name} (px)
                      <input
                        type="number"
                        min={0}
                        max={field.layout?.maxTop ?? STUDIO_FIELD_SCROLL_LIMIT}
                        value={field.scrollTop ?? 0}
                        onChange={(event) =>
                          update({ scrollTop: Number(event.currentTarget.value) })
                        }
                      />
                    </label>
                  )}
                  {(['start', 'end'] as const).map((key) => (
                    <label key={key}>
                      Selection {key} in {name}
                      <input
                        type="number"
                        min={0}
                        max={field.text.length}
                        value={field[key]}
                        onChange={(event) => update({ [key]: Number(event.currentTarget.value) })}
                      />
                    </label>
                  ))}
                </div>
              </details>
            );
          })}
        </fieldset>
      )}
      {timeoutFields && (
        <fieldset>
          <legend>Inactivity at handler entry</legend>
          <small>
            One second is 60 ticks. Leave the script name empty for the default timeOut handler. The
            toolbar Pause button freezes every clock.
          </small>
          <div className="studio-diagnostics-fields">
            {timeoutFields.map(({ name, value, type }) => (
              <ValueField
                key={name}
                label={timeoutLabels[name]}
                type={type}
                value={value}
                onChange={(raw) => {
                  setTimeoutEdits((before) => ({ ...before, [name]: raw }));
                  setResult(undefined);
                }}
              />
            ))}
          </div>
        </fieldset>
      )}
      {kind && (timers || program?.usesTimers) && (
        <StudioTimerTrial
          values={timers ?? []}
          tick={Number(eventEdits.tick ?? initialEvent?.tick)}
          onChange={(next) => {
            setTimerEdits(next);
            setResult(undefined);
          }}
        />
      )}
      {inputFields && (
        <details>
          <summary>Input at handler entry</summary>
          <fieldset>
            <legend>Stage pointer and input times</legend>
            <small>
              The pointer can move away from the pressed sprite. Leave both hit IDs empty on the
              background or outside Stage. Enter each input time between zero and the event tick.
              Studio runs at 3,000 ticks per second. Count characters, words and hard lines from
              one. Use three zeros for a miss.
            </small>
            <datalist id={spriteList}>
              {project?.sprites.map(({ id, name }) => (
                <option key={id} value={id} label={name} />
              ))}
            </datalist>
            <div className="studio-diagnostics-fields">
              {inputFields.map(({ name, value, type }) => (
                <ValueField
                  key={name}
                  label={inputLabels[name]}
                  type={type}
                  value={value}
                  options={name === 'button' ? studioPointerButtons : undefined}
                  list={name === 'spriteId' || name === 'clickSpriteId' ? spriteList : undefined}
                  onChange={(raw) => editInput(name, raw)}
                />
              ))}
            </div>
          </fieldset>
        </details>
      )}
      {keyboardFields && (
        <fieldset>
          <legend>Keyboard at handler entry</legend>
          <small>
            Separate held codes with spaces. Include the current key on down and remove it on up.
            Releasing a key preserves the last press. For character tests, enter the value of each
            other held key. A repeat loop sees this same snapshot until the next event.
          </small>
          <div className="studio-diagnostics-fields">
            {keyboardFields.commandModifier && (
              <ValueField
                label="Command modifier"
                type="text"
                options={['meta', 'ctrl']}
                value={keyboardFields.commandModifier}
                onChange={(commandModifier) => {
                  setKeyboardEdits((before) => ({ ...before, commandModifier }));
                  setResult(undefined);
                }}
              />
            )}
            {(['heldCodes', 'lastKey', 'lastCode'] as const).map((field) => (
              <ValueField
                key={field}
                label={
                  { heldCodes: 'Held codes', lastKey: 'Last key', lastCode: 'Last physical code' }[
                    field
                  ]
                }
                type="text"
                value={keyboardFields[field]}
                onChange={(value) => {
                  setKeyboardEdits((before) => ({ ...before, [field]: value }));
                  setResult(undefined);
                }}
              />
            ))}
            {heldCodes.slice(0, BEHAVIOR_LIMITS.studioHeldKeys).map(
              (held, i) =>
                held !== keyboardFields.lastCode &&
                isStudioKeyCode(held) &&
                heldCodes.indexOf(held) === i && (
                  <ValueField
                    key={held}
                    label={`Value for ${held}`}
                    type="text"
                    value={heldKeys[i]}
                    onChange={(value) => {
                      setHeldKeyEdits((before) => ({ ...before, [held]: value }));
                      setResult(undefined);
                    }}
                  />
                ),
            )}
          </div>
        </fieldset>
      )}
      {geometryTargets.length > 0 && (
        <fieldset>
          <legend>Simulated sprite geometry</legend>
          <small>
            Enter a sprite UUID for {geometryTargets.map((t) => t.name).join(', ')} above
            {project?.sprites.length ? ' or load its saved layout below' : ''}. Use whole Stage
            pixels for the registration point and bounds. Leave all fields blank to simulate
            unavailable geometry.{' '}
            {program?.eventSpriteChannel && 'Channel 0 represents a saved sprite.'}
            {program?.usesMoveableSprite && ' Leave Moveable blank to simulate a locked sprite.'}
            {program?.usesSpriteConstraint &&
              ' Enter the constraining sprite UUID or leave Constraint ID blank for no constraint.'}
          </small>
          {!!project?.sprites.length && (
            <div className="studio-diagnostics-fields">
              {geometryTargets.map(({ name }) => (
                <label key={name}>
                  Load saved sprite · {name}
                  <select
                    value=""
                    onChange={(event) => loadSavedSprite(name, event.currentTarget.value)}
                  >
                    <option value="" disabled>
                      Choose a sprite
                    </option>
                    {project.sprites.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name} · {id}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          {[...geometryRows].map(([spriteId, { name, values }]) => (
            <div className="studio-diagnostics-fields" key={spriteId}>
              {(Object.keys(values) as (keyof GeometryDraft)[]).map((field) => (
                <ValueField
                  key={field}
                  label={`${field === 'constraintId' ? 'Constraint ID' : field[0].toUpperCase() + field.slice(1)} · ${name}`}
                  type={geometryFieldType(field)}
                  value={values[field] ?? ''}
                  onChange={(value) => {
                    setGeometryEdits((before) => ({
                      ...before,
                      [spriteId]: { ...before[spriteId], [field]: value },
                    }));
                    setResult(undefined);
                  }}
                />
              ))}
            </div>
          ))}
        </fieldset>
      )}
      {kind && program?.usesSpriteHits && (
        <StudioHitTrial
          project={project}
          targets={geometryRows}
          values={hits}
          onChange={(next) => {
            setHitEdits(next);
            setResult(undefined);
          }}
        />
      )}
      {kind && (
        <details>
          <summary>Simulated listeners</summary>
          <div className="studio-diagnostics-fields">
            <label>
              Listener sprite IDs
              <textarea
                rows={3}
                value={listeners}
                onChange={(event) => {
                  setListenerEdits(event.currentTarget.value);
                  setResult(undefined);
                }}
              />
            </label>
          </div>
          <small>
            Enter up to {BEHAVIOR_LIMITS.spriteMessageListeners} unique UUIDs, one per line in
            delivery order. Leave blank for no listeners.
          </small>
        </details>
      )}
      <button type="submit" className="primary" disabled={!source || !kind}>
        Run isolated trial
      </button>
      {result && <TrialResult result={result} />}
    </form>
  );
}

export function StudioBehaviorDiagnostics({
  open,
  run,
  definitions,
  project,
  onOpenTarget,
}: {
  open: boolean;
  run?: StudioSimulationView;
  definitions: readonly BehaviorDefinition[];
  project?: StudioProjectV1;
  onOpenTarget: (definitionId: string, target: StudioCastBehaviorTarget) => void;
}) {
  const lastRun = useRef<StudioSimulationView>(undefined);
  useLayoutEffect(() => {
    if (run?.state) lastRun.current = run;
  }, [run]);
  const capture = run?.state ? run : lastRun.current;
  const [view, setView] = useState<'trace' | 'trial' | 'globals' | 'timers'>('trace');
  const [filters, setFilters] = useState({ source: '', target: '', event: '', phase: '' });
  const [limit, setLimit] = useState(rowsPerPage);
  const [inspection, setInspection] = useState<Inspection>();
  const [trial, setTrial] = useState<{ seed: TrialSeed; key: number }>();
  const traceTab = useRef<HTMLButtonElement>(null);
  const trialSource = useRef<HTMLButtonElement>(null);
  const runProject = capture?.project;
  const sources = useMemo(
    () => new Map(capture?.behaviorSources?.map((source) => [source.id, source])),
    [capture?.behaviorSources],
  );
  const savedDefinitions = useMemo(
    () => definitions.filter(({ version }) => version === BEHAVIOR_STUDIO_VERSION),
    [definitions],
  );
  const savedTargets = useMemo(
    () =>
      open && project && runProject ? matchingStudioCastTargets(project, runProject) : undefined,
    [open, project, runProject],
  );
  const rows = useMemo(() => {
    if (!open || !runProject) return [];
    const sprites = new Map(runProject.sprites.map(({ id, name }) => [id, name]));
    const members = new Map(runProject.cast.map(({ id, name }) => [id, name]));
    const scenes = new Map(runProject.scenes.map(({ id, name }) => [id, name]));
    const spans = new Map(runProject.spans.map((span) => [span.id, span]));
    const bindings = studioCastBindingTargets(runProject);
    const occurrences = new Map<string, number>();
    return (capture?.state?.behaviors?.trace ?? [])
      .map((row) => {
        const { event } = row;
        const identity = [
          capture?.id,
          row.instanceId,
          event.kind,
          event.tick,
          event.arrivalOrdinal,
          row.outcome,
          row.line,
          row.column,
        ].join(':');
        const occurrence = (occurrences.get(identity) ?? 0) + 1;
        occurrences.set(identity, occurrence);
        return {
          key: `${identity}:${occurrence}`,
          row,
          target: traceTarget(event, sprites, members, scenes, spans),
          directSamples: row.directToStageSamples?.map(({ castId, enabled }) => ({
            castId,
            enabled,
            name: members.get(castId) ?? castId,
          })),
          vectorSamples: row.spriteDirectToStageSamples?.map(({ spriteId, enabled, channel }) => ({
            spriteId,
            enabled,
            name: channel ? 'Runtime channel ' + channel : (sprites.get(spriteId) ?? spriteId),
          })),
          mediaName: 'mediaKind' in event ? (members.get(event.castId) ?? event.castId) : undefined,
          inputTarget:
            'phase' in event
              ? (sprites.get(event.spriteId) ?? (event.spriteId || 'Stage background'))
              : undefined,
          recipient: row.message
            ? (sprites.get(row.message.recipientSpriteId) ?? row.message.recipientSpriteId)
            : undefined,
          scene: scenes.get(event.sceneId) ?? event.sceneId,
          source: sources.get(row.definitionId),
          parameters: bindings.get(row.instanceId)?.parameters ?? {},
        };
      })
      .reverse();
  }, [capture?.id, capture?.state?.behaviors?.trace, open, runProject, sources]);
  if (!open) return null;
  const sourceOptions = new Map(rows.map(({ row }) => [row.definitionId, row.name]));
  const targetOptions = new Map(rows.map(({ target }) => [target.id, target.label]));
  const eventOptions = [...new Set(rows.map(({ row }) => row.event.kind))];
  const sourceFilter = sourceOptions.has(filters.source) ? filters.source : '';
  const targetFilter = targetOptions.has(filters.target) ? filters.target : '';
  const eventFilter = eventOptions.some((kind) => kind === filters.event) ? filters.event : '';
  const phaseKinds = new Set(
    rows.flatMap(({ row: { event } }) =>
      'phase' in event && (!eventFilter || event.kind === eventFilter)
        ? ['code' in event ? 'Key' : 'Pointer']
        : [],
    ),
  );
  const phaseOptions = [
    ...new Set(
      rows.flatMap(({ row: { event } }) =>
        'phase' in event && (!eventFilter || event.kind === eventFilter) ? [event.phase] : [],
      ),
    ),
  ];
  const phaseFilter = phaseOptions.some((phase) => phase === filters.phase) ? filters.phase : '';
  const matching = rows.filter(
    ({ row, target }) =>
      (!sourceFilter || sourceFilter === row.definitionId) &&
      (!targetFilter || targetFilter === target.id) &&
      (!eventFilter || eventFilter === row.event.kind) &&
      (!phaseFilter || ('phase' in row.event && row.event.phase === phaseFilter)),
  );
  const changeFilter = (key: keyof typeof filters, value: string) => {
    setFilters((before) => ({ ...before, ...(key === 'event' && { phase: '' }), [key]: value }));
    setLimit(rowsPerPage);
  };
  const useTrial = (seed: TrialSeed) => {
    setTrial((before) => ({ seed, key: (before?.key ?? 0) + 1 }));
    setView('trial');
    trialSource.current?.focus({ preventScroll: true });
  };
  const closeInspection = () => {
    const trigger = inspection?.trigger;
    setInspection(undefined);
    const focusTarget = trigger?.isConnected ? trigger : traceTab.current;
    focusTarget?.focus({ preventScroll: true });
  };
  return (
    <div className="studio-behavior-diagnostics">
      <div className="studio-diagnostics-tabs" role="group" aria-label="Diagnostics view">
        <button
          ref={traceTab}
          type="button"
          aria-pressed={view === 'trace'}
          onClick={() => setView('trace')}
        >
          Trace
        </button>
        <button
          ref={trialSource}
          type="button"
          aria-pressed={view === 'trial'}
          onClick={() => setView('trial')}
        >
          Handler trial
        </button>
        <button type="button" aria-pressed={view === 'globals'} onClick={() => setView('globals')}>
          Globals
        </button>
        <button type="button" aria-pressed={view === 'timers'} onClick={() => setView('timers')}>
          Timers
        </button>
        <a
          href="/help/visual-nerve-script/#studio-diagnostics-and-recovery"
          target="_blank"
          rel="noreferrer"
        >
          Diagnostics help
        </a>
      </div>
      <div className="studio-diagnostics-trace" hidden={view !== 'trace'}>
        {capture && (
          <p>
            {capture === run ? 'Captured run' : 'Last captured run'} · Saved revision{' '}
            {capture.diagramVersion}
          </p>
        )}
        {capture && <PrimaryCapture capture={capture} />}
        {capture && <PointerCapture capture={capture} />}
        {capture?.state?.behaviors?.inputState && (
          <InputTraceDetails
            inputState={capture.state.behaviors.inputState}
            tick={capture.state.tick}
            live
          />
        )}
        {capture && <KeyboardCapture capture={capture} />}
        {capture?.state?.behaviors?.fields && (
          <p>Item delimiter · {JSON.stringify(capture.state.behaviors.itemDelimiter ?? ',')}</p>
        )}
        {capture?.state?.behaviors?.fields && (
          <p>
            Cut, copy and paste on Stage ·{' '}
            {capture.state.behaviors.editShortCutsEnabled === false ? 'Off' : 'On'}
          </p>
        )}
        {inspection && (
          <section className="studio-diagnostics-source" aria-label="Captured Behavior source">
            <h3>{inspection.seed.source.name}</h3>
            <p>Saved revision {inspection.seed.revision}</p>
            <BehaviorSourceCode source={inspection.seed.source} location={inspection.row} />
            <SharedSources
              source={inspection.seed.source}
              definitions={inspection.seed.definitions}
            />
            <div className="studio-diagnostics-tabs">
              {!studioBehaviorTracePointsToSender(inspection.row) && (
                <button type="button" onClick={() => useTrial(inspection.seed)}>
                  {inspection.row.resumedFromLine ? 'Try event from start' : 'Use event in trial'}
                </button>
              )}
              <button type="button" onClick={closeInspection}>
                Close source
              </button>
            </div>
          </section>
        )}
        {rows.length ? (
          <>
            <div className="studio-diagnostics-fields">
              <label>
                Trace source
                <select
                  value={sourceFilter}
                  onChange={(event) => changeFilter('source', event.currentTarget.value)}
                >
                  <option value="">All sources</option>
                  {[...sourceOptions].map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Trace target
                <select
                  value={targetFilter}
                  onChange={(event) => changeFilter('target', event.currentTarget.value)}
                >
                  <option value="">All targets</option>
                  {[...targetOptions].map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Trace event
                <select
                  value={eventFilter}
                  onChange={(event) => changeFilter('event', event.currentTarget.value)}
                >
                  <option value="">All events</option>
                  {eventOptions.map((kind) => (
                    <option key={kind}>{kind}</option>
                  ))}
                </select>
              </label>
              {phaseOptions.length > 0 && (
                <label>
                  {phaseKinds.size > 1
                    ? 'Input phase'
                    : phaseKinds.has('Key')
                      ? 'Key phase'
                      : 'Pointer phase'}
                  <select
                    value={phaseFilter}
                    onChange={(event) => changeFilter('phase', event.currentTarget.value)}
                  >
                    <option value="">All phases</option>
                    {phaseOptions.map((phase) => (
                      <option key={phase}>{phase}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {matching.length > 0 ? (
              <ol className="studio-diagnostics-rows" aria-label="Behavior trace rows">
                {matching.slice(0, limit).map((entry) => {
                  const { key, row, target, scene, source, parameters, recipient } = entry;
                  const { event } = row;
                  const incoming = 'message' in event ? event : undefined;
                  const sending =
                    row.message?.outcome === 'queued' || row.message?.outcome === 'beyond-horizon';
                  const message = row.message ?? incoming;
                  const saved = savedTargets?.get(row.instanceId);
                  const canOpenTarget = saved?.definitionId === row.definitionId;
                  const seed: TrialSeed | undefined =
                    source && capture
                      ? studioBehaviorTraceTrialSeed(
                          row,
                          source,
                          capture.diagramVersion,
                          parameters,
                          capture.behaviorSources,
                          capture.project,
                        )
                      : undefined;
                  return (
                    <li
                      key={key}
                      data-binding-id={row.instanceId}
                      data-target-id={target.id}
                      data-event={event.kind}
                      data-outcome={row.outcome}
                      data-tick={event.tick}
                      data-message-outcome={row.message?.outcome}
                      data-timer-outcome={row.timerOutcome}
                      data-pointer-phase={'pointerType' in event ? event.phase : undefined}
                      data-key-phase={'code' in event ? event.phase : undefined}
                    >
                      <strong>
                        {row.name} · {row.outcome}
                      </strong>
                      <p>
                        {target.label} · {event.kind}
                        {'input' in event ? ` · Input ${event.input}` : ''}
                      </p>
                      <p>
                        {scene} · Frame {event.frame} · Tick {event.tick} · Line {row.line}, column{' '}
                        {row.column}
                      </p>
                      {row.resumedFromLine && (
                        <p>Resumed after play on line {row.resumedFromLine}.</p>
                      )}
                      <small>Binding {row.instanceId}</small>
                      {row.detail && <p>{row.detail}</p>}
                      {row.message && (
                        <small>
                          Message {row.message.name} to {recipient} · {row.message.outcome} ·
                          Sequence {row.message.sequence} · Due tick {row.message.dueTick}
                        </small>
                      )}
                      {message && <TraceArguments message={message} />}
                      {sending && incoming && <TraceArguments message={incoming} incoming />}
                      {row.listenerSpriteIds && (
                        <small>Active listeners · {row.listenerSpriteIds.length}</small>
                      )}
                      {!!row.spriteHits?.length && <SpriteHitDetails hits={row.spriteHits} />}
                      {!!row.spriteGeometry?.length && (
                        <GeometryTraceDetails entries={row.spriteGeometry} />
                      )}
                      {row.propagation && <small>Propagation · {row.propagation}</small>}
                      {'mediaKind' in event && (
                        <p>
                          {entry.mediaName} · {event.mediaKind} ·{' '}
                          {event.channel ? `Channel ${event.channel}` : 'Untimed'} · {event.timeMs}{' '}
                          ms
                          {'cuePointNumber' in event &&
                            ` · Cue ${event.cuePointNumber}${event.cuePointName ? ` · ${event.cuePointName}` : ''}`}
                        </p>
                      )}
                      {'phase' in event && (
                        <StageInputDetails event={event} target={entry.inputTarget} />
                      )}
                      {row.keyboard && <KeyboardTraceDetails keyboard={row.keyboard} />}
                      {row.inputState && (
                        <InputTraceDetails inputState={row.inputState} tick={event.tick} />
                      )}
                      {row.fields && <FieldTraceDetails fields={row.fields} />}
                      {row.traceSettings && (
                        <p>Trace settings at handler entry · {describeTrace(row.traceSettings)}</p>
                      )}
                      {row.floatPrecision !== undefined && (
                        <p>Float precision at handler entry · {row.floatPrecision}</p>
                      )}
                      {row.randomSeed !== undefined && (
                        <p>Random seed at handler entry · {row.randomSeed}</p>
                      )}
                      {row.clock && (
                        <p>
                          Playback origin · {new Date(row.clock.epochMs).toISOString()} ·{' '}
                          {row.clock.locale} · {row.clock.timeZone}
                        </p>
                      )}
                      {row.timerStartTick !== undefined && (
                        <p>Elapsed timer at handler entry · started at tick {row.timerStartTick}</p>
                      )}
                      {row.frameTempo !== undefined && (
                        <p>
                          Tempo at handler entry · {row.frameTempo} fps · Score{' '}
                          {row.authoredFrameTempo} fps
                        </p>
                      )}
                      {row.itemDelimiter !== undefined && (
                        <small>
                          Item delimiter at handler entry · {JSON.stringify(row.itemDelimiter)}
                        </small>
                      )}
                      {row.editShortCutsEnabled !== undefined && (
                        <small>
                          Clipboard at handler entry · {row.editShortCutsEnabled ? 'On' : 'Off'}
                        </small>
                      )}
                      {row.panoramaSamples?.map(({ spriteId, nodeId, pan, tilt, fieldOfView }) => (
                        <small key={'panorama-' + spriteId}>
                          Panorama {spriteId} at handler entry · View {nodeId} · Pan {pan}° · Tilt{' '}
                          {tilt}° · Field of view {fieldOfView}°
                        </small>
                      ))}
                      {entry.directSamples?.map(({ castId, enabled, name }) => (
                        <small key={'direct-' + castId}>
                          {name} at handler entry · Direct to Stage {enabled ? 'on' : 'off'}
                        </small>
                      ))}
                      {entry.vectorSamples?.map(({ spriteId, enabled, name }) => (
                        <small key={'vector-' + spriteId}>
                          {name} at handler entry · Direct to Stage {enabled ? 'on' : 'off'}
                        </small>
                      ))}
                      {row.mediaTrackSamples?.map(
                        ({ spriteId, audioTrack, textTrack, frozenTimeMs, timeMs }) => (
                          <small key={'media-tracks-' + spriteId}>
                            Video {spriteId} at handler entry · {timeMs} ms · Audio{' '}
                            {audioTrack || 'off'} · Text {textTrack || 'off'}
                            {frozenTimeMs !== undefined && ' · Frozen at ' + frozenTimeMs + ' ms'}
                          </small>
                        ),
                      )}
                      {row.mediaCuePositions?.map(({ channel, spriteId, timeMs }) => (
                        <small key={channel ?? spriteId}>
                          {channel ? `Sound ${channel}` : `Video ${spriteId}`} at handler entry ·{' '}
                          {timeMs} ms
                        </small>
                      ))}
                      {row.timers && <small>Timers at handler entry · {row.timers.length}</small>}
                      {row.timeoutState && <TimeoutTraceDetails timeoutState={row.timeoutState} />}
                      {'instance' in event && event.instance && (
                        <small>Child instance · {event.instance}</small>
                      )}
                      {'senderBindingId' in event && (
                        <small>Sender binding {event.senderBindingId}</small>
                      )}
                      {'periodMs' in event && (
                        <small>
                          {'timerName' in event
                            ? `Timer ${event.timerName} · ${event.repeating ? 'Repeating' : 'One-shot'}${event.persistent ? ' · Persistent' : ''}`
                            : `Inactivity · ${event.activity}`}
                          {' · '}
                          {event.periodMs} ms · Due tick {event.dueTick} · Iteration{' '}
                          {event.iteration}
                          {` · Handler ${event.handler ?? event.kind}`}
                          {row.timerOutcome && ` · ${row.timerOutcome}`}
                        </small>
                      )}
                      {'contactKind' in event && (
                        <small>
                          Contact {event.contactKind} · {event.bodyId} / {event.otherBodyId}
                          {event.normalImpulseMilliNs
                            ? ` · ${event.normalImpulseMilliNs / 1000} N·s`
                            : ''}
                        </small>
                      )}
                      {(seed || canOpenTarget) && (
                        <div className="studio-diagnostics-tabs">
                          {canOpenTarget && (
                            <button
                              type="button"
                              onClick={() => onOpenTarget(saved.definitionId, saved.target)}
                            >
                              {studioBehaviorTracePointsToSender(row)
                                ? 'Open sender attachment'
                                : 'Open target'}
                            </button>
                          )}
                          {seed && (
                            <>
                              <button
                                type="button"
                                onClick={(event) =>
                                  setInspection({ seed, row, trigger: event.currentTarget })
                                }
                              >
                                Inspect source
                              </button>
                              {!studioBehaviorTracePointsToSender(row) && (
                                <button type="button" onClick={() => useTrial(seed)}>
                                  {row.resumedFromLine
                                    ? 'Try event from start'
                                    : 'Use event in trial'}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p>No trace rows match these filters.</p>
            )}
            {matching.length > limit && (
              <button type="button" onClick={() => setLimit((shown) => shown + rowsPerPage)}>
                Show older rows
              </button>
            )}
          </>
        ) : (
          <p>No Behavior trace events recorded.</p>
        )}
      </div>
      <div hidden={view !== 'trial'}>
        <HandlerTrial
          key={trial?.key ?? 0}
          definitions={savedDefinitions}
          seed={trial?.seed}
          project={project}
        />
      </div>
      {view === 'globals' && <GlobalVariables capture={capture} live={capture === run} />}
      {view === 'timers' && <RunTimers capture={capture} live={capture === run} />}
    </div>
  );
}
