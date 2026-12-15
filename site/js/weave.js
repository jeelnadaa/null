// The loom: null's own cloth, for the page. Ported from apps/desktop/src/weave (clothgl.ts, tiles.ts, draft.ts),
// with two additions for the page: true jacquard lettering (figure in warp-faced satin, ground in weft-faced satin)
// and warp threads that can be plucked.

export const KINDS = ['image', 'video', 'audio', '3d', 'language'];
export const DYES = { light: ['#AF2E26', '#2C5FB4', '#9E7314', '#017559', '#893A8C'], dark: ['#E16852', '#5485D7', '#DEB049', '#37A885', '#D190D4'] };
export const GROUND = { light: { ink: '#16181a', ground: '#e9eaea', sunk: '#dfe1e1' }, dark: { ink: '#eceded', ground: '#131415', sunk: '#0d0e0f' } };

export const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
export const hex = (c) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const meta = () => document.querySelector('meta[name="color-scheme"]')?.content ?? 'light dark';
export const isDark = () => { const m = meta(); return m === 'dark' || (m !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); };
export const theme = () => { const d = isDark(); return { dark: d, dyes: DYES[d ? 'dark' : 'light'], ...GROUND[d ? 'dark' : 'light'] }; };
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ the draft (twill, as the app's default)
export const REPEAT = 16;
const TWILL = { threading: [...Array(REPEAT)].map((_, i) => i % 4), treadling: [...Array(REPEAT)].map((_, i) => i % 4), tieup: ['xx..', '.xx.', '..xx', 'x..x'].map((r) => [...r].map((c) => c === 'x')) };
export function drawdown(d = TWILL) { const o = []; for (let y = 0; y < REPEAT; y++) for (let x = 0; x < REPEAT; x++) o.push(Boolean(d.tieup[d.treadling[y]]?.[d.threading[x]])); return o; }

/** One repeat of the weave as an image, for CSS (bars, edges, titles). Same drawing as the app. */
export function tile(warp, weft, size = 4) {
  const s = size * 2, c = document.createElement('canvas'); c.width = c.height = REPEAT * s;
  const g = c.getContext('2d'), d = drawdown();
  g.fillStyle = hex(mix(mix(warp, weft, 0.5), [0, 0, 0], 0.5)); g.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < REPEAT; y++) for (let x = 0; x < REPEAT; x++) {
    const over = d[y * REPEAT + x], base = over ? warp : weft, X = x * s, Y = y * s;
    const gr = over ? g.createLinearGradient(X, 0, X + s, 0) : g.createLinearGradient(0, Y, 0, Y + s);
    gr.addColorStop(0, hex(mix(base, [0, 0, 0], 0.28))); gr.addColorStop(0.45, hex(mix(base, [1, 1, 1], 0.1))); gr.addColorStop(1, hex(mix(base, [0, 0, 0], 0.34)));
    g.fillStyle = gr; if (over) g.fillRect(X + 0.75, Y, s - 1.5, s); else g.fillRect(X, Y + 0.75, s, s - 1.5);
  }
  return `url(${c.toDataURL()})`;
}
export function applyTiles() {
  const t = theme(), root = document.documentElement.style, k = rgb(t.ink), b = rgb(t.ground);
  KINDS.forEach((id, i) => { const d = rgb(t.dyes[i]); root.setProperty(`--cloth-${id === '3d' ? 'd3' : id}`, tile(d, mix(d, k, 0.3))); });
  root.setProperty('--cloth-ink', tile(k, mix(k, b, 0.35)));
  document.documentElement.classList.add('has-cloth');
}

