// null landing page. Every moving thing has a job; everything works with motion off and with sound off.
import { applyTiles, theLoom, theme, isDark, rgb, mix, reduced, KINDS, rand } from './weave.js';
import { LoomField } from './loomfield.js';
import { sound } from './sound.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (t) => 1 - Math.pow(1 - t, 3);
const root = document.documentElement;
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const hasGL = theLoom().ok;
if (hasGL) root.classList.add('has-loom');
applyTiles();

/* ------------------------------------------------------------------ theme (MWG dark-mode-toggle: two states, system kept) */
const themeBtn = $('#theme');
const sysDark = matchMedia('(prefers-color-scheme: dark)');
function labelTheme() { const d = isDark(); themeBtn.setAttribute('aria-label', d ? 'Switch to light colours' : 'Switch to dark colours'); $('.tip', themeBtn).textContent = d ? 'Light colours' : 'Dark colours'; }
function setScheme(target) {
  const m = $('meta[name="color-scheme"]'), sys = sysDark.matches ? 'dark' : 'light';
  const apply = () => {
    m.content = target === sys ? 'light dark' : target;
    try { target === sys ? localStorage.removeItem('color-scheme') : localStorage.setItem('color-scheme', target); } catch {}
    applyTiles(); labelTheme(); dispatchEvent(new Event('themechange'));
  };
  // M7: the new colours arrive between the threads of the old ones
  if (document.startViewTransition && !reduced()) document.startViewTransition(apply); else apply();
}
themeBtn.addEventListener('click', () => setScheme(isDark() ? 'light' : 'dark'));
sysDark.addEventListener('change', () => { applyTiles(); labelTheme(); dispatchEvent(new Event('themechange')); });
labelTheme();

/* ------------------------------------------------------------------ sound switch */
const soundBtn = $('#sound');
soundBtn.addEventListener('click', () => { const v = !sound.on; sound.set(v); soundBtn.setAttribute('aria-pressed', String(v)); $('.tip', soundBtn).textContent = v ? 'Sound on' : 'Sound off'; });

/* ------------------------------------------------------------------ the download button knows your system */
const ua = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent;
const os = /win/i.test(ua) ? 'windows' : /mac|iphone|ipad/i.test(ua) ? 'mac' : /linux|x11/i.test(ua) && !/android/i.test(navigator.userAgent) ? 'linux' : null;
const OSN = { windows: 'Windows', mac: 'macOS', linux: 'Linux' };
if (os) {
  $$('[data-os-label="long"]').forEach((a) => (a.textContent = `Download for ${OSN[os]}`));
  $(`.os [data-os="${os}"]`)?.classList.add('mine');
}

/* ------------------------------------------------------------------ hero: the loom */
const hero = $('.hero');
let heroField;
if (hasGL) {
  heroField = new LoomField($('.hero-loom'), hero, { title: $('.hero-title'), intro: 2100, dye: 0, bareAlpha: .55, onDone: () => sound.done('image') });
  document.fonts.load('700 100px "Special Gothic"').then(() => document.fonts.ready).then(() => { heroField.layout(); requestAnimationFrame(() => heroField.start()); });
}
const getField = hasGL ? new LoomField($('.get-loom'), $('.get'), { bareAlpha: .6, dye: 3 }) : null;

// magnetic call to action (pointer only)
for (const el of $$('.magnetic')) {
  el.addEventListener('pointermove', (e) => { if (!fine.matches || reduced()) return; const r = el.getBoundingClientRect(); el.style.setProperty('--mx', `${(e.clientX - r.left - r.width / 2) * .18}px`); el.style.setProperty('--my', `${(e.clientY - r.top - r.height / 2) * .3}px`); });
  el.addEventListener('pointerleave', () => { el.style.removeProperty('--mx'); el.style.removeProperty('--my'); });
}

