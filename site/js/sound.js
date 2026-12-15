// Plucked strings made in the browser (Karplus-Strong), as in the app. Off until the person turns sound on.
// Every sound here has something visible that happens at the same moment.
let ctx = null, on = false, master = null;
const cache = new Map();
const ac = () => { if (!ctx) { ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination); } void ctx.resume(); return ctx; };

function string(c, freq, secs = 1.4, damp = 0.994, bright = 0.45) {
  const key = `${Math.round(freq * 10)}:${secs}:${damp}:${bright}`, hit = cache.get(key); if (hit) return hit;
  const sr = c.sampleRate, n = Math.floor(sr * secs), p = Math.max(2, Math.round(sr / freq)), buf = c.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const ring = new Float32Array(p); let last = 0; for (let i = 0; i < p; i++) { const w = Math.random() * 2 - 1; last = last * (1 - bright) + w * bright; ring[i] = last; }
  for (let i = 0; i < n; i++) { const a = ring[i % p], b = ring[(i + 1) % p]; d[i] = a; ring[i % p] = (a + b) * 0.5 * damp; }
  for (let i = 0; i < 600; i++) d[n - 1 - i] *= i / 600;
  cache.set(key, buf); return buf;
}
function play(freq, at = 0, gain = 0.12, secs, pan = 0, damp, bright) {
  if (!on) return; const c = ac(), s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner();
  s.buffer = string(c, freq, secs, damp, bright); g.gain.value = gain; p.pan.value = pan; s.connect(g).connect(p).connect(master); s.start(c.currentTime + at);
}

// one pitch per kind of work, as in the app
export const NOTE = { image: 293.66, video: 220, audio: 329.63, '3d': 246.94, language: 392 };
// a pentatonic scale on D, for threads plucked by the pointer
const SCALE = [146.83, 164.81, 185, 220, 246.94, 293.66, 329.63, 369.99, 440, 493.88, 587.33];
let lastPluck = 0;
export const sound = {
  get on() { return on; },
  set(v) { on = v; if (v) { ac(); play(293.66, 0, .1); play(440, .07, .08); } },
  /** a warp thread under the pointer. x: 0..1 across the loom */
  thread(x, strength = 1) { const now = performance.now(); if (now - lastPluck < 45) return; lastPluck = now; play(SCALE[Math.min(SCALE.length - 1, Math.floor(x * SCALE.length))], 0, 0.05 + 0.07 * Math.min(1, strength), 1.6, x * 1.6 - .8); },
  /** the shuttle reaching an edge */
  pass(x = 0) { play(587.33 * (x > .5 ? 1 : 0.75), 0, 0.035, .35, x * 1.4 - .7, .97, .8); },
  kind(k, g = 0.12) { play(NOTE[k] ?? 293.66, 0, g); },
  done(k) { const f = NOTE[k] ?? 293.66; [1, 1.5, 2].forEach((m, i) => play(f * m, i * 0.09, 0.15 - i * 0.03)); },
  punch(i = 0) { play(1200 + (i % 5) * 90, 0, 0.018, .08, 0, .9, .95); },
};
