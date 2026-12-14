import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: ['../..'] } },
  build: { target: 'chrome130', chunkSizeWarningLimit: 900 },
});