/* ------------------------------------------------------------------ header: shrink, progress, spine shuttle, section thread */
const top = $('.top'), spine = $('.selvedge-spine'), navLinks = $$('.nav a'), navThread = $('.nav-thread');
const sections = navLinks.map((a) => $(a.getAttribute('href')));
function scrollWork() {
  const y = scrollY, max = root.scrollHeight - innerHeight, p = clamp(y / max);
  top.classList.toggle('scrolled', y > 24);
  root.style.setProperty('--p', p.toFixed(4)); // header bar and spine shuttle
  let cur = -1; sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * .4) cur = i; });
  navLinks.forEach((a, i) => (i === cur ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  if (cur >= 0) { const a = navLinks[cur], n = a.closest('nav').getBoundingClientRect(), r = a.getBoundingClientRect(); navThread.style.setProperty('--nx', `${r.left - n.left + 12}px`); navThread.style.setProperty('--nw', ((r.width - 24) / 40).toFixed(3)); }
  else navThread.style.setProperty('--nw', '0');
  for (const f of scrubs) f();
}
const scrubs = [];
let ticking = false;
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; scrollWork(); }); } }, { passive: true });
addEventListener('resize', () => requestAnimationFrame(scrollWork));
/** progress of an element through the viewport: 0 when its top reaches `start` of the viewport, 1 when its bottom reaches `end` */
const through = (el, start = 1, end = 0) => { const r = el.getBoundingClientRect(), H = innerHeight; return clamp((H * start - r.top) / (r.height + H * (start - end) || 1)); };
const pinned = (el) => { const r = el.getBoundingClientRect(); return clamp(-r.top / (r.height - innerHeight)); };

/* ------------------------------------------------------------------ drawer (MWG navigation-drawer: modal dialog) */
const drawer = $('#drawer'), menuBtn = $('.menu-btn');
menuBtn.addEventListener('click', () => { drawer.showModal(); menuBtn.setAttribute('aria-expanded', 'true'); });
$('.drawer-close').addEventListener('click', () => drawer.close());
drawer.addEventListener('close', () => menuBtn.setAttribute('aria-expanded', 'false'));
drawer.addEventListener('click', (e) => { if (e.target === drawer || e.target.closest('a')) drawer.close(); });

/* ------------------------------------------------------------------ reveals: a different move per section */
const plan = [['.hero-sub', 'rv-rise'], ['.cta-row', 'rv-rise'], ['.edit-text', 'rv-rise'], ['.compare', 'rv-wipe'], ['.vclip', 'rv-rows'], ['.sound-head', 'rv-rise'], ['.track', 'rv-wipe'], ['.three-text', 'rv-rise'], ['.viewer', 'rv-scale'], ['.words-in', 'rv-rise'], ['.hold', 'rv-scale'], ['.dict-text', 'rv-rise'], ['.speeds dl > div', 'rv-wipe'], ['.models-head', 'rv-rise'], ['.node', 'rv-rows'], ['.vows li', 'rv-wipe'], ['.agents-text', 'rv-rise'], ['.term', 'rv-scale'], ['.os li', 'rv-rise'], ['.qs details', 'rv-rise'], ['.private-text h2', 'rv-rise']];
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
if (!reduced()) for (const [sel, cls] of plan) $$(sel).forEach((el, i) => { el.classList.add(cls); el.style.setProperty('--i', i % 6); el.parentElement.dataset.stagger = ''; io.observe(el); });

/* ------------------------------------------------------------------ woven titles (M11): row by row, with a shuttle */
const titleIO = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; titleIO.unobserve(e.target); weaveTitle(e.target); }), { rootMargin: '0px 0px -18% 0px' });
$$('.woven-title[data-weave]').forEach((t) => (reduced() ? t.classList.add('woven') : titleIO.observe(t)));
function weaveTitle(el) {
  const t0 = performance.now(), dur = 1100, rows = Math.max(10, Math.round(el.offsetHeight / 7)); let last = -1;
  const k = el.closest('[class*="k-"]')?.className.match(/k-(\w+)/)?.[1] ?? 'image';
  const step = (now) => {
    const x = clamp((now - t0) / dur), row = Math.floor(ease(x) * rows), f = row / rows, sx = ((x * rows * 1.6) % 2);
    el.style.setProperty('--f', f.toFixed(3)); el.style.setProperty('--sx', (sx > 1 ? 2 - sx : sx).toFixed(3));
    if (row !== last && row % 3 === 0) sound.pass(sx > 1 ? 1 : 0); last = row;
    if (x < 1) requestAnimationFrame(step); else { el.classList.add('woven'); el.style.removeProperty('--f'); }
  };
  requestAnimationFrame(step);
  if (k) sound.kind(k === 'd3' ? '3d' : k, .06);
}

