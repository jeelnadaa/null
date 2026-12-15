import { create } from 'zustand';
import { useUi } from '../ui/nav';
import { capability, labelOf, modelById, MODELS, FILE_SIZES } from './catalog';
import { address, call, hear, link, Refused } from './link';
import { usePrefs } from './prefs';
import { cue } from './sound';
import type { Agent, AgentLog, Approval, Asset, DictationSettings, Engine, Gpu, Job, Kind, Message, Pipeline, PipelineRun, Project, Quality, Rule, Run, Said, System, Thread } from './types';

export interface Toast { id: string; title: string; body?: string; kind?: Kind; action?: { label: string; run: () => void }; tone?: 'bad' }
export interface Download { done: number; checked: number; state: 'queued' | 'downloading' | 'paused' | 'checking' | 'failed'; error?: string }
interface Files { files: Record<string, { s: string; d: number; c: number; e?: string }>; queue: string[]; bps: number; left: number; options: { parallel: number; limitMBps: number }; signedIn: boolean; root: string }
export interface Dictated { state: 'starting' | 'listening' | 'cleaning' | 'done' | 'failed' | 'cancelled'; text: string; sure: string; raw?: string; error?: string; device?: string; forApp?: boolean; typed?: boolean }

interface Lab {
  /** loading, ready, lost, or why the core could not be reached */
  link: 'loading' | 'ready' | 'lost' | 'failed'; problem: string;
  project: string; projects: Project[]; thread: string; threads: Thread[]; messages: Message[]; assets: Asset[]; jobs: Job[]; runs: Run[]; toasts: Toast[];
  downloads: Record<string, Download>; ready: Set<string>; speed: number; toGo: number; limit: { parallel: number; limitMBps: number }; root: string; engines: Engine[];
  approvals: Approval[]; agents: Agent[]; agentLog: AgentLog[]; pipelines: Pipeline[]; pipelineRuns: PipelineRun[]; /** what the core says is still wrong with each pipeline */ pipeProblems: Record<string, string>;
  dictation: DictationSettings; dictationNeeds: string[]; said: Said[]; heard: Dictated | null; loud: number;
  system: System | null; gpu: Gpu | null; ram: { usedMb: number; totalMb: number } | null; attached: string | null;

  setProject: (id: string) => void; saveProject: (p: Partial<Project>) => Promise<Project | undefined>; dropProject: (id: string) => void;
  openThread: (id: string) => void; newThread: () => void; renameThread: (id: string, title: string) => void; dropThread: (id: string) => void; attach: (id: string | null) => void;
  send: (text: string, o: { quality: Quality; capability: string; source?: string; fetch?: boolean; params?: Record<string, unknown>; model?: string }) => Promise<boolean>;
  cancel: (id: string) => void; retry: (id: string, quality?: Quality) => void; moveUp: (id: string) => void;
  favourite: (id: string) => void; rename: (id: string, name: string) => void; remove: (id: string) => void; bring: (files: FileList | File[]) => Promise<Asset[]>;
  toast: (t: Omit<Toast, 'id'>) => void; dismiss: (id: string) => void;
  answer: (id: string, yes: boolean) => void; changeAgent: (id: string, c: Partial<Pick<Agent, 'project' | 'folders' | 'origins' | 'jobs' | 'minutes' | 'gb' | 'off'>> & { rules?: Record<string, Rule> }) => void; dropAgent: (id: string) => void;
  download: (id: string) => void; pauseDownload: (id: string) => void; deleteModel: (id: string) => Promise<void>; setLimit: (o: { parallel: number; limitMBps: number }) => void; installEngine: (id: string) => void;
  savePipeline: (p: Pipeline) => void; dropPipeline: (id: string) => void; runPipeline: (id: string, prompt: string, source?: string) => Promise<boolean>; steerPipeline: (run: string, how: 'continue' | 'again' | 'stop') => void;
  setDictation: (s: Partial<DictationSettings>) => void; dictate: (how: 'start' | 'finish' | 'cancel') => void; forgetSaid: (id?: string) => void;
  checkSystem: () => Promise<void>;
}

