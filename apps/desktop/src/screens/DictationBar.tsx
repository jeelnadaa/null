import { useEffect, useRef, useState } from 'react';
import { useUi } from '../ui/nav';
import { useLab } from '../engine/store';
import type { Level } from '../engine/types';
import { Bar, Button, Icon, IconButton, Seg } from '../ui/kit';
import { KIND_ORDER } from '../weave/colour';
import { useTheme } from '../weave/theme';

/** One spoken sentence at three clean-up levels, to show what they do. */
export const SAMPLE: Record<Level, string> = {
  exact: 'Um, so make the lighthouse further away, and uh put fog on the water, you know, like early morning.',
  clean: 'So make the lighthouse further away and put fog on the water like early morning.',
  polished: 'Make the lighthouse further away. Put early morning fog on the water.',
};
/** The floating dictation bar: one thread that moves with your voice, live words, then clean-up. */
export function DictationBar() {
  const on = useUi((u) => u.dictating), needs = useLab((s) => !s.ready.has('nemotron-streaming') || !['ready', 'old'].includes(s.engines.find((e) => e.id === 'voice')?.state ?? ''));
  useEffect(() => { if (on && needs) { useUi.getState().set({ dictating: false }); useUi.getState().go('dictation'); } }, [on, needs]);
  return on && !needs ? <Listening /> : null;
}
function Listening() {
  const ref = useRef<HTMLCanvasElement>(null), bar = useRef<HTMLDivElement>(null), t = useTheme(), lab = useLab(), level = lab.dictation.level, heard = lab.heard, state = heard?.state ?? 'starting', [pos, setPos] = useState<{ x: number; y: number } | null>(null), [clean, setClean] = useState(0), finish = () => lab.dictate('finish');
  const close = () => useUi.getState().set({ dictating: false }), cancel = () => { if (state !== 'done' && state !== 'failed') lab.dictate('cancel'); close(); };
  useEffect(() => { bar.current?.focus(); const s = useLab.getState().heard?.state; if (s !== 'listening' && s !== 'starting') useLab.getState().dictate('start'); }, []);
  useEffect(() => { if (state !== 'cleaning') return; const t0 = performance.now(), id = setInterval(() => setClean(1 - Math.exp(-(performance.now() - t0) / 900)), 60); return () => clearInterval(id); }, [state]);
  useEffect(() => {
    if (state !== 'done') return;
    if (heard?.text && !heard.forApp) { const ui = useUi.getState(), raw = heard.raw; ui.set({ compose: { text: heard.text } }); ui.go('chat'); if (raw && raw !== heard.text) useLab.getState().toast({ title: 'Added to the prompt', body: 'Cleaned up. You can go back to your exact words.', kind: 'audio', action: { label: 'Use my exact words', run: () => useUi.getState().set({ compose: { text: raw } }) } }); }
    const id = setTimeout(close, t.motion === 'still' ? 0 : heard?.text ? 260 : 1600); return () => clearTimeout(id);
  }, [state]);
  useEffect(() => { // the string: amplitude is the voice level, nothing else
    const c = ref.current!, d = devicePixelRatio || 1, w = 220, h = 44; c.width = w * d; c.height = h * d; const g = c.getContext('2d')!; g.scale(d, d); let raf = 0, a = 0;
    const draw = (now: number) => { const T = now / 1000, target = state === 'listening' ? Math.min(1, 0.04 + useLab.getState().loud * 2.4) : 0.03; a += (target - a) * 0.22; g.clearRect(0, 0, w, h); for (let k = 0; k < 5; k++) { g.strokeStyle = k === 2 ? t.dyes[KIND_ORDER.indexOf('audio')]! : t.ink; g.globalAlpha = k === 2 ? 1 : 0.22; g.lineWidth = k === 2 ? 2.2 : 1; g.beginPath(); for (let x = 0; x <= w; x += 4) { const e = Math.sin((x / w) * Math.PI), y = h / 2 + (k - 2) * 2 + (t.motion === 'still' ? 0 : e * a * 17 * Math.sin(x * (0.055 + k * 0.004) + T * (16 + k * 2)) * (1 - Math.abs(k - 2) * 0.22)); if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); } raf = requestAnimationFrame(draw); };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf); }, [state, t.key, t.motion]);
  const drag = useRef<[number, number] | null>(null);
  return <div ref={bar} className="dictate k-audio" data-state={state} role="dialog" aria-label="Dictation" tabIndex={-1} style={pos ? { left: pos.x, top: pos.y, bottom: 'auto', translate: 'none' } : undefined} onKeyDown={(e) => { if (e.key === 'Escape') cancel(); if (e.key === 'Enter' && state === 'listening' && e.target === bar.current) finish(); }}>
    <div className="dictate-top" onPointerDown={(e) => { if ((e.target as Element).closest('button')) return; const r = bar.current!.getBoundingClientRect(); drag.current = [e.clientX - r.left, e.clientY - r.top]; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag.current) setPos({ x: Math.max(8, Math.min(innerWidth - 480, e.clientX - drag.current[0])), y: Math.max(8, Math.min(innerHeight - 120, e.clientY - drag.current[1])) }); }} onPointerUp={() => { drag.current = null; }}>
      <canvas ref={ref} aria-hidden="true" style={{ width: 220, height: 44 }} /><span className="grow" role="status">{state === 'starting' ? 'Getting ready' : state === 'listening' ? 'Listening' : state === 'cleaning' ? 'Cleaning up' : state === 'failed' ? 'Stopped' : heard?.text ? 'Done' : 'Nothing was heard'}</span>
      <Button small tone="dye" disabled={state !== 'listening'} onClick={finish}>Finish</Button><IconButton label="Cancel dictation" hint="Esc" icon="close" onClick={cancel} /></div>
    {state === 'cleaning' && level !== 'exact' && <Bar label="Cleaning up" value={clean} kind="estimated" size="thin" />}
    <p className="live" aria-live="polite">{heard?.text ? <>{heard.sure}<span className="soft">{heard.text.slice(heard.sure.length)}</span></> : state === 'failed' ? <span className="bad">{heard?.error}</span> : <span className="soft">{state === 'starting' ? 'One moment' : 'Start speaking'}</span>}</p>
    <div className="row spread wrap"><Seg label="Clean-up" value={level} options={[['exact', 'Exact'], ['clean', 'Clean'], ['polished', 'Polished']] as const} onChange={(level) => lab.setDictation({ level })} /><span className="soft row clip" style={{ fontSize: 'var(--t-s)' }}><Icon name="mic" />{heard?.device ?? 'Your microphone'}</span></div>
  </div>;
}