/* ------------------------------------------------------------------ watch it weave: a real job, scrubbed by scroll */
{
  const sec = $('.weave'), canvas = $('.stage-cloth canvas'), img = $('.stage-cloth img'), bar = $('.weave .wbar'), say = $('.wbar-say'), left = $('.wbar-left'), steps = $$('.wstep'), q = $('[data-type]'), text = q.textContent;
  const COUNTS = [0, 10, 18, 30, 48, 76, 120, 190, 300]; // threads across, finer at every real step (8 steps)
  const TOTAL = 25.5; // seconds the real job took
  let lastStep = -1, ready = false;
  const size = () => { const r = canvas.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d); };
  const draw = (p) => {
    const s = clamp(p * 8.6, 0, 8.6), stepN = Math.min(8, Math.floor(s)), frac = s - stepN, t = theme();
    if (hasGL && ready) {
      const real = clamp((s - 8) / .5);
      theLoom().draw(canvas, { image: img, from: COUNTS[stepN], to: COUNTS[Math.min(8, stepN + 1)], front: stepN >= 8 ? 1 : ease(frac), shuttle: stepN < 8 ? (frac * 7) % 1 : -1, real, warp: [...mix(rgb(t.ground), rgb(t.ink), .35), .0], weft: [...mix(rgb(t.ground), rgb(t.ink), .35), .0], dye: rgb(t.dyes[0]) });
    }
    const done = Math.min(8, stepN + (stepN >= 8 ? 0 : 0)), pct = clamp((stepN + frac) / 8);
    bar.style.setProperty('--p', pct.toFixed(4)); bar.setAttribute('aria-valuenow', String(done)); bar.setAttribute('aria-valuetext', `Step ${done} of 8`);
    say.textContent = p <= 0.001 ? 'Waiting to start' : stepN >= 8 ? 'Done. Woven in 25 s' : `Weaving the image, ${stepN + 1} of 8 steps`;
    left.textContent = p <= 0.001 ? '' : stepN >= 8 ? '' : `${Math.round(pct * 100)}% · ${Math.max(1, Math.round(TOTAL * (1 - pct)))} s left`;
    if (stepN === 8 && lastStep < 8 && lastStep >= 0) sound.done('image');
    if (stepN !== lastStep && stepN > 0 && stepN < 8) sound.pass(stepN % 2);
    lastStep = stepN;
    // which explanation is lit
    const on = p < .12 ? 0 : p < .9 ? 1 : 2; steps.forEach((el, i) => el.classList.toggle('on', i === on));
    // the prompt types itself before the job starts
    const n = Math.round(clamp(p / .1) * text.length); q.textContent = text.slice(0, n); q.style.setProperty('--caret', n < text.length && p > 0 ? 1 : 0);
  };
  // 0 when the first step sits in the middle of the screen, 1 when the last one does
  const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  const run = () => { if (reduced()) return draw(1); const a = mid(steps[0]) - innerHeight * .5, c = mid(steps[2]) - innerHeight * .5; draw(clamp(-a / (c - a || 1) * 1.04 + .02)); };
  const start = () => { ready = true; size(); run(); };
  if (img.complete && img.naturalWidth) start(); else img.addEventListener('load', start, { once: true });
  img.loading = 'eager';
  new ResizeObserver(() => { size(); run(); }).observe(canvas);
  addEventListener('themechange', run);
  scrubs.push(run);
}

