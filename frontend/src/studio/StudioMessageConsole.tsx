import { ChevronRight, CornerDownLeft, RotateCcw, Trash2 } from 'lucide-react';
import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { behaviorSourceOffset } from '../behaviors/source-tools';
import type { StudioSimulationView } from '../simulation/service';
import {
  createMessageConsole,
  MESSAGE_COMMAND_LIMIT,
  type MessageConsoleResult,
} from './message-console';

const historyLimit = 50;
interface Entry {
  id: number;
  command: string;
  result: MessageConsoleResult;
}

const Result = memo(function Result({ result }: { result: MessageConsoleResult }) {
  if (!result.ok) {
    const { line, column, message } = result.error;
    return (
      <p className="studio-console-error">
        Line {line}:{column} · {message}
      </p>
    );
  }
  return (
    <>
      {result.output.map((line, index) => (
        <div key={index}>
          {line.category && (
            <span>
              {line.category === 'statement'
                ? `Trace · Line ${line.line}:${line.column}`
                : 'Cast load'}
            </span>
          )}
          <pre>{line.text}</pre>
        </div>
      ))}
      {result.outputTruncated && <p>Some console output was shortened.</p>}
      {!!result.effects.length && (
        <div>
          <strong>Preview only</strong>
          {result.effects.map((effect, index) => (
            <pre key={index}>{effect}</pre>
          ))}
        </div>
      )}
      {!result.output.length && !result.effects.length && (
        <p>OK{result.variables.length ? ' · ' + result.variables.join(', ') : ''}</p>
      )}
    </>
  );
});

/** The document owns this session. A movie run can start or reset independently. */
export function StudioMessageConsole({
  run,
  active,
  show,
}: {
  run?: StudioSimulationView;
  active: boolean;
  show: () => void;
}) {
  const [session] = useState(createMessageConsole);
  const [history, setHistory] = useState<Entry[]>([]);
  const [command, setCommand] = useState('');
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const navigation = useRef<{ index: number; draft: string }>(undefined);

  useLayoutEffect(() => {
    if (active && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [active, history]);

  function clear(reset: boolean) {
    if (reset) {
      session.reset();
      setCommand('');
    }
    navigation.current = undefined;
    sequence.current = 0;
    setHistory([]);
    setNotice(reset ? 'Console reset.' : 'History cleared. Variables kept.');
    input.current?.focus();
  }

  function execute() {
    if (!command.trim()) return;
    const result = session.execute(command, run);
    // Keep an oversized paste editable after the diagnostic, never replay a
    // shortened version of it from history.
    const entry = {
      id: ++sequence.current,
      command: command.length > MESSAGE_COMMAND_LIMIT ? '' : command,
      result,
    };
    setHistory((items) => [...items, entry].slice(-historyLimit));
    navigation.current = undefined;
    setNotice('');
    show();
    input.current?.focus();
    if (result.ok) setCommand('');
    else {
      const offset = behaviorSourceOffset(command, result.error);
      input.current?.setSelectionRange(offset, offset);
    }
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.shiftKey || event.altKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) execute();
      return;
    }
    const { selectionStart, selectionEnd } = event.currentTarget;
    if (
      event.ctrlKey ||
      event.metaKey ||
      selectionStart !== selectionEnd ||
      command.includes('\n') ||
      (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
    )
      return;
    const entries = history.filter((entry) => entry.command && !entry.command.includes('\n'));
    if (!entries.length || (!navigation.current && event.key === 'ArrowDown')) return;
    event.preventDefault();
    show();
    const { index, draft } = navigation.current ?? { index: entries.length, draft: command };
    const next = Math.max(0, index + (event.key === 'ArrowUp' ? -1 : 1));
    navigation.current = next === entries.length ? undefined : { index: next, draft };
    setCommand(entries[next]?.command ?? draft);
  }

  return (
    <>
      {active && (
        <>
          <div className="studio-message-actions">
            <button
              type="button"
              className="studio-action-icon"
              disabled={!history.length}
              aria-label="Clear console history"
              title="Clear console history and keep variables"
              onClick={() => clear(false)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Reset console"
              title="Reset console variables, history and draft"
              onClick={() => clear(true)}
            >
              <RotateCcw size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="studio-message-feed">
            <div className="studio-message-summary">
              <span>Local console · Movie unchanged</span>
              {history[0]?.id > 1 && <span>Last {historyLimit} commands</span>}
            </div>
            <div
              ref={output}
              role="log"
              tabIndex={0}
              aria-label="Console output"
              className="studio-message-log studio-console-log"
            >
              {!history.length && (
                <div className="studio-console-help">
                  {notice && <p role="status">{notice}</p>}
                  <p>
                    Try <code>put 2 + 3</code> before or during playback.
                  </p>
                  <p>Enter runs · Shift+Enter adds a line · ↑ ↓ recall commands</p>
                </div>
              )}
              {history.map(({ id, command: text, result }) => (
                <div key={id}>
                  {text && (
                    <button
                      type="button"
                      className="studio-console-recall"
                      aria-label={`Recall command ${id}`}
                      aria-description={text}
                      title="Edit this command"
                      onClick={() => {
                        navigation.current = undefined;
                        setCommand(text);
                        input.current?.focus();
                      }}
                    >
                      <ChevronRight size={14} aria-hidden="true" />
                      <code>{text}</code>
                    </button>
                  )}
                  <Result result={result} />
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="studio-console-prompt">
        <ChevronRight size={16} aria-hidden="true" />
        <textarea
          data-message-command
          ref={input}
          rows={Math.min(3, command.split('\n', 3).length)}
          value={command}
          onChange={(event) => {
            navigation.current = undefined;
            setCommand(event.currentTarget.value);
          }}
          onKeyDown={keyDown}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-label="Message command"
          aria-description="Local console. Enter runs a command. Shift+Enter inserts a line. Up and Down recall single-line commands."
          aria-keyshortcuts="Enter Control+Enter Meta+Enter"
          placeholder="Local command…"
        />
        <button
          type="button"
          className="studio-action-icon primary"
          aria-label="Run command"
          title="Run local command (Enter)"
          disabled={!command.trim()}
          onClick={execute}
        >
          <CornerDownLeft size={16} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}
