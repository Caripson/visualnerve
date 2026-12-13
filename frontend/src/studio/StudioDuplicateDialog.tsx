import { useState } from 'react';
import { collaborationPermissions } from '../collaboration/access';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { useEditor } from '../state/editor';
import { readWorkspaceIdentity } from '../storage/migration-settings';
import { Repository } from '../storage/repository';
import { workspace } from '../storage/workspace';
import { useStudioDraftSave } from './useStudioDraftSave';

async function duplicateDiagram(diagramId: string, documentSession: number, name: string) {
  const assertSourceOpen = () => {
    const state = useEditor.getState();
    if (state.graph?.diagram.id !== diagramId || state.documentSession !== documentSession)
      throw new Error('The diagram changed. Open the saved original to make a copy.');
    if (collaborationPermissions.role(diagramId))
      throw new Error('Leave the collaboration room before duplicating this diagram.');
  };
  const operation = await workspace.repo.db.captureOperation();
  try {
    assertSourceOpen();
    const identity = await readWorkspaceIdentity(operation.storage);
    if (identity.transferPending)
      throw new Error('Wait for the encrypted transfer to be verified before duplicating.');
    useEditor.getState().finishEditing();
    await workspace.settled();
    await operation.check();
    const source = await new Repository(operation.storage).getGraph(diagramId);
    assertSourceOpen();
    await workspace.create(
      { ...source, diagram: { ...source.diagram, name } },
      operation,
      async (scope) => {
        const current = await readWorkspaceIdentity(scope);
        if (current.transferPending || current.incarnation !== identity.incarnation)
          throw new Error('The workspace changed. Open the saved original to make a copy.');
        const original = await scope.diagrams.get(diagramId);
        if (original?.version !== source.diagram.version)
          throw new Error('The original changed before the copy was saved. Try again.');
        assertSourceOpen();
      },
    );
  } finally {
    operation.dispose();
  }
}

export function StudioDuplicateDialog({
  diagramId,
  documentSession,
  diagramName,
  close,
}: {
  diagramId: string;
  documentSession: number;
  diagramName: string;
  close: () => void;
}) {
  const [name, setName] = useState(() =>
    diagramName.length <= 495 ? `${diagramName} copy` : diagramName,
  );
  const { alert, error, save, saving } = useStudioDraftSave('The diagram could not be duplicated.');
  return (
    <Modal title="Duplicate diagram" close={close} dismissible={!saving}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          void save(() => duplicateDiagram(diagramId, documentSession, name.trim()), close);
        }}
      >
        <Field title="Copy name">
          <input
            data-modal-initial-focus
            value={name}
            maxLength={500}
            required
            disabled={saving}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </Field>
        {error && (
          <p className="form-error" role="alert" ref={alert} tabIndex={-1}>
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving || !name.trim()}>
            {saving ? 'Duplicating…' : 'Duplicate'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
