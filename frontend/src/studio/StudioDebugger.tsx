import {
  ArrowDownToLine,
  ArrowRightToLine,
  ArrowUpFromLine,
  CircleX,
  Crosshair,
  Eye,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  studioBreakpointLimit,
  studioWatchLength,
  studioWatchLimit,
  type BehaviorDebugFrame,
  type DebugVariable,
  type StudioBreakpoint,
  type StudioDebugAction,
  type StudioDebugPause,
} from '../behaviors/debug-types';
import { compileStudioBehavior, type BehaviorProgram } from '../behaviors/language';
import { BEHAVIOR_STUDIO_VERSION, BEHAVIOR_LIMITS } from '../behaviors/language-contract';
import { highlightBehaviorSource } from '../behaviors/source-tools';
import type { simulationService, StudioSimulationView } from '../simulation/service';
import type { StudioBehaviorSource } from './behavior-runtime';
import '../behaviors/behavior-source.css';
import './debugger.css';

export interface StudioDebuggerSession {
  diagramId: string;
  definitions: readonly StudioBehaviorSource[];
  service: Pick<
    typeof simulationService,
    'setStudioBreakpoints' | 'studioDebugControl' | 'setStudioDebugWatches'
  >;
  onVisibilityChange: (visible: boolean) => void;
  onPause: () => void;
}

const controls = [
  ['continue', 'Continue', Play],
  ['into', 'Step into', ArrowDownToLine],
  ['over', 'Step over', ArrowRightToLine],
  ['out', 'Step out', ArrowUpFromLine],
  ['cancel', 'Cancel debugging', CircleX],
] as const;

function frameLabel(
  frame: BehaviorDebugFrame,
  pause: StudioDebugPause,
  sources: readonly StudioBehaviorSource[],
) {
  const id = frame.sourceId ?? pause.definitionId;
  return [
    frame.functionName ? frame.functionName + '()' : pause.event,
    sources.find((script) => script.id === id)?.name ?? id,
    'Line ' + frame.line,
  ].join(' · ');
}

// Non-executable lines never acquire a marker. Match the exact positions the interpreter visits,
// including executable statements inside nested function and handler blocks.
function statementLines(program: BehaviorProgram) {
  const lines = new Set<number>();
  function visit(body: BehaviorProgram['handlers'][number]['body']) {
    for (const statement of body) {
      lines.add(statement.line);
      if (statement.kind === 'if' || statement.kind === 'repeat') visit(statement.body);
      if (statement.kind === 'if' && statement.otherwise) visit(statement.otherwise);
    }
  }
  for (const entry of [...program.handlers, ...(program.functions ?? [])]) visit(entry.body);
  return lines;
}