// ------------------------------------------------------------------ the cloth shader
const VERT = `#version 300 es
out vec2 uv; void main(){ vec2 v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; uv = v * .5 + .5; uv.y = 1. - uv.y; gl_Position = vec4(v, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 uv; out vec4 o;
uniform sampler2D uImg, uDraft, uPluck;
uniform vec2 uFit, uRes, uA, uB;
uniform vec4 uWarp, uWeft;
uniform float uFront, uReal, uBare, uShuttle, uRow, uJacq, uBareA, uPluckOn, uBand, uLoupeR, uLoupeN, uTop;
uniform vec3 uDye, uFig, uGrd, uLoupe;
float overD(vec2 c){ return texture(uDraft, (mod(c, 16.) + .5) / 16.).r; }
vec3 pic(vec2 p){ return texture(uImg, (p - .5) * uFit + .5).rgb; }
float fig(vec2 c, vec2 n){ vec2 q = (c + .5) / n; return texture(uImg, vec2(q.x, uTop + q.y * uBand)).r; } // the mask covers the whole canvas
// warp-faced satin where the letter is, weft-faced satin around it: the letters are made by the weave itself
float overJ(vec2 c, vec2 n){ float s = mod(c.x * 3. + c.y, 8.) < .5 ? 0. : 1.; return fig(c, n) > .5 ? s : 1. - s; }
float over(vec2 c, vec2 n){ return uJacq > .5 ? overJ(c, n) : overD(c); }
vec4 cloth(vec2 p, vec2 count){
  vec2 g = p * count, c = floor(g), f = fract(g);
  float ov = over(c, count);
  vec2 side = ov > .5 ? f : f.yx;
  vec2 along = ov > .5 ? vec2(0., 1.) : vec2(1., 0.);
  float prev = over(c - along, count), next = over(c + along, count);
  float dip = (abs(prev - ov) > .5 ? smoothstep(.42, 0., side.y) : 0.) + (abs(next - ov) > .5 ? smoothstep(.58, 1., side.y) : 0.);
  float d = abs(side.x - .5) * 2., body = sqrt(max(0., 1. - d * d));
  float ply = .5 + .5 * sin((side.x * 1.1 + (ov > .5 ? g.y : g.x)) * 12.566);
  float light = mix(.5, 1.14, body) * mix(1., .62, dip) * mix(.95, 1.05, ply);
  vec3 base;
  if (uJacq > .5) { float m = fig(c, count); base = m > .5 ? (ov > .5 ? uFig : mix(uGrd, uFig, .5)) : (ov > .5 ? mix(uGrd, uFig, .16) : uGrd); }
  else { base = pic((c + .5) / count); vec4 t = ov > .5 ? uWarp : uWeft; base = mix(base, t.rgb, t.a); }
  return vec4(base * light * (ov > .5 ? 1.03 : .97), smoothstep(1., .86, d));
}
float hash(float n){ return fract(sin(n * 127.1) * 43758.5453); }
void main(){
  // the band: the part of the canvas that is cloth (from uTop to uTop + uBand); outside it only bare warp
  float by = (uv.y - uTop) / max(uBand, 1e-4);
  bool inBand = by >= 0. && by <= 1.;
  vec2 bp = vec2(uv.x, clamp(by, 0., 1.));
  bool woven = inBand && (bp.y < uFront || (uRow > 0. && bp.y < uFront + uRow && bp.x < uShuttle));
  vec2 count = woven ? uB : uA;
  vec2 px = uRes * vec2(1., uBand) / max(count, vec2(1.));
  vec4 c = vec4(0.);
  if (inBand && count.x > 0.) {
    c = cloth(bp, count);
    float fine = smoothstep(4.2, 1.8, min(px.x, px.y));
    if (uJacq < .5) c = mix(c, vec4(pic(bp), 1.), max(fine * (1. - uLoupeN * 0.), uReal));
    // the loupe: a circle that shows the threads at a fixed count
    if (uLoupeR > 0.) {
      vec2 q = (uv - uLoupe.xy) * uRes; float r = length(q);
      if (r < uLoupeR) { vec4 l = cloth(bp, vec2(uLoupeN, uLoupeN * uRes.y * uBand / uRes.x)); c = mix(c, vec4(l.rgb * (1. - .25 * smoothstep(uLoupeR * .8, uLoupeR, r)), 1.), smoothstep(uLoupeR, uLoupeR - 1.5, r)); }
    }
  }
  // bare warp, which can be plucked
  float lane = uv.x * uBare, i = floor(lane);
  float amp = (texture(uPluck, vec2((i + .5) / 512., .5)).r - .5) * 2. * uPluckOn;
  float bend = amp * sin(clamp(uv.y, 0., 1.) * 3.14159);
  float dl = abs(fract(lane - bend) - .5) * 2.;
  float thread = smoothstep(.34, .18, dl) * (.55 + .45 * sqrt(max(0., 1. - dl * dl * 8.)));
  float lit = smoothstep(.0, .6, abs(amp));
  vec3 bareC = mix(uWarp.rgb * (.78 + .22 * hash(i)), uDye, lit);
  vec4 bare = vec4(bareC, thread * mix(uBareA, 1., lit));
  if (inBand && count.x > 0.) o = vec4(mix(bare.rgb, c.rgb, c.a), max(c.a, bare.a));
  else o = bare;
  // the row being woven now, and the shuttle
  if (inBand && uShuttle >= 0.) {
    float e = abs(bp.y - uFront) * uRes.y * uBand;
    if (uRow > 0.) { if (bp.y >= uFront && bp.y < uFront + uRow && abs(bp.x - uShuttle) * uRes.x < 1.6) o = vec4(uDye, 1.); }
    else {
      float row = smoothstep(2.2, 1., e), done = step(bp.x, uShuttle);
      o = mix(o, vec4(uDye, 1.), row * done);
      vec2 q = (vec2(bp.x, bp.y) - vec2(uShuttle, uFront)) * vec2(uRes.x, uRes.y * uBand); float s = length(q / vec2(15., 4.2));
      o = mix(o, vec4(uDye, 1.), smoothstep(1.1, .9, s));
    }
  }
  o.rgb *= o.a;
}`;

