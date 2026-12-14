import { create } from 'zustand';
import { capability, modelById, route } from './catalog';
import { ASSETS, MESSAGES, PROJECTS, READY, THREADS, rainPeaks, songPeaks, speechPeaks } from './data';
import { cue } from './sound';
import { usePrefs } from './prefs';
import type { Asset, BarKind, Job, Kind, Message, Quality, Thread } from './types';

export interface Toast { id: string; title: string; body?: string; kind?: Kind; action?: { label: string; run: () => void }; tone?: 'bad' }
export interface Approval { id: string; agent: string; tool: string; summary: string; detail: string; at: number }
export interface AgentLog { at: number; agent: string; text: string; state: 'ok' | 'wait' | 'no' }

interface Lab {
  project: string; thread: string; threads: Thread[]; messages: Message[]; assets: Asset[]; jobs: Job[]; toasts: Toast[];
  approvals: Approval[]; agentLog: AgentLog[]; attached: string | null; downloads: Record<string, { done: number; state: 'downloading' | 'paused' | 'checking' }>; ready: Set<string>;
  setProject: (id: string) => void; openThread: (id: string) => void; newThread: () => void; attach: (id: string | null) => void;
  send: (text: string, o: { forced: Kind | 'auto'; quality: Quality; capability?: string; source?: string }) => string;
  enqueue: (o: { capability: string; prompt: string; quality: Quality; source?: string; agent?: string; project?: string; messageId?: string; title?: string; fail?: boolean }) => Job;
  cancel: (id: string) => void; retry: (id: string) => void; moveUp: (id: string) => void;
  favourite: (id: string) => void; remove: (id: string) => void;
  toast: (t: Omit<Toast, 'id'>) => void; dismiss: (id: string) => void; answer: (id: string, yes: boolean) => void;
  download: (id: string) => void; pauseDownload: (id: string) => void; deleteModel: (id: string) => void;
}

let n = 0; const uid = (p: string) => `${p}-${(++n).toString(36)}${Date.now().toString(36).slice(-4)}`;
const seedOf = () => Math.floor(Math.random() * 90000) + 10000;
const failing = new Set<string>();
/** Text being written by a language job, kept outside React state so typing stays cheap. */
export const REPLIES: Record<string, string> = {
  default: 'Start with what the eye should land on, then the light, then the place. For example: “A rounded reading chair by a tall window, early sun across the floor, shelves behind it slightly out of focus.” Name one material and one time of day. Leave out words like beautiful or detailed, because they change very little. If the first result is close, reply to it with one change at a time.',
};

