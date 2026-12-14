import registry from '../../../../registry/models.json';
import type { Kind, Phase, Quality } from './types';

export interface Model { id: string; name: string; variant: string; type: Kind; tier: 'start' | 'default' | 'optional'; fit: string; licence: 'open' | 'conditional' | 'region' | 'noncommercial'; licenceName: string; does: string; note?: string; size: number; files: string[] }
export const MODELS = registry.models as unknown as Model[];
export const FILE_SIZES = registry.files as unknown as Record<string, { size: number }>;
export const modelById = (id: string) => MODELS.find((m) => m.id === id);

export interface Capability { id: string; kind: Kind; label: string; hint: string; model: string; needs?: Kind; vram: number; phases: (q: Quality) => Phase[] }

const load = (ms: number, gb: number): Phase => ({ id: 'load', label: 'Loading into memory', ms, steps: Math.round(gb * 10), unit: 'parts', bar: 'exact' });
const x = (q: Quality, d: number, n: number, m: number) => (q === 'draft' ? d : q === 'quality' ? n : m);
const save: Phase = { id: 'save', label: 'Saving', ms: 350, bar: 'exact' };

export const CAPABILITIES: Capability[] = [
  { id: 'image.generate', kind: 'image', label: 'Make an image', hint: 'A reading room in morning light', model: 'z-image-turbo', vram: 6900, phases: (q) => [load(1300, 6.2), { id: 'generate', label: 'Weaving the image', ms: x(q, 3600, 7200, 12000), steps: x(q, 4, 9, 16), unit: 'steps', bar: 'exact' }, { id: 'decode', label: 'Finishing', ms: 600, bar: 'exact' }, save] },
  { id: 'image.edit', kind: 'image', label: 'Edit an image', hint: 'Make the fabric violet', model: 'flux-3-klein', needs: 'image', vram: 7100, phases: (q) => [load(1400, 6.1), { id: 'generate', label: 'Changing the image', ms: x(q, 3000, 6400, 11000), steps: x(q, 8, 16, 28), unit: 'steps', bar: 'exact' }, save] },
  { id: 'image.upscale', kind: 'image', label: 'Upscale', hint: 'Four times larger', model: 'seedvr2-3b', needs: 'image', vram: 6200, phases: () => [load(900, 3.5), { id: 'generate', label: 'Sharpening tiles', ms: 5200, steps: 24, unit: 'tiles', bar: 'exact' }, save] },
  { id: 'image.cutout', kind: 'image', label: 'Remove background', hint: 'Keep only the subject', model: 'birefnet-v2', needs: 'image', vram: 1400, phases: () => [load(400, 0.6), { id: 'generate', label: 'Finding the subject', ms: 1500, bar: 'estimated' }, save] },
  { id: 'video.generate', kind: 'video', label: 'Make a video', hint: 'Slow waves at sunrise', model: 'wan-2.2-5b', vram: 7300, phases: (q) => [load(1900, 5.4), { id: 'generate', label: 'Weaving frames', ms: x(q, 7000, 13000, 22000), steps: 96, unit: 'frames', bar: 'exact' }, { id: 'decode', label: 'Encoding the video', ms: 1200, bar: 'exact' }, save] },
  { id: 'video.interpolate', kind: 'video', label: 'Smooth motion', hint: 'Twice the frames', model: 'rife', needs: 'video', vram: 1900, phases: () => [load(300, 0.1), { id: 'generate', label: 'Adding frames', ms: 4200, steps: 95, unit: 'frames', bar: 'exact' }, save] },
  { id: 'audio.speak', kind: 'audio', label: 'Speak text', hint: 'Read this aloud', model: 'qwen3-tts-custom', vram: 5200, phases: () => [load(1000, 4.5), { id: 'generate', label: 'Speaking', ms: 4200, steps: 9, unit: 'seconds', bar: 'exact' }, save] },
  { id: 'audio.music', kind: 'audio', label: 'Make music', hint: 'A calm plucked-string loop', model: 'ace-step-1.5', vram: 7000, phases: (q) => [load(1500, 8.5), { id: 'generate', label: 'Composing', ms: x(q, 4500, 8000, 13000), steps: 32, unit: 'seconds', bar: 'exact' }, save] },
  { id: 'audio.effects', kind: 'audio', label: 'Make a sound', hint: 'Rain on a tin roof', model: 'stable-audio-3-sfx', vram: 3100, phases: () => [load(600, 2.3), { id: 'generate', label: 'Shaping the sound', ms: 3400, steps: 8, unit: 'steps', bar: 'exact' }, save] },
  { id: '3d.create', kind: '3d', label: 'Make it 3D', hint: 'A model of this chair', model: 'trellis-2', needs: 'image', vram: 7400, phases: () => [load(1600, 5.3), { id: 'points', label: 'Finding the shape', ms: 2600, steps: 12, unit: 'steps', bar: 'exact' }, { id: 'surface', label: 'Winding the surface', ms: 3800, steps: 12, unit: 'steps', bar: 'exact' }, { id: 'material', label: 'Adding materials', ms: 3000, steps: 12, unit: 'steps', bar: 'exact' }, { id: 'bake', label: 'Baking textures', ms: 1500, bar: 'estimated' }, save] },
  { id: 'language.chat', kind: 'language', label: 'Ask or write', hint: 'Help me describe a scene', model: 'qwen3.5-9b', vram: 6100, phases: () => [load(700, 5.7), { id: 'read', label: 'Reading', ms: 300, bar: 'exact' }, { id: 'generate', label: 'Writing', ms: 3600, steps: 120, unit: 'words', bar: 'exact' }] },
];
export const capability = (id: string) => CAPABILITIES.find((c) => c.id === id)!;

