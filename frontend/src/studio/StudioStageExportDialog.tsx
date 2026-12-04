import { useLayoutEffect, useRef, useState } from 'react';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { checkExportActive, type ExportGuard } from '../export/guard';
import { download, safeName } from '../export/semantic';
import type { WorkspaceOperation } from '../storage/contracts';
import { workspace } from '../storage/workspace';
import { renderStudioStageFrame, type StudioStageFrameExportSource } from './stage-frame-export';

export function StudioStageExportDialog({
  source,
  close,
}: {
  source: StudioStageFrameExportSource;
  close: () => void;
}) {
  const [format, setFormat] = useState<'svg' | 'png'>('svg');
  const [transparent, setTransparent] = useState(source.frame.background === 'transparent');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const exporting = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => () => exporting.current?.abort(), []);

  const dismiss = () => {
    exporting.current?.abort();
    close();
  };

  const exportStage = async () => {
    if (exporting.current) return;
    const request = new AbortController();
    exporting.current = request;
    setBusy(true);
    setError('');
    let operation: WorkspaceOperation | undefined;
    try {
      operation = await workspace.repo.db.captureOperation();
      const { signal, check } = operation;
      const guard: ExportGuard = {
        signal: AbortSignal.any([request.signal, signal]),
        check,
        assertCurrent: () => request.signal.throwIfAborted(),
      };
      const blob = await renderStudioStageFrame(
        format,
        transparent ? { ...source, frame: { ...source.frame, background: 'transparent' } } : source,
        guard,
      );
      await checkExportActive(guard);
      const diagramName = source.capturedChart?.diagramName ?? source.graph.diagram.name;
      download(`${safeName(diagramName)}-stage.${format}`, blob);
      close();
    } catch (cause) {
      if (!request.signal.aborted)
        setError(cause instanceof Error ? cause.message : 'The Stage could not be exported.');
    } finally {
      operation?.dispose();
      exporting.current = undefined;
      if (!request.signal.aborted) setBusy(false);
    }
  };

  return (
    <Modal title="Export Stage" close={dismiss}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void exportStage();
        }}
      >
        <p>
          {source.frame.widthPx} × {source.frame.heightPx} px
        </p>
        <Field title="Stage export format">
          <select
            value={format}
            disabled={busy}
            onChange={(event) => setFormat(event.currentTarget.value === 'png' ? 'png' : 'svg')}
          >
            <option value="svg">SVG</option>
            <option value="png">PNG</option>
          </select>
        </Field>
        {source.frame.background !== 'transparent' && (
          <label className="check-field">
            <input
              type="checkbox"
              checked={transparent}
              disabled={busy}
              onChange={(event) => setTransparent(event.currentTarget.checked)}
            />
            Transparent background
          </label>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" onClick={dismiss}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Export
          </button>
        </div>
      </form>
    </Modal>
  );
}
