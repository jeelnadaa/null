// null: model manager. No dependencies: `node tools/model-manager/server.mjs`
// Downloads only what is asked for, resumes after interruptions, checks every file, deletes safely.
import { createServer } from 'node:http';
import https from 'node:https';
import { createReadStream, createWriteStream, existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, rmdir, stat, statfs, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// null has its own Models screen and uses the same files, so only one of the two may run
const notes = join(homedir(), '.null');
for (const f of existsSync(notes) ? readdirSync(notes).filter((x) => x.startsWith('running-')) : []) {
  const { port } = JSON.parse(readFileSync(join(notes, f), 'utf8'));
  if (await fetch(`http://127.0.0.1:${port}/v1/system`).then((r) => r.status === 401, () => false)) { console.log('null is running. Use its Models screen instead.'); process.exit(0); }
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const PORT = Number(process.env.MODEL_MANAGER_PORT ?? 5170);
const ROOT = resolve(process.env.AI_LAB_HOME ?? 'D:/AI-Lab');
const MODELS = join(ROOT, 'models');
const STATE_FILE = join(ROOT, 'model-manager.json');
const HF_CACHE = process.env.HF_HUB_CACHE ?? join(process.env.HF_HOME ?? join(homedir(), '.cache/huggingface'), 'hub');
const RESERVE = Number(process.env.AI_LAB_RESERVE_GB ?? 20) * 1e9; // always left free on the disk
const STALL_MS = 30_000;
const MAX_TRIES = 6;

const registry = JSON.parse(readFileSync(join(REPO, 'registry/models.json'), 'utf8'));
const byId = new Map(registry.models.map((m) => [m.id, m]));

// ------------------------------------------------------------------ state
/** dest -> { state, done, checked, error, where, speed }
 *  state: none | queued | downloading | paused | checking | ready | failed */
const files = new Map(Object.keys(registry.files).map((d) => [d, { state: 'none', done: 0, checked: 0, error: null, where: null }]));
const saved = { wanted: [], verified: {}, settings: { parallel: 2, limitMBps: 0 } };
const active = new Map(); // dest -> AbortController
const samples = []; // [time, bytes] for speed
let received = 0;

const abs = (dest) => {
  const p = resolve(MODELS, dest);
  if (!p.startsWith(MODELS + sep)) throw new Error('Path outside the models folder');
  return p;
};
const sizeOf = async (p) => { try { return (await stat(p)).size; } catch { return -1; } };

let saveTimer;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 150); };
async function saveNow() {
  clearTimeout(saveTimer);
  await mkdir(ROOT, { recursive: true });
  await writeFile(STATE_FILE + '.tmp', JSON.stringify(saved, null, 1));
  await rename(STATE_FILE + '.tmp', STATE_FILE);
}

/** Finds a complete copy in the Hugging Face cache, so nothing is downloaded twice. */
async function inHfCache(info) {
  if (!info.repo) return null;
  const base = join(HF_CACHE, 'models--' + info.repo.replace('/', '--'));
  if (info.sha256) {
    const blob = join(base, 'blobs', info.sha256);
    if (await sizeOf(blob) === info.size) return blob;
  }
  let revs = [];
  try { revs = await (await import('node:fs/promises')).readdir(join(base, 'snapshots')); } catch { return null; }
  for (const rev of revs) {
    const p = join(base, 'snapshots', rev, info.path);
    if (await sizeOf(p) === info.size) return p;
  }
  return null;
}

async function scan() {
  await Promise.all([...files].map(async ([dest, f]) => {
    if (active.has(dest)) return;
    const info = registry.files[dest];
    const own = await sizeOf(abs(dest));
    if (own === info.size && saved.verified[dest] === info.size) return Object.assign(f, { state: 'ready', done: info.size, where: 'lab', error: null });
    const part = own === info.size ? own : await sizeOf(abs(dest) + '.part');
    const cached = await inHfCache(info);
    if (cached) return Object.assign(f, { state: 'ready', done: info.size, where: 'hf', error: null });
    Object.assign(f, { done: Math.max(0, part), where: null });
    if (f.state !== 'failed') f.state = part > 0 ? 'paused' : 'none';
  }));
}

