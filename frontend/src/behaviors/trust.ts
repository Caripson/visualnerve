import { createStore } from 'zustand/vanilla';
import type { Graph } from '../model/types';
import { getBehaviorLibrary, type BehaviorDefinition } from './document';

type BehaviorSource = Pick<BehaviorDefinition, 'id' | 'version' | 'source'>;
type SourceGrant = BehaviorSource & { current: boolean };
type TrustState = {
  diagramId?: string;
  scope: symbol;
  grants: ReadonlyMap<string, SourceGrant>;
  revoked: ReadonlyMap<string, symbol>;
};

/** Execution grants are local to the currently opened diagram in this tab. */
export const behaviorTrust = createStore<TrustState>(() => ({
  scope: Symbol(),
  grants: new Map(),
  revoked: new Map(),
}));

function sameSource(before: BehaviorSource, after: BehaviorSource) {
  return before.version === after.version && before.source === after.source;
}

export function resetBehaviorTrust(diagramId?: string) {
  behaviorTrust.setState({ diagramId, scope: Symbol(), grants: new Map(), revoked: new Map() });
}

export function clearBehaviorTrustForDiagram(diagramId: string) {
  if (behaviorTrust.getState().diagramId === diagramId) resetBehaviorTrust(diagramId);
}

export function clearChangedBehaviorTrust(before: Graph, after: Graph) {
  if (
    before.diagram.id !== after.diagram.id ||
    JSON.stringify(getBehaviorLibrary(before)) !== JSON.stringify(getBehaviorLibrary(after))
  )
    clearBehaviorTrustForDiagram(before.diagram.id);
}

export function canRunBehavior(diagramId: string, definition: BehaviorSource): boolean {
  const { diagramId: openDiagram, grants } = behaviorTrust.getState();
  const grant = grants.get(definition.id);
  return diagramId === openDiagram && !!grant?.current && sameSource(grant, definition);
}

export function approveBehaviorSource(diagramId: string, definition: BehaviorSource) {
  const state = behaviorTrust.getState();
  if (state.diagramId !== diagramId || !definition.source) return;
  const { id, version, source } = definition;
  behaviorTrust.setState({
    grants: new Map(state.grants).set(id, { id, version, source, current: true }),
  });
}

export function revokeBehaviorSource(diagramId: string, definitionId: string) {
  const state = behaviorTrust.getState();
  if (state.diagramId !== diagramId || !state.grants.has(definitionId)) return;
  const grants = new Map(state.grants);
  grants.delete(definitionId);
  behaviorTrust.setState({
    grants,
    revoked: new Map(state.revoked).set(definitionId, Symbol()),
  });
}

/** Edits and undo can change the active source, without reauthorizing an old source. */
export function retainBehaviorTrust(before: Graph, after: Graph) {
  if (before.diagram.settings.behaviors === after.diagram.settings.behaviors) return;
  const state = behaviorTrust.getState();
  if (state.diagramId !== after.diagram.id || !state.grants.size) return;
  const definitions = new Map(getBehaviorLibrary(after).definitions.map((item) => [item.id, item]));
  const grants = new Map(state.grants);
  const revoked = new Map(state.revoked);
  let changed = false;
  for (const [id, grant] of state.grants) {
    const definition = definitions.get(id);
    if (!definition) {
      grants.delete(id);
      revoked.set(id, Symbol());
      changed = true;
    } else if (grant.current && !sameSource(grant, definition)) {
      grants.set(id, { ...grant, current: false });
      changed = true;
    }
  }
  if (changed) behaviorTrust.setState({ grants, revoked });
}

/** A run may replay its already-reviewed capture in this open diagram. */
export function captureBehaviorAuthority(
  diagramId: string,
  definitions: readonly BehaviorSource[],
): (() => boolean) | undefined {
  if (!definitions.every((item) => canRunBehavior(diagramId, item))) return;
  return captureBehaviorReviewScope(diagramId, definitions);
}

/** Scope an explicitly reviewed archive to this tab without approving its definitions for new runs. */
export function captureBehaviorReviewScope(
  diagramId: string,
  definitions: readonly Pick<BehaviorSource, 'id'>[],
): (() => boolean) | undefined {
  const state = behaviorTrust.getState();
  if (state.diagramId !== diagramId) return;
  const scope = state.scope;
  const revocations = definitions.map(({ id }) => [id, state.revoked.get(id)] as const);
  return () => {
    const current = behaviorTrust.getState();
    return (
      current.scope === scope && revocations.every(([id, mark]) => current.revoked.get(id) === mark)
    );
  };
}