const now = Date.now(), min = 60_000;
export const useLab = create<Lab>((set, get) => ({
  project: 'reading-corner', thread: 't-room', threads: THREADS, messages: MESSAGES, assets: ASSETS, jobs: [], toasts: [], attached: null, downloads: {}, ready: READY,
  approvals: [{ id: 'ap-1', agent: 'Claude Code', tool: 'export_asset', summary: 'Save 3 pictures to the game project', detail: 'D:\\Projects\\harbour\\assets\\key-art\nlighthouse.png, lighthouse-dusk.png, open-water.png', at: now - 2 * min }],
  agentLog: [
    { at: now - 2 * min, agent: 'Claude Code', text: 'Wants to save 3 pictures to a folder', state: 'wait' }, { at: now - 9 * min, agent: 'Claude Code', text: 'Searched the library for “harbour”', state: 'ok' },
    { at: now - 11 * min, agent: 'Claude Code', text: 'Asked to download Qwen-Image 2.1. You said no.', state: 'no' }, { at: now - 26 * min, agent: 'Claude Code', text: 'Read the list of capabilities', state: 'ok' }, { at: now - 27 * min, agent: 'Claude Code', text: 'Connected', state: 'ok' }],

  setProject: (project) => { const t = get().threads.find((x) => x.project === project); set({ project, thread: t?.id ?? '', attached: null }); if (!t) get().newThread(); },
  openThread: (thread) => set({ thread, attached: null }),
  newThread: () => { const t: Thread = { id: uid('t'), title: 'New conversation', project: get().project, at: Date.now() }; set((s) => ({ threads: [t, ...s.threads], thread: t.id, attached: null })); },
  attach: (attached) => set({ attached }),

  send: (text, o) => {
    const s = get(), source = o.source ?? s.attached ?? undefined, att = s.assets.find((a) => a.id === source);
    const cap = o.capability ?? route(text, o.forced, att?.kind).capability, at = Date.now();
    const q: Message = { id: uid('m'), thread: s.thread, who: 'you', text: text || capability(cap).label, at, attach: source }, a: Message = { id: uid('m'), thread: s.thread, who: 'lab', text: '', at: at + 1 };
    const job = get().enqueue({ capability: cap, prompt: text, quality: o.quality, source, messageId: a.id });
    a.jobId = job.id;
    set((x) => ({ messages: [...x.messages, q, a], attached: null, threads: x.threads.map((t) => (t.id === x.thread ? { ...t, at, title: t.title === 'New conversation' && text ? text.slice(0, 42) : t.title } : t)) }));
    return job.id;
  },

  enqueue: (o) => {
    const c = capability(o.capability), m = modelById(c.model)!, phases = c.phases(o.quality);
    const job: Job = { id: uid('j'), capability: c.id, kind: c.kind, title: o.title ?? (o.prompt || c.label), prompt: o.prompt, model: `${m.name} ${m.variant}`, modelId: m.id, project: o.project ?? get().project, agent: o.agent, quality: o.quality, seed: seedOf(),
      state: 'queued', phases, phase: 0, step: 0, phaseFrac: 0, overall: 0, createdAt: Date.now(), etaMs: phases.reduce((t, p) => t + p.ms, 0), vramMb: 0, source: o.source, messageId: o.messageId };
    if (o.fail) failing.add(job.id);
    set((s) => ({ jobs: [...s.jobs, job] })); tick(); return job;
  },
  cancel: (id) => { patch(id, { state: 'cancelled', endedAt: Date.now(), vramMb: 0 }); },
  retry: (id) => { failing.delete(id); patch(id, { state: 'queued', phase: 0, step: 0, phaseFrac: 0, overall: 0, error: undefined, fix: undefined, startedAt: undefined, endedAt: undefined }); tick(); },
  moveUp: (id) => set((s) => { const j = [...s.jobs], i = j.findIndex((x) => x.id === id), f = j.findIndex((x) => x.state === 'queued'); if (i > f && f >= 0) { const [x] = j.splice(i, 1); j.splice(f, 0, x!); } return { jobs: j }; }),
  favourite: (id) => set((s) => ({ assets: s.assets.map((a) => (a.id === id ? { ...a, favourite: !a.favourite } : a)) })),
  remove: (id) => { const s = get(), a = s.assets.find((x) => x.id === id), at = s.assets.findIndex((x) => x.id === id), msgs = s.messages; if (!a) return;
    set({ assets: s.assets.filter((x) => x.id !== id), messages: msgs.filter((m) => m.assetId !== id) });
    get().toast({ title: `${a.name} moved to the bin`, body: 'It stays there for 30 days.', action: { label: 'Undo', run: () => set((x) => ({ assets: [...x.assets.slice(0, at), a, ...x.assets.slice(at)], messages: msgs })) } }); },
  toast: (t) => { const id = uid('n'); set((s) => ({ toasts: [...s.toasts.slice(-2), { ...t, id }] })); setTimeout(() => get().dismiss(id), t.action || t.tone ? 9000 : 5000); },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  answer: (id, yes) => set((s) => { const a = s.approvals.find((x) => x.id === id); return { approvals: s.approvals.filter((x) => x.id !== id), agentLog: a ? [{ at: Date.now(), agent: a.agent, text: yes ? `Saved 3 pictures. You allowed it.` : 'Asked to save 3 pictures. You said no.', state: yes ? 'ok' as const : 'no' as const }, ...s.agentLog.filter((l) => l.state !== 'wait')] : s.agentLog }; }),
  download: (id) => { set((s) => ({ downloads: { ...s.downloads, [id]: { done: s.downloads[id]?.done ?? 0, state: 'downloading' } } })); tick(); },
  pauseDownload: (id) => set((s) => ({ downloads: { ...s.downloads, [id]: { ...s.downloads[id]!, state: 'paused' } } })),
  deleteModel: (id) => set((s) => { const r = new Set(s.ready); r.delete(id); const d = { ...s.downloads }; delete d[id]; return { ready: r, downloads: d }; }),
}));

const patch = (id: string, p: Partial<Job>) => useLab.setState((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) }));
export const activeJob = (s: { jobs: Job[] }) => s.jobs.find((j) => j.state === 'running');

// ------------------------------------------------------------------ simulated engine
// Stands in for lab-core. It advances one GPU job at a time and reports the same events the real one will.
let timer: ReturnType<typeof setInterval> | undefined, last = 0;
let warm = ''; // model already in memory: loading is skipped, as in SPEC §7.4
function tick() { if (timer) return; last = performance.now(); timer = setInterval(step, 80); }

