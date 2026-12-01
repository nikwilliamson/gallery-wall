import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// GitHub Pages serves the app from /<repo>/. The deploy workflow passes that path in BASE_PATH.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: { outDir: process.env.E2E_OUT_DIR ?? 'dist' },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
});
