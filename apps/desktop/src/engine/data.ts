import { MODELS } from './catalog';
import narration from './narration.json';
import type { Asset, Kind, Message, Project, Thread } from './types';

/** Sample content for the prototype. The real app starts empty. */
export const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const now = Date.now(), min = 60_000, hour = 60 * min, day = 24 * hour;

export const PROJECTS: Project[] = [
  { id: 'reading-corner', name: 'Reading corner', commercial: false },
  { id: 'harbour', name: 'Harbour game', commercial: true },
  { id: 'scratch', name: 'Scratch', commercial: false },
];

const peaks = (seed: number, n = 180, shape: (t: number) => number = () => 1) => { const r = rng(seed); let v = 0.5; return Array.from({ length: n }, (_, i) => { v = v * 0.55 + r() * 0.45; return Math.max(0.05, Math.min(1, v * 1.5 * shape(i / n) - 0.1)); }); };
export const speechPeaks = narration.peaks;
export const speechWords = narration.words as [string, number, number][];
export const songPeaks = peaks(5, 180, (t) => 0.45 + 0.55 * Math.abs(Math.sin(t * 25)) * (1 - ((t * 8) % 1) * 0.6));
export const rainPeaks = peaks(8, 180, (t) => 0.62 + 0.25 * Math.sin(t * 9));

type Seed = Partial<Asset> & Pick<Asset, 'id' | 'kind' | 'name' | 'prompt' | 'model' | 'seed'>;
const make = (s: Seed, ago: number): Asset => ({ width: 1024, height: 1024, ms: 38_000, project: 'reading-corner', createdAt: now - ago, licence: 'open', favourite: false, tags: [], bytes: 1_800_000, ...s });
const img = (f: string) => `/samples/${f}.webp`;

