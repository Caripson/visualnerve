import { defineConfig } from 'vite';
import editorConfig from '../vite.config';

export default defineConfig((environment) => {
  const config = editorConfig(environment);
  return {
    ...config,
    cacheDir: 'node_modules/.vite-soak',
    server: { ...config.server, hmr: false, watch: null },
  };
});
