// A field of warp threads drawn by the loom. With a title it weaves the title into the cloth as true jacquard
// (the letters are made by the weave, not printed on it). The threads can be plucked with the pointer.
import { theLoom, theme, rgb, mix, reduced } from './weave.js';
import { sound } from './sound.js';

const LANE = 9; // css px between bare warp threads

export class LoomField {
  constructor(canvas, host, { title = null, intro = 1900, dye = 0, bareAlpha = .7, onDone } = {}) {
    Object.assign(this, { canvas, host, title, intro, dye, bareAlpha, onDone });
    this.amp = new Float32Array(512); this.vel = new Float32Array(512); this.out = new Float32Array(512);
    this.front = title ? 0 : 1; this.running = false; this.visible = true; this.t0 = 0; this.pass = 0;
    this.mask = document.createElement('canvas');
    if (title) this.words();
    new ResizeObserver(() => this.layout()).observe(host);
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; if (this.visible) this.kick(); }).observe(host);
    host.addEventListener('pointermove', (e) => this.move(e), { passive: true });
    host.addEventListener('pointerleave', () => { this.lx = null; });
    addEventListener('themechange', () => this.layout());
    addEventListener('loom-restored', () => this.layout());
  }
  /** Wraps each word of the title, so the mask can be drawn exactly where the page laid it out. */
  words() {
    for (const line of this.title.querySelectorAll('.ht-line')) {
      const words = line.textContent.split(' ');
      line.textContent = ''; words.forEach((w, i) => { const s = document.createElement('span'); s.className = 'w'; s.textContent = w; line.append(s); if (i < words.length - 1) line.append(' '); });
    }
  }
  layout() {
    const r = this.host.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    const W = Math.round(r.width * d), H = Math.round(r.height * d); if (!W || !H) return;
    this.canvas.width = W; this.canvas.height = H; this.d = d; this.rect = r;
    this.lanes = Math.min(512, Math.round(r.width / LANE));
    if (this.title) {
      const cs = getComputedStyle(this.title), size = parseFloat(cs.fontSize), m = this.mask; m.width = W; m.height = H;
      const g = m.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff';
      g.font = `${cs.fontWeight} ${size * d}px ${cs.fontFamily}`; g.fontStretch = 'condensed'; g.letterSpacing = `${parseFloat(cs.letterSpacing || 0) * d || -0.025 * size * d}px`; g.textBaseline = 'alphabetic';
      let top = Infinity, bottom = 0;
      for (const w of this.title.querySelectorAll('.w')) {
        const b = w.getBoundingClientRect(), asc = g.measureText(w.textContent).fontBoundingBoxAscent;
        g.fillText(w.textContent, (b.left - r.left) * d, (b.top - r.top) * d + asc);
        top = Math.min(top, b.top - r.top); bottom = Math.max(bottom, b.bottom - r.top);
      }
      const pad = size * .32;
      this.top = Math.max(0, (top - pad) / r.height); this.band = Math.min(1 - this.top, (bottom - top + pad * 2) / r.height);
      this.thread = Math.max(2.2, Math.min(5, size / 34));
      this.mask.dataset.dirty = '1';
    }
    this.colours(); this.draw();
  }
  colours() {
    const t = theme(), ink = rgb(t.ink), bg = rgb(t.ground);
    this.c = { fig: ink, ground: mix(bg, ink, t.dark ? .07 : .09), warp: [...mix(bg, ink, t.dark ? .3 : .34), 0], dye: rgb(t.dyes[this.dye]) };
  }
  start() {
    if (!this.title) return;
    if (reduced()) { this.front = 1; this.draw(); this.onDone?.(); return; }
    this.t0 = performance.now(); this.running = true; this.kick();
  }
  move(e) {
    if (e.pointerType === 'touch' || !this.rect) return;
    const r = this.host.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (this.title && y > this.top && y < this.top + this.band && this.front >= 1) { this.lx = x; return; } // the cloth is woven tight
    if (this.lx != null) {
      const a = Math.floor(this.lx * this.lanes), b = Math.floor(x * this.lanes), dir = Math.sign(b - a), speed = Math.min(2.4, Math.abs(x - this.lx) * 60);
      if (dir) for (let i = a + dir; i !== b + dir; i += dir) { if (i < 0 || i >= this.lanes) continue; this.vel[i] += dir * (1.4 + speed * 2.2); sound.thread(i / this.lanes, speed); }
    }
    this.lx = x; this.kick();
  }
  kick() { if (!this.raf && this.visible) this.raf = requestAnimationFrame((t) => this.frame(t)); }
  frame(now) {
    this.raf = 0; const dt = Math.min(1 / 30, (now - (this.last || now)) / 1000) || 1 / 60; this.last = now;
    let energy = 0;
    for (let i = 0; i < this.lanes; i++) { // a taut string: quick, a small overshoot, quick to settle
      const a = this.amp[i], v = this.vel[i] + (-340 * a - 7 * this.vel[i]) * dt + (this.amp[i - 1] ?? 0) * 18 * dt + (this.amp[i + 1] ?? 0) * 18 * dt;
      this.vel[i] = v; this.amp[i] = a + v * dt; this.out[i] = Math.max(-1, Math.min(1, this.amp[i] * .45)); energy += Math.abs(this.amp[i]) + Math.abs(v) * .01;
    }
    if (this.running) {
      const k = Math.min(1, (now - this.t0) / this.intro), f = 1 - Math.pow(1 - k, 2.1), passes = 11, p = f * passes, pass = Math.floor(p);
      this.front = f; this.shuttle = k < 1 ? (pass % 2 ? 1 - (p % 1) : p % 1) : -1;
      if (pass !== this.pass) { this.pass = pass; sound.pass(pass % 2 ? 1 : 0); }
      if (k >= 1) { this.running = false; this.shuttle = -1; this.onDone?.(); }
    }
    this.draw();
    if (this.running || energy > .002) this.kick(); else { this.amp.fill(0); this.vel.fill(0); this.draw(); }
  }
  draw() {
    if (!this.canvas.width || !this.c) return;
    const W = this.canvas.width / (this.d || 1), count = this.title ? W / this.thread : 0;
    theLoom().draw(this.canvas, {
      image: this.title ? this.mask : null, jacquard: Boolean(this.title), from: 0, to: count, front: this.front, shuttle: this.shuttle ?? -1,
      top: this.top ?? 0, band: this.title ? this.band : 0.00001, fig: this.c.fig, ground: this.c.ground, warp: this.c.warp, dye: this.c.dye,
      bare: this.lanes, bareAlpha: this.bareAlpha, pluck: this.out,
    });
  }
  /** a ripple across all threads, for moments that deserve one */
  strum(from = 0, strength = 1.2) { for (let i = 0; i < this.lanes; i++) this.vel[i] += Math.sin(i * .7) * strength * Math.exp(-Math.abs(i / this.lanes - from) * 3); this.kick(); }
}