let n = 0;
const uid = (p: string) => `${p}-${(++n).toString(36)}`;
/** Runs a request and says what went wrong, if something did. */
const tried = async <T>(p: Promise<T>): Promise<T | undefined> => { try { return await p; } catch (e) { useLab.getState().toast({ title: e instanceof Refused ? e.message : 'The core did not answer', body: e instanceof Refused ? undefined : 'Try again. If it stays like this, restart null.', tone: 'bad' }); return undefined; } };
const id = encodeURIComponent;

const EMPTY: DictationSettings = { level: 'clean', language: '', words: [], snippets: [], styles: {}, history: true };

export const useLab = create<Lab>((set, get) => ({
  link: 'loading', problem: '', project: '', projects: [], thread: '', threads: [], messages: [], assets: [], jobs: [], runs: [], toasts: [], downloads: {}, ready: new Set(), speed: 0, toGo: 0, limit: { parallel: 2, limitMBps: 0 }, root: '', engines: [],
  approvals: [], agents: [], agentLog: [], pipelines: [], pipelineRuns: [], pipeProblems: {}, dictation: EMPTY, dictationNeeds: [], said: [], heard: null, loud: 0, system: null, gpu: null, ram: null, attached: null,

  setProject: (project) => { set({ project, thread: get().threads.find((x) => x.project === project)?.id ?? '', attached: null }); void tried(call('PUT', 'settings/project', project)); },
  saveProject: (p) => tried(call<Project>('POST', 'projects', { id: '', name: '', commercial: false, ...p })),
  dropProject: (x) => void tried(call('DELETE', `projects/${id(x)}`)),
  openThread: (thread) => set({ thread, attached: null }),
  // an empty conversation is only saved once something is said in it
  newThread: () => set({ thread: '', attached: null }),
  renameThread: (x, title) => void tried(call('PUT', `threads/${id(x)}`, { title })),
  dropThread: (x) => void tried(call('DELETE', `threads/${id(x)}`)),
  attach: (attached) => set({ attached }),

  send: async (text, o) => {
    const s = get(), source = o.source ?? s.attached ?? undefined;
    let thread = s.thread;
    if (!thread) { const t = await tried(call<Thread>('POST', 'threads', { project: s.project })); if (!t) return false; thread = t.id; upThread(t); set({ thread }); }
    const job = await tried(call<Job>('POST', 'send', { thread, capability: o.capability, prompt: text, quality: o.quality, source, fetch: o.fetch ?? false, params: o.params ?? {}, model: o.model }));
    if (!job) return false;
    // the job may have started before this answer arrived, and then the newer news counts
    if (!get().jobs.some((j) => j.id === job.id)) upJob(job);
    set({ attached: null }); return true;
  },
  cancel: (x) => void tried(call('DELETE', `jobs/${id(x)}`)),
  retry: (x, quality) => void tried(call<Job>('POST', `jobs/${id(x)}/retry`, { quality, fetch: true })),
  moveUp: (x) => void tried(call('POST', `jobs/${id(x)}/first`)),

  favourite: (x) => { const a = get().assets.find((y) => y.id === x); if (a) void tried(call('PUT', `assets/${id(x)}`, { favourite: !a.favourite })); },
  rename: (x, name) => void tried(call('PUT', `assets/${id(x)}`, { name })),
  remove: (x) => { const a = get().assets.find((y) => y.id === x); if (a) void tried(call('DELETE', `assets/${id(x)}`)).then((ok) => ok && get().toast({ title: `${a.name} moved to the bin`, body: 'It stays there for 30 days.', action: { label: 'Undo', run: () => void tried(call('POST', `assets/${id(x)}/restore`)) } })); },
  bring: async (files) => { const f = new FormData(); f.append('project', get().project); for (const x of files) f.append('file', x, x.name); const r = await tried(call<{ assets: Asset[] }>('POST', 'assets', f)); r?.assets.forEach(upAsset); return r?.assets ?? []; },

  toast: (t) => { const x = uid('n'); set((s) => ({ toasts: [...s.toasts.slice(-2), { ...t, id: x }] })); setTimeout(() => get().dismiss(x), t.action || t.tone ? 9000 : 5000); },
  dismiss: (x) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== x) })),

  answer: (x, yes) => { set((s) => ({ approvals: s.approvals.filter((a) => a.id !== x) })); void tried(call('POST', `approvals/${id(x)}`, { yes })); },
  changeAgent: (x, c) => void tried(call('PUT', `agents/${id(x)}`, c)),
  dropAgent: (x) => void tried(call('DELETE', `agents/${id(x)}`)),

  download: (x) => void tried(call('POST', `models/${id(x)}/download`)),
  pauseDownload: (x) => void tried(call('POST', `models/${id(x)}/pause`)),
  deleteModel: async (x) => { if (await tried(call('POST', `models/${id(x)}/delete`))) get().toast({ title: `${modelById(x)?.name} deleted`, kind: modelById(x)?.type }); },
  setLimit: (limit) => { set({ limit }); void tried(call('PUT', 'downloads', limit)); },
  installEngine: (x) => void tried(call('POST', `engines/${id(x)}/install`)),

  savePipeline: (p) => {
    set((s) => ({ pipelines: s.pipelines.some((x) => x.id === p.id) ? s.pipelines.map((x) => (x.id === p.id ? p : x)) : [...s.pipelines, p] }));
    // the core says what is still missing; a start that cannot work comes back switched off
    soon(`pipe-${p.id}`, () => void tried(call<{ problem: string | null; pipeline: Pipeline }>('POST', 'pipelines', p)).then((r) => { if (r) set((s) => ({ pipeProblems: { ...s.pipeProblems, [p.id]: r.problem ?? '' }, pipelines: s.pipelines.map((x) => (x.id === p.id && Boolean(x.trigger?.on) !== Boolean(r.pipeline.trigger?.on) ? { ...x, trigger: r.pipeline.trigger } : x)) })); }));
  },
  dropPipeline: (x) => void tried(call('DELETE', `pipelines/${id(x)}`)),
  runPipeline: async (x, prompt, source) => Boolean(await tried(call('POST', `pipelines/${id(x)}/run`, { prompt, project: get().project, source }))),
  steerPipeline: (x, how) => void tried(call('POST', `pipeline-runs/${id(x)}/${how}`)),

  setDictation: (c) => { const dictation = { ...get().dictation, ...c }; set({ dictation }); soon('dictation', () => void tried(call('PUT', 'dictation', dictation))); },
  dictate: (how) => { if (how === 'start') set({ heard: { state: 'starting', text: '', sure: '' } }); void tried(call('POST', `dictation/${how}`)).then((ok) => { if (!ok && how === 'start') useUi.getState().set({ dictating: false }); }); },
  forgetSaid: (x) => { set((s) => ({ said: x ? s.said.filter((y) => y.id !== x) : [] })); void tried(call('DELETE', `dictation/history${x ? `?id=${id(x)}` : ''}`)); },
  checkSystem: async () => { const system = await tried(call<System>('GET', 'system')); if (system) set({ system }); },
}));

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Waits for a pause in typing before saving. */
const soon = (k: string, f: () => void) => { clearTimeout(timers.get(k)); timers.set(k, setTimeout(f, 400)); };