// ------------------------------------------------------------------ downloads
const token = () => {
  if (process.env.HF_TOKEN) return process.env.HF_TOKEN;
  const p = join(homedir(), '.cache/huggingface/token');
  return existsSync(p) ? readFileSync(p, 'utf8').trim() : null;
};

const isWanted = (dest) => saved.wanted.some((id) => byId.get(id)?.files.includes(dest));
const needsCheck = async (dest) => (await sizeOf(abs(dest))) === registry.files[dest].size;

async function freeSpace() {
  let dir = ROOT;
  while (!existsSync(dir)) dir = dirname(dir);
  const s = await statfs(dir);
  return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
}

/** GET over node:https. Measured on this PC at 20 MB/s where the built-in fetch reached 1 MB/s. */
function get(url, headers, signal, hops = 5) {
  return new Promise((ok, no) => {
    const req = https.get(url, { headers, signal }, (res) => {
      const to = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && to) {
        res.resume();
        if (!hops) return no(new Error('Too many redirects'));
        const next = new URL(to, url);
        if (next.protocol !== 'https:') return no(new Error('Refused an insecure redirect'));
        const { Authorization, ...rest } = headers; // never send the token to another host
        return ok(get(next, next.host === new URL(url).host ? headers : rest, signal, hops - 1));
      }
      ok(res);
    });
    req.on('error', no);
  });
}

/** Shares the speed limit fairly between active downloads. */
function meter(dest, info, signal) {
  let bucket = 0, last = performance.now();
  return new Transform({
    async transform(chunk, _enc, cb) {
      const f = files.get(dest);
      f.done += chunk.length; received += chunk.length;
      const limit = saved.settings.limitMBps * 1e6;
      if (limit > 0) {
        const share = limit / Math.max(1, active.size);
        const now = performance.now();
        bucket = Math.max(0, bucket - ((now - last) / 1000) * share) + chunk.length; last = now;
        if (bucket > share * 0.25 && !signal.aborted) await new Promise((r) => setTimeout(r, Math.min(1000, (bucket / share) * 1000)));
      }
      if (f.done > info.size) return cb(new Error('The server sent more data than expected'));
      cb(null, chunk);
    },
  });
}

async function fetchPart(dest, info, ctrl) {
  const part = abs(dest) + '.part';
  const f = files.get(dest);
  await mkdir(dirname(part), { recursive: true });
  let have = Math.max(0, await sizeOf(part));
  if (have > info.size) { await rm(part); have = 0; }
  f.done = have;
  if (have === info.size) return;

  const headers = { 'User-Agent': 'null-model-manager/1.0' };
  if (have > 0) headers.Range = `bytes=${have}-`;
  const t = token();
  if (t && info.url.startsWith('https://huggingface.co/')) headers.Authorization = `Bearer ${t}`;

  // Abort if nothing arrives for a while, so a dead connection is retried.
  let stall; const stalled = new AbortController();
  const alive = () => { clearTimeout(stall); stall = setTimeout(() => stalled.abort(new Error('The connection stopped sending data')), STALL_MS); };
  alive();
  const signal = AbortSignal.any([ctrl.signal, stalled.signal]);
  try {
    const res = await get(info.url, headers, signal), status = res.statusCode;
    if (status !== 200 && status !== 206) res.resume();
    if (status === 401 || status === 403) throw Object.assign(new Error('Accept this model’s terms on its page, then sign in with a Hugging Face token'), { fatal: true });
    if (status === 404) throw Object.assign(new Error('The file is no longer at its source'), { fatal: true });
    if (status !== 200 && status !== 206) throw new Error(`The server answered ${status}`);
    if (have > 0 && status !== 206) { have = 0; f.done = 0; } // resume not supported: start this file again
    const watch = new Transform({ transform(c, _e, cb) { alive(); cb(null, c); } });
    await pipeline(res, watch, meter(dest, info, signal), createWriteStream(part, { flags: have > 0 ? 'a' : 'w' }), { signal });
  } catch (e) {
    throw stalled.signal.aborted ? stalled.signal.reason : e;
  } finally { clearTimeout(stall); }
  const got = await sizeOf(part);
  if (got !== info.size) throw new Error(`Got ${got} of ${info.size} bytes`);
}

