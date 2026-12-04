import { useI18n } from '../i18n';
import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react';
import type { VaultSession, VaultSessionOperation } from './vault-session';

const noSubscription = () => () => {};

/** A late module download never publishes UI under a replacement vault session. */
export function WorkspaceLoader({
  session,
  load,
}: {
  session?: VaultSession;
  load: () => Promise<{ default: ComponentType }>;
}) {
  const { t } = useI18n();
  // Deadline updates do not change which session owns the loaded editor.
  const epoch = useSyncExternalStore(session?.subscribe ?? noSubscription, () => {
    const snapshot = session?.getSnapshot();
    return snapshot && snapshot.status !== 'unlocked' ? null : snapshot?.epoch;
  });
  const [ready, setReady] = useState<{
    epoch?: number;
    Surface?: ComponentType;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (epoch === null) return;
    const controller = new AbortController();
    let operation: VaultSessionOperation | undefined;
    setReady(undefined);
    void (async () => {
      try {
        operation = session ? await session.captureOperation(controller.signal) : undefined;
        if (controller.signal.aborted) return;
        const module = await load();
        await operation?.check();
        operation?.assertActive();
        if (!controller.signal.aborted) setReady({ epoch, Surface: module.default });
      } catch {
        if (!controller.signal.aborted) setReady({ epoch, failed: true });
      } finally {
        operation?.dispose();
      }
    })();
    return () => {
      controller.abort();
      operation?.dispose();
    };
  }, [session, epoch, load]);
  if (epoch === null) return null;
  if (ready?.epoch === epoch && ready?.failed)
    return (
      <div className="workspace-loading" role="alert">
        <p>{t('security.loader.failed')}</p>
        <button onClick={() => window.location.reload()}>{t('security.loader.reload')}</button>
      </div>
    );
  const Surface = ready?.epoch === epoch ? ready?.Surface : undefined;
  return Surface ? <Surface /> : <p role="status">{t('security.loader.loading')}</p>;
}
