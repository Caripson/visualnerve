import { IMPORT_LIMIT_SETTING } from '../imports/limits';
import { PROJECT_SOURCE_FILE_LIMIT_SETTING } from '../code/project/limits';
import { StorageError } from '../model/errors';
import type { WorkspaceStorage } from './contracts';

export const WORKSPACE_MIGRATION_SETTING = 'vault-migration-state';

export function isWorkspaceTransferPending(marker: unknown): boolean {
  return (marker as { state?: unknown } | undefined)?.state === 'pending-verification';
}

/** Restore replaces the workspace ID. Encrypted transfer keeps it and writes a new marker. */
export function workspaceIncarnation(id: unknown, marker: unknown): string {
  const migration = marker as { startedAt?: unknown; expectedDigest?: unknown } | undefined;
  return JSON.stringify(
    [id, migration?.startedAt, migration?.expectedDigest].map((value) =>
      typeof value === 'string' ? value : '',
    ),
  );
}

export async function readWorkspaceIdentity(scope: WorkspaceStorage) {
  const [identity, migration] = await Promise.all([
    scope.settings.get('workspace-id'),
    scope.settings.get(WORKSPACE_MIGRATION_SETTING),
  ]);
  const marker = migration?.value;
  return {
    incarnation: workspaceIncarnation(identity?.value, marker),
    transferPending: isWorkspaceTransferPending(marker),
  };
}

export class BackupRestoreDestinationChanged extends StorageError {
  constructor() {
    super(409, 'The workspace changed. Select and review the backup again.');
  }
}

export async function assertBackupRestoreDestination(scope: WorkspaceStorage, expected: string) {
  const { incarnation, transferPending } = await readWorkspaceIdentity(scope);
  if (transferPending || incarnation !== expected) throw new BackupRestoreDestinationChanged();
}

/** Destination-local controls never inherit a transfer file's identity or grants. */
export const migrationTechnicalSettings = new Set([
  'workspace-id',
  'storage-consent',
  'privacy-acknowledged',
  'last-diagram',
  'integration-enabled',
  'mcp-access',
  'bridge-url',
  'last-export',
  'backup-nudge-dismissed',
  IMPORT_LIMIT_SETTING,
  PROJECT_SOURCE_FILE_LIMIT_SETTING,
]);
export function isMigrationTechnicalSetting(key: string) {
  return key.startsWith('vault-') || migrationTechnicalSettings.has(key);
}