function DebugCode({
  script,
  sources,
  current,
  focus,
  marked,
  toggle,
  full,
}: {
  script: StudioBehaviorSource;
  sources: readonly StudioBehaviorSource[];
  current?: number;
  focus?: number | { pauseId: number; index: number };
  marked: Set<number>;
  toggle: (line: number) => void;
  full: boolean;
}) {
  const { source, version } = script;
  const position = useRef<HTMLDivElement>(null);
  const code = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number>();
  const { lines, executable, error } = useMemo(() => {
    const result = compileStudioBehavior(source, version, undefined, sources);
    return {
      lines: highlightBehaviorSource(source, version).slice(0, BEHAVIOR_LIMITS.lines),
      executable: result.ok ? statementLines(result.program) : new Set<number>(),
      error: result.ok ? undefined : result.error,
    };
  }, [source, version, sources]);
  useLayoutEffect(() => {
    const line = position.current;
    const pane = code.current;
    if (!line || !pane) return;
    // Keep the statement in view when the user resizes a dock. Avoid scrolling the
    // surrounding panel, which would hide the controls on small screens.
    const reveal = () => {
      const top = line.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (top < 0 || top + line.offsetHeight > pane.clientHeight)
        pane.scrollTop += top - Math.max(0, (pane.clientHeight - line.offsetHeight) / 2);
    };
    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [current, source, focus]);
  const enabled = full ? marked : executable;
  const focusLine =
    selected && enabled.has(selected)
      ? selected
      : current && enabled.has(current)
        ? current
        : enabled.values().next().value;
  return (
    <>
      {error && (
        <span role="alert">
          Line {error.line} · {error.message}
        </span>
      )}
      <div
        ref={code}
        className="studio-debug-code behavior-source-code"
        role="group"
        aria-label={script.name + ' source'}
      >
        {lines.map((tokens, index) => {
          const line = index + 1;
          const here = line === current;
          const set = marked.has(line);
          return (
            <div
              key={line}
              aria-current={here ? 'step' : undefined}
              ref={here ? position : undefined}
            >
              {executable.has(line) || set ? (
                <button
                  type="button"
                  aria-label={'Toggle breakpoint on line ' + line}
                  title={
                    set ? 'Remove breakpoint' : full ? 'Clear a breakpoint first' : 'Set breakpoint'
                  }
                  aria-pressed={set}
                  disabled={full && !set}
                  aria-description={tokens
                    .map((token) => token.text)
                    .join('')
                    .trim()}
                  tabIndex={line === focusLine ? 0 : -1}
                  onFocus={() => setSelected(line)}
                  onClick={() => toggle(line)}
                  onKeyDown={(event) => {
                    const key = event.key;
                    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return;
                    event.preventDefault();
                    const buttons = Array.from(
                      code.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
                    );
                    const next =
                      key === 'Home'
                        ? 0
                        : key === 'End'
                          ? buttons.length - 1
                          : buttons.indexOf(event.currentTarget) + (key === 'ArrowDown' ? 1 : -1);
                    buttons[next]?.focus();
                  }}
                >
                  {line}
                </button>
              ) : (
                <span aria-hidden="true">{line}</span>
              )}
              <code>
                {tokens.map((token, i) => (
                  <span key={i} data-token={'kind' in token ? token.kind : undefined}>
                    {token.text}
                  </span>
                ))}
              </code>
            </div>
          );
        })}
      </div>
    </>
  );
}

function scopedValues(frame?: BehaviorDebugFrame, pause?: StudioDebugPause) {
  if (!frame || !pause) return [];
  return [
    ['Locals', 'local', frame.locals],
    ['Parameters', 'parameter', frame.parameters],
    ['Properties', 'property', frame.properties],
    ['Globals', 'global', frame.globals],
    ['Event', 'event', pause.eventFields],
  ] as const;
}

function watchedValue(name: string, groups: ReturnType<typeof scopedValues>) {
  for (const [, prefix, values] of groups) {
    const found = values.find(
      (variable) =>
        name === prefix + '.' + variable.name || (prefix !== 'event' && variable.name === name),
    );
    if (found) return found;
  }
}

function DebugValue({
  name,
  variable,
  onClick,
  remove,
  disabled,
}: {
  name: string;
  variable: DebugVariable | undefined;
  onClick: () => void;
  remove?: boolean;
  disabled?: boolean;
}) {
  const label = remove ? 'Remove watch ' + name : 'Watch ' + name;
  return (
    <li>
      <code title={variable?.type} data-error={variable?.type === 'error' || undefined}>
        {name} = {variable ? variable.value || '""' : '—'}
      </code>
      <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
        {remove ? <X size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
      </button>
    </li>
  );
}

const simpleWatch =
  /^(?:(?:local|global|property|parameter|event)\.)?[\p{L}_][\p{L}\p{M}\p{N}_]*$/u;

function DebugValues({
  pause,
  index,
  watches,
  setWatches,
}: {
  pause?: StudioDebugPause;
  index: number;
  watches: string[];
  setWatches: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const groups = scopedValues(pause?.frames[index], pause);
  const expressions = pause?.watches?.frameIndex === index ? pause.watches.values : [];
  const lookup = (item: string) =>
    watchedValue(item, groups) ?? expressions.find((value) => value.name === item);
  const name = draft.trim();
  const full = watches.length >= studioWatchLimit;
  return (
    <div className="studio-debug-values">
      <strong>Watch</strong>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!name || full || watches.includes(name)) return;
          setWatches([...watches, name]);
          setDraft('');
        }}
      >
        <input
          aria-label="Watch variable"
          value={draft}
          maxLength={studioWatchLength}
          onChange={(event) => setDraft(event.currentTarget.value)}
          placeholder="name or expression"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <button
          type="submit"
          disabled={!name || full || watches.includes(name)}
          aria-label="Add watch"
          title="Add watch"
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </form>
      {full && <span>Remove a watch to add another.</span>}
      <ul aria-label="Watches">
        {watches.map((item) => (
          <DebugValue
            key={item}
            name={item}
            variable={lookup(item)}
            onClick={() => setWatches(watches.filter((w) => w !== item))}
            remove
          />
        ))}
      </ul>
      {!!watches.length &&
        (!pause ? (
          <span>Values appear at the next pause.</span>
        ) : (
          watches.some((item) => !lookup(item)) && <span>— means unavailable in this frame.</span>
        ))}
      {groups.map(
        ([label, prefix, values]) =>
          !!values.length && (
            <details open={prefix !== 'event'} key={prefix}>
              <summary>
                {label} ({values.length})
              </summary>
              <ul aria-label={label}>
                {values.map((variable) => {
                  const name =
                    prefix === 'event' || watchedValue(variable.name, groups) !== variable
                      ? prefix + '.' + variable.name
                      : variable.name;
                  return (
                    <DebugValue
                      key={name}
                      name={name}
                      variable={variable}
                      disabled={full || watches.includes(name)}
                      onClick={() => setWatches([...watches, name])}
                    />
                  );
                })}
              </ul>
            </details>
          ),
      )}
    </div>
  );
}

