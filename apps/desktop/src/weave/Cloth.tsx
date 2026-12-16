import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Job, Kind } from '../engine/types';
import { clothRenderer, type ClothOptions } from './clothgl';
import { KIND_ORDER, rgb } from './colour';
import { useTheme } from './theme';

const images = new Map<string, HTMLImageElement>();
export function loadImage(src: string): Promise<HTMLImageElement> {
  const hit = images.get(src); if (hit?.complete && hit.naturalWidth) return Promise.resolve(hit);
  // the loom and the 3D view read pixels, which needs permission from the core
  const im = hit ?? new Image(); if (!hit) { im.crossOrigin = 'anonymous'; im.src = src; if (images.size > 60) images.delete(images.keys().next().value!); images.set(src, im); }
  return im.decode().then(() => im);
}
/** Threads across after k of n steps. Every real step makes the cloth finer until it is a picture. */
export const threadsAt = (k: number, n: number) => Math.round(14 * Math.pow(34, Math.min(1, k / n)));

/** Where the shuttle is after some seconds of flying: across in 1.1 s, and back. */
export const shuttleAt = (sec: number) => { const p = (((sec / 1.1) % 2) + 2) % 2; return p < 1 ? p : 2 - p; };

/** How a running job looks as cloth. Pure function of job state, so it can never run ahead of the work. */
export function weaveOf(job: Job): Pick<ClothOptions, 'from' | 'to' | 'front' | 'shuttle' | 'row' | 'real'> | null {
  const p = job.phases[job.phase]!;
  if (job.state === 'queued' || p.id === 'load' || p.id === 'read') return null;
  if (job.state === 'done' || p.id === 'save' || p.id === 'decode' || p.id === 'bake') return { to: 480, front: 1, real: 1 };
  const n = p.steps ?? 12, at = job.phaseFrac * n, k = Math.min(n - 1, Math.floor(at)), f = at - k;
  if (p.unit === 'frames' || p.unit === 'tiles') { const r = Math.min(3, Math.floor(job.phaseFrac * 4)); return { from: p.unit === 'tiles' ? 26 : 0, to: 150, front: r / 4, shuttle: job.phaseFrac * 4 - r, row: 0.25 }; }
  const pass = (f * 7) % 2; return { from: k === 0 ? 0 : threadsAt(k, n), to: threadsAt(k + 1, n), front: f, shuttle: pass < 1 ? pass : 2 - pass };
}