/* ------------------------------------------------------------------ the bolt: pictures pass sideways while you scroll down */
{
  const bolt = $('.bolt'), row = $('.bolt-row'), meter = $('.bolt-meter');
  const horizontal = () => innerWidth > 760 && !reduced();
  const layout = () => { if (!horizontal()) { bolt.style.removeProperty('--bolt-h'); row.style.removeProperty('--bx'); return; } const extra = row.scrollWidth - innerWidth; bolt.style.setProperty('--bolt-h', `${innerHeight + Math.max(0, extra)}px`); };
  const run = () => { if (!horizontal()) return; const p = pinned(bolt), extra = Math.max(0, row.scrollWidth - innerWidth); row.style.setProperty('--bx', `${-p * extra}px`); meter.style.setProperty('--bp', p.toFixed(4)); };
  new ResizeObserver(() => { layout(); run(); }).observe(row);
  addEventListener('resize', layout); scrubs.push(run);
  // keyboard: anything focused inside the bolt is brought into view
  row.addEventListener('focusin', (e) => { if (!horizontal()) return; const r = e.target.getBoundingClientRect(), extra = row.scrollWidth - innerWidth, now = -parseFloat(row.style.getPropertyValue('--bx') || 0), want = clamp(now + r.left - innerWidth * .3, 0, extra); scrollTo({ top: bolt.offsetTop + want, behavior: 'instant' }); });
  // the loupe: hover a picture to see it as cloth
  const relief = (() => { const t = 6, c = document.createElement('canvas'); c.width = c.height = 16 * t; const g = c.getContext('2d'); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const over = ((x + y) % 4) < 2, X = x * t, Y = y * t, gr = over ? g.createLinearGradient(X, 0, X + t, 0) : g.createLinearGradient(0, Y, 0, Y + t); gr.addColorStop(0, '#222'); gr.addColorStop(.45, '#c8c8c8'); gr.addColorStop(1, '#1c1c1c'); g.fillStyle = gr; if (over) g.fillRect(X + .6, Y, t - 1.2, t); else g.fillRect(X, Y + .6, t, t - 1.2); } return c.toDataURL(); })();
  for (const item of $$('.bolt-item')) {
    const l = document.createElement('i'); l.className = 'loupe'; l.setAttribute('aria-hidden', 'true'); item.append(l);
    item.addEventListener('pointermove', (e) => {
      if (!fine.matches) return; const im = e.target.closest('img'); if (!im) { item.classList.remove('looking'); return; }
      const r = im.getBoundingClientRect(), ir = item.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, Z = 2.6;
      l.style.left = `${e.clientX - ir.left - 95}px`; l.style.top = `${e.clientY - ir.top - 95}px`;
      l.style.background = `url(${relief}) ${-x * Z}px ${-y * Z}px / 38px 38px, url(${im.currentSrc || im.src}) ${95 - x * Z}px ${95 - y * Z}px / ${r.width * Z}px ${r.height * Z}px no-repeat`;
      l.style.backgroundBlendMode = 'overlay, normal'; item.classList.add('looking');
    });
    item.addEventListener('pointerleave', () => item.classList.remove('looking'));
  }
}

/* ------------------------------------------------------------------ edit: before and after, a bead on a thread */
{
  const fig = $('.compare'), range = $('#compare-range');
  range.addEventListener('input', () => fig.style.setProperty('--x', `${range.value}%`));
  // a first pass shows what it does, once, when it comes into view
  new IntersectionObserver(([e], o) => { if (!e.isIntersecting || reduced()) return; o.disconnect(); const t0 = performance.now(); const f = (now) => { const k = clamp((now - t0) / 1600), v = 50 + Math.sin(k * Math.PI * 2) * 32 * (1 - k); fig.style.setProperty('--x', `${v}%`); range.value = String(Math.round(v)); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }, { threshold: .6 }).observe(fig);
}

/* ------------------------------------------------------------------ video: woven in row by row, then it plays */
{
  const clips = $$('.vclip'), toggle = $('#video-toggle'); let playing = !reduced();
  const setBtn = () => { toggle.setAttribute('aria-pressed', String(playing)); toggle.textContent = playing ? 'Pause the clips' : 'Play the clips'; };
  setBtn();
  toggle.addEventListener('click', () => { playing = !playing; setBtn(); clips.forEach((c) => { const v = $('video', c); playing && c.dataset.seen ? v.play().catch(() => {}) : v.pause(); }); });
  const io2 = new IntersectionObserver((es) => es.forEach((e) => {
    const c = e.target, v = $('video', c), cv = $('.rows', c);
    if (!e.isIntersecting) { v.pause(); return; }
    if (c.dataset.seen) { if (playing) v.play().catch(() => {}); return; }
    c.dataset.seen = '1'; v.preload = 'auto';
    const go = () => {
      if (!hasGL || reduced()) { cv.remove(); if (playing) v.play().catch(() => {}); return; }
      const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); cv.width = r.width * d; cv.height = r.height * d;
      const t = theme(), t0 = performance.now(), rows = 12;
      const f = (now) => {
        const k = clamp((now - t0) / 1400), row = Math.floor(k * rows) / rows, x = (k * rows) % 1;
        theLoom().draw(cv, { image: v, from: 0, to: 140, front: row, row: 1 / rows, shuttle: k < 1 ? x : -1, real: k < 1 ? .55 : 1, warp: [...mix(rgb(t.ground), rgb(t.ink), .35), 0], dye: rgb(t.dyes[1]) });
        if (k < 1) requestAnimationFrame(f); else { cv.style.transition = 'opacity .4s'; cv.style.opacity = '0'; setTimeout(() => cv.remove(), 450); if (playing) v.play().catch(() => {}); sound.kind('video', .07); }
      };
      requestAnimationFrame(f);
    };
    v.readyState >= 2 ? go() : v.addEventListener('loadeddata', go, { once: true });
  }), { threshold: .35 });
  clips.forEach((c) => io2.observe(c));
}

