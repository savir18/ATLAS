import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  base: mode === 'web' ? './' : '/',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '') },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  plugins: [svelte()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8787', '/atlas': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, outDir: mode === 'web' ? 'dist-web' : 'dist' },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
}));
