// Bundles only the parts of three.js the 3D viewer uses, minified, with the desktop app's installed tools (no download).
// Run from the repo root after `npm ci` in apps/desktop:  node site/tools/bundle-three.mjs
import { copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const app = here('../../apps/desktop/'), entry = app + '.three-entry.tmp.js';
const { build } = await import(pathToFileURL(app + 'node_modules/rolldown/dist/index.mjs').href);
copyFileSync(here('./three-entry.js'), entry); // inside the app, so 'three' resolves from its node_modules
try { await build({ input: entry, cwd: app, output: { file: here('../js/three.min.js'), format: 'es', minify: true } }); }
finally { rmSync(entry, { force: true }); }
console.log('wrote site/js/three.min.js');
