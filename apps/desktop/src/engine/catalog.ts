import data from '../../../../registry/capabilities.json';
import registry from '../../../../registry/models.json';
import type { Kind, Licence, Phase, Quality } from './types';

export interface Model { id: string; name: string; variant: string; type: Kind; tier: 'start' | 'default' | 'optional'; fit: string; licence: Licence; licenceName: string; does: string; note?: string; size: number; files: string[]; source: string; gated?: string; /** a part of another model, such as one voice, downloaded when chosen */ hidden?: boolean }
export const MODELS = registry.models as unknown as Model[];
export const FILE_SIZES = registry.files as unknown as Record<string, { size: number }>;
export const modelById = (id: string) => MODELS.find((m) => m.id === id);

/** One setting of one model, exactly as the core accepts it. */
export type Param =
  | { id: string; label: string; kind: 'choice'; options: { value: string; label: string; does: string; /** a model to download when this is chosen */ needs?: string; /** a heading in long lists */ group?: string }[]; default: string; help?: string }
  | { id: string; label: string; kind: 'mask'; help?: string }
  | { id: string; label: string; kind: 'recording'; help?: string }
  | { id: string; label: string; kind: 'number'; min: number; max: number; step: number; default: number; unit?: string; help?: string }
  | { id: string; label: string; kind: 'text'; lines?: number; help?: string; placeholder?: string }
  | { id: string; label: string; kind: 'toggle'; default: boolean; help?: string }
  | { id: string; label: string; kind: 'seed'; help?: string };
/** One model that can do it, best first. */
export interface Way { model: string; engine: string; does: string; params: Param[]; phases: Phase[]; maximumPhases?: Phase[]; draft?: boolean; also?: string[]; engineVersion?: string; /** settings it cannot do without, so it is not chosen by itself */ required?: string[] }
export interface Capability { id: string; kind: Kind; label: string; hint: string; does: string; needs: Kind | 'text' | null; vramMb: number; revises?: boolean; ways: Way[] }
/** The same list the core works from, so the window never offers what it cannot do. */
export const CAPABILITIES = data.capabilities as unknown as Capability[];
/** The sounds and moods Chatterbox Turbo understands in text. */
export const SPEECH_TAGS = data.tags as { sounds: [string, string][]; styles: [string, string][] };
export const capability = (id: string) => CAPABILITIES.find((c) => c.id === id);
export const labelOf = (id: string) => capability(id)?.label ?? id;

const RUNS_IT = new Map(CAPABILITIES.flatMap((c) => c.ways.map((w) => [w.model, w.engine] as const)).concat([['nemotron-streaming', 'voice'], ['herald-cleanup', 'llama']]));
/** Models that null can run today. Others can be downloaded ahead, but nothing uses them yet. */
export const engineOf = (model: string) => RUNS_IT.get(model);
/** Every task a model does, and what it is best at in each. */
export const usesOf = (model: string) => CAPABILITIES.flatMap((c) => c.ways.filter((w) => w.model === model).map((w) => ({ cap: c, way: w })));
export const wayOf = (cap: string, model: string) => capability(cap)?.ways.find((w) => w.model === model);
/** All the models a way needs: its own, any helpers, and any that a chosen setting adds, such as a voice. */
export const modelsOf = (w: Way, values: Record<string, unknown> = {}) => [w.model, ...(w.also ?? []), ...w.params.flatMap((p) => (p.kind === 'choice' ? [p.options.find((o) => o.value === String(values[p.id] ?? p.default))?.needs].filter((x): x is string => Boolean(x)) : []))];

/** The model a job would get: in Draft the quick one if it is ready, otherwise the best that is ready.
 *  A way that needs a setting, such as a recording for its voice, is only chosen by name, as the core does. */
export function choose(c: Capability, quality: Quality, ready: Set<string>, commercial: boolean): Way | undefined {
  const allowed = c.ways.filter((w) => !w.required?.length && (!commercial || modelsOf(w).every((m) => modelById(m)?.licence !== 'noncommercial'))), order = quality === 'draft' ? [...allowed].sort((a, b) => Number(Boolean(b.draft)) - Number(Boolean(a.draft))) : allowed;
  return order.find((w) => modelsOf(w).every((m) => ready.has(m))) ?? allowed[0];
}
export const usual = (w: Way, q: Quality) => ((q === 'maximum' && w.maximumPhases?.length ? w.maximumPhases : w.phases) ?? []).reduce((t, p) => t + p.ms, 0);
/** Text that uses Chatterbox's tags, such as [laugh]. */
export const hasTags = (text: string) => [...SPEECH_TAGS.sounds, ...SPEECH_TAGS.styles].some(([t]) => text.toLowerCase().includes(t));

const MAKE = String.raw`\b(make|create|generate|draw|paint|render|design|show|give)\b`;
const RULES: [RegExp, string[]][] = [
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
  // a request to make a picture is never a question for the language model, even when it starts with "can you"
  [new RegExp(`${MAKE}.*\\b(image|picture|photo|drawing|painting|illustration|logo|icon|poster|wallpaper|portrait)\\b|\\b(image|picture|photo|drawing|painting|illustration) of\\b`, 'i'), ['image.edit', 'image.generate']],
  [/^(what|why|how|who|when|can you|could you|explain|write|summari[sz]e|help|list|tell)\b|\?$/i, ['language.chat']],
];
/** What can be done with something that exists, keeping the rest. */
export const REVISE: Record<string, string> = { image: 'image.edit', video: 'video.revise', audio: 'audio.revise', '3d': '3d.revise', language: 'language.revise' };

/** SPEC §6.2: explicit choice, then attachment, then rules. Returns how sure it is, so the plan can say so. */
/** The model that understands a request when the rules below do not match it. It runs on the processor, in the core. */
export const UNDERSTANDS = 'qwen3.5-2b';
/** The task some words ask for. `guess` says that no rule matched, so the small model may know better. */
export function route(prompt: string, forced: Kind | 'auto', attached?: Kind): { capability: string; sure: boolean; guess?: boolean } {
  const fits = (c: Capability | undefined): c is Capability => Boolean(c && (!c.needs || c.needs === attached) && (c.needs || !attached || !c.revises) && (forced === 'auto' || c.kind === forced));
  const hit = RULES.filter(([r]) => r.test(prompt)).flatMap(([, ids]) => ids).map(capability).find(fits);
  if (hit) return { capability: hit.id, sure: true };
  if (forced !== 'auto') {
    const same = CAPABILITIES.filter((c) => c.kind === forced);
    return { capability: (same.find((c) => attached && c.needs === attached) ?? same.find((c) => !c.needs) ?? same[0]!).id, sure: true };
  }
  // with something attached and words that are not a question, the words describe a change to it
  if (attached && REVISE[attached] && capability(REVISE[attached])) return { capability: REVISE[attached], sure: Boolean(prompt), guess: true };
  return { capability: 'image.generate', sure: prompt.trim().split(/\s+/).length > 2, guess: true };
}