async function check(dest, info, path, signal) {
  const f = files.get(dest);
  f.state = 'checking'; f.checked = 0;
  if (!info.sha256 && !info.gitSha1) { f.checked = info.size; return; } // publisher gives no hash: size only
  const h = createHash(info.sha256 ? 'sha256' : 'sha1');
  if (!info.sha256) h.update(`blob ${info.size}\0`);
  for await (const c of createReadStream(path, { highWaterMark: 4 << 20, signal })) { h.update(c); f.checked += c.length; }
  const got = h.digest('hex');
  if (got !== (info.sha256 ?? info.gitSha1)) throw Object.assign(new Error('The file did not match its published checksum, so it was discarded'), { corrupt: true });
}

async function run(dest) {
  const info = registry.files[dest], f = files.get(dest), ctrl = new AbortController();
  active.set(dest, ctrl);
  Object.assign(f, { state: 'downloading', error: null, checked: 0 });
  push();
  try {
    if (!(await needsCheck(dest))) {
      for (let attempt = 1; ; attempt++) {
        try { await fetchPart(dest, info, ctrl); break; } catch (e) {
          if (ctrl.signal.aborted || e.fatal || attempt >= MAX_TRIES) throw e;
          f.error = `${e.message}. Trying again (${attempt} of ${MAX_TRIES - 1})`;
          await new Promise((r) => { const t = setTimeout(r, Math.min(30_000, 1000 * 2 ** attempt)); ctrl.signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
          if (ctrl.signal.aborted) throw e;
          f.error = null;
        }
      }
      await check(dest, info, abs(dest) + '.part', ctrl.signal);
      await rename(abs(dest) + '.part', abs(dest));
    } else {
      f.done = info.size;
      await check(dest, info, abs(dest), ctrl.signal);
    }
    saved.verified[dest] = info.size;
    Object.assign(f, { state: 'ready', where: 'lab', done: info.size, error: null });
  } catch (e) {
    f.done = Math.max(0, await sizeOf(abs(dest) + '.part')); // count what is really on the disk
    if (ctrl.signal.aborted) { if (f.state !== 'none') f.state = f.done > 0 ? 'paused' : 'none'; f.error = null; }
    else {
      if (e.corrupt) { await rm(abs(dest) + '.part', { force: true }); await rm(abs(dest), { force: true }); f.done = 0; }
      const cause = ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH'].includes(e.code) ? 'No connection to the server' : e.code === 'ENOSPC' ? 'The disk is full' : e.message;
      Object.assign(f, { state: 'failed', error: cause });
      for (const id of [...saved.wanted]) if (byId.get(id).files.includes(dest)) saved.wanted = saved.wanted.filter((x) => x !== id);
    }
  } finally {
    active.delete(dest);
    finishModels(); save(); push(); pump();
  }
}

function finishModels() {
  saved.wanted = saved.wanted.filter((id) => byId.get(id).files.some((d) => files.get(d).state !== 'ready'));
}

/** Starts the next files, in the order models were asked for. */
function pump() {
  for (const id of saved.wanted) {
    for (const dest of byId.get(id).files) {
      if (active.size >= saved.settings.parallel) break;
      const f = files.get(dest);
      if (active.has(dest) || f.state === 'ready' || f.state === 'failed') continue;
      run(dest);
    }
  }
  for (const [dest, f] of files) if (!active.has(dest) && f.state !== 'ready' && f.state !== 'failed') f.state = isWanted(dest) ? 'queued' : f.done > 0 ? 'paused' : 'none';
}

const missing = (ids) => {
  const set = new Set(ids.flatMap((id) => byId.get(id).files));
  return [...set].reduce((n, d) => n + (files.get(d).state === 'ready' ? 0 : registry.files[d].size - files.get(d).done), 0);
};

// ------------------------------------------------------------------ actions
const fail = (status, message) => Object.assign(new Error(message), { status });

const actions = {
  async download({ ids }) {
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => !byId.has(id))) throw fail(400, 'Unknown model');
    const need = missing([...new Set([...saved.wanted, ...ids])]);
    const { free } = await freeSpace();
    if (need > free - RESERVE) throw fail(409, `Not enough space: this needs ${(need / 1e9).toFixed(1)} GB and ${(Math.max(0, free - RESERVE) / 1e9).toFixed(1)} GB is available after keeping ${RESERVE / 1e9} GB free.`);
    for (const id of ids) {
      if (!saved.wanted.includes(id)) saved.wanted.push(id);
      for (const d of byId.get(id).files) if (files.get(d).state === 'failed') Object.assign(files.get(d), { state: 'queued', error: null });
    }
    finishModels(); save(); pump();
  },
  async pause({ ids }) {
    const stop = ids ?? [...saved.wanted];
    saved.wanted = saved.wanted.filter((id) => !stop.includes(id));
    for (const [dest, ctrl] of active) if (!isWanted(dest)) ctrl.abort();
    save(); pump();
  },
  async first({ id }) { // move to the front of the queue
    if (!saved.wanted.includes(id)) return;
    saved.wanted = [id, ...saved.wanted.filter((x) => x !== id)];
    for (const [dest, ctrl] of active) if (!byId.get(id).files.includes(dest)) ctrl.abort();
    save();
  },
  async delete({ id }) {
    const model = byId.get(id);
    if (!model) throw fail(400, 'Unknown model');
    saved.wanted = saved.wanted.filter((x) => x !== id);
    const keep = keptBy(id);
    for (const dest of model.files) {
      if (keep[dest]) continue;
      const ctrl = active.get(dest);
      if (ctrl) { ctrl.abort(); while (active.has(dest)) await new Promise((r) => setTimeout(r, 25)); }
      await rm(abs(dest), { force: true });
      await rm(abs(dest) + '.part', { force: true });
      delete saved.verified[dest];
      let dir = dirname(abs(dest)); // tidy empty folders, never above the models folder
      while (dir.startsWith(MODELS + sep)) { try { await rmdir(dir); } catch { break; } dir = dirname(dir); }
      Object.assign(files.get(dest), { state: 'none', done: 0, checked: 0, error: null, where: null });
    }
    await scan(); save(); pump();
  },
  async settings({ parallel, limitMBps }) {
    if (Number.isInteger(parallel) && parallel >= 1 && parallel <= 4) saved.settings.parallel = parallel;
    if (Number.isFinite(limitMBps) && limitMBps >= 0 && limitMBps <= 1000) saved.settings.limitMBps = limitMBps;
    save(); pump();
  },
  async rescan() { await scan(); pump(); },
};