/* ------------------------------------------------------------------ sound: each thread is a moment of sound (M4) */
fetch('js/waves.json').then((r) => r.json()).then((waves) => {
  let current = null;
  for (const tr of $$('.track')) {
    const w = waves[tr.dataset.wave], box = $('.strings', tr), btn = $('.play', tr), audio = new Audio(); audio.preload = 'none'; audio.src = tr.dataset.src;
    const N = innerWidth < 600 ? 60 : 120, bars = [];
    for (let i = 0; i < N; i++) { const a = w.peaks[Math.floor(i * w.peaks.length / N)]; const b = document.createElement('i'); b.style.setProperty('--a', a.toFixed(3)); b.style.setProperty('--d', `${-(i % 7) * 0.03}s`); box.append(b); bars.push(b); }
    let raf = 0;
    const paint = () => { const k = audio.duration ? audio.currentTime / audio.duration : 0, lit = Math.round(k * N); bars.forEach((b, i) => b.classList.toggle('lit', i < lit)); if (!audio.paused) raf = requestAnimationFrame(paint); };
    const label = btn.getAttribute('aria-label');
    const stop = () => { audio.pause(); tr.classList.remove('playing'); btn.setAttribute('aria-label', label); cancelAnimationFrame(raf); };
    btn.addEventListener('click', () => {
      if (!audio.paused) { stop(); return; }
      if (current && current !== stop) current(); current = stop;
      audio.play().then(() => { tr.classList.add('playing'); btn.setAttribute('aria-label', label.replace('Play', 'Pause')); paint(); }).catch(() => {});
    });
    audio.addEventListener('ended', () => { stop(); bars.forEach((b) => b.classList.add('lit')); });
    box.addEventListener('click', (e) => { const r = box.getBoundingClientRect(), k = clamp((e.clientX - r.left) / r.width); const seek = () => { audio.currentTime = k * audio.duration; paint(); }; audio.duration ? seek() : audio.addEventListener('loadedmetadata', seek, { once: true }); if (audio.paused) btn.click(); });
  }
});

/* ------------------------------------------------------------------ 3D: loaded only when it comes near */
{
  const sec = $('.three'), stages = $$('.stages li');
  let viewer = null;
  new IntersectionObserver(([e], o) => { if (!e.isIntersecting) return; o.disconnect(); import('./viewer3d.js').then((m) => m.mount($('.viewer'), (s) => stages.forEach((li, i) => li.classList.toggle('on', i <= s)))).then((v) => { viewer = v; run(); }).catch(() => { $('.viewer-fallback').hidden = false; }); }, { rootMargin: '600px 0px' }).observe(sec);
  const run = () => { if (!viewer) return; const p = innerWidth > 860 && !reduced() ? pinned(sec) : clamp(through(sec, 1, 0) * 1.4); viewer.stage(p); };
  scrubs.push(run);
}

