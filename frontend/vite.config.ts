import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { piperBrowserRuntime, vendorChunk } from './build/browser-runtime';
import { studioHelpDev } from './build/help-runtime';
import { studioPlayerRuntimeDev } from './build/player-runtime';

const isSimulationWorker = (id: string | null) => id?.endsWith('/src/simulation/worker.ts');

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' ? '/editor/' : '/',
  plugins: [piperBrowserRuntime(), react(), studioPlayerRuntimeDev(), studioHelpDev()],
  define: { __VISUAL_NERVE_PLAYER_RUNTIME__: 'false' },
  optimizeDeps: {
    exclude: ['@diffusionstudio/piper-wasm/build/piper_phonemize.js'],
    // Prime lazy worker dependencies before Studio opens the encrypted workspace.
    include:
      command === 'serve' &&
      loadEnv(mode, process.cwd(), 'VITE_VISUAL_NERVE_STUDIO_DEV').VITE_VISUAL_NERVE_STUDIO_DEV ===
        '1'
        ? ['planck', 'pako']
        : undefined,
  },
  worker: {
    format: 'es',
    plugins: () => [
      piperBrowserRuntime(),
      {
        name: 'simulation-worker-entry-isolation',
        generateBundle(_, bundle) {
          const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
          const entry = chunks.find(
            (chunk) => chunk.isEntry && isSimulationWorker(chunk.facadeModuleId),
          );
          if (!entry) return;
          for (const chunk of chunks) {
            if (
              chunk.imports.includes(entry.fileName) ||
              chunk.dynamicImports.includes(entry.fileName)
            )
              this.error(
                `${chunk.fileName} imports the simulation worker entry ${entry.fileName}.`,
              );
          }
        },
      },
    ],
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id, { getModuleIds, getModuleInfo }) {
          // A lazy physics chunk importing the entry can reinstall its message handler in WebKit.
          if (!/\/src\/(?:model\/errors|studio\/physics-definition)\.ts$/.test(id)) return;
          const hasSimulationWorker = [...getModuleIds()].some(
            (moduleId) => isSimulationWorker(moduleId) && getModuleInfo(moduleId)?.isEntry,
          );
          if (hasSimulationWorker) return 'simulation-worker-shared';
        },
      },
    },
  },
  build: {
    outDir: '../hugo/static/editor',
    emptyOutDir: true,
    // The static shell serves one fixed stylesheet; keep lazy views in that file.
    cssCodeSplit: false,
    rollupOptions: {
      input: 'src/main.tsx',
      output: {
        entryFileNames: 'app.js',
        onlyExplicitManualChunks: true,
        // Native cards and optional SVG/3D/tools share one semantic geometry catalog.
        // It remains in the audited initial closure; only the controls are lazy.
        manualChunks: (id) => {
          if (id.endsWith('/src/flowchart/ibm-symbols.ts')) return 'flowchart-symbols';
          if (id.endsWith('/src/studio/document.ts')) return 'studio-document';
          if (id.endsWith('/src/studio/StudioDock.tsx')) return 'studio-dock';
          if (id.endsWith('/src/studio/StudioScore.tsx')) return 'studio-score';
          if (
            /\/src\/studio\/(?:StudioBehaviorDiagnostics|StudioHitTrial|sprite-hits)\.tsx?$/.test(
              id,
            )
          )
            return 'studio-diagnostics';
          if (/\/src\/model\/(?:types|errors)\.ts$/.test(id)) return 'notation-model';
          if (
            /\/src\/notation\/(?:types|registry|validation|templates|remap|ports|lifecycle|connections|compartments)\.ts$/.test(
              id,
            )
          )
            return 'notation-model';
          return vendorChunk(id);
        },
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith('.css'))
            ? 'app.css'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:47417' } },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    maxWorkers: 2,
    // Native 600k-iteration password KDFs remain real in the security suites.
    // Allow their multi-operation scenarios to finish on shared CI/mobile-class CPUs;
    // production deadlines and explicit performance-test ceilings are independent.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
}));