function step() {
  const t = performance.now(), dt = Math.min(400, t - last) * usePrefs.getState().demoSpeed; last = t;
  const s = useLab.getState();
  let busy = false;

  const dl = Object.entries(s.downloads).filter(([, d]) => d.state !== 'paused');
  if (dl.length) { busy = true; const next = { ...s.downloads }, ready = new Set(s.ready); for (const [id, d] of dl) { const size = modelById(id)!.size, rate = Math.max(size / 9000, 4e5) / dl.length; if (d.state === 'downloading') { const done = Math.min(size, d.done + rate * dt); next[id] = { done: done >= size ? 0 : done, state: done >= size ? 'checking' : 'downloading' }; } else { const done = d.done + (size / 1600) * dt; if (done >= size) { delete next[id]; ready.add(id); s.toast({ title: `${modelById(id)!.name} is ready`, kind: modelById(id)!.type }); } else next[id] = { done, state: 'checking' }; } } useLab.setState({ downloads: next, ready }); }

  let job = activeJob(s);
  if (!job) { const q = s.jobs.find((j) => j.state === 'queued'); if (q) { const skip = warm === q.modelId; job = { ...q, state: 'running', startedAt: Date.now(), phase: skip ? 1 : 0 }; patch(q.id, job); if (usePrefs.getState().sound) cue.pluck(q.kind); } }
  if (job) {
    busy = true;
    const p = job.phases[job.phase]!, frac = Math.min(1, job.phaseFrac + dt / p.ms), total = job.phases.reduce((a, x) => a + x.ms, 0);
    const before = job.phases.slice(0, job.phase).reduce((a, x) => a + x.ms, 0), overall = Math.max(job.overall, (before + frac * p.ms) / total), cap = capability(job.capability);
    const vram = p.id === 'load' ? Math.round(cap.vram * frac) : p.id === 'save' ? cap.vram : Math.round(cap.vram * (0.97 + 0.03 * Math.sin(t / 900)));
    const next: Partial<Job> = { phaseFrac: frac, step: p.steps ? Math.floor(frac * p.steps + 1e-6) : 0, overall: Math.min(overall, 0.999), etaMs: Math.max(0, total * (1 - overall)), vramMb: vram };
    if (failing.has(job.id) && p.id === 'generate' && frac > 0.35) {
      patch(job.id, { ...next, state: 'failed', endedAt: Date.now(), vramMb: 0, error: 'Ran out of GPU memory at 1280 × 1280.', fix: 'Try 1024 × 1024, or close Steam and your browser to free about 400 MB.' }); warm = '';
      if (usePrefs.getState().sound) cue.alert(); s.toast({ title: 'A job ran out of memory', body: 'Nothing was lost. You can retry it smaller.', tone: 'bad' });
    } else if (frac >= 1) {
      if (job.phase + 1 < job.phases.length) patch(job.id, { ...next, phase: job.phase + 1, phaseFrac: 0, step: 0 });
      else { warm = job.modelId; finish({ ...job, ...next }); }
    } else patch(job.id, next);
  }
  if (!busy) { clearInterval(timer); timer = undefined; }
}

const pickImage = (job: Job): [string, string] => {
  const t = job.prompt.toLowerCase(), src = useLab.getState().assets.find((a) => a.id === job.source)?.src ?? '';
  const table: [RegExp, string, string][] = [[/night|dark|evening/, /light/.test(src) ? 'lighthouse-2' : 'room-night', 'Night version'], [/room|library|interior|book/, 'room', 'Reading room'], [/chair|sofa|seat/, 'armchair', 'Armchair'], [/vase|vessel|ceramic|still life|lemon/, 'vessels', 'Three vessels'], [/stair|arch|building|plaster/, 'stairs', 'Pink stairs'], [/lighthouse|tower|harbour|harbor/, 'lighthouse', 'Lighthouse'], [/sea|ocean|water|wave/, 'sea', 'Open water'], [/dune|desert|sand/, 'dunes', 'Dunes']];
  if (job.capability === 'image.edit' && src) { const base = src.match(/samples\/([a-z]+)/)?.[1] ?? 'room'; const alt: Record<string, string> = { armchair: /yellow|mustard|side|turn/.test(t) ? 'armchair-3' : 'armchair-2', room: 'room-night', vessels: 'vessels-2', stairs: /violet|purple|paint|colou?r/.test(t) ? 'stairs-3' : 'stairs-2', lighthouse: 'lighthouse-2', dunes: 'dunes-2', sea: 'sea' }; return [alt[base] ?? 'room', 'Edited picture']; }
  const hit = table.find(([r]) => r.test(t)); if (hit) return [hit[1], hit[2]];
  const all = ['room', 'vessels', 'stairs', 'lighthouse', 'dunes', 'armchair']; return [all[job.seed % all.length]!, job.prompt.slice(0, 32) || 'Untitled'];
};
const CUTS = ['armchair', 'armchair-2', 'armchair-3', 'vessels', 'lighthouse', 'room', 'stairs'];
const cutOf = (src: string) => { const n = src.match(/samples\/([\w-]+)\.webp/)?.[1] ?? ''; return CUTS.includes(n) ? `/samples/${n}-cut.webp` : src; };
/** What the job will become, known ahead so the weave can show it arriving. */
export function preview(job: Job): string {
  const src = useLab.getState().assets.find((a) => a.id === job.source);
  if (job.kind === 'image') return job.capability === 'image.generate' || job.capability === 'image.edit' ? `/samples/${pickImage(job)[0]}.webp` : src?.src ?? '/samples/room.webp';
  if (job.kind === 'video') return '/samples/sea.webp';
  return src?.src ?? src?.poster ?? '';
}

