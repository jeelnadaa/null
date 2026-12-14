/** Plucked strings, made in the browser (Karplus-Strong). Off until the person turns sound on. */
let ctx: AudioContext | null = null;
const ac = () => { ctx ??= new AudioContext(); void ctx.resume(); return ctx; };
const cache = new Map<number, AudioBuffer>();

function string(c: BaseAudioContext, freq: number, secs = 1.6, damp = 0.994) {
  const key = Math.round(freq * 10) + secs * 1e6, hit = cache.get(key); if (hit) return hit;
  const sr = c.sampleRate, n = Math.floor(sr * secs), p = Math.max(2, Math.round(sr / freq)), buf = c.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const ring = new Float32Array(p); let last = 0; for (let i = 0; i < p; i++) { const w = Math.random() * 2 - 1; last = last * 0.55 + w * 0.45; ring[i] = last; }
  for (let i = 0; i < n; i++) { const a = ring[i % p]!, b = ring[(i + 1) % p]!; d[i] = a; ring[i % p] = (a + b) * 0.5 * damp; }
  for (let i = 0; i < 600; i++) d[n - 1 - i]! *= i / 600;
  cache.set(key, buf); return buf;
}
function play(c: BaseAudioContext, freq: number, at: number, gain: number, secs?: number) { const s = c.createBufferSource(), g = c.createGain(); s.buffer = string(c, freq, secs); g.gain.value = gain; s.connect(g).connect(c.destination); s.start(at); }

const NOTE = { image: 293.66, video: 220, audio: 329.63, '3d': 246.94, language: 392 } as const;
export const cue = {
  pluck: (k: keyof typeof NOTE, gain = 0.12) => { const c = ac(); play(c, NOTE[k], c.currentTime, gain); },
  done: (k: keyof typeof NOTE) => { const c = ac(), t = c.currentTime, f = NOTE[k]; [1, 1.5, 2].forEach((m, i) => play(c, f * m, t + i * 0.09, 0.16 - i * 0.03)); },
  alert: () => { const c = ac(), t = c.currentTime; play(c, 196, t, 0.16); play(c, 185, t + 0.16, 0.14); },
};

const rendered = new Map<string, Promise<AudioBuffer>>();
/** The two sample clips are synthesised here, so the prototype ships no third-party audio. */
export function synth(kind: 'song' | 'rain'): Promise<AudioBuffer> {
  let p = rendered.get(kind);
  if (!p) { p = (async () => {
    const secs = kind === 'song' ? 16 : 8, c = new OfflineAudioContext(1, 44100 * secs, 44100);
    if (kind === 'song') { const bars = [[146.83, 220, 293.66, 369.99], [123.47, 185, 246.94, 293.66], [98, 146.83, 246.94, 293.66], [110, 164.81, 277.18, 329.63]]; bars.forEach((b, i) => [0, 1, 2, 3, 2, 1, 3, 2].forEach((n, j) => play(c, b[n]!, i * 4 + j * 0.5, j === 0 ? 0.42 : 0.26, 3))); }
    else { const b = c.createBuffer(1, 44100 * secs, 44100), d = b.getChannelData(0); let lp = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; lp = lp * 0.82 + w * 0.18; d[i] = lp * 0.5 + (Math.random() > 0.9993 ? w * 0.9 : 0); } const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(); }
    return c.startRendering();
  })(); rendered.set(kind, p); }
  return p;
}
export const audioContext = ac;