const RULES: [RegExp, string][] = [
  [/\b(remove|cut out|erase|delete)\b.*\b(background|bg)\b|\bcut ?out\b/i, 'image.cutout'],
  [/\b(upscale|enlarge|sharper|higher resolution|4k)\b/i, 'image.upscale'],
  [/\b(3d|mesh|glb|sculpt)\b/i, '3d.create'],
  [/\b(smooth(er)?|interpolate|slow ?mo(tion)?|60 ?fps)\b/i, 'video.interpolate'],
  [/\b(video|clip|animate|footage|film|move)\b/i, 'video.generate'],
  [/\b(song|music|melody|beat|soundtrack|score|loop)\b/i, 'audio.music'],
  [/\b(sound( effect)?|sfx|ambien(t|ce)|rain|footsteps|noise of)\b/i, 'audio.effects'],
  [/\b(say|speak|narrat\w*|read (this|aloud)|voice)\b/i, 'audio.speak'],
  [/^(what|why|how|who|when|can you|explain|write|summari[sz]e|help|list|give me)\b|\?$/i, 'language.chat'],
];

/** SPEC §6.2: explicit choice, then attachment, then rules. Returns how sure it is, so the plan can say so. */
export function route(prompt: string, forced: Kind | 'auto', attached?: Kind): { capability: string; sure: boolean } {
  const hit = RULES.find(([r]) => r.test(prompt))?.[1];
  const cap = hit ? capability(hit) : undefined;
  if (forced !== 'auto') {
    if (cap && cap.kind === forced && (!cap.needs || cap.needs === attached)) return { capability: cap.id, sure: true };
    const first = CAPABILITIES.find((c) => c.kind === forced && (attached ? c.needs === attached : !c.needs)) ?? CAPABILITIES.find((c) => c.kind === forced)!;
    return { capability: first.id, sure: true };
  }
  if (cap && (!cap.needs || cap.needs === attached)) return { capability: cap.id, sure: true };
  if (attached === 'image') return { capability: 'image.edit', sure: Boolean(prompt) };
  return { capability: 'image.generate', sure: prompt.trim().split(/\s+/).length > 2 };
}
