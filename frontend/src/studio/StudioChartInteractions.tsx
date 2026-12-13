import { RotateCcw, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { GraphNode } from '../model/types';
import { studioChartInteractionConflict, type StudioChartInteractionEdit } from './chart-authoring';
import type { StudioProjectV1 } from './document';
import { useStudioDraftSave } from './useStudioDraftSave';

export function StudioChartInteractions({
  node,
  project,
  disabled,
  onEdit,
}: {
  node: GraphNode;
  project?: StudioProjectV1;
  disabled?: boolean;
  onEdit: (edit: StudioChartInteractionEdit) => Promise<void>;
}) {
  const binding = project?.chartBindings?.find(({ nodeId }) => nodeId === node.id);
  const markers = project?.markers ?? [];
  const scenes = new Map(project?.scenes.map(({ id, name }) => [id, name]));
  const [pending, setPending] = useState<StudioChartInteractionEdit>();
  const { alert, clearError, error, save, saving } = useStudioDraftSave(
    'The Chart click action could not be saved.',
  );
  const selector = useRef<HTMLSelectElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(false);
  const conflict = pending && studioChartInteractionConflict(project, node.id, pending);
  const pendingAction = pending?.marker ? `Go to ${pending.marker.name}` : 'No action';

  useLayoutEffect(() => {
    if (pending || saving || !restoreFocus.current) return;
    restoreFocus.current = false;
    (selector.current?.disabled ? heading.current : (selector.current ?? heading.current))?.focus();
  }, [pending, saving]);

  function close() {
    restoreFocus.current = true;
    setPending(undefined);
    clearError();
  }

  function write(edit: StudioChartInteractionEdit) {
    void save(async () => {
      setPending(edit);
      await onEdit(edit);
    }, close);
  }

  return (
    <section
      className="studio-chart-behaviors"
      aria-label={`Behaviors for ${node.title}`}
      aria-busy={saving || undefined}
    >
      <h3 ref={heading} tabIndex={-1}>
        Behaviors
      </h3>
      {markers.length ? (
        <label>
          <span>On click</span>
          <select
            aria-label="Go to marker"
            value={binding?.action.markerId ?? ''}
            disabled={disabled || !!pending || saving}
            ref={selector}
            onChange={(event) => {
              const { value } = event.currentTarget;
              if (!value) {
                write({ original: binding });
                return;
              }
              const marker = markers.find(({ id }) => id === value);
              if (marker) write({ original: binding, marker });
            }}
          >
            <option value="">No action</option>
            {markers.map(({ id, name, sceneId }) => (
              <option value={id} key={id}>
                Go to {name}
                {scenes.size > 1 ? ` · ${scenes.get(sceneId)}` : ''}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>Add a marker in Score to give this node a click action.</p>
      )}
      {saving && <p role="status">Saving Chart click action… {pendingAction}</p>}
      {pending && error && (
        <>
          <p ref={alert} role="alert" tabIndex={-1} className="studio-chart-action-error">
            {conflict ?? error} Pending choice: {pendingAction}.
          </p>
          <div className="studio-chart-action-controls">
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Retry Chart click action"
              title="Retry Chart click action"
              disabled={disabled || saving || !!conflict}
              onClick={() => write(pending)}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="studio-action-icon"
              aria-label="Discard Chart click action"
              title="Discard Chart click action"
              disabled={saving}
              onClick={close}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </section>
  );
}
