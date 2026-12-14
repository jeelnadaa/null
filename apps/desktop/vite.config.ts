import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Development only: tells the page in the browser how to reach the core that is running on this computer. */
const core: Plugin = {
  name: 'null-core', apply: 'serve',
  configureServer: (s) => void s.middlewares.use('/__core', (_, res) => {
    const dir = join(homedir(), '.null');
    try { const f = readdirSync(dir).filter((x) => x.startsWith('running-')).map((x) => join(dir, x)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]!; res.setHeader('content-type', 'application/json'); res.end(readFileSync(f)); } catch { res.statusCode = 503; res.end('{}'); }
  }),
};

export default defineConfig({
  plugins: [react(), core],
  server: { fs: { allow: ['../..'] } },
  build: { target: 'chrome130', chunkSizeWarningLimit: 900 },
});
