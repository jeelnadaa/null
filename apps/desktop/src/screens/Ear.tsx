import { useEffect, useRef, useState } from 'react';
import { hear, link } from '../engine/link';
import type { Dictated } from '../engine/store';
import { KIND_ORDER } from '../weave/colour';
import { useApplyLook, useTheme } from '../weave/theme';

/** The small bar over other apps while you hold the dictation key: your voice as a thread, and the words so far. */
export default function Ear() {
  useApplyLook();
  const t = useTheme(), canvas = useRef<HTMLCanvasElement>(null), loud = useRef(0), [d, setD] = useState<Partial<Dictated>>({ state: 'starting' }), state = d.state;
  useEffect(() => { const go = () => link().then(() => hear((type, data: never) => { if (type === 'voice') loud.current = data as number; else if (type === 'dictation') setD((was) => ({ ...((data as Dictated).state === 'starting' ? {} : was), ...(data as Dictated) })); }, ['voice', 'dictation'], () => {})).catch(() => setTimeout(go, 500)); void go(); }, []);
  useEffect(() => {
    const c = canvas.current!, k = devicePixelRatio || 1, w = 120, h = 48, g = c.getContext('2d')!; c.width = w * k; c.height = h * k; g.scale(k, k); let raf = 0, a = 0;
    const draw = (now: number) => {
      a += ((state === 'listening' ? Math.min(1, 0.04 + loud.current * 2.4) : 0.02) - a) * 0.25; g.clearRect(0, 0, w, h);
      for (let i = 0; i < 5; i++) { g.strokeStyle = i === 2 ? t.dyes[KIND_ORDER.indexOf('audio')]! : t.ink; g.globalAlpha = i === 2 ? 1 : 0.22; g.lineWidth = i === 2 ? 2.2 : 1; g.beginPath(); for (let x = 0; x <= w; x += 3) { const y = h / 2 + (i - 2) * 2 + (t.motion === 'still' ? 0 : Math.sin((x / w) * Math.PI) * a * 19 * Math.sin(x * (0.07 + i * 0.005) + (now / 1000) * (16 + i * 2))); if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
  }, [state, t.key, t.motion]);
  const line = state === 'failed' ? d.error : d.text ? d.text : state === 'done' ? 'Nothing was heard' : 'Speak now';
  return <main className="ear k-audio" data-state={state}><canvas ref={canvas} style={{ width: 120, height: 48 }} aria-hidden="true" /><div><strong>{state === 'cleaning' ? 'Cleaning up' : state === 'done' ? 'Done' : state === 'failed' ? 'Stopped' : 'Listening'}</strong><p>{(line ?? '').length > 86 ? `…${line!.slice(-84)}` : line}</p></div></main>;
}
