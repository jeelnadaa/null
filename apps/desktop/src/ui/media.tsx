import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { audioContext } from '../engine/sound';
import { useLab } from '../engine/store';
import type { Asset } from '../engine/types';
import { KIND_ORDER } from '../weave/colour';
import { useTheme } from '../weave/theme';
import { IconButton } from './kit';

// ------------------------------------------------------------------ one audio player for the whole app; starting one sound stops the last
interface Player { id: string | null; t: number; dur: number; play: (a: Asset, from?: number) => Promise<void>; stop: () => void }
let node: AudioBufferSourceNode | null = null, started = 0, raf = 0;
const decoded = new Map<string, Promise<AudioBuffer>>();
const bufferOf = (a: Asset) => decoded.get(a.file) ?? (decoded.set(a.file, fetch(a.src).then((r) => r.arrayBuffer()).then((b) => audioContext().decodeAudioData(b))), decoded.get(a.file)!);
export const usePlayer = create<Player>((set, get) => ({
  id: null, t: 0, dur: 1,
  play: async (a, from = 0) => {
    get().stop(); const c = audioContext(), buf = await bufferOf(a); node = c.createBufferSource(); node.buffer = buf; node.connect(c.destination); node.start(0, from); started = c.currentTime - from; const me = node;
    set({ id: a.id, t: from, dur: buf.duration }); const tick = () => { if (node !== me) return; const t = c.currentTime - started; if (t >= buf.duration) { get().stop(); return; } set({ t }); raf = requestAnimationFrame(tick); }; tick();
  },
  stop: () => { cancelAnimationFrame(raf); try { node?.stop(); } catch { /* already ended */ } node = null; set({ id: null, t: 0 }); },
}));

/** A waveform drawn as threads. Sounding threads vibrate. Click or use the arrow keys to move. */
export function Wave({ asset, height = 96, reveal = 1, compact }: { asset: Pick<Asset, 'id' | 'peaks' | 'seconds' | 'name'> & Partial<Asset>; height?: number; reveal?: number; compact?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), t = useTheme(), p = usePlayer(), on = p.id === asset.id, full = asset as Asset, dye = t.dyes[KIND_ORDER.indexOf('audio')]!;
  useEffect(() => {
    const c = ref.current!, d = devicePixelRatio || 1, w = c.clientWidth, h = height; if (!w) return; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = h * d; }
    const g = c.getContext('2d')!, peaks = asset.peaks ?? [], n = Math.min(peaks.length, Math.floor(w / 4)), at = on ? p.t / p.dur : 0; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { const f = i / n, v = peaks[Math.floor(f * peaks.length)]!, x = (i + 0.5) * (w / n), near = on && t.motion !== 'still' ? Math.max(0, 1 - Math.abs(f - at) * 26) : 0, bend = near * 2.6 * Math.sin(performance.now() / 14 + i); g.globalAlpha = 0.28; g.strokeStyle = t.ink; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + bend, h / 2, x, h); g.stroke(); if (f > reveal) continue; const len = h * 0.94 * v; g.globalAlpha = !on || f <= at ? 1 : 0.5; g.strokeStyle = dye; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x, (h - len) / 2); g.quadraticCurveTo(x + bend * 1.4, h / 2, x, (h + len) / 2); g.stroke(); }
    if (on) { g.globalAlpha = 1; g.fillStyle = t.ink; g.fillRect(at * w - 0.75, 0, 1.5, h); }
  }, [on && p.t, t.key, reveal, height, asset.id]);
  const seek = (f: number) => { void p.play(full, Math.max(0, Math.min(0.98, f)) * (asset.seconds ?? p.dur)); };
  return <div className="wave k-audio"><canvas ref={ref} style={{ height, width: '100%' }} tabIndex={compact ? -1 : 0} role="slider" aria-label={`Position in ${asset.name}`} aria-valuemin={0} aria-valuemax={Math.round(asset.seconds ?? 0)} aria-valuenow={on ? Math.round(p.t) : 0} onClick={(e) => { if (compact) return; const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width); }} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); seek(((on ? p.t : 0) + d) / (asset.seconds ?? 1)); } if (e.key === ' ') { e.preventDefault(); if (on) p.stop(); else seek(0); } }} /></div>;
}
export function PlayButton({ asset }: { asset: Asset }) { const p = usePlayer(), on = p.id === asset.id; return <IconButton label={on ? 'Stop' : `Play ${asset.name}`} icon={on ? 'stop' : 'play'} onClick={() => (on ? p.stop() : void p.play(asset))} />; }

/** What is said. Once a recording has been written down, words light up as they are said, and a click plays from there. */
export function Words({ asset }: { asset: Asset }) {
  const p = usePlayer(), on = p.id === asset.id, heard = useLab((s) => s.jobs.find((j) => j.capability === 'audio.transcribe' && j.source === asset.id && j.output?.segments)), words = heard?.output?.segments?.flatMap((s) => s.words ?? []) ?? [];
  if (!words.length) return asset.text ? <p className="words">{asset.text}</p> : null;
  return <p className="words">{words.map(([s, e, w], i) => <button type="button" key={i} className={on && p.t >= s ? (p.t <= e + 0.05 ? 'at' : 'past') : ''} onClick={() => void p.play(asset, s)}>{w}</button>)}</p>;
}

/** Never plays by itself. Hovering a library tile previews it silently. */
export function Clip({ asset, hover }: { asset: Asset; hover?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null), [on, setOn] = useState(false), t = useTheme();
  if (hover) return <video ref={ref} src={asset.src} poster={asset.poster} muted loop playsInline preload="none" aria-label={asset.name} onPointerEnter={() => t.motion !== 'still' && void ref.current?.play().catch(() => {})} onPointerLeave={() => { ref.current?.pause(); }} />;
  return <div className="clip-box"><video ref={ref} src={asset.src} poster={asset.poster} muted loop playsInline preload="metadata" aria-label={asset.name} onPlay={() => setOn(true)} onPause={() => setOn(false)} onClick={() => (on ? ref.current?.pause() : void ref.current?.play())} /><IconButton label={on ? 'Pause' : 'Play'} icon={on ? 'pause' : 'play'} className="over" onClick={() => (on ? ref.current?.pause() : void ref.current?.play())} /></div>;
}