class Loom {
  constructor() {
    this.c = document.createElement('canvas');
    this.gl = this.c.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, powerPreference: 'default', preserveDrawingBuffer: false });
    this.ok = Boolean(this.gl) && this.setup();
    this.tex = new WeakMap();
    this.c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; });
    this.c.addEventListener('webglcontextrestored', () => { this.tex = new WeakMap(); this.ok = this.setup(); window.dispatchEvent(new Event('loom-restored')); });
  }
  setup() {
    const gl = this.gl, sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return false;
    this.p = p; gl.useProgram(p); this.u = {};
    for (const n of ['uImg', 'uDraft', 'uPluck', 'uFit', 'uRes', 'uA', 'uB', 'uWarp', 'uWeft', 'uFront', 'uReal', 'uBare', 'uShuttle', 'uRow', 'uJacq', 'uBareA', 'uPluckOn', 'uBand', 'uTop', 'uLoupeR', 'uLoupeN', 'uDye', 'uFig', 'uGrd', 'uLoupe']) this.u[n] = gl.getUniformLocation(p, n);
    const mk = (data, w, h, f) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    this.white = mk(new Uint8Array([200, 200, 200, 255]), 1, 1, gl.LINEAR);
    const px = new Uint8Array(REPEAT * REPEAT * 4); drawdown().forEach((v, i) => px.fill(v ? 255 : 0, i * 4, i * 4 + 4));
    this.draft = mk(px, REPEAT, REPEAT, gl.NEAREST);
    this.pluckData = new Uint8Array(512 * 4).fill(128); this.pluck = mk(this.pluckData, 512, 1, gl.NEAREST);
    return true;
  }
  image(img) {
    const gl = this.gl, live = img instanceof HTMLVideoElement || img.dataset?.live === '1', hit = this.tex.get(img);
    if (hit && !live && !img.dataset?.dirty) return hit;
    const w = img.naturalWidth || img.videoWidth || img.width, h = img.naturalHeight || img.videoHeight || img.height; if (!w || !h) return null;
    const t = hit?.t ?? gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (img.dataset) delete img.dataset.dirty;
    const r = { t, w, h }; this.tex.set(img, r); return r;
  }
  /** Draws cloth into a 2D canvas. o: { image, from, to, front, shuttle, row, real, jacquard, fig, ground, warp, weft, dye, bare, bareAlpha, band, top, pluck(Float32Array), loupe:{x,y,r,n} } */
  draw(target, o) {
    const ctx = target.getContext('2d'); if (!ctx) return;
    const w = target.width, h = target.height; if (!w || !h) return;
    if (!this.ok || this.gl.isContextLost()) { flat(ctx, w, h, o); return; }
    const gl = this.gl, u = this.u;
    if (this.c.width < w || this.c.height < h) { this.c.width = Math.max(this.c.width, w); this.c.height = Math.max(this.c.height, h); }
    gl.viewport(0, 0, w, h); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(this.p);
    const rec = o.image ? this.image(o.image) : null, band = o.band ?? 1, aspect = w / (h * band), ia = rec ? rec.w / rec.h : aspect;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rec?.t ?? this.white); gl.uniform1i(u.uImg, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.draft); gl.uniform1i(u.uDraft, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.pluck); gl.uniform1i(u.uPluck, 2);
    if (o.pluck) { for (let i = 0; i < 512; i++) this.pluckData[i * 4] = Math.max(0, Math.min(255, 128 + (o.pluck[i] || 0) * 127)); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pluckData); }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(u.uFit, o.jacquard ? 1 : Math.min(1, aspect / ia), o.jacquard ? 1 : Math.min(1, ia / aspect)); gl.uniform2f(u.uRes, w, h);
    const n = (c) => (c > 0 ? [Math.round(c), Math.max(1, Math.round(c / aspect))] : [0, 0]);
    gl.uniform2f(u.uA, ...n(o.from ?? 0)); gl.uniform2f(u.uB, ...n(o.to));
    gl.uniform1f(u.uFront, o.front ?? 1); gl.uniform1f(u.uReal, o.real ?? 0); gl.uniform1f(u.uShuttle, o.shuttle ?? -1); gl.uniform1f(u.uRow, o.row ?? 0);
    gl.uniform1f(u.uJacq, o.jacquard ? 1 : 0); gl.uniform1f(u.uBand, band); gl.uniform1f(u.uTop, o.top ?? 0);
    gl.uniform1f(u.uBare, o.bare ?? Math.max(8, Math.round(w / (devicePixelRatio || 1) / 9))); gl.uniform1f(u.uBareA, o.bareAlpha ?? .8); gl.uniform1f(u.uPluckOn, o.pluck ? 1 : 0);
    gl.uniform4f(u.uWarp, ...o.warp); gl.uniform4f(u.uWeft, ...(o.weft ?? o.warp)); gl.uniform3f(u.uDye, ...o.dye);
    gl.uniform3f(u.uFig, ...(o.fig ?? [1, 1, 1])); gl.uniform3f(u.uGrd, ...(o.ground ?? [0, 0, 0]));
    const L = o.loupe; gl.uniform3f(u.uLoupe, L?.x ?? 0, L?.y ?? 0, 0); gl.uniform1f(u.uLoupeR, L?.r ?? 0); gl.uniform1f(u.uLoupeN, L?.n ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.clearRect(0, 0, w, h); ctx.drawImage(this.c, 0, this.c.height - h, w, h, 0, 0, w, h);
  }
}

/** Without a 3D surface the page still works: the picture or the words are drawn plainly. */
function flat(ctx, w, h, o) {
  ctx.clearRect(0, 0, w, h);
  if (o.image && !o.jacquard) { ctx.globalAlpha = Math.max(0.15, o.front ?? 1); ctx.drawImage(o.image, 0, 0, w, h); ctx.globalAlpha = 1; }
}

let loom;
export const theLoom = () => (loom ??= new Loom());

/** Seeded randomness, for anything that must look the same every time. */
export const rand = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
