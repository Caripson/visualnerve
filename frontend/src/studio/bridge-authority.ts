import { StorageError } from '../model/errors';

let grant = new AbortController();

export function studioBridgeGrant(): AbortSignal {
  return grant.signal;
}

export function revokeStudioBridgeGrant() {
  const previous = grant;
  grant = new AbortController();
  previous.abort(new StorageError(403, 'The originating Studio MCP grant was revoked.'));
}
