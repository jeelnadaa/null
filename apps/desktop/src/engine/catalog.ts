import capabilities from '../../../../registry/capabilities.json';
import registry from '../../../../registry/models.json';
import type { Kind, Licence, Phase, Quality } from './types';

export interface Model { id: string; name: string; variant: string; type: Kind; tier: 'start' | 'default' | 'optional'; fit: string; licence: Licence; licenceName: string; does: string; note?: string; size: number; files: string[]; source: string; gated?: string }
export const MODELS = registry.models as unknown as Model[];
export const FILE_SIZES = registry.files as unknown as Record<string, { size: number }>;
export const modelById = (id: string) => MODELS.find((m) => m.id === id);

/** One model that can do it, best first. */
export interface Way { model: string; engine: string; phases: Phase[]; maximumPhases?: Phase[] }
export interface Capability { id: string; kind: Kind; label: string; hint: string; does: string; needs: Kind | null; vramMb: number; ways: Way[] }
/** The same list the core works from, so the window never offers what it cannot do. */
export const CAPABILITIES = capabilities as unknown as Capability[];
export const capability = (id: string) => CAPABILITIES.find((c) => c.id === id);
export const labelOf = (id: string) => capability(id)?.label ?? id;

const RUNS_IT = new Map(CAPABILITIES.flatMap((c) => c.ways.map((w) => [w.model, w.engine] as const)).concat([['nemotron-streaming', 'voice'], ['herald-cleanup', 'llama']]));
/** Models that null can run today. Others can be downloaded ahead, but nothing uses them yet. */
export const engineOf = (model: string) => RUNS_IT.get(model);

/** The model a job would get: in Draft the lightest that is ready, otherwise the best that is ready. */
export function choose(c: Capability, quality: Quality, ready: Set<string>, commercial: boolean): Way | undefined {
  const allowed = c.ways.filter((w) => !commercial || modelById(w.model)?.licence !== 'noncommercial'), order = quality === 'draft' ? [...allowed].reverse() : allowed;
  return order.find((w) => ready.has(w.model)) ?? allowed[0];
}
export const usual = (w: Way, q: Quality) => ((q === 'maximum' && w.maximumPhases?.length ? w.maximumPhases : w.phases) ?? []).reduce((t, p) => t + p.ms, 0);

const RULES: [RegExp, string[]][] = [
  [/\b(remove|cut out|erase|delete)\b.*\b(background|bg)\b|\bcut ?out\b/i, ['image.cutout']],
  [/\b(upscale|enlarge|sharper|higher resolution|4k)\b/i, ['image.upscale']],
  [/\b(transcribe|transcript|subtitles?|write down|what (is|does|did) .*\bsa(y|id|ying))\b/i, ['audio.transcribe']],
  [/\b(3d|mesh|glb|sculpt)\b/i, ['3d.create']],
  [/\b(smooth(er)?|interpolate|slow ?mo(tion)?|60 ?fps)\b/i, ['video.interpolate']],
  [/\b(video|clip|animate|footage|film|move)\b/i, ['video.animate', 'video.generate']],
  [/\b(song|music|melody|beat|soundtrack|score|loop)\b/i, ['audio.music']],
  [/\b(sound( effect)?|sfx|ambien(t|ce)|rain|footsteps|noise of)\b/i, ['audio.effects']],
  [/\b(say|speak|narrat\w*|read (this|aloud)|voice)\b/i, ['audio.speak']],
  [/^(what|why|how|who|when|can you|explain|write|summari[sz]e|help|list|give me)\b|\?$/i, ['language.chat']],
];

/** SPEC §6.2: explicit choice, then attachment, then rules. Returns how sure it is, so the plan can say so. */
export function route(prompt: string, forced: Kind | 'auto', attached?: Kind): { capability: string; sure: boolean } {
  const fits = (c: Capability | undefined): c is Capability => Boolean(c && (!c.needs || c.needs === attached) && (forced === 'auto' || c.kind === forced));
  const hit = RULES.filter(([r]) => r.test(prompt)).flatMap(([, ids]) => ids).map(capability).find(fits);
  if (hit) return { capability: hit.id, sure: true };
  if (forced !== 'auto') {
    const same = CAPABILITIES.filter((c) => c.kind === forced);
    return { capability: (same.find((c) => attached && c.needs === attached) ?? same.find((c) => !c.needs) ?? same[0]!).id, sure: true };
  }
  const natural = { image: 'image.edit', video: 'video.interpolate', audio: 'audio.transcribe' }[attached as string];
  if (natural && capability(natural)) return { capability: natural, sure: Boolean(prompt) };
  if (attached === 'image') return { capability: 'language.chat', sure: false };
  return { capability: 'image.generate', sure: prompt.trim().split(/\s+/).length > 2 };
}
