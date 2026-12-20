import { Copy, Download, Trash2 } from 'lucide-react';
import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { download } from '../export/semantic';
import type { StudioSimulationView } from '../simulation/service';
import type { StudioMessageLine } from './behavior-runtime';
import { StudioDockPanelVisibility } from './StudioDock';
import './message.css';

function source(line: StudioMessageLine) {
  return `${line.name} · ${line.event} · Frame ${line.frame} · Tick ${line.tick} · Line ${line.line}:${line.column}`;
}

export function StudioMessage({ run }: { run?: StudioSimulationView }) {
  const visible = useContext(StudioDockPanelVisibility);
  const last = useRef<
    Pick<StudioSimulationView, 'id' | 'resetRevision'> & { lines: StudioMessageLine[] }
  >(undefined);
  useLayoutEffect(() => {
    if (run?.state)
      last.current = {
        id: run.id,
        resetRevision: run.resetRevision,
        lines: run.state.behaviors?.output ?? [],
      };
  }, [run]);
  const capture = run ?? last.current;
  const lines = run ? run.state?.behaviors?.output : last.current?.lines;
  return (
    <MessageLog
      key={capture ? `${capture.id}:${capture.resetRevision}` : ''}
      lines={lines ?? []}
      visible={visible}
      ended={!run}
    />
  );
}

function MessageLog({
  lines,
  visible,
  ended,
}: {
  lines: StudioMessageLine[];
  visible: boolean;
  ended: boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [cleared, setCleared] = useState(0);
  const [status, setStatus] = useState('');
  const latest = lines.at(-1)?.sequence ?? 0;
  useLayoutEffect(() => {
    const element = list.current;
    if (visible && element && follow.current) element.scrollTop = element.scrollHeight;
  }, [visible, latest]);
  if (!visible) return null;
  const shown = lines.filter((line) => line.sequence > cleared);
  const omitted = (shown[0]?.sequence ?? 0) > cleared + 1;
  const shortened = shown.some((line) => line.truncated);
  const notice = [
    omitted && 'Older messages were removed.',
    shortened && 'Some handler output was shortened.',
  ]
    .filter(Boolean)
    .join(' ');
  const asText = () =>
    [notice, ...shown.map((line) => source(line) + '\n' + line.text)].filter(Boolean).join('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(asText());
      setStatus('Copied.');
    } catch {
      setStatus('Copy unavailable. Select the text or save the log.');
    }
  }

  return (
    <div className="studio-message">
      <div className="studio-message-actions">
        <span>
          {ended && latest ? 'Last run · ' : ''}
          {shown.length} {shown.length === 1 ? 'message' : 'messages'}
        </span>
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
            follow.current = true;
            setStatus('');
          }}
          aria-label="Clear messages"
          title="Clear messages"
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      {(status || notice) && (
        <span role="status">
          {status} {notice}
        </span>
      )}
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
            <span>{source(line)}</span>
            <pre>{line.text}</pre>
          </div>
        ))}
      </div>
    </div>
  );
}
