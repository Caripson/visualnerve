import { StorageError } from '../model/errors';
import type { WorkspaceStorage } from '../storage/contracts';
import { readWorkspaceIdentity } from '../storage/migration-settings';
import type { Repository } from '../storage/repository';
import { StudioBridgeCommandError } from './bridge-authority';

function assertCopyVersion(version: number | undefined, baseVersion: number) {
  if (version !== baseVersion)
    throw new StudioBridgeCommandError(
      409,
      'VERSION_CONFLICT',
      'baseVersion',
      'The original changed before the copy was saved. Try again.',
    );
}

export async function prepareStudioDuplicate(
  repository: Pick<Repository, 'db' | 'getGraph'>,
  { diagramId, name, baseVersion }: { diagramId: string; name: unknown; baseVersion?: number },
  authorize: (scope: WorkspaceStorage) => void | Promise<void>,
  settle?: () => Promise<void>,
) {
  if (typeof name !== 'string' || name.length > 500 || !name.trim())
    throw new StudioBridgeCommandError(
      422,
      'STUDIO_INVALID_INPUT',
      'name',
      'Provide a nonempty copy name of at most 500 characters.',
    );
  await authorize(repository.db);
  const identity = await readWorkspaceIdentity(repository.db);
  if (identity.transferPending)
    throw new StorageError(
      409,
      'Wait for the encrypted transfer to be verified before duplicating.',
    );
  await settle?.();
  const source = await repository.getGraph(diagramId);
  if (baseVersion !== undefined) assertCopyVersion(source.diagram.version, baseVersion);
  return {
    graph: { ...source, diagram: { ...source.diagram, name: name.trim() } },
    beforeWrite: async (scope: WorkspaceStorage) => {
      // Originals are verified outside the write transaction. Recheck the
      // workspace and the source after that verification, before any write.
      const current = await readWorkspaceIdentity(scope);
      if (current.transferPending || current.incarnation !== identity.incarnation)
        throw new StorageError(
          409,
          'The workspace changed. Open the saved original to make a copy.',
        );
      const original = await scope.diagrams.get(diagramId);
      assertCopyVersion(original?.version, source.diagram.version);
      await authorize(scope);
    },
  };
}