function finish(job: Job) {
  const s = useLab.getState(), src = s.assets.find((a) => a.id === job.source), m = modelById(job.modelId)!, ms = Date.now() - (job.startedAt ?? Date.now());
  if (job.kind === 'language') { patch(job.id, { state: 'done', overall: 1, endedAt: Date.now(), vramMb: 0 }); useLab.setState((x) => ({ messages: x.messages.map((q) => (q.id === job.messageId ? { ...q, text: REPLIES.default! } : q)) })); return; }
  const base = { id: uid('a'), kind: job.kind, prompt: job.prompt, model: `${m.name}`, seed: job.seed, ms, project: job.project, agent: job.agent, createdAt: Date.now(), from: src?.id, licence: m.licence, favourite: false, tags: [], bytes: 1_700_000 } satisfies Partial<Asset>;
  const how: Record<string, string> = { 'image.edit': 'Edited', 'image.upscale': 'Upscaled', 'image.cutout': 'Cut out', 'video.generate': 'Animated', 'video.interpolate': 'Smoothed', '3d.create': 'Made 3D' };
  const [file, name] = pickImage(job); let a: Asset;
  if (job.kind === 'image') a = { ...base, name: job.capability === 'image.generate' ? name : `${src?.name ?? 'Picture'}, ${(how[job.capability] ?? 'edited').toLowerCase()}`, src: job.capability === 'image.cutout' ? cutOf(preview(job)) : preview(job), width: job.capability === 'image.upscale' ? 4096 : 1024, height: job.capability === 'image.upscale' ? 4096 : 1024, how: how[job.capability], tags: job.capability === 'image.cutout' ? ['cut-out'] : [file.split('-')[0]!] };
  else if (job.kind === 'video') a = { ...base, name: src ? `${src.name}, moving` : 'Open water, moving', src: '/samples/sea.webm', poster: '/samples/sea.webp', width: 640, height: 360, seconds: 4, how: how[job.capability], tags: ['clip'] };
  else if (job.kind === '3d') a = { ...base, name: `${src?.name ?? 'Armchair'} model`, poster: src?.src ?? '/samples/armchair.webp', how: 'Made 3D', bytes: 8_400_000, tags: ['glb'] };
  else { const k = job.capability; a = { ...base, name: k === 'audio.speak' ? 'Narration' : k === 'audio.music' ? 'Plucked loop' : 'Rain on tin', seconds: k === 'audio.speak' ? 7 : k === 'audio.music' ? 16 : 8, src: k === 'audio.speak' ? '/samples/narration.mp3' : undefined, synth: k === 'audio.music' ? 'song' : k === 'audio.effects' ? 'rain' : undefined, peaks: k === 'audio.speak' ? speechPeaks : k === 'audio.music' ? songPeaks : rainPeaks, text: k === 'audio.speak' ? ASSETS.find((z) => z.id === 'a-voice')!.text : undefined, tags: ['audio'] }; }
  patch(job.id, { state: 'done', overall: 1, endedAt: Date.now(), result: a.id, etaMs: 0, vramMb: 0 });
  useLab.setState((x) => ({ assets: [a, ...x.assets], messages: x.messages.map((q) => (q.id === job.messageId ? { ...q, assetId: a.id } : q)), agentLog: job.agent ? [{ at: Date.now(), agent: job.agent, text: `Made “${a.name}”`, state: 'ok' as const }, ...x.agentLog] : x.agentLog }));
  if (usePrefs.getState().sound) cue.done(job.kind);
}

/** Memory in use, as the title bar shows it. */
export const memory = (jobs: Job[]): { used: number; other: number; job?: Job; kind?: Kind } => { const j = jobs.find((x) => x.state === 'running'); return { used: j?.vramMb ?? 0, other: 496, job: j, kind: j?.kind }; };
export const barOf = (j: Job): BarKind => j.phases[j.phase]?.bar ?? 'exact';
export const projectName = (id: string) => PROJECTS.find((p) => p.id === id)?.name ?? id;