/** Files of this model that another downloaded or queued model still uses: dest -> model names. */
function keptBy(id) {
  const out = {};
  for (const dest of byId.get(id).files) {
    const users = registry.models.filter((m) => m.id !== id && m.files.includes(dest) && (saved.wanted.includes(m.id) || m.files.every((d) => files.get(d).state === 'ready')));
    if (users.length) out[dest] = users.map((m) => `${m.name} ${m.variant}`);
  }
  return out;
}

// ------------------------------------------------------------------ view
function speed() {
  const now = Date.now();
  samples.push([now, received]);
  while (samples.length > 2 && now - samples[0][0] > 6000) samples.shift();
  const [t0, b0] = samples[0];
  return now - t0 < 400 ? 0 : ((received - b0) / (now - t0)) * 1000;
}

let space = { free: 0, total: 0 };
function view() {
  const bps = active.size ? speed() : (samples.length = 0, 0);
  return {
    root: MODELS, space, reserve: RESERVE, settings: saved.settings, signedIn: Boolean(token()), queue: saved.wanted,
    bps, left: missing(saved.wanted), active: active.size,
    files: Object.fromEntries([...files].filter(([, f]) => f.state !== 'none').map(([d, f]) => [d, { s: f.state, d: f.done, c: f.checked, e: f.error, w: f.where }])),
  };
}