// ------------------------------------------------------------------ what the core says
const { setState, getState } = useLab;
const put = <T extends { id: string }>(list: T[], x: T, front = false): T[] => (list.some((y) => y.id === x.id) ? list.map((y) => (y.id === x.id ? x : y)) : front ? [x, ...list] : [...list, x]);
const dress = (a: Asset): Asset => ({ ...a, src: address(`assets/${a.id}/file`), poster: a.thumb ? address(`assets/${a.id}/thumb`) : undefined });
const upAsset = (a: Asset) => setState((s) => ({ assets: a.deletedAt ? s.assets.filter((x) => x.id !== a.id) : put(s.assets, dress(a), true).sort((x, y) => y.createdAt - x.createdAt) }));
const upJob = (j: Job) => setState((s) => ({ jobs: put(s.jobs, j) }));
const upThread = (t: Thread) => setState((s) => ({ threads: put(s.threads, t, true).sort((a, b) => b.at - a.at) }));

type RawRun = Omit<Run, 'quality' | 'status'> & { quality: string; status: string };
const CAUSE: Record<string, Run['status']> = { done: 'Finished', failed: 'Failed', cancelled: 'Cancelled' };
const named = (r: RawRun, projects: Project[]): Run => ({ ...r, capability: labelOf(r.capability), model: modelById(r.model)?.name ?? r.model, project: projects.find((p) => p.id === r.project)?.name ?? 'Deleted project', quality: (r.quality[0]!.toUpperCase() + r.quality.slice(1)) as Run['quality'], status: CAUSE[r.status] ?? 'Failed' });

