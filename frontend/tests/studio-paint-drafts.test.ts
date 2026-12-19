import { expect, it } from 'vitest';
import { Workspace } from '../src/storage/workspace';
import { createBitmap } from '../src/studio/bitmap';

it('keeps unsaved bitmap snapshots only for live diagrams in the unlocked tab', () => {
  const workspace = new Workspace();
  const cache = workspace.studioPaintDrafts;
  const snapshot = { name: 'Ink', bitmap: createBitmap(1, 1, '#22446680') };
  function canLeave() {
    return window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  }
  expect(canLeave()).toBe(true);
  cache.update('a', snapshot);
  cache.update('b', snapshot);
  expect(canLeave()).toBe(false);
  cache.keepOnly([{ id: 'b' }]);
  expect(cache.get('a')).toBeUndefined();
  expect(cache.get('b')).toBe(snapshot);
  expect(canLeave()).toBe(false);
  cache.update('b');
  expect(canLeave()).toBe(true);
  cache.update('b', snapshot);
  workspace.stop();
  expect(cache.get('b')).toBeUndefined();
  expect(canLeave()).toBe(true);
});
