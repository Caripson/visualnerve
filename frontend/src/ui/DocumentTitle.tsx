import { diagramModeLabel } from './editor-labels';
import { useI18n } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { GitBranch, Pencil } from 'lucide-react';
import { useEditor } from '../state/editor';
import { IconPicker, iconKey, withIcon } from './icons';
export function DocumentTitle() {
  const { t } = useI18n();
  const graph = useEditor((state) => state.graph)!;
  const documentSession = useEditor((state) => state.documentSession);
  const [editingSession, setEditingSession] = useState<number>();
  const [draft, setDraft] = useState(graph.diagram.name);
  const active = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const editing = editingSession === documentSession;
  const begin = () => {
    if (useEditor.getState().documentSession !== documentSession) return;
    active.current = documentSession;
    setDraft(graph.diagram.name);
    setEditingSession(documentSession);
  };
  const finish = (save: boolean) => {
    if (active.current !== documentSession) return;
    active.current = undefined;
    const editor = useEditor.getState();
    if (
      save &&
      editor.documentSession === documentSession &&
      draft.trim() &&
      draft.trim() !== graph.diagram.name
    )
      editor.command('Rename project', (g) => ({
        ...g,
        diagram: { ...g.diagram, name: draft.trim() },
      }));
    setEditingSession(undefined);
  };
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      const state = useEditor.getState();
      if (
        e.key === 'F2' &&
        !state.selectedNodes.length &&
        !state.selectedEdges.length &&
        !(e.target as HTMLElement)?.closest(
          'input,textarea,select,[contenteditable="true"],[role="dialog"],[data-node-scroll]',
        )
      ) {
        e.preventDefault();
        begin();
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [graph.diagram.id, graph.diagram.name, documentSession]);
  return (
    <div className="document-title">
      <div className="project-icon-picker">
        <IconPicker
          compact
          fallback={GitBranch}
          label={t('editor.properties.projectIcon')}
          value={iconKey(graph.diagram.metadata)}
          onChange={(icon) =>
            useEditor.getState().command('Project icon', (g) => ({
              ...g,
              diagram: { ...g.diagram, metadata: withIcon(g.diagram.metadata, icon) },
            }))
          }
        />
      </div>
      {editing ? (
        <input
          ref={input}
          className="project-title-input"
          aria-label={t('editor.document.projectName')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(true);
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              finish(false);
            }
          }}
        />
      ) : (
        <h1 aria-label={graph.diagram.name}>
          <button
            className="project-title-button"
            aria-label={t('editor.document.renameProject', {
              projectName: String(graph.diagram.name),
            })}
            title={t('editor.document.renameProjectF2')}
            onClick={begin}
          >
            {graph.diagram.name}
            <Pencil size={12} />
          </button>
        </h1>
      )}
      <span className="mode-badge">
        {graph.diagram.analytics
          ? 'Time Series & Signal Analysis'
          : diagramModeLabel(t, graph.diagram.type)}
      </span>
    </div>
  );
}