const clients = new Set();
let last = '';
function push(force) {
  if (!clients.size) return;
  const data = JSON.stringify(view());
  if (!force && data === last) return;
  last = data;
  for (const res of clients) res.write(`data: ${data}\n\n`);
}
setInterval(() => push(), 250).unref?.();
const measure = async () => { space = await freeSpace(); };
setInterval(() => measure().catch(() => {}), 3000);

// ------------------------------------------------------------------ http
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PUBLIC = join(HERE, 'public');
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const server = createServer(async (req, res) => {
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'" });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  try {
    // Only this computer, and only this page: stops other websites from driving the downloader.
    if (!HOSTS.has(req.headers.host)) return send(403, { error: 'Not allowed' });
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'GET' && url.pathname === '/api/registry') {
      const { models, files: fs } = registry;
      return send(200, { models, files: Object.fromEntries(Object.entries(fs).map(([k, v]) => [k, { size: v.size, hash: Boolean(v.sha256 ?? v.gitSha1) }])) });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return send(200, view());
    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(view())}\n\n`);
      clients.add(res);
      return req.on('close', () => clients.delete(res));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/kept/')) {
      const id = decodeURIComponent(url.pathname.slice(10));
      return byId.has(id) ? send(200, keptBy(id)) : send(404, { error: 'Unknown model' });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const origin = req.headers.origin;
      if (!origin || !HOSTS.has(origin.replace('http://', '')) || !req.headers['content-type']?.startsWith('application/json')) return send(403, { error: 'Not allowed' });
      const act = url.pathname.slice(5);
      if (!Object.hasOwn(actions, act)) return send(404, { error: 'Unknown action' });
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 1e5) return send(413, { error: 'Too large' }); }
      await actions[act](raw ? JSON.parse(raw) : {});
      await measure(); push(true);
      return send(200, view());
    }
    if (req.method !== 'GET') return send(405, { error: 'Not allowed' });
    const path = resolve(PUBLIC, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!path.startsWith(PUBLIC + sep)) return send(404, 'Not found', 'text/plain');
    return send(200, await readFile(path), TYPES[extname(path)] ?? 'application/octet-stream');
  } catch (e) {
    if (e.code === 'ENOENT') return send(404, 'Not found', 'text/plain');
    if (!e.status) console.error(e);
    if (!res.headersSent) send(e.status ?? 500, { error: e.status ? e.message : 'Something went wrong in the model manager. See its window for details.' });
  }
});

try { Object.assign(saved, JSON.parse(await readFile(STATE_FILE, 'utf8'))); saved.wanted = saved.wanted.filter((id) => byId.has(id)); } catch { /* first run */ }
await scan(); await measure(); finishModels();
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `The model manager is already running: http://127.0.0.1:${PORT}` : e); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => {
  console.log(`null model manager: http://127.0.0.1:${PORT}\nModels folder: ${MODELS}`);
  pump(); // continue anything that was downloading when it was closed
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { for (const c of active.values()) c.abort(); await saveNow().catch(() => {}); process.exit(0); });
