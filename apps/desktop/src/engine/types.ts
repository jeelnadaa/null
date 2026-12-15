// These shapes mirror crates/core/src/types.rs. The core sends them; the window only adds addresses for files.
export type Kind = 'image' | 'video' | 'audio' | '3d' | 'language';
export type Quality = 'draft' | 'quality' | 'maximum';
export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
/** How a progress bar was measured. See SPEC §9.2. */
export type BarKind = 'exact' | 'estimated' | 'staged';
export type Licence = 'open' | 'conditional' | 'region' | 'noncommercial';

export interface Phase { id: string; label: string; ms: number; steps?: number; unit?: string; bar: BarKind }

export interface Job {
  id: string; capability: string; kind: Kind; title: string; prompt: string;
  model: string; modelId: string; project: string; agent?: string; quality: Quality; seed: number;
  state: JobState; phases: Phase[]; phase: number; step: number; phaseFrac: number; overall: number;
  createdAt: number; startedAt?: number; endedAt?: number; etaMs: number; vramMb: number;
  source?: string; result?: string; error?: string; fix?: string; messageId?: string;
  /** what is happening, when the phase name does not say it */ note?: string;
  /** what must be downloaded or installed first: "model:…" or "engine:…" */ waiting?: string;
  text?: string; output?: { segments?: Segment[]; seconds?: number; language?: string };
  /** counts up with every live picture */ preview: number;
}
export interface Segment { start: number; end: number; text: string; words?: [number, number, string][] }

export interface Asset {
  id: string; kind: Kind; name: string; file: string; mime: string; thumb?: string; width?: number; height?: number; seconds?: number;
  prompt: string; model: string; seed: number; ms: number; project: string; agent?: string; createdAt: number;
  from?: string; how?: string; licence: Licence; favourite: boolean; tags: string[]; bytes: number; text?: string; peaks?: number[]; /** how it was made: task, model, settings */ recipe?: { capability?: string; model?: string; params?: Record<string, unknown> }; deletedAt?: number;
  /** added by the window: where the file and its small picture are */ src: string; poster?: string;
}

export interface Message { id: string; thread: string; who: 'you' | 'lab'; text: string; at: number; attach?: string; jobId?: string; assetId?: string }
export interface Thread { id: string; title: string; project: string; at: number }
export interface Project { id: string; name: string; commercial: boolean }

/** One measured job, with names instead of ids, as the Statistics screen reads it. */
export interface Run {
  at: number; kind: Kind; capability: string; model: string; project: string; source: string; quality: 'Draft' | 'Quality' | 'Maximum';
  size: string; status: 'Finished' | 'Failed' | 'Cancelled'; cause?: string; total: number; wait: number; load: number; work: number; save: number; vram: number; ram: number; wh: number; kept: boolean; from: Kind | 'text';
  /** milliseconds per stage */ phases?: [string, number][];
}

export interface Gpu { vendor: string; name: string; vramMb: number; usedMb: number; driver: string; temp?: number; power?: number; powerLimit?: number; load?: number; hot: boolean }
export interface Check { id: string; ok: boolean; title: string; detail: string; fix: string[] }
export interface System {
  gpus: Gpu[]; verdict: { level: 'ready' | 'limited' | 'none'; title: string; detail: string; checks: Check[]; backend: string };
  memory: { totalMb: number; freeMb: number; pageMb: number }; disk: { free: number; total: number }; home: string; version: string; port: number; os: string; battery: boolean;
}
export interface Engine { id: string; name: string; does: string; licence: string; source: string; version: string; state: 'none' | 'installing' | 'ready' | 'old' | 'failed'; label: string; frac: number; size: number; error?: string }

export type Rule = 'allow' | 'ask' | 'never';
export interface Agent { id: string; name: string; project: string; hasKey: boolean; rules: Record<string, Rule>; folders: string[]; origins: string[]; jobs: number; minutes: number; gb: number; usedMinutes: number; createdAt: number; seenAt?: number; off: boolean }
export interface Approval { id: string; agent: string; agentId: string; tool: string; summary: string; detail: string; at: number }
export interface AgentLog { at: number; agent: string; agentId: string; text: string; state: 'ok' | 'wait' | 'no' }

/** One step. `prompt` is its own words: {prompt} is what the run started with, {text} the newest text an earlier step wrote. */
export interface Step { id: number; cap: string; ask?: boolean; prompt?: string; /** none: the best that is ready */ model?: string; params?: Record<string, unknown> }
/** What starts a pipeline without a click: each new file in a folder, a time each day, or every hour. */
export interface Trigger { kind: 'folder' | 'daily' | 'hourly'; folder: string; at: string; prompt: string; project: string; on: boolean }
/** `from` is the kind of file a run starts from, for pipelines that work on something that exists. */
export interface Pipeline { id: string; name: string; what: string; from?: Kind; example?: string; steps: Step[]; trigger?: Trigger }
export interface PipelineRun { id: string; pipe: string; name: string; i: number; job: string | null; results: Record<number, string>; texts?: Record<number, string>; start?: string | null; hold: boolean; state: 'going' | 'done' | 'stopped' }

export type Level = 'exact' | 'clean' | 'polished';
export interface DictationSettings { level: Level; language: string; words: string[]; snippets: [string, string][]; styles: Record<string, Level>; history: boolean; microphone?: string | null }
export interface Said { id: string; at: number; text: string; raw: string; app: string; words: number; seconds: number }
