const $ = (s, el = document) => el.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
};
const size = (n) => !n ? "0 GB" : n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
const time = (s) => !isFinite(s) ? '' : s < 60 ? 'under a minute left' : s < 3600 ? `about ${Math.round(s / 60)} min left` : `about ${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min left`;
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 >> 3 ^ 1) && n % 10 < 4 ? n % 10 : 0]);

const TYPES = [['all', 'All'], ['image', 'Image'], ['video', 'Video'], ['audio', 'Audio'], ['3d', '3D'], ['language', 'Language']];
const SHOWS = [['all', 'Everything'], ['ready', 'Downloaded'], ['missing', 'Not downloaded'], ['safe', 'Commercial-safe']];
const TIERS = [
  ['start', 'Needed first', 'One or two models per type. These are enough for me to build and test every engine.'],
  ['default', 'Chosen for the app', 'The best fit for each job on this laptop. Add them when you want the feature.'],
  ['optional', 'Optional', 'Fallbacks, challengers and specialists. Skip these unless you need one.'],
];
const FIT = { A: 'Runs well', B: 'Runs well, loads in stages', C: 'Slow, streams from memory', X: 'Experimental', CPU: 'Runs on the processor' };
const LICENCE = { open: 'Commercial use allowed', conditional: 'Conditions apply', region: 'Restricted by country', noncommercial: 'Personal use only' };

let reg, state, type = 'all', show = 'all', query = '';
const picked = new Set(), cards = new Map();