function files(f: Files) {
  const ready = new Set<string>(), downloads: Record<string, Download> = {};
  for (const m of MODELS) {
    const all = m.files.map((x) => ({ size: FILE_SIZES[x]?.size ?? 0, ...(f.files[x] ?? { s: 'none', d: 0, c: 0 }) }));
    if (all.every((x) => x.s === 'ready')) { ready.add(m.id); continue; }
    const wanted = f.queue.includes(m.id), failed = all.find((x) => x.s === 'failed'), started = all.some((x) => x.s !== 'ready' && x.d > 0);
    // a shared file that happens to be here does not make this model a paused download
    if (!wanted && !failed && !started) continue;
    const open = all.filter((x) => x.s !== 'ready');
    downloads[m.id] = { done: all.reduce((t, x) => t + (x.s === 'ready' ? x.size : x.d), 0), checked: open.reduce((t, x) => t + x.c, 0), state: failed ? 'failed' : !wanted ? 'paused' : open.every((x) => x.s === 'checking') ? 'checking' : open.some((x) => x.s === 'downloading' || x.s === 'checking') ? 'downloading' : 'queued', error: failed?.e ?? open.find((x) => x.e)?.e };
  }
  return { ready, downloads, speed: f.bps, toGo: f.left, limit: f.options, root: f.root };
}

type State = Omit<Pick<Lab, 'projects' | 'threads' | 'messages' | 'assets' | 'jobs' | 'engines' | 'agents' | 'approvals' | 'agentLog' | 'pipelines' | 'pipelineRuns' | 'dictation' | 'dictationNeeds' | 'said' | 'system'>, never> & { project: string | null; downloads: Files };
async function load() {
  const [s, r] = await Promise.all([call<State>('GET', 'state'), call<{ runs: RawRun[] }>('GET', 'runs')]);
  const was = getState(), project = s.projects.some((p) => p.id === (was.project || s.project)) ? was.project || s.project! : s.projects[0]!.id;
  setState({ ...s, ...files(s.downloads), assets: s.assets.map(dress), project, thread: was.thread || s.threads.find((t) => t.project === project)?.id || '', runs: r.runs.map((x) => named(x, s.projects)), gpu: s.system?.gpus[0] ?? null, ram: s.system ? { usedMb: s.system.memory.totalMb - s.system.memory.freeMb, totalMb: s.system.memory.totalMb } : null, link: 'ready' });
}

// words arrive faster than the screen changes, so they are added once per frame
const words = new Map<string, string>(); let frame = 0;
const write = () => { frame = 0; const all = new Map(words); words.clear(); setState((s) => ({ jobs: s.jobs.map((j) => (all.has(j.id) ? { ...j, text: (j.text ?? '') + all.get(j.id)! } : j)) })); };

