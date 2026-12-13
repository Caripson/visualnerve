import type { Page } from '@playwright/test';
import type { VaultStore } from '../../src/security/vault-schema';

type StudioWriteFault = 'abort' | 'quota';
type StudioWriteProbe = {
  queuedRecords: number;
  recordSucceeded: boolean;
  aborted: boolean;
  committed: boolean;
};
export type StudioWriteTestWindow = Window & { studioWriteProbe?: StudioWriteProbe };

export function holdStudioVaultLeaseCheck(page: Page) {
  return page.evaluateHandle(() => {
    const prototype = IDBObjectStore.prototype;
    const get = prototype.get;
    let held: (() => void) | undefined;
    return {
      arm() {
        prototype.get = function (key) {
          const request = get.call(this, key);
          const transaction = this.transaction;
          if (this.name !== 'metadata' || key !== 'control' || transaction.mode !== 'readonly')
            return request;
          prototype.get = get;
          // Finish the lease read in IndexedDB and hold its result before the application starts the edit.
          const complete = transaction.oncomplete;
          transaction.oncomplete = (event) => {
            held = () => complete?.call(transaction, event);
          };
          return request;
        };
      },
      held: () => !!held,
      release() {
        prototype.get = get;
        held?.();
        held = undefined;
      },
    };
  });
}

export async function injectStudioWriteFault(
  page: Page,
  fault: StudioWriteFault,
  store?: VaultStore,
) {
  await page.evaluate(
    ({ database, fault, store }) => {
      const prototype = IDBObjectStore.prototype;
      const put = prototype.put;
      const writes = new WeakMap<IDBTransaction, number>();
      let injected = false;

      function recordFailure(transaction: IDBTransaction, recordSucceeded: boolean) {
        injected = true;
        prototype.put = put;
        const probe: StudioWriteProbe = {
          queuedRecords: writes.get(transaction)!,
          recordSucceeded,
          aborted: false,
          committed: false,
        };
        (window as StudioWriteTestWindow).studioWriteProbe = probe;
        transaction.addEventListener('abort', () => (probe.aborted = true), { once: true });
        transaction.addEventListener('complete', () => (probe.committed = true), { once: true });
      }

      prototype.put = function (...args) {
        const transaction = this.transaction;
        if (injected || transaction.mode !== 'readwrite' || transaction.db.name !== database)
          return put.apply(this, args);

        if (fault === 'quota' && this.name === 'metadata' && writes.has(transaction)) {
          recordFailure(transaction, false);
          throw new DOMException('Injected Studio write quota failure.', 'QuotaExceededError');
        }

        const request = put.apply(this, args);
        if (this.name === 'records' && (store === undefined || args[0]?.store === store)) {
          writes.set(transaction, (writes.get(transaction) ?? 0) + 1);
          if (fault === 'abort')
            request.addEventListener(
              'success',
              () => {
                if (injected) return;
                recordFailure(transaction, true);
                transaction.abort();
              },
              { once: true },
            );
        }
        return request;
      };
    },
    { database: 'visual-nerve-studio-dev-vault', fault, store },
  );
}
