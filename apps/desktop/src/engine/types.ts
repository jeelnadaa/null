export type Kind = 'image' | 'video' | 'audio' | '3d' | 'language';
export type Quality = 'draft' | 'quality' | 'maximum';
export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
/** How a progress bar was measured. See SPEC §9.2. */
export type BarKind = 'exact' | 'estimated' | 'staged';

export interface Phase { id: string; label: string; ms: number; steps?: number; unit?: string; bar: BarKind }

export interface Job {
  id: string; capability: string; kind: Kind; title: string; prompt: string;
  model: string; modelId: string; project: string; agent?: string; quality: Quality; seed: number;
  state: JobState; phases: Phase[]; phase: number; step: number; phaseFrac: number; overall: number;
  createdAt: number; startedAt?: number; endedAt?: number; etaMs: number; vramMb: number;
  source?: string; result?: string; error?: string; fix?: string; messageId?: string;
}

export interface Asset {
  id: string; kind: Kind; name: string; src?: string; poster?: string; width?: number; height?: number; seconds?: number;
  prompt: string; model: string; seed: number; ms: number; project: string; agent?: string; createdAt: number;
  from?: string; how?: string; licence: 'open' | 'conditional' | 'region' | 'noncommercial'; favourite: boolean; tags: string[]; bytes: number; text?: string; peaks?: number[]; synth?: 'song' | 'rain';
}

export interface Message { id: string; thread: string; who: 'you' | 'lab'; text: string; at: number; attach?: string; jobId?: string; assetId?: string }
export interface Thread { id: string; title: string; project: string; at: number }
export interface Project { id: string; name: string; commercial: boolean }

/** Every engine event the interface understands. The real core sends the same shape over SSE. */
export interface LabEvent { job: string; phase: string; step: number; steps: number; kind: BarKind; overall: number; eta_ms: number; vram_mb: number }