const ON: Record<string, (d: never) => void> = {
  reload: () => void load().catch(() => {}),
  job: (j: Job) => { const was = getState().jobs.find((x) => x.id === j.id); upJob(j); if (was?.state !== j.state) changed(j, was); },
  progress: (p: { id: string; phase: number; step: number; steps: number; phaseFrac: number; overall: number; etaMs: number; vramMb: number; preview: number; note?: string }) => setState((s) => ({ jobs: s.jobs.map((j) => (j.id === p.id ? { ...j, ...p, phases: j.phases.map((x, i) => (i === p.phase ? { ...x, steps: p.steps || undefined } : x)) } as Job : j)) })),
  order: (ids: string[]) => setState((s) => { const q = ids.map((x) => s.jobs.find((j) => j.id === x)).filter(Boolean) as Job[]; return { jobs: [...s.jobs.filter((j) => !ids.includes(j.id)), ...q] }; }),
  text: (t: { job: string; text: string }) => { words.set(t.job, (words.get(t.job) ?? '') + t.text); frame ||= requestAnimationFrame(write); },
  asset: upAsset,
  gone: (g: { id: string }) => setState((s) => ({ assets: s.assets.filter((a) => a.id !== g.id) })),
  message: (m: Message) => setState((s) => ({ messages: put(s.messages, m) })),
  unsaid: (m: { id: string }) => setState((s) => ({ messages: s.messages.filter((x) => x.id !== m.id) })),
  thread: upThread,
  thread_gone: (t: { id: string }) => setState((s) => ({ threads: s.threads.filter((x) => x.id !== t.id), messages: s.messages.filter((m) => m.thread !== t.id), thread: s.thread === t.id ? '' : s.thread })),
  project: (p: Project) => setState((s) => ({ projects: put(s.projects, p) })),
  project_gone: (p: { id: string }) => setState((s) => { const projects = s.projects.filter((x) => x.id !== p.id); return { projects, project: s.project === p.id ? projects[0]!.id : s.project }; }),
  downloads: (f: Files) => setState((s) => { const x = files(f), same = x.ready.size === s.ready.size && [...x.ready].every((m) => s.ready.has(m)); return same ? { ...x, ready: s.ready } : x; }),
  ready: (m: { model: string; name: string }) => getState().toast({ title: `${m.name} is ready`, kind: modelById(m.model)?.type }),
  engine: (e: Engine) => { const was = getState().engines.find((x) => x.id === e.id); setState((s) => ({ engines: put(s.engines, e) })); if (was?.state === 'installing' && e.state === 'ready') { getState().toast({ title: `${e.name} is installed` }); void needs(); } if (was?.state === 'installing' && e.state === 'failed') getState().toast({ title: `${e.name} could not be installed`, body: e.error, tone: 'bad' }); },
  gpu: (gpu: Gpu) => setState({ gpu }),
  ram: (ram: { usedMb: number; totalMb: number }) => setState({ ram }),
  system: (system: System) => setState({ system, gpu: system.gpus[0] ?? null }),
  run: (r: RawRun) => setState((s) => ({ runs: [...s.runs, named({ ...r, kept: r.status === 'done' }, s.projects)] })),
  agent: (a: Agent) => setState((s) => ({ agents: put(s.agents, a) })),
  agent_gone: (a: { id: string }) => setState((s) => ({ agents: s.agents.filter((x) => x.id !== a.id) })),
  agent_log: (l: AgentLog) => setState((s) => ({ agentLog: [l, ...s.agentLog].slice(0, 300) })),
  approval: (a: Approval) => { setState((s) => ({ approvals: put(s.approvals, a) })); if (usePrefs.getState().sound) cue.alert(); getState().toast({ title: `${a.agent} is asking`, body: a.summary, action: { label: 'Answer', run: () => useUi.getState().go('agents') } }); },
  answered: (a: { id: string }) => setState((s) => ({ approvals: s.approvals.filter((x) => x.id !== a.id) })),
  pipeline: (p: Pipeline) => { if (!timers.has(`pipe-${p.id}`)) setState((s) => ({ pipelines: put(s.pipelines, p) })); },
  pipeline_gone: (p: { id: string }) => setState((s) => ({ pipelines: s.pipelines.filter((x) => x.id !== p.id) })),
  pipeline_run: (r: PipelineRun) => { const was = getState().pipelineRuns.find((x) => x.id === r.id); setState((s) => ({ pipelineRuns: put(s.pipelineRuns.filter((x) => x.id === r.id || x.pipe !== r.pipe), r) })); if (was?.state === 'going' && r.state === 'done') { const last = Object.values(r.results).at(-1); getState().toast({ title: `${r.name} is finished`, action: last ? { label: 'Open the result', run: () => useUi.getState().set({ viewing: last }) } : undefined }); } },
  toast: (t: Omit<Toast, 'id'>) => getState().toast(t),
  dictation: (d: Partial<Dictated> & { said?: Said }) => {
    setState((s) => ({ heard: { ...(d.state === 'starting' || !s.heard ? { text: '', sure: '' } : s.heard), ...d } as Dictated, said: d.said && s.dictation.history ? [d.said, ...s.said] : s.said }));
    const ui = useUi.getState(); if (d.state === 'starting' || d.state === 'listening') ui.set({ dictating: true }); if (d.state === 'cancelled') ui.set({ dictating: false });
  },
  dictation_settings: (dictation: DictationSettings) => { if (!timers.has('dictation')) setState({ dictation }); },
  voice: (loud: number) => setState({ loud }),
};
async function needs() { const d = await call<{ needs: string[] }>('GET', 'dictation').catch(() => null); if (d) setState({ dictationNeeds: d.needs }); }