export const ASSETS: Asset[] = [
  make({ id: 'a-room', kind: 'image', name: 'Reading room', src: img('room'), prompt: 'A small reading room seen from above, orange armchair, full bookshelf, morning light from a side window', model: 'Z-Image Turbo', seed: 48213, ms: 41_200, favourite: true, tags: ['interior', 'warm'] }, 26 * min),
  make({ id: 'a-room-night', kind: 'image', name: 'Reading room, night', src: img('room-night'), prompt: 'Same room at night, lamp off', model: 'FLUX 3 Image Klein', seed: 48213, ms: 33_900, from: 'a-room', how: 'Edited', licence: 'conditional', tags: ['interior', 'night'] }, 19 * min),
  make({ id: 'a-chair', kind: 'image', name: 'Armchair', src: img('armchair'), prompt: 'Studio photo of a rounded armchair, teal fabric, walnut legs, plain background', model: 'Z-Image Turbo', seed: 7741, ms: 39_500, favourite: true, tags: ['product', 'furniture'] }, 3 * hour),
  make({ id: 'a-chair-green', kind: 'image', name: 'Armchair, violet', src: img('armchair-2'), prompt: 'Make the fabric violet with green legs', model: 'FLUX 3 Image Klein', seed: 7741, ms: 31_000, from: 'a-chair', how: 'Edited', licence: 'conditional', tags: ['product'] }, 2.8 * hour),
  make({ id: 'a-chair-side', kind: 'image', name: 'Armchair, side view', src: img('armchair-3'), prompt: 'Turn the chair to show its other side, mustard fabric', model: 'FLUX 3 Image Klein', seed: 903, ms: 35_400, from: 'a-chair', how: 'Edited', licence: 'conditional', tags: ['product', 'turntable'] }, 2.6 * hour),
  make({ id: 'a-chair-3d', kind: '3d', name: 'Armchair model', poster: img('armchair'), prompt: 'From the armchair picture', model: 'TRELLIS.2', seed: 12, ms: 214_000, from: 'a-chair', how: 'Made 3D', favourite: true, bytes: 8_400_000, tags: ['furniture', 'glb'] }, 2.2 * hour),
  make({ id: 'a-vessels', kind: 'image', name: 'Three vessels', src: img('vessels'), prompt: 'Still life of three glazed ceramic vases and two lemons, soft window light, grey backdrop', model: 'Z-Image Turbo', seed: 60012, project: 'scratch', tags: ['still life'] }, 1.1 * day),
  make({ id: 'a-vessels-2', kind: 'image', name: 'Vessels, close', src: img('vessels-2'), height: 1365, prompt: 'Closer, from the left', model: 'FLUX 3 Image Klein', seed: 60012, from: 'a-vessels', how: 'Edited', project: 'scratch', licence: 'conditional', tags: ['still life'] }, 1.05 * day),
  make({ id: 'a-light', kind: 'image', name: 'Lighthouse', src: img('lighthouse'), prompt: 'Red and white lighthouse on a bare rock, flat grey morning, sea fog', model: 'Z-Image Turbo', seed: 3187, project: 'harbour', agent: 'Claude Code', favourite: true, tags: ['harbour', 'key art'] }, 1.4 * day),
  make({ id: 'a-light-2', kind: 'image', name: 'Lighthouse, dusk', src: img('lighthouse-2'), height: 1365, prompt: 'Same lighthouse at blue hour, portrait', model: 'FLUX.2 Klein 4B', seed: 3187, project: 'harbour', agent: 'Claude Code', from: 'a-light', how: 'Edited', tags: ['harbour', 'night'] }, 1.38 * day),
  make({ id: 'a-sea', kind: 'image', name: 'Open water', src: img('sea'), width: 1280, height: 720, prompt: 'Calm sea at sunrise, low sun, long lens', model: 'Z-Image Turbo', seed: 220, project: 'harbour', tags: ['harbour', 'background'] }, 1.6 * day),
  make({ id: 'a-sea-clip', kind: 'video', name: 'Open water, moving', src: '/samples/sea.webm', poster: img('sea'), width: 640, height: 360, seconds: 4, prompt: 'Slow swell moving toward the camera', model: 'Wan 2.2 TI2V 5B', seed: 220, ms: 402_000, project: 'harbour', from: 'a-sea', how: 'Animated', favourite: true, bytes: 974_000, tags: ['harbour', 'loop'] }, 1.5 * day),
  make({ id: 'a-stairs', kind: 'image', name: 'Pink stairs', src: img('stairs'), prompt: 'Monumental plaster staircase, one orange ball, hard afternoon shadow', model: 'Z-Image Turbo', seed: 991, project: 'scratch', tags: ['architecture'] }, 2.3 * day),
  make({ id: 'a-stairs-2', kind: 'image', name: 'Pink stairs, tall', src: img('stairs-2'), height: 1365, prompt: 'Portrait crop, from the right', model: 'FLUX 3 Image Klein', seed: 991, project: 'scratch', from: 'a-stairs', how: 'Edited', licence: 'conditional', tags: ['architecture'] }, 2.2 * day),
  make({ id: 'a-stairs-3', kind: 'image', name: 'Violet stairs', src: img('stairs-3'), prompt: 'Repaint the walls violet', model: 'FLUX 3 Image Klein', seed: 991, project: 'scratch', from: 'a-stairs', how: 'Edited', licence: 'conditional', tags: ['architecture'] }, 2.1 * day),
  make({ id: 'a-dunes', kind: 'image', name: 'Dunes', src: img('dunes'), width: 1280, height: 720, prompt: 'Dune ridges at golden hour, aerial, haze', model: 'Z-Image Turbo', seed: 5150, project: 'scratch', tags: ['landscape'] }, 3.4 * day),
  make({ id: 'a-dunes-2', kind: 'image', name: 'Dunes, ridge', src: img('dunes-2'), prompt: 'Tighter on one ridge', model: 'Z-Image Turbo', seed: 5151, project: 'scratch', from: 'a-dunes', how: 'Variation', tags: ['landscape'] }, 3.3 * day),
  make({ id: 'a-voice', kind: 'audio', name: 'Harbour narration', src: '/samples/narration.mp3', seconds: 7, prompt: 'Read this calmly', text: 'The lamp had been on all night. By morning, the harbour was quiet, and every boat had turned to face the wind.', model: 'Kokoro', seed: 4, ms: 2_100, project: 'harbour', bytes: 112_000, tags: ['narration'], peaks: speechPeaks }, 1.2 * day),
  make({ id: 'a-song', kind: 'audio', name: 'Plucked loop', seconds: 16, prompt: 'Calm plucked strings, slow, loops cleanly', model: 'ACE-Step 1.5', seed: 77, ms: 48_000, project: 'reading-corner', bytes: 640_000, tags: ['music', 'loop'], peaks: songPeaks, synth: 'song' }, 5 * hour),
  make({ id: 'a-rain', kind: 'audio', name: 'Rain on tin', seconds: 8, prompt: 'Steady rain on a tin roof, close', model: 'Stable Audio 3', seed: 19, ms: 9_400, project: 'harbour', licence: 'conditional', bytes: 300_000, tags: ['ambience'], peaks: rainPeaks, synth: 'rain' }, 1.3 * day),
];

