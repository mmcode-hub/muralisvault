import { defineConfig } from 'vite';

// The editor runs from this computer, so one large bundle is fine. Keep the first-run output
// quiet: the editor library's "use client" markers are meant for server rendering and are
// harmless here.
export default defineConfig({
  build: {
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return;
        warn(warning);
      },
    },
  },
});
