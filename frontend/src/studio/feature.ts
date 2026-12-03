export const STUDIO_DEV_VAULT_NAME = 'visual-nerve-studio-dev-vault';

const browserLocation = globalThis.location;

export const studioDevEnabled =
  import.meta.env.DEV &&
  import.meta.env.VITE_VISUAL_NERVE_STUDIO_DEV === '1' &&
  browserLocation !== undefined &&
  ['http:', 'https:'].includes(browserLocation.protocol) &&
  ['localhost', '127.0.0.1', '[::1]'].includes(browserLocation.hostname) &&
  new URLSearchParams(browserLocation.search).get('studio') === '1';
