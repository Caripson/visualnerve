export const STUDIO_DEV_VAULT_NAME = 'visual-nerve-studio-dev-vault';

const browserLocation = globalThis.location;

const loopbackDevelopment =
  import.meta.env.DEV &&
  import.meta.env.VITE_VISUAL_NERVE_STUDIO_DEV === '1' &&
  browserLocation !== undefined &&
  ['http:', 'https:'].includes(browserLocation.protocol) &&
  ['localhost', '127.0.0.1', '[::1]'].includes(browserLocation.hostname);

const stagingPreview =
  import.meta.env.VITE_VISUAL_NERVE_STUDIO_PREVIEW === '1' &&
  browserLocation?.origin === 'https://visualnerve.caripson.com' &&
  browserLocation.pathname === '/app/';

export const studioPreviewEnabled =
  (loopbackDevelopment || stagingPreview) &&
  new URLSearchParams(browserLocation?.search).get('studio') === '1';

const releasedApp =
  import.meta.env.VITE_VISUAL_NERVE_STUDIO_RELEASE === '1' &&
  browserLocation?.origin === 'https://app.visualnerve.com' &&
  browserLocation.pathname === '/';

export const studioEnabled = studioPreviewEnabled || releasedApp;
