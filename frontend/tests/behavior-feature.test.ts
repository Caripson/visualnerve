import { afterEach, expect, it, vi } from 'vitest';

const initialUrl = location.href;
const vaultMarker = 'meta[name="visualnerve-vault-required"]';

afterEach(() => {
  vi.unstubAllEnvs();
  document.head.querySelector(vaultMarker)?.remove();
  history.replaceState(null, '', initialUrl);
});

it.each([
  { release: '1', preview: '0', vault: true, query: '', enabled: true, previewEnabled: false },
  { release: '1', preview: '0', vault: false, query: '', enabled: false, previewEnabled: false },
  { release: '0', preview: '1', vault: false, query: '', enabled: false, previewEnabled: false },
  {
    release: '0',
    preview: '1',
    vault: false,
    query: '?behaviors=1',
    enabled: true,
    previewEnabled: true,
  },
  {
    release: '0',
    preview: '0',
    vault: true,
    query: '?behaviors=1',
    enabled: false,
    previewEnabled: false,
  },
])(
  'uses the release surface and explicit preview mode ($release/$preview/$vault/$query)',
  async ({ release, preview, vault, query, enabled, previewEnabled }) => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_VISUAL_NERVE_BEHAVIORS', release);
    vi.stubEnv('VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW', preview);
    history.replaceState(null, '', `/${query}`);
    if (vault) {
      const meta = document.createElement('meta');
      meta.name = 'visualnerve-vault-required';
      meta.content = 'true';
      document.head.append(meta);
    }
    vi.resetModules();
    const feature = await import('../src/behaviors/feature');
    expect(feature.behaviorsEnabled).toBe(enabled);
    expect(feature.behaviorPreviewEnabled).toBe(previewEnabled);
  },
);