/* ------------------------------------------------------------------ words: the app's own router */
Promise.all([fetch('js/capabilities.json').then((r) => r.json())]).then(([caps]) => {
  const cap = (id) => caps.find((c) => c.id === id);
  const MAKE = String.raw`\b(make|create|generate|draw|paint|render|design|show|give)\b`;
  // apps/desktop/src/engine/catalog.ts, unchanged
  const RULES = [
    [/\b(remove|cut out|erase|delete)\b.*\b(background|bg)\b|\bcut ?out\b/i, ['image.cutout']],
    [/\b(upscale|enlarge|sharper|higher resolution|4k)\b/i, ['image.upscale']],
    [/\b(transcribe|transcript|subtitles?|write down|what (is|does|did) .*\bsa(y|id|ying))\b/i, ['audio.transcribe']],
    [/\b(3d|mesh|glb|sculpt)\b/i, ['3d.revise', '3d.create']],
    [/\b(smooth(er)?|interpolate|slow ?mo(tion)?|60 ?fps)\b/i, ['video.interpolate']],
    [/\b(instrumental|no (vocals|voice|singing|words)|loops?|looping|beat)\b/i, ['audio.revise', 'audio.music']],
    [/\b(song|sing|sung|singer|singing|lyrics|vocals?|rap|chorus)\b/i, ['audio.revise', 'audio.song']],
    [/\b(music|melody|beat|soundtrack|score|loop|instrumental)\b/i, ['audio.music']],
    [/\b(video|clip|animation|film|footage|animate)\b/i, ['video.revise', 'video.animate', 'video.generate']],
    [/\b(sound( effect)?|sfx|ambien(t|ce)|rain|footsteps|noise of)\b/i, ['audio.effects']],
    [/\b(say|speak|narrat\w*|read (this|aloud)|voice ?over)\b|\[(laugh|sigh|chuckle|whispering)\]/i, ['audio.speak']],
    [new RegExp(`${MAKE}.*\\b(image|picture|photo|drawing|painting|illustration|logo|icon|poster|wallpaper|portrait)\\b|\\b(image|picture|photo|drawing|painting|illustration) of\\b`, 'i'), ['image.edit', 'image.generate']],
    [/^(what|why|how|who|when|can you|could you|explain|write|summari[sz]e|help|list|tell)\b|\?$/i, ['language.chat']],
  ];
  // Nothing is attached on this page. Where a task needs something attached, show the task that would make it from words.
  const NEEDS = { 'image.cutout': 'Remove background', 'image.upscale': 'Upscale', 'audio.transcribe': 'Write down speech', '3d.create': 'Make it 3D', 'video.interpolate': 'Smooth motion' };
  const route = (prompt) => {
    // as the app with nothing attached: a task that needs nothing first; if only attachment tasks match, show that one and say what to attach
    const hits = RULES.filter(([r]) => r.test(prompt)).flatMap(([, ids]) => ids).map(cap).filter(Boolean);
    return hits.find((c) => !c.needs) ?? hits.find((c) => !c.revises) ?? cap('image.generate');
  };
  const input = $('#router-input'), out = $('.route'), box = $('.composer-box');
  const fmt = (ms) => (ms >= 90000 ? `about ${Math.round(ms / 60000)} min` : `about ${Math.max(1, Math.round(ms / 1000))} s`);
  let lastId = '';
  const show = () => {
    const c = route(input.value.trim()), k = c.kind === '3d' ? 'd3' : c.kind;
    $('.route-label', out).textContent = c.label + (c.needs ? ` (attach ${c.needs === 'image' ? 'a picture' : c.needs === 'video' ? 'a video' : c.needs === 'audio' ? 'a sound' : 'a model'} first)` : '');
    $('.route-model', out).textContent = c.model; $('.route-time', out).textContent = fmt(c.ms);
    root.style.setProperty('--rcloth', `var(--cloth-${k})`); out.style.setProperty('--rcloth', `var(--cloth-${k})`); box.style.setProperty('--rcloth', `var(--cloth-${k})`);
    if (c.id !== lastId) { out.classList.remove('swap'); void out.offsetWidth; out.classList.add('swap'); if (lastId) sound.kind(c.kind, .07); lastId = c.id; }
    root.style.removeProperty('--rcloth');
  };
  input.addEventListener('input', show);
  $('#router').addEventListener('submit', (e) => e.preventDefault());
  $$('.tries .chip').forEach((b) => b.addEventListener('click', () => { input.value = b.textContent; show(); input.focus(); }));
  show();
});

