import { useState } from 'react';
import { collaborationPermissions } from '../collaboration/access';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { useEditor } from '../state/editor';
import { Repository } from '../storage/repository';
import { workspace } from '../storage/workspace';
import { prepareStudioDuplicate } from './duplicate';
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
    const duplicate = await prepareStudioDuplicate(
      new Repository(operation.storage),
      { diagramId, name },
      assertSourceOpen,
      async () => {
        useEditor.getState().finishEditing();
        await workspace.settled();
        await operation.check();
      },
    );
    assertSourceOpen();
    await workspace.create(duplicate.graph, operation, duplicate.beforeWrite);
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
