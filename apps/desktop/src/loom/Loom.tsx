import { useEffect, useRef, useState } from 'react';
import { capability, modelById } from '../engine/catalog';
import { usePrefs } from '../engine/prefs';
import { cue } from '../engine/sound';
import { preview, useLab } from '../engine/store';
import type { Asset, Job } from '../engine/types';
import { report } from '../weave/clothgl';
import { Cloth, loadImage } from '../weave/Cloth';
import { useTheme } from '../weave/theme';
import { LoomScene, type LoomState } from './scene';

/** The sound is unknown until it is made, so the threads stand evenly. */
const EVEN = Array.from({ length: 180 }, (_, i) => 0.42 + 0.1 * Math.sin(i * 0.9));

function stateOf(job: Job | undefined, shown: Asset | undefined, playing: boolean): Partial<LoomState> {
  if (job && (job.state === 'running' || job.state === 'done')) {
    const p = job.phases[job.phase]!, n = p.steps ?? 12, at = job.phaseFrac * n, step = Math.min(n - 1, Math.floor(at)), unit = p.unit;
    const order = ['points', 'surface', 'material', 'bake', 'save'], s3 = order.indexOf(p.id);
    const phase = job.state === 'done' || ['save', 'decode'].includes(p.id) ? 'done' : p.id === 'load' || p.id === 'read' ? 'load' : 'work';
    return { kind: job.kind, phase: job.kind === '3d' && phase === 'done' && job.state !== 'done' ? 'work' : phase, memory: job.vramMb / (useLab.getState().gpu?.vramMb || 8192), step, steps: n, frac: at - step, mode: unit === 'frames' ? 'frames' : unit === 'tiles' ? 'tiles' : 'thread', stage3d: job.kind === '3d' && s3 >= 0 ? Math.min(3, s3 + job.phaseFrac) : 0, aspect: job.kind === 'video' ? 16 / 9 : 1, peaks: job.kind === 'audio' ? EVEN : null, playing };
  }
  if (shown) return { kind: shown.kind, phase: 'done', memory: 0, step: 0, steps: 1, frac: 1, mode: 'thread', stage3d: 3, aspect: (shown.width ?? 1) / (shown.height ?? 1), peaks: shown.peaks ?? null, playing };
  return { kind: null, phase: 'idle', memory: 0, playing: false };
}

/** The 3D loom. With 3D switched off or unavailable, the same information stays in the text and bars around it. */
export function Loom({ job, shown, playing = false, picture }: { job?: Job; shown?: Asset; playing?: boolean; picture?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), scene = useRef<LoomScene | null>(null), t = useTheme(), ambient = usePrefs((p) => p.ambient), [failed, setFailed] = useState(false);
  useEffect(() => {
    const c = ref.current!; let s: LoomScene; try { s = new LoomScene(c); } catch { setFailed(true); report('The loom has no 3D surface, so it shows flat cloth.'); return; }
    // the system may take the surface away: then the loom becomes flat cloth, which needs none
    c.addEventListener('webglcontextlost', () => { setFailed(true); report('The loom lost its 3D surface and shows flat cloth.'); }, { once: true });
    scene.current = s; if (import.meta.env.DEV) (window as unknown as { __loom: LoomScene }).__loom = s;
    let last = 0; s.onPluck = () => { const now = performance.now(); if (usePrefs.getState().sound && now - last > 70) { last = now; cue.pluck((['image', 'video', 'audio', '3d', 'language'] as const)[Math.floor(Math.random() * 5)]!, 0.035); } };
    const ro = new ResizeObserver(([e]) => s.resize(e!.contentRect.width, e!.contentRect.height)); ro.observe(c.parentElement!);
    const vis = () => (document.hidden ? s.stop() : s.wake()); document.addEventListener('visibilitychange', vis);
    return () => { ro.disconnect(); document.removeEventListener('visibilitychange', vis); s.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { const s = scene.current; if (!s) return; s.motion = t.motion; s.ambient = ambient; s.theme(t.dyes, t.ink, t.ground, t.draft, t.dark); }, [t.key, t.motion, ambient]);
  const src = picture ?? (job && ['image', 'video'].includes(job.kind) ? preview(job) : shown?.kind === 'image' ? shown.src : shown?.poster);
  useEffect(() => { let on = true; if (src) loadImage(src).then((i) => on && scene.current?.set({ image: i })).catch(() => {}); else scene.current?.set({ image: null }); return () => { on = false; }; }, [src]);
  const key = job ? `${job.id}${job.state}${job.phase}${job.phaseFrac}` : shown?.id ?? 'idle';
  useEffect(() => { scene.current?.set(stateOf(job, shown, playing)); }, [key, playing]);
  const move = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); scene.current?.pointer(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, true); };
  const what = job ? `${capability(job.capability)?.label} with ${modelById(job.modelId)?.name}, shown on the loom` : shown ? `${shown.name}, shown on the loom` : 'The loom is at rest';
  return <div className="loom" onPointerMove={move} onPointerLeave={() => scene.current?.pointer(0, 0, false)}>{failed ? <Cloth job={job} kind={job?.kind ?? shown?.kind ?? 'image'} src={src} threads={110} /> : <canvas ref={ref} role="img" aria-label={what} />}</div>;
}