export const THREADS: Thread[] = [
  { id: 't-room', title: 'Reading room', project: 'reading-corner', at: now - 19 * min },
  { id: 't-chair', title: 'Armchair for the corner', project: 'reading-corner', at: now - 2.2 * hour },
  { id: 't-light', title: 'Lighthouse key art', project: 'harbour', at: now - 1.2 * day },
  { id: 't-still', title: 'Still life tests', project: 'scratch', at: now - 1.05 * day },
  { id: 't-stairs', title: 'Pink stairs', project: 'scratch', at: now - 2.1 * day },
];

const pair = (thread: string, ids: string[]): Message[] => ids.flatMap((id) => { const a = ASSETS.find((x) => x.id === id)!; return [
  { id: `m-${id}-q`, thread, who: 'you' as const, text: a.prompt, at: a.createdAt - a.ms, attach: a.from },
  { id: `m-${id}-a`, thread, who: 'lab' as const, text: '', at: a.createdAt, assetId: id }]; });
export const MESSAGES: Message[] = [
  ...pair('t-room', ['a-room', 'a-room-night']), ...pair('t-chair', ['a-chair', 'a-chair-green', 'a-chair-3d']),
  ...pair('t-light', ['a-light', 'a-light-2', 'a-sea-clip', 'a-voice']), ...pair('t-still', ['a-vessels', 'a-vessels-2']), ...pair('t-stairs', ['a-stairs', 'a-stairs-2', 'a-stairs-3']),
];

// ---------------------------------------------------------------- statistics history
export interface Run {
  at: number; kind: Kind; capability: string; model: string; project: string; source: 'App' | 'API' | 'Claude Code'; quality: 'Draft' | 'Quality' | 'Maximum';
  size: string; status: 'Finished' | 'Failed' | 'Cancelled'; cause?: string; total: number; wait: number; load: number; work: number; save: number; vram: number; ram: number; wh: number; kept: boolean; from: Kind | 'text';
}

type Row = [string, string, Kind, Kind | 'text', number, number, number, number, number, string[]]; // capability, model, kind, from, weight, seconds, spread, vram, keep, sizes
const MIX: Row[] = [
  ['Make an image', 'Z-Image Turbo', 'image', 'text', 34, 39, 0.16, 6.9, 0.62, ['768', '1024', '1280', '1536']], ['Make an image', 'FLUX 3 Image Klein', 'image', 'text', 16, 58, 0.2, 7.1, 0.71, ['768', '1024', '1280', '1536']],
  ['Make an image', 'FLUX.2 Klein 4B', 'image', 'text', 8, 27, 0.18, 5.6, 0.48, ['768', '1024', '1280', '1536']], ['Make an image', 'MOSS-Image', 'image', 'text', 5, 96, 0.28, 7.4, 0.66, ['1024', '1280', '1536']],
  ['Edit an image', 'FLUX 3 Image Klein', 'image', 'image', 18, 52, 0.18, 7.2, 0.69, ['768', '1024', '1280']], ['Edit an image', 'FLUX.2 Klein 4B', 'image', 'image', 7, 25, 0.16, 5.7, 0.51, ['768', '1024', '1280']],
  ['Upscale', 'SeedVR2 3B', 'image', 'image', 9, 44, 0.3, 6.1, 0.83, ['1536', '2048']], ['Remove background', 'BiRefNet v2', 'image', 'image', 10, 2.4, 0.2, 1.4, 0.9, ['1024', '1536']],
  ['Make a video', 'Wan 2.2 TI2V 5B', 'video', 'image', 9, 395, 0.2, 7.3, 0.55, ['480p', '544p', '704p']], ['Make a video', 'Wan 2.2 TI2V 5B', 'video', 'text', 4, 410, 0.2, 7.3, 0.4, ['480p', '544p', '704p']],
  ['Smooth motion', 'RIFE', 'video', 'video', 5, 18, 0.2, 1.9, 0.86, ['480p', '544p', '704p']], ['Speak text', 'Qwen3-TTS', 'audio', 'text', 11, 14, 0.35, 5.2, 0.74, ['Short', 'Long']], ['Speak text', 'Kokoro', 'audio', 'text', 8, 1.9, 0.3, 0.9, 0.52, ['Short', 'Long']],
  ['Make music', 'ACE-Step 1.5', 'audio', 'text', 5, 71, 0.22, 7.0, 0.44, ['30 s', '2 min']], ['Make a sound', 'Stable Audio 3', 'audio', 'text', 6, 9, 0.2, 3.1, 0.58, ['Short']], ['Transcribe', 'Whisper Large V3', 'audio', 'audio', 8, 33, 0.5, 3.4, 0.95, ['Short', 'Long']],
  ['Make it 3D', 'TRELLIS.2', '3d', 'image', 6, 228, 0.24, 7.4, 0.6, ['1024', '1536']], ['Make it 3D', 'Hunyuan3D 2.0 Mini', '3d', 'image', 2, 96, 0.2, 5.9, 0.42, ['1024']],
  ['Ask or write', 'Qwen3.5 9B', 'language', 'text', 17, 11, 0.5, 6.1, 0.8, ['Short', 'Long']], ['Describe an image', 'Qwen3.5 9B', 'language', 'image', 5, 6, 0.3, 6.4, 0.85, ['Short']],
];
const SIZE: Record<string, number> = { '768': 0.62, '1024': 1, '1280': 1.6, '1536': 2.5, '2048': 4.1, '480p': 0.7, '544p': 1, '704p': 1.9, Short: 0.6, Long: 2.2, '30 s': 0.6, '2 min': 1.9 };

