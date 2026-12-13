import { database } from './database';
import { EncryptedWorkspaceDatabase } from './encrypted-database';
import { VaultCrypto } from '../security/vault-crypto';
import { VaultLogicalRecordCodec } from '../security/vault-logical-record';
import { VaultSession } from '../security/vault-session';
import { VaultRecordStorage } from '../security/vault-storage';
import { usesEncryptedWorkspace } from '../security/surface';
import { STUDIO_DEV_VAULT_NAME, studioPreviewEnabled } from '../studio/feature';
// Constructing the legacy adapter does not open IndexedDB. The isolated app
// never creates a plaintext working copy of sensitive content.
export const vaultCrypto = usesEncryptedWorkspace() ? new VaultCrypto() : undefined;
export const vaultSession = vaultCrypto
  ? new VaultSession(
      new VaultRecordStorage(studioPreviewEnabled ? STUDIO_DEV_VAULT_NAME : undefined),
      vaultCrypto,
    )
  : undefined;
export const workspaceStorage =
  vaultSession && vaultCrypto
    ? new EncryptedWorkspaceDatabase(vaultSession, new VaultLogicalRecordCodec(vaultCrypto))
    : database.asStorage();