type Props = { src?: string; kind?: Kind; job?: Job; threads?: number; /** 0 cloth, 1 picture */ real?: number; className?: string; style?: CSSProperties; label?: string };
/** Draws woven cloth. Give it a job to follow, or a picture and a thread count. */
export function Cloth({ src, kind = 'image', job, threads = 90, real = 0, className, style, label }: Props) {
  const ref = useRef<HTMLCanvasElement>(null), t = useTheme(), [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => { let on = true; if (src) loadImage(src).then((i) => on && setImg(i)).catch(() => {}); else setImg(null); return () => { on = false; }; }, [src]);
  const [box, setBox] = useState([0, 0]), paint = useRef<(now: number) => void>(() => {});
  useEffect(() => { const o = new ResizeObserver(([e]) => setBox([Math.round(e!.contentRect.width), Math.round(e!.contentRect.height)])); o.observe(ref.current!); return () => o.disconnect(); }, []);
  // a running job keeps the loom moving between its progress events: the shuttle flies and the bare threads hum.
  // Only how far the cloth is woven comes from the job, so the motion never claims progress that was not made.
  const live = job?.state === 'running' && t.motion !== 'still';
  useEffect(() => {
    const c = ref.current!; if (!box[0] || !box[1]) { paint.current = () => {}; return; }
    const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(box[0] * d), h = Math.round(box[1] * d);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const dye = rgb(t.dyes[KIND_ORDER.indexOf(kind)]!), ink = rgb(t.ink), solid = !img, weave = job ? weaveOf(job) : { to: threads, front: 1, real };
    const pace = t.motion === 'calm' ? 0.45 : 1;
    paint.current = (now: number) => {
      const sec = (now / 1000) * pace, flying = live && weave && !weave.row && (weave.shuttle ?? -1) >= 0;
      clothRenderer().draw(c, { image: img, warp: [...dye, solid ? 1 : 0.1], weft: [...ink, solid ? 1 : 0.06], dye, ...(weave ?? { to: 0, front: 0 }), ...(flying ? { shuttle: shuttleAt(sec) } : {}), time: sec, hum: live ? 1 : 0 });
    };
    paint.current(performance.now());
  }, [img, t.key, t.motion, box, threads, real, kind, live, job?.phaseFrac, job?.phase, job?.state]);
  useEffect(() => {
    if (!live) return;
    let raf = 0, last = 0;
    const tick = (now: number) => { raf = requestAnimationFrame(tick); if (now - last < 33 || document.hidden || !ref.current?.getClientRects().length) return; last = now; paint.current(now); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [live]);
  return <canvas ref={ref} className={className} style={{ width: '100%', height: '100%', ...style }} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />;
}

/** Words woven as cloth. The real text stays in the page for reading aloud, selecting and searching. */
export function WovenText({ children, kind = 'image', size = 92, weight = 700, as: As = 'h1' }: { children: string; kind?: Kind; size?: number; weight?: number; as?: 'h1' | 'h2' | 'p' }) {
  const ref = useRef<HTMLCanvasElement>(null), t = useTheme(), [dim, setDim] = useState([0, 0]);
  useEffect(() => {
    let raf = 0, on = true;
    void document.fonts.load(`${weight} ${size}px "Special Gothic Variable"`).then(() => {
      if (!on) return;
      const d = Math.min(devicePixelRatio || 1, 2), s = document.createElement('canvas'), g = s.getContext('2d')!, font = () => { g.font = `${weight} ${size * d}px "Special Gothic Variable"`; g.fontStretch = 'condensed'; g.letterSpacing = `${-0.01 * size * d}px`; };
      const thread = Math.max(2.6, size / 30), pad = size * 0.2, lines = children.split('\n'), dyeHex = t.dyes[KIND_ORDER.indexOf(kind)]!; font(); const w = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width)) / d + pad * 2), h = Math.ceil(lines.length * size * 0.94 + pad * 1.7);
      s.width = w * d; s.height = h * d; font(); g.fillStyle = dyeHex; g.fillRect(0, 0, s.width, s.height); g.fillStyle = '#f7f8f8'; g.textBaseline = 'alphabetic'; lines.forEach((l, i) => g.fillText(l, pad * d, (pad * 0.75 + size * 0.79 + i * size * 0.94) * d));
      setDim([w, h]); const c = ref.current!; c.width = s.width; c.height = s.height; const dye = rgb(dyeHex), t0 = performance.now(), dur = t.motion === 'full' ? 1500 : t.motion === 'calm' ? 700 : 0;
      const frame = (now: number) => { if (!on) return; const k = dur ? Math.min(1, (now - t0) / dur) : 1, f = 1 - Math.pow(1 - k, 2.2), pass = (f * 9) % 2; clothRenderer().draw(c, { image: s, to: w / thread, from: 0, front: f, shuttle: k < 1 ? (pass < 1 ? pass : 2 - pass) : -1, warp: [...dye, 0], weft: [...dye, 0], dye: rgb('#f7f8f8') }); if (k < 1) raf = requestAnimationFrame(frame); };
      raf = requestAnimationFrame(frame);
    });
    return () => { on = false; cancelAnimationFrame(raf); };
  }, [children, t.key, t.motion, size]);
  return <As style={{ position: 'relative', lineHeight: 0 }}><span className="vh">{children.replace('\n', ' ')}</span><canvas ref={ref} aria-hidden="true" style={{ width: dim[0] || undefined, height: dim[1] || undefined, maxWidth: '100%', aspectRatio: dim[0] ? `${dim[0]} / ${dim[1]}` : undefined, objectFit: 'contain', objectPosition: 'left' }} /></As>;
}
