import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { studioPlayerRuntimeDescriptor } from './build/player-runtime';

export default defineConfig({
  root: fileURLToPath(new URL('./player', import.meta.url)),
  base: './',
  publicDir: false,
  plugins: [react(), studioPlayerRuntimeDescriptor()],
  define: { __VISUAL_NERVE_PLAYER_RUNTIME__: 'true' },
  worker: {
    format: 'es',
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  build: {
    outDir: fileURLToPath(new URL('../hugo/static/player-runtime', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    // Opening a package may be the last online action. All playback code,
    // including the Stage compositor and quad projection, must be available
    // before Play even if the first affected sprite appears much later.
    rollupOptions: { output: { inlineDynamicImports: true } },
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 0,
  },
});
