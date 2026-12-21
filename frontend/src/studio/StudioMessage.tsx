import { Bug, Copy, Download, FileDown, ScrollText, Terminal, Trash2 } from 'lucide-react';
import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { download } from '../export/semantic';
import type { StudioSimulationView } from '../simulation/service';
import type { StudioMessageLine } from './behavior-runtime';
import { StudioDockPanelVisibility } from './StudioDock';
import { StudioDebugger, type StudioDebuggerSession } from './StudioDebugger';
import { StudioMessageConsole } from './StudioMessageConsole';
import './message.css';

function category(line: StudioMessageLine) {
  return line.category === 'statement' ? 'Trace' : line.category === 'load' ? 'Cast load' : 'Put';
}

function source(line: StudioMessageLine, sources: StudioSimulationView['behaviorSources']) {
  const imported =
    line.sourceId && line.sourceId !== line.definitionId
      ? (sources?.find(({ id }) => id === line.sourceId)?.name ?? line.sourceId)
      : undefined;
  return [
    line.name,
    line.category !== 'load' && line.event,
    `Frame ${line.frame}`,
    line.arrivalOrdinal != null && `Visit ${line.arrivalOrdinal}`,
    `Tick ${line.tick}`,
    imported,
    line.functionName && `${line.functionName}()`,
    line.category !== 'load' && `Line ${line.line}:${line.column}`,
    line.logFile,
  ]
    .filter(Boolean)
    .join(' · ');
}