export const RUNS: Run[] = (() => {
  const r = rng(20261214), out: Run[] = [], sum = MIX.reduce((n, m) => n + m[4], 0), gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283 * r());
  const HOURS = [1, 0.4, 0.1, 0, 0, 0, 0.1, 0.3, 1, 2.4, 3.4, 3.6, 2.6, 2.2, 3, 3.6, 3.4, 2.8, 2.2, 2.4, 3.4, 4.2, 3.6, 2.2], hs = HOURS.reduce((a, b) => a + b);
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  for (let d = 119; d >= 0; d--) {
    const date = new Date(midnight.getTime() - d * day), weekend = [0, 6].includes(date.getDay());
    const count = Math.max(0, Math.round((7 + (119 - d) * 0.085) * (weekend ? 1.5 : 1) * (0.45 + r() * 1.1)));
    for (let i = 0; i < count; i++) {
      let pick = r() * sum, k = 0; while ((pick -= MIX[k]![4]) > 0) k++;
      const [capability, model, kind, from, , secs, spread, vram, keep, sizes] = MIX[k]!;
      let h = r() * hs, hr = 0; while ((h -= HOURS[hr]!) > 0) hr++;
      const at = date.getTime() + (hr + r()) * hour; if (at > now) continue;
      const size = sizes[Math.min(sizes.length - 1, Math.floor(Math.pow(r(), 1.3) * sizes.length))]!, scale = SIZE[size] ?? 1;
      const q = r(), quality = q < 0.22 ? 'Draft' : q < 0.9 ? 'Quality' : 'Maximum', qk = quality === 'Draft' ? 0.5 : quality === 'Quality' ? 1 : 1.7;
      const work = secs * scale * qk * Math.exp(gauss() * spread) * (d > 40 ? 1.12 : 1), need = vram * (0.86 + 0.14 * Math.sqrt(scale)) + (scale > 2 ? 0.5 : 0);
      const oom = need > 7.35 && r() < (need - 7.3) * 1.1, other = r() < 0.014, stop = !oom && !other && r() < 0.035;
      const cut = oom ? 0.2 : other || stop ? r() : 1, warm = r() < 0.46, loadS = warm ? 0.3 : Math.min(26, vram * 2.1 * (0.8 + r() * 0.5)), wait = r() < 0.3 ? -Math.log(1 - r()) * 45 : r() * 0.6;
      const total = wait + loadS + work * cut + 1.2, s = r();
      out.push({ at, kind, capability, model, project: kind === 'language' ? 'Scratch' : s < 0.42 ? 'Reading corner' : s < 0.8 ? 'Harbour game' : 'Scratch', source: r() < 0.68 ? 'App' : r() < 0.7 ? 'Claude Code' : 'API', quality, size,
        status: oom || other ? 'Failed' : stop ? 'Cancelled' : 'Finished', cause: oom ? 'Out of memory' : other ? (r() < 0.6 ? 'Engine stopped' : 'Bad input file') : undefined, total, wait, load: loadS, work: work * cut, save: 1.2, vram: Math.min(7.6, need), ram: 5 + vram * 0.8 + r() * 1.5, wh: ((loadS + work * cut) * 108) / 3600, kept: !oom && !other && !stop && r() < keep * (quality === 'Draft' ? 0.6 : 1.05), from });
    }
  }
  return out.sort((a, b) => a.at - b.at);
})();

/** What is on this PC in the prototype. The real screen reads the model manager's folder. */
export const READY = new Set(MODELS.filter((m) => m.tier === 'start').map((m) => m.id).concat(['flux-3-klein', 'flux-2-klein-4b', 'seedvr2-3b', 'kokoro', 'ace-step-1.5', 'qwen3.5-9b', 'bge-m3', 'qwen3-tts-base']));
