// Run once, by the owner of the repository:  node scripts/setup-signing.mjs
// It makes the key that signs updates, gives GitHub a copy, and writes the public half into the app.
// The app installs an update only if it carries this signature, so nobody else can send one.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), conf = join(root, 'apps/desktop/src-tauri/tauri.conf.json'), app = join(root, 'apps/desktop');
const key = join(homedir(), '.tauri', 'null.key'), pass = `${key}.password`, win = process.platform === 'win32';
const run = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: root, ...o }); if (r.status !== 0) { console.error(`\n${cmd} ${args[0]} did not work:\n${r.error?.message ?? r.stderr ?? ''}`); process.exit(1); } return r.stdout; };

run('gh', ['auth', 'status']);
if (!existsSync(join(app, 'node_modules'))) { console.error('First run: npm install --prefix apps/desktop'); process.exit(1); }
if (existsSync(key)) console.log(`Using the key you already have: ${key}`);
else {
  mkdirSync(dirname(key), { recursive: true });
  const password = randomBytes(24).toString('base64url');
  run(process.execPath, [join(app, 'node_modules/@tauri-apps/cli/tauri.js'), 'signer', 'generate', '--ci', '-w', key, '-p', password], { cwd: app });
  writeFileSync(pass, password, { mode: 0o600 });
  console.log(`Made a new key: ${key}`);
}
// the values go through standard input, so they never appear in a process list or a log
for (const [name, file] of [['TAURI_SIGNING_PRIVATE_KEY', key], ['TAURI_SIGNING_PRIVATE_KEY_PASSWORD', pass]]) run('gh', ['secret', 'set', name], { input: readFileSync(file, 'utf8').trim() });
const c = JSON.parse(readFileSync(conf, 'utf8')); c.plugins.updater.pubkey = readFileSync(`${key}.pub`, 'utf8').trim(); writeFileSync(conf, JSON.stringify(c, null, 2) + '\n');
console.log(`
Done. GitHub can now sign releases, and the app knows the public key.

1. Keep a copy of these two files somewhere safe. Without them, installed apps can never be updated again:
     ${key}
     ${pass}
2. Commit and push the changed file. The first release is then built automatically:
     git commit -am "feat: sign updates" ${win ? ';' : '&&'} git push
`);