/* ------------------------------------------------------------------ dictation: hold, speak, let go */
{
  const btn = $('#hold'), heard = $('.heard'), say = $('.hold-say');
  const WORDS = [['Um,', 0], ['so', .72], ['make', .84], ['the', 1.06], ['the', 1.28], ['lighthouse', 1.42], ['a', 1.66], ['bit', 1.88], ['closer.', 2.0], ['No', 3.0], ['wait', 3.16], ['actually', 3.38], ['further', 3.84], ['away.', 4.16], ['And', 5.16], ['uh,', 5.28], ['put', 5.84], ['fog', 5.94], ['on', 6.26], ['the', 6.44], ['water.', 6.54]];
  const CUT = new Set([0, 3, 6, 7, 8, 9, 10, 11, 15]); // what the Clean level takes out: um, uh, a repeated word, a self-correction
  const audio = new Audio('media/dictation-raw.mp3'); audio.preload = 'none';
  let raf = 0, holding = false;
  const paint = () => {
    const t = audio.currentTime; heard.innerHTML = '';
    WORDS.forEach(([w, at], i) => { if (at > t + .05) return; const s = document.createElement('span'); s.textContent = w + ' '; if (t - at < .5) s.className = 'new'; heard.append(s); });
    if (!audio.paused) raf = requestAnimationFrame(paint);
  };
  const down = (e) => { if (holding) return; holding = true; e?.preventDefault?.(); btn.dataset.on = ''; say.textContent = 'Listening…'; audio.currentTime = 0; audio.play().then(paint).catch(() => {}); sound.kind('audio', .06); };
  const up = () => {
    if (!holding) return; holding = false; delete btn.dataset.on; audio.pause(); cancelAnimationFrame(raf); paint();
    say.textContent = 'Hold to listen';
    const spans = $$('span', heard); if (!spans.length) return;
    spans.forEach((s, i) => { s.className = CUT.has(i) ? 'filler' : ''; });
    const note = document.createElement('small'); note.className = 'mono fine'; note.style.display = 'block'; note.style.marginTop = '10px';
    note.textContent = spans.length === WORDS.length ? 'Struck through: what the Clean level takes out (um, repeats, a self-correction). An illustration; Exact keeps every word.' : 'Let go early: only what was heard so far is typed.';
    heard.append(note);
  };
  btn.addEventListener('pointerdown', (e) => { btn.setPointerCapture(e.pointerId); down(e); });
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
  btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) down(e); });
  btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
  btn.addEventListener('blur', up);
  audio.addEventListener('ended', () => { cancelAnimationFrame(raf); paint(); });
}

/* ------------------------------------------------------------------ bars: three honest kinds, scrubbed */
{
  const sec = $('.bars-grid'), demos = $$('.bar-demo');
  const STAGES = ['Points', 'Thread', 'Clay', 'Material'];
  const run = () => {
    const p = reduced() ? .62 : clamp(through(sec, .95, .1) * 1.25), q = Math.min(.985, p); // never full while the job runs
    demos.forEach((d) => {
      const v = $('.v', d), bar = $('.wbar', d); bar.style.setProperty('--p', q.toFixed(4));
      if (d.dataset.kind === 'exact') v.textContent = `${Math.min(8, Math.floor(q * 8) + 1)} of 8 steps`;
      if (d.dataset.kind === 'estimate') v.textContent = `about ${Math.max(1, Math.round(5 * (1 - q)))} min left`;
      if (d.dataset.kind === 'staged') { const s = Math.min(3, Math.floor(q * 4)); v.textContent = `${STAGES[s]}, stage ${s + 1} of 4`; }
    });
  };
  scrubs.push(run);
}

/* ------------------------------------------------------------------ counters (they count to the real number) */
{
  const io3 = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return; io3.unobserve(e.target); const el = e.target, to = parseFloat(el.dataset.to), dp = +(el.dataset.dp || 0);
    if (reduced()) return; const t0 = performance.now(); const f = (now) => { const k = clamp((now - t0) / 900); el.textContent = (to * ease(k)).toFixed(dp); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f);
  }), { threshold: 1 });
  $$('.count').forEach((c) => io3.observe(c));
}

/* ------------------------------------------------------------------ models: punched cards from the real list */
fetch('js/models.json').then((r) => r.json()).then((models) => {
  const GB = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
  const KN = { image: 'Pictures', video: 'Video', audio: 'Sound', '3d': '3D', language: 'Words' };
  const LIC = { open: 'open', conditional: 'conditions apply', noncommercial: 'not for commercial use', region: 'limited by region' };
  const list = $('#cards'), table = $('#all-models');
  const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
  const cols = innerWidth < 500 ? 18 : 26;
  models.filter((m) => m.tier === 'start').forEach((m, i) => {
    const li = document.createElement('li'); li.className = `card k-${m.type}`;
    const r = rand(hash(m.name + m.variant)), holes = [...Array(cols * 4)].map(() => r() > .52);
    const filled = Math.round(m.size / 13.3e9 * holes.length); // how many holes are dyed: the share of the largest start model's size
    li.innerHTML = `<h3>${m.name}<small>${m.variant ?? ''}</small></h3><p class="does">${m.does}</p><div class="holes" style="--cols:${cols}" aria-hidden="true">${holes.map((h, j) => `<i class="${h ? 'punched' + (j < filled ? ' lit' : '') : ''}" style="--i:${j}"></i>`).join('')}</div><p class="meta mono"><span>${KN[m.type]} · <b>${GB(m.size)}</b></span><span class="lic" data-l="${m.licence}">${m.licenceName}</span></p>`;
    list.append(li);
  });
  table.innerHTML = models.map((m) => `<tr><td><b>${m.name}</b> <span class="soft mono">${m.variant ?? ''}</span></td><td><span class="k k-${m.type}">${KN[m.type]}</span></td><td>${m.does}</td><td class="num">${GB(m.size)}</td><td>${m.licenceName}<br><span class="soft mono">${LIC[m.licence] ?? ''}</span></td></tr>`).join('');
  // a card is read when it passes the reader: its holes are punched (M6)
  const io4 = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; io4.unobserve(e.target); e.target.classList.add('read'); if (!reduced()) $$('.punched', e.target).slice(0, 18).forEach((_, j) => setTimeout(() => sound.punch(j), j * 22)); }), { rootMargin: '0px 0px -54% 0px' });
  $$('.card', list).forEach((c) => io4.observe(c));
});