// Script names identify groups of retained rows. Only the user's click
// creates a download, with no path or executable extension from the script.
function traceDownloadName(logFile: string) {
  const base = logFile
    .normalize('NFKC')
    .split(/[\\/:]/u)
    .at(-1)!
    .trim()
    .replace(/\.txt$/iu, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  const name = [...base].slice(0, 56).join('') || 'Trace';
  return (/^(?:con|prn|aux|nul|com\d|lpt\d)$/iu.test(name) ? '_' : '') + name + '.txt';
}

function outputNotice(lines: StudioMessageLine[], omitted: boolean) {
  return [
    omitted && 'Older messages were removed.',
    lines.some((line) => line.truncated) && 'Some handler output was shortened.',
  ]
    .filter(Boolean)
    .join(' ');
}

export function StudioMessage({
  run,
  debug,
}: {
  run?: StudioSimulationView;
  debug?: StudioDebuggerSession;
}) {
  const visible = useContext(StudioDockPanelVisibility);
  const [view, setView] = useState<'console' | 'log' | 'debug'>();
  const pause = run?.debugPause;
  useLayoutEffect(() => {
    if (pause) setView('debug');
  }, [run?.id, run?.resetRevision, pause?.pauseId]);
  const last = useRef<
    Pick<StudioSimulationView, 'id' | 'resetRevision' | 'behaviorSources'> & {
      lines: StudioMessageLine[];
    }
  >(undefined);
  useLayoutEffect(() => {
    if (run?.state)
      last.current = {
        id: run.id,
        resetRevision: run.resetRevision,
        behaviorSources: run.behaviorSources,
        lines: run.state.behaviors?.output ?? [],
      };
  }, [run]);
  const capture = run ?? last.current;
  const lines = run ? run.state?.behaviors?.output : last.current?.lines;
  const showDebug = !!debug && view === 'debug';
  const showLog = view ? view === 'log' : !!lines?.length;
  const showConsole = !showDebug && !showLog;
  return (
    <div className="studio-message" hidden={!visible} data-debugging={showDebug || undefined}>
      <div className="studio-message-views" role="group" aria-label="Message view">
        <button
          type="button"
          aria-label="Console"
          title="Console"
          aria-pressed={showConsole}
          onClick={() => setView('console')}
        >
          <Terminal size={14} aria-hidden="true" /> <span>Console</span>
        </button>
        <button
          type="button"
          aria-label="Run log"
          title="Run log"
          aria-pressed={showLog}
          onClick={() => setView('log')}
        >
          <ScrollText size={14} aria-hidden="true" /> <span>Run log</span>
        </button>
        {debug && (
          <button
            type="button"
            aria-label="Debug"
            title="Debug"
            aria-pressed={showDebug}
            onClick={() => setView('debug')}
          >
            <Bug size={14} aria-hidden="true" /> <span>Debug</span>
          </button>
        )}
      </div>
      <MessageLog
        key={capture ? `${capture.id}:${capture.resetRevision}` : ''}
        lines={lines ?? []}
        sources={capture?.behaviorSources}
        visible={visible && showLog}
        ended={!run}
      />
      <StudioMessageConsole
        run={run}
        active={visible && showConsole}
        show={() => setView('console')}
      />
      {debug && (
        <StudioDebugger
          key={debug.diagramId}
          session={debug}
          run={run}
          active={showDebug}
          visible={visible}
        />
      )}
    </div>
  );
}

function MessageLog({
  lines,
  sources,
  visible,
  ended,
}: {
  lines: StudioMessageLine[];
  sources: StudioSimulationView['behaviorSources'];
  visible: boolean;
  ended: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [cleared, setCleared] = useState(0);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState('');
  const latest = lines.at(-1)?.sequence ?? 0;
  useLayoutEffect(() => {
    const element = list.current;
    if (visible && element && follow.current) element.scrollTop = element.scrollHeight;
  }, [visible, latest]);
  if (!visible) return null;
  const shown = lines.filter((line) => line.sequence > cleared);
  const omitted = (shown[0]?.sequence ?? 0) > cleared + 1;
  const files = [...new Set(shown.flatMap((line) => (line.logFile ? [line.logFile] : [])))];
  const file = files.includes(selected) ? selected : files[0];
  const notice = outputNotice(shown, omitted);
  const asText = (rows = shown) =>
    [
      outputNotice(rows, omitted),
      ...rows.map((line) => `${category(line)} · ${source(line, sources)}\n${line.text}`),
    ]
      .filter(Boolean)
      .join('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(asText());
      setStatus('Copied.');
    } catch {
      setStatus('Copy unavailable. Select the text or save the log.');
    }
  }

  return (
    <>
      <div className="studio-message-actions">
        {file && (
          <div className="studio-message-file">
            <label>
              <span>Trace log</span>
              <select
                aria-label="Trace log file"
                title={file}
                value={file}
                onChange={(event) => setSelected(event.currentTarget.value)}
              >
                {files.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="studio-action-icon"
              onClick={() =>
                download(
                  traceDownloadName(file),
                  asText(shown.filter((line) => line.logFile === file)),
                  'text/plain;charset=utf-8',
                )
              }
              aria-label="Save trace log"
              title={`Save retained entries as ${traceDownloadName(file)}`}
            >
              <FileDown size={15} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="studio-message-log-tools">
          <button
            type="button"
            className="studio-action-icon"
            disabled={!shown.length}
            onClick={copy}
            aria-label="Copy messages"
            title="Copy messages"
          >
            <Copy size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            disabled={!shown.length}
            onClick={() => download('studio-message-log.txt', asText(), 'text/plain;charset=utf-8')}
            aria-label="Save message log"
            title="Save message log"
          >
            <Download size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="studio-action-icon"
            disabled={!shown.length}
            onClick={() => {
              setCleared(latest);
              setSelected('');
              follow.current = true;
              setStatus('');
            }}
            aria-label="Clear messages"
            title="Clear messages"
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="studio-message-feed">
        <div className="studio-message-summary">
          <span>
            {ended && latest ? 'Last run · ' : ''}
            {shown.length} {shown.length === 1 ? 'message' : 'messages'}
          </span>
          {(status || notice) && (
            <span role="status">
              {status} {notice}
            </span>
          )}
        </div>
        <div
          ref={list}
          className="studio-message-log"
          role="log"
          tabIndex={0}
          aria-label="Message output"
          onScroll={(event) => {
            const el = event.currentTarget;
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          }}
        >
          {!shown.length && (
            <p>
              Run a Studio script with <code>put "Hello"</code> to see its output here.
            </p>
          )}
          {shown.map((line) => (
            <div key={line.sequence}>
              <span className="studio-message-kind" data-kind={line.category ?? 'put'}>
                {category(line)}
              </span>
              <span>{source(line, sources)}</span>
              <pre>{line.text}</pre>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
