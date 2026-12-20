import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Base dos assets:
// - padrão './' (relativa): funciona na raiz, em subpath, no ZIP da
//   release e dentro das cascas Tauri/Capacitor;
// - GitHub Pages define VITE_BASE=/Scriptor/ no workflow pages.yml.
export default defineConfig({
  base: process.env.VITE_BASE ?? './',
  plugins: [react()],
  resolve: {
    alias: {
      '@scriptor/core/styles.css': fileURLToPath(new URL('../../packages/core/src/styles.css', import.meta.url)),
      '@scriptor/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
    },
  },
});
