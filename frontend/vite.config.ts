import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  envDir: path.resolve(__dirname, '..'),
  resolve: {
    alias: {
      '@avasoda/sdk': path.resolve(__dirname, '../sdk/src'),
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  define: {
    global: 'globalThis',
  },
});
