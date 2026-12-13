import { collaborationPermissions } from '../collaboration/access';
import { StorageError } from '../model/errors';
import { studioDevEnabled } from './feature';

export class StudioBridgeCommandError extends StorageError {
  readonly issues: { path: string; code: string; message: string }[];

  constructor(
    status: number,
    readonly code: string,
    path: string,
    message: string,
  ) {
    super(status, message);
    this.issues = [{ path, code, message }];
  }
}

export function studioRunVersionConflict(
  message = 'The saved Studio revision changed. Read the current project again.',
) {
  return new StudioBridgeCommandError(409, 'VERSION_CONFLICT', 'baseVersion', message);
}

export function assertStudioBridgeAccess(diagramId: string): void {
  if (!studioDevEnabled)
    throw new StudioBridgeCommandError(
      404,
      'STUDIO_COMMAND_UNAVAILABLE',
      'path',
      'Open the opted-in Studio development workspace to use Studio commands.',
    );
  if (collaborationPermissions.role(diagramId))
    throw new StudioBridgeCommandError(
      403,
      'STUDIO_SHARED_UNSUPPORTED',
      'diagramId',
      'Studio commands are available only in local diagrams outside an active collaboration room.',
    );
}

let grant = new AbortController();

export function studioBridgeGrant(): AbortSignal {
  return grant.signal;
}

export function revokeStudioBridgeGrant() {
  const previous = grant;
  grant = new AbortController();
  previous.abort(new StorageError(403, 'The originating Studio MCP grant was revoked.'));
}