/** A job started, ended or failed: sounds and messages belong to the window. */
function changed(j: Job, was?: Job) {
  const sound = usePrefs.getState().sound, lab = getState();
  if (j.state === 'running' && sound) cue.pluck(j.kind);
  if (j.state === 'done' && was) { if (sound) cue.done(j.kind); if (document.hidden || useUi.getState().screen !== 'chat') lab.toast({ title: `${j.title} is finished`, kind: j.kind, action: j.result ? { label: 'Open', run: () => useUi.getState().set({ viewing: j.result! }) } : undefined }); }
  if (j.state === 'failed' && was) { if (sound) cue.alert(); lab.toast({ title: j.error ?? 'A job failed', body: j.fix, tone: 'bad' }); }
}

/** Connects, loads everything once, and listens from then on. */
export async function start() {
  setState({ link: 'loading', problem: '' });
  try {
    await link(); await load();
    // errors in the window go to null's log, where they can be found later
    addEventListener('error', (e) => void call('POST', 'log', { text: `${e.message} at ${e.filename}:${e.lineno}` }).catch(() => {}));
    addEventListener('unhandledrejection', (e) => void call('POST', 'log', { text: String(e.reason).slice(0, 400) }).catch(() => {}));
    hear((t, d) => ON[t]?.(d), Object.keys(ON), (gone) => setState((s) => ({ link: gone ? 'lost' : s.link === 'lost' ? 'ready' : s.link })));
  } catch (e) { setState({ link: 'failed', problem: e instanceof Error ? e.message : String(e) }); }
}

// ------------------------------------------------------------------ small readings used by several screens
/** The live picture of a running job, or what it starts from until there is one. */
export const preview = (job: Job): string | undefined => { const from = getState().assets.find((a) => a.id === job.source); return job.preview > 0 && job.state === 'running' && job.kind !== '3d' ? address(`jobs/${job.id}/preview?n=${job.preview}`) : from?.poster ?? (from?.kind === 'image' ? from.src : undefined); };
/** Graphics memory as the title bar shows it, in MB. While a job runs, what it did not bring belongs to other apps. */
export const memory = (s: Pick<Lab, 'jobs' | 'gpu'>): { used: number; other: number; total: number; job?: Job; kind?: Kind } => { const job = s.jobs.find((x) => x.state === 'running'), all = s.gpu?.usedMb ?? 0, other = Math.min(all, 500); return { used: job ? all - other : 0, other: job ? other : all, total: s.gpu?.vramMb || 8192, job, kind: job?.kind }; };
export const projectName = (x: string) => getState().projects.find((p) => p.id === x)?.name ?? x;
export const kindOf = (cap: string): Kind => capability(cap)?.kind ?? 'image';
/** How long this usually takes here, once it has been done a few times. */
export const learned = (cap: string, model: string, q: Quality) => { const l = labelOf(cap), m = modelById(model)?.name, t = getState().runs.filter((r) => r.capability === l && r.model === m && r.quality.toLowerCase() === q && r.status === 'Finished').slice(-9).map((r) => r.total - (r.phases ?? []).filter(([id]) => id === 'start').reduce((n, [, ms]) => n + ms / 1000, 0)).sort((a, b) => a - b); return t.length > 1 ? t[Math.floor(t.length / 2)]! * 1000 : undefined; };