export function StudioDebugger({
  session,
  run,
  active,
  visible,
}: {
  session: StudioDebuggerSession;
  run?: StudioSimulationView;
  active: boolean;
  visible: boolean;
}) {
  const { diagramId, definitions, service, onVisibilityChange } = session;
  const [points, setPoints] = useState<StudioBreakpoint[]>([]);
  const [watches, setWatches] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string>();
  const [selection, setSelection] = useState<{ pauseId: number; index: number }>();
  const [pending, setPending] = useState(false);
  const [resuming, setResuming] = useState(false);
  const pause = run?.debugPause;
  const index = selection && selection.pauseId === pause?.pauseId ? selection.index : 0;
  const frame = pause?.frames[index];
  const frameSource = frame?.sourceId ?? pause?.definitionId;
  // Never substitute an author's later edit for code in a running snapshot.
  const available = run ? run.behaviorSources : definitions;
  const sources = useMemo(
    () => available?.filter((s) => s.version === BEHAVIOR_STUDIO_VERSION) ?? [],
    [available],
  );
  const script = sources.find((item) => item.id === chosen) ?? sources[0];

  useLayoutEffect(() => {
    onVisibilityChange(visible && active);
    return () => onVisibilityChange(false);
  }, [onVisibilityChange, active, visible]);
  useLayoutEffect(() => {
    setPending(false);
    setSelection(undefined);
    if (pause) {
      setChosen(pause.frames[0]?.sourceId ?? pause.definitionId);
      session.onPause();
    }
  }, [run?.id, run?.resetRevision, pause?.pauseId]);
  // A watch reply updates the current pause. Only request expressions again on a new
  // stop, a different stack frame or a change to the user's watch list.
  useLayoutEffect(() => {
    if (!run?.id || !pause) return;
    const expressions = watches.filter((item) => !simpleWatch.test(item));
    if (expressions.length)
      service.setStudioDebugWatches(diagramId, run.id, pause.pauseId, index, expressions);
  }, [diagramId, service, run?.id, run?.resetRevision, pause?.pauseId, index, watches]);
  useLayoutEffect(() => {
    if (!pending) {
      setResuming(false);
      return;
    }
    const timer = setTimeout(() => setResuming(true), 200);
    return () => clearTimeout(timer);
  }, [pending]);
  const registered = useRef(false);
  useLayoutEffect(() => {
    if (points.length || registered.current) service.setStudioBreakpoints(diagramId, points);
    registered.current = !!points.length;
  }, [diagramId, service, points]);
  useLayoutEffect(
    () => () => {
      if (registered.current) service.setStudioBreakpoints(diagramId, []);
    },
    [diagramId, service],
  );

  if (!active) return null;
  const marked = new Set(
    points
      .filter((point) => point.sourceId === script?.id && point.source === script.source)
      .map((point) => point.line),
  );
  const inactive = points.filter(
    (point) => !sources.some((item) => item.id === point.sourceId && item.source === point.source),
  ).length;
  const full = points.length >= studioBreakpointLimit;
  function toggle(line: number) {
    if (marked.has(line)) {
      setPoints(
        points.filter(
          (point) =>
            point.sourceId !== script.id || point.source !== script.source || point.line !== line,
        ),
      );
    } else if (!full) {
      setPoints([...points, { sourceId: script.id, source: script.source, line }]);
    }
  }
  function advance(action: StudioDebugAction) {
    if (!run || !pause || pending) return;
    service.studioDebugControl(diagramId, run.id, pause.pauseId, action);
    setPending(true);
    if (action === 'cancel') setPoints([]);
  }
  function selectFrame(i: number) {
    if (!pause) return;
    setSelection({ pauseId: pause.pauseId, index: i });
    setChosen(pause.frames[i].sourceId ?? pause.definitionId);
  }
  return (
    <section className="studio-debug" aria-label="Script debugger">
      <div className="studio-debug-toolbar">
        <div role="group" aria-label="Debug controls">
          {controls.map(([action, label, Icon]) => (
            <button
              type="button"
              key={action}
              aria-label={label}
              title={action === 'cancel' ? 'Clear breakpoints and continue' : label}
              disabled={!pause || pending || (action === 'out' && pause.frames.length === 1)}
              onClick={() => advance(action)}
            >
              <Icon size={15} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            aria-label="Clear breakpoints"
            title="Clear breakpoints"
            disabled={!points.length}
            onClick={() => setPoints([])}
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
        <span role="status">
          {resuming
            ? 'Resuming…'
            : pause
              ? (pause.reason === 'step' ? 'Step' : 'Breakpoint') +
                ' · Line ' +
                pause.frames[0].line
              : points.length + ' breakpoint' + (points.length === 1 ? '' : 's')}
        </span>
        {pause && (
          <span>
            {pause.event} · Frame {pause.frame}
            {pause.arrivalOrdinal != null ? ' · Visit ' + pause.arrivalOrdinal : ''} · Tick{' '}
            {pause.tick}
          </span>
        )}
      </div>
      <div className="studio-debug-body">
        <div className="studio-debug-script">
          {script ? (
            <>
              <div className="studio-debug-select">
                <select
                  aria-label="Debug script"
                  value={script.id}
                  onChange={(event) => setChosen(event.currentTarget.value)}
                >
                  {sources.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                {pause && (
                  <button
                    type="button"
                    aria-label="Show active statement"
                    title="Show active statement"
                    onClick={() => selectFrame(0)}
                  >
                    <Crosshair size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
              <span>
                {run ? 'Captured revision ' + run.diagramVersion : 'Saved source'} · v
                {script.version} · {marked.size} here
              </span>
              {run &&
                definitions.find((item) => item.id === script.id)?.source !== script.source && (
                  <span>Saved source differs from this run.</span>
                )}
              {!pause && <span>Click a line number to pause before execution.</span>}
              <DebugCode
                key={script.id}
                script={script}
                sources={sources}
                current={frameSource === script.id ? frame?.line : undefined}
                focus={selection ?? pause?.pauseId}
                marked={marked}
                toggle={toggle}
                full={full}
              />
            </>
          ) : (
            <span>
              {run
                ? 'No Studio v4 scripts in this run.'
                : 'Save a Studio v4 script in Code to set breakpoints.'}
            </span>
          )}
          {full && <span>Limit of {studioBreakpointLimit} breakpoints reached.</span>}
          {!!inactive && <span>{inactive} inactive · Other source versions.</span>}
        </div>
        <div className="studio-debug-inspector">
          {pause && (
            <label>
              Call stack
              <select
                aria-label="Call stack"
                value={index}
                onChange={(event) => selectFrame(Number(event.currentTarget.value))}
              >
                {pause.frames.map((f, i) => (
                  <option key={i} value={i}>
                    {frameLabel(f, pause, sources)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <DebugValues index={index} pause={pause} watches={watches} setWatches={setWatches} />
        </div>
      </div>
    </section>
  );
}