async function call(action, body = {}) {
  const res = await fetch(`/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) { toast(data.error); return false; }
  apply(data); return true;
}

let toastTimer;
function toast(text) {
  const t = $('#toast'); t.textContent = text;
  if (!t.matches(':popover-open')) t.showPopover();
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidePopover(), 7000);
}

/** Combines the state of a model's files into one status. */
function statusOf(m) {
  let done = 0, checked = 0, ready = 0, hf = 0, err = null; const s = new Set();
  for (const d of m.files) {
    const f = state.files[d]; const total = reg.files[d].size;
    if (!f) { s.add('none'); continue; }
    s.add(f.s); done += Math.min(f.d, total);
    if (f.s === 'ready') { ready++; if (f.w === 'hf') hf++; }
    if (f.s === 'checking') checked += f.c;
    if (f.e) err = f.e;
  }
  const at = state.queue.indexOf(m.id);
  const kind = ready === m.files.length ? 'ready' : s.has('failed') ? 'failed'
    : at >= 0 ? (s.has('downloading') ? 'downloading' : s.has('checking') ? 'checking' : 'queued') : done > 0 ? 'paused' : 'none';
  return { kind, done, frac: done / m.size, checked, err, at, hf: hf === m.files.length, left: m.size - done };
}

// ------------------------------------------------------------------ punch card
const COLS = 56, ROWS = 4;
function pattern(id) { // every model gets its own card
  let x = 2166136261; for (const c of id) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  const out = [];
  for (let i = 0; i < COLS * ROWS; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; out.push((x >>> 0) % 100 < 52); }
  return out;
}
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
function drawCard(c, now) {
  const { canvas, holes } = c, w = canvas.clientWidth, hgt = canvas.clientHeight;
  if (!w) return false;
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); }
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
  const css = getComputedStyle(c.el), dye = css.getPropertyValue('color') && c.dye(), faint = c.faint();
  const sx = w / COLS, sy = hgt / ROWS, r = Math.min(sx, sy) * 0.31;
  const front = c.shown * COLS; let moving = false;
  if (Math.abs(c.target - c.shown) > 0.0005) { c.shown = reduce.matches ? c.target : c.shown + (c.target - c.shown) * 0.16; moving = true; } else c.shown = c.target;
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
    const on = holes[y * COLS + x], k = front - x; // k: columns since the punch passed
    const punched = on && k > 0, pop = punched && k < 1.6 && c.target < 1 ? 1 + 0.5 * Math.sin(Math.min(1, k / 1.6) * Math.PI) : 1;
    g.beginPath(); g.arc((x + .5) * sx, (y + .5) * sy, (punched ? r * 1.12 : on ? r : r * 0.42) * pop, 0, 7);
    g.fillStyle = punched ? dye : faint; g.fill();
  }
  if (c.target > 0 && c.target < 1) { g.fillStyle = dye; g.fillRect(Math.min(w - 2, front * sx), 0, 2, hgt); }
  return moving;
}
let raf = 0;
function animate() { raf = 0; let again = false; for (const c of cards.values()) if (c.dirty && c.el.isConnected) { c.dirty = drawCard(c); again ||= c.dirty; } if (again) raf = requestAnimationFrame(animate); }
const kick = (c) => { c.dirty = true; raf ||= requestAnimationFrame(animate); };
new ResizeObserver(() => cards.forEach(kick)).observe(document.body);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => cards.forEach(kick));

// ------------------------------------------------------------------ cards
function build(m) {
  const c = { m, shown: 0, target: 0, holes: pattern(m.id), kind: null };
  const label = `${m.name} ${m.variant}`;
  c.check = h('input', { type: 'checkbox', 'aria-label': `Select ${label}`, onchange: () => { c.check.checked ? picked.add(m.id) : picked.delete(m.id); tray(); } });
  c.canvas = h('canvas', { class: 'punch', 'aria-hidden': 'true' });
  c.sizeText = h('span', { class: 'mono' }, size(m.size));
  c.msg = h('span', { class: 'msg' });
  c.acts = h('div', { class: 'acts' });
  c.bar = h('progress', { max: 1, value: 0, 'aria-label': `${label} download` });
  c.files = h('tbody');
  const shared = (d) => reg.models.filter((x) => x !== m && x.files.includes(d)).length;
  c.el = h('article', { class: 'card', 'data-type': m.type, 'aria-label': label },
    c.check,
    h('div', { class: 'info' }, h('h3', { class: 'name' }, m.name, ' ', h('span', {}, m.variant)), h('p', { class: 'does' }, m.does),
      h('div', { class: 'tags' }, h('b', {}, FIT[m.fit]), h('span', { class: m.licence === 'region' || m.licence === 'noncommercial' ? 'warn' : '' }, LICENCE[m.licence]), m.gated && h('span', { class: 'warn' }, 'Needs a Hugging Face sign-in'))),
    c.canvas, h('div', { class: 'stat' }, c.sizeText, c.msg), c.acts,
    h('details', {}, h('summary', {}, `Files and licence`),
      m.note && h('p', { class: 'note' }, m.note),
      h('p', { class: 'note' }, 'Licence: ', m.licenceName, '. ', h('a', { href: m.source, target: '_blank', rel: 'noreferrer' }, 'Open the source page')),
      m.gated && h('p', { class: 'note' }, 'To download this one: accept its terms on ', h('a', { href: m.gated, target: '_blank', rel: 'noreferrer' }, 'its page'), ', create a read token in your Hugging Face settings, set it as the HF_TOKEN environment variable, then restart this tool.'),
      h('table', {}, h('tbody', {}, m.files.map((d) => h('tr', {}, h('td', { class: 'mono' }, d), h('td', { class: 'mono' }, size(reg.files[d].size)), h('td', {}, shared(d) ? `Shared with ${shared(d)} more` : '')))))),
    c.bar);
  c.dye = () => getComputedStyle(c.bar).getPropertyValue('--c') && getComputedStyle(probe(m.type)).color;
  c.faint = () => getComputedStyle(probe('hole')).color;
  return c;
}
const probes = {};
function probe(k) { // resolves a CSS colour token for canvas
  if (!probes[k]) { const v = { image: '--image', video: '--video', audio: '--audio', '3d': '--d3', language: '--language', hole: '--hole', ink: '--ink' }[k]; probes[k] = h('i', { style: `position:absolute;visibility:hidden;color:var(${v})` }); document.body.append(probes[k]); }
  return probes[k];
}

function buttons(c, s) {
  const { m } = c, label = `${m.name} ${m.variant}`, b = (text, fn, cls = '') => h('button', { class: `btn ${cls}`, 'aria-label': `${text} ${label}`, onclick: fn }, text);
  const go = () => call('download', { ids: [m.id] }), del = () => remove(m, s);
  return { none: () => [b('Download', go)], paused: () => [b('Resume', go), b('Delete', del, 'quiet')], failed: () => [b('Try again', go), s.done > 0 && b('Delete', del, 'quiet')],
    queued: () => [s.at > 0 && b('Next', () => call('first', { id: m.id }), 'quiet'), b('Cancel', () => call('pause', { ids: [m.id] }), 'quiet')],
    downloading: () => [b('Pause', () => call('pause', { ids: [m.id] }), 'quiet')], checking: () => [b('Pause', () => call('pause', { ids: [m.id] }), 'quiet')],
    ready: () => s.hf ? [] : [b('Delete', del, 'quiet')] }[s.kind]().filter(Boolean);
}

function update(c) {
  const s = statusOf(c.m), key = `${s.kind}|${s.at > 0}|${s.hf}`;
  c.status = s;
  if (c.kind !== key) {
    const had = c.acts.contains(document.activeElement);
    c.acts.replaceChildren(...buttons(c, s)); c.kind = key;
    if (had) (c.acts.querySelector('button') ?? c.check).focus();
  }
  c.sizeText.textContent = s.kind === 'ready' || s.done === 0 ? size(c.m.size) : `${size(s.done)} of ${size(c.m.size)}`;
  const pct = Math.min(99, Math.floor(s.frac * 100));
  const msg = { none: 'Not downloaded', paused: `Paused at ${pct}%`, queued: s.at === 0 ? 'Starting' : `Waiting, ${ordinal(s.at + 1)} in line`, downloading: s.err ?? `Downloading, ${pct}%`,
    checking: 'Checking the files', failed: s.err ?? 'Failed', ready: s.hf ? 'Already on this PC' : 'Ready' }[s.kind];
  if (c.msg.textContent !== msg) c.msg.textContent = msg;
  c.msg.classList.toggle('bad', s.kind === 'failed' || Boolean(s.err));
  c.el.toggleAttribute('data-busy', !['none', 'ready'].includes(s.kind));
  c.bar.value = s.frac;
  c.check.disabled = s.kind === 'ready' || s.at >= 0;
  if (c.check.disabled && c.check.checked) { c.check.checked = false; picked.delete(c.m.id); }
  if (c.target !== s.frac) { c.target = s.frac; if (c.first == null) { c.shown = s.frac; c.first = 1; } kick(c); }
}

async function remove(m, s) {
  const kept = await (await fetch(`/api/kept/${encodeURIComponent(m.id)}`)).json();
  const gone = m.files.filter((d) => !kept[d]).reduce((n, d) => n + (state.files[d]?.w !== 'hf' ? state.files[d]?.d ?? 0 : 0), 0);
  $('#ask-title').textContent = `Delete ${m.name} ${m.variant}?`;
  const names = [...new Set(Object.values(kept).flat())];
  $('#ask-body').replaceChildren(h('p', {}, `This frees ${size(gone)}. You can download it again later.`),
    names.length ? h('div', {}, h('p', { style: 'margin-top:10px' }, 'Some files stay, because these models use them:'), h('ul', {}, names.map((n) => h('li', {}, n)))) : '');
  const d = $('#ask'); d.returnValue = 'no'; d.showModal();
  d.addEventListener('close', async () => { if (d.returnValue === 'yes' && await call('delete', { id: m.id })) toast(`${m.name} ${m.variant} deleted. ${size(gone)} freed.`); }, { once: true });
}

// ------------------------------------------------------------------ page
const sizeOfSet = (ids) => { const set = new Set(ids.flatMap((id) => reg.models.find((m) => m.id === id).files)); return [...set].reduce((n, d) => n + (state.files[d]?.s === 'ready' ? 0 : reg.files[d].size - (state.files[d]?.d ?? 0)), 0); };
function tray() {
  const ids = [...picked]; $('#tray').hidden = !ids.length;
  if (ids.length) { $('#pick-count').textContent = `${ids.length} selected`; $('#pick-size').textContent = `${size(sizeOfSet(ids))} to download`; }
}

function render() {
  const list = $('#list'), groups = [];
  for (const [tier, title, text] of TIERS) {
    const ms = reg.models.filter((m) => m.tier === tier && (type === 'all' || m.type === type) && matches(m));
    if (!ms.length) continue;
    const all = reg.models.filter((m) => m.tier === tier), open = all.filter((m) => statusOf(m).kind !== 'ready');
    groups.push(h('section', { class: 'group' }, h('header', {}, h('h2', {}, title), h('p', {}, text),
      tier === 'start' && open.length ? h('button', { class: 'link', onclick: () => { for (const m of open) if (!cards.get(m.id).check.disabled) { picked.add(m.id); cards.get(m.id).check.checked = true; } tray(); } }, `Select all ${open.length}, ${size(sizeOfSet(open.map((m) => m.id)))}`) : ''),
      h('ul', { class: 'chain' }, ms.map((m) => h('li', {}, cards.get(m.id).el)))));
  }
  list.replaceChildren(...(groups.length ? groups : [h('p', { class: 'empty' }, 'No models match. Clear the search or choose another filter.')]));
  cards.forEach(kick);
}
function matches(m) {
  const k = statusOf(m).kind;
  if (show === 'ready' && k !== 'ready') return false;
  if (show === 'missing' && k === 'ready') return false;
  if (show === 'safe' && m.licence !== 'open') return false;
  return !query || `${m.name} ${m.variant} ${m.does} ${m.type}`.toLowerCase().includes(query);
}

let readyCount = -1;
function apply(next) {
  state = next;
  cards.forEach(update);
  const ready = reg.models.filter((m) => cards.get(m.id).status.kind === 'ready').length;
  if (ready !== readyCount) { if (readyCount >= 0 && show !== 'all') render(); readyCount = ready; }
  $('#summary').textContent = `${ready} of ${reg.models.length} on this PC`;
  const q = state.queue, cur = q.length && reg.models.find((m) => m.id === q[0]);
  const want = [...new Set(q.flatMap((id) => reg.models.find((m) => m.id === id).files))], total = want.reduce((n, d) => n + reg.files[d].size, 0);
  $('#now-title').textContent = cur ? (q.length > 1 ? `${cur.name} and ${q.length - 1} more` : `${cur.name} ${cur.variant}`) : 'Nothing is downloading';
  $('#now-detail').textContent = cur ? [state.bps > 0 && `${(state.bps / 1e6).toFixed(1)} MB/s`, state.bps > 0 ? time(state.left / state.bps) : `${size(state.left)} left`].filter(Boolean).join(' · ') : '';
  $('#now-bar').value = total ? 1 - state.left / total : 0;
  document.title = cur && total ? `${Math.floor((1 - state.left / total) * 100)}% · Models · null` : 'Models · null';
  $('#pause-all').hidden = !q.length;
  const { free, total: disk } = state.space, mine = Object.entries(state.files).reduce((n, [, f]) => n + (f.w === 'hf' ? 0 : f.d), 0);
  const [u, i, w] = $('#disk-bar').children; const p = (n) => `${(Math.max(0, n) / disk * 100).toFixed(2)}%`;
  u.style.width = p(disk - free - mine); i.style.width = p(mine); w.style.width = p(state.left);
  $('#disk-text').textContent = `${size(free)} free`;
  $('#disk-bar').setAttribute('aria-label', `${size(mine)} used by these models, ${size(free)} free of ${size(disk)}`);
  $('#parallel').value = state.settings.parallel; $('#limit').value = state.settings.limitMBps;
  tray();
}

function segment(el, items, get, set) {
  el.replaceChildren(...items.map(([k, label]) => h('button', { 'aria-pressed': String(get() === k), style: `--c:var(${{ image: '--image', video: '--video', audio: '--audio', '3d': '--d3', language: '--language' }[k] ?? '--ink'})`,
    onclick: (e) => { set(k); for (const b of el.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); render(); } }, label)));
}

reg = await (await fetch('/api/registry')).json();
for (const m of reg.models) cards.set(m.id, build(m));
apply(await (await fetch('/api/state')).json());
segment($('#types'), TYPES, () => type, (k) => { type = k; });
segment($('#shows'), SHOWS, () => show, (k) => { show = k; });
render();
$('#q').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); render(); });
$('#pause-all').addEventListener('click', () => call('pause'));
$('#parallel').addEventListener('change', (e) => call('settings', { parallel: Number(e.target.value) }));
$('#limit').addEventListener('change', (e) => call('settings', { limitMBps: Number(e.target.value) }));
$('#pick-clear').addEventListener('click', () => { picked.clear(); cards.forEach((c) => { c.check.checked = false; }); tray(); });
$('#pick-go').addEventListener('click', async () => { if (await call('download', { ids: [...picked] })) { picked.clear(); cards.forEach((c) => { c.check.checked = false; }); tray(); } });

const ev = new EventSource('/api/events');
ev.onmessage = (e) => apply(JSON.parse(e.data));
let lost = false;
ev.onerror = () => { if (!lost) { lost = true; toast('Lost contact with the model manager. Start it again; downloads continue from where they stopped.'); } };
ev.onopen = () => { if (lost) { lost = false; toast('Connected again.'); } };
