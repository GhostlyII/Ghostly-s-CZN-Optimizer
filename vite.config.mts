/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string; releaseName?: string };

export default defineConfig({
  // Relative asset paths so the production build works from the app:// protocol inside Electron.
  base: './',
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // Test builds (npm run build) vs releases (npm run build:release): developer helpers default on only in test builds.
    __DEV_BUILD__: JSON.stringify(process.env.CZNO_RELEASE !== '1'),
    // The browser build (npm run build:web): no desktop shell, so the first-run tutorial and other desktop-only behaviour key off this.
    __WEB_BUILD__: JSON.stringify(process.env.CZNO_WEB === '1'),
    // Release name, e.g. "Rossweisse" (npm run release:prepare); empty for test builds.
    __RELEASE_NAME__: JSON.stringify(pkg.releaseName ?? ''),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@data': fileURLToPath(new URL('./data', import.meta.url)),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
    strictPort: true,
    // Build speed (audit 2026-12-12): never watch the Rust build output (~158,000 files made the start check take 3 min); a one-shot check sets
    // CZNO_NO_WATCH=1 and watches nothing.
    watch: process.env.CZNO_NO_WATCH ? null : { ignored: ['**/src-tauri/target/**', '**/release-tauri/**', '**/dist/**', '**/my-data/**'] },
  },
  test: {
    environment: 'node',
    include: process.env.CZNO_PERF ? ['tests/perf/**/*.test.ts'] : ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    exclude: process.env.CZNO_PERF ? [] : ['tests/perf/**', 'node_modules/**'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 60000,
  },
});
