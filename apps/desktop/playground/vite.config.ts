import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: { port: 4820, host: '127.0.0.1' },
  build: { outDir: '../out/playground', emptyOutDir: true },
});