/* ------------------------------------------------------------------ perforated type: the heading as holes in a card */
function perforate() {
  for (const h of $$('[data-perforate]')) {
    const text = h.dataset.text ?? (h.dataset.text = h.textContent);
    h.innerHTML = `<span class="perf-text">${text}</span>`;
    const w = h.clientWidth, cs = getComputedStyle(h), size = parseFloat(cs.fontSize), step = Math.max(4, Math.round(size / 15));
    const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    g.font = `700 ${size}px ${cs.fontFamily}`; g.fontStretch = 'condensed'; g.letterSpacing = `${-.02 * size}px`;
    // wrap the words to the width the heading has
    const lines = []; let line = '';
    for (const word of text.split(' ')) { const t = line ? `${line} ${word}` : word; if (g.measureText(t).width > w && line) { lines.push(line); line = word; } else line = t; }
    lines.push(line);
    const lh = size * .94, H = Math.ceil(lines.length * lh + size * .2); g.canvas.width = w; g.canvas.height = H;
    g.font = `700 ${size}px ${cs.fontFamily}`; g.fontStretch = 'condensed'; g.letterSpacing = `${-.02 * size}px`; g.fillStyle = '#fff';
    lines.forEach((l, i) => g.fillText(l, 0, size * .8 + i * lh));
    const data = g.getImageData(0, 0, w, H).data, dots = [];
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < w; x += step) { const on = data[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] > 120; dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${on ? step * .4 : step * .12}" class="${on ? `on c${(x / w * 5) | 0}` : ''}" />`); }
    h.insertAdjacentHTML('beforeend', `<svg class="perf" viewBox="0 0 ${w} ${H}" aria-hidden="true">${dots.join('')}</svg>`);
    h.classList.add('has-perf'); h.closest('.models')?.classList.add('has-perf');
  }
}
document.fonts.ready.then(perforate);
let perfW = innerWidth; addEventListener('resize', () => { if (Math.abs(innerWidth - perfW) > 40) { perfW = innerWidth; perforate(); } });

/* ------------------------------------------------------------------ pipeline thread, the null sign pulled through, tension in the words */
{
  const pipe = $('.pipes'), thread = $('.pipe-thread'), priv = $('.private'), mark = $('.private-mark'), stretch = $('.stretch');
  scrubs.push(() => {
    if (reduced()) return;
    thread.style.setProperty('--p', clamp(through(pipe, .9, .2) * 1.6).toFixed(3));
    const pp = clamp(through(priv, .95, .2) * 1.5); mark.style.setProperty('--p', pp.toFixed(3));
    stretch.style.setProperty('--tension', (1 - clamp(through(priv, .9, .3) * 1.8)).toFixed(3));
  });
}

/* ------------------------------------------------------------------ copy the command */
$$('[data-copy]').forEach((b) => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText($(b.dataset.copy).textContent); b.classList.add('done'); sound.kind('language', .06); setTimeout(() => b.classList.remove('done'), 1800); } catch {} }));

/* ------------------------------------------------------------------ the get section strums when it arrives */
if (getField) new IntersectionObserver(([e]) => { if (e.isIntersecting && !reduced()) setTimeout(() => getField.strum(.1, 2), 300); }, { threshold: .5 }).observe($('.get'));

scrollWork();
document.title = document.title; // keep
window.__ready = true;
