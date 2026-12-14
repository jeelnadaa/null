import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useUi } from '../ui/nav';
import { useLab } from '../engine/store';
import { Bar, Button, Icon, IconButton, Seg } from '../ui/kit';
import { KIND_ORDER } from '../weave/colour';
import { useTheme } from '../weave/theme';

export type Level = 'exact' | 'clean' | 'polished';
/** One spoken sentence at three clean-up levels. The real app transcribes the microphone. */
export const SAMPLE: Record<Level, string> = {
  exact: 'um so make the the lighthouse a bit closer no wait actually further away and uh put fog on the water',
  clean: 'Make the lighthouse further away, and put fog on the water.',
  polished: 'Move the lighthouse further away. Add fog on the water.',
};
export const useDictation = create<{ level: Level; log: { at: number; text: string; app: string; words: number }[]; set: (l: Level) => void; add: (text: string) => void }>((set) => ({
  level: 'clean',
  log: [['Reply to Maya', 'I can do Thursday after three. Send me the file before then and I will read it first.', 'Mail', 42], ['', 'Rename the harbour scene to dock_01 and move the spawn point behind the crates.', 'Code editor', 95], ['', 'Same lighthouse at blue hour, portrait.', 'null', 2030]].map(([, text, app, m]) => ({ at: Date.now() - Number(m) * 60_000, text: String(text), app: String(app), words: String(text).split(' ').length })),
  set: (level) => set({ level }), add: (text) => set((s) => ({ log: [{ at: Date.now(), text, app: 'null', words: text.split(' ').length }, ...s.log] })),
}));

/** The floating dictation bar: one thread that moves with your voice, live words, then clean-up. */
export function DictationBar() {
  const on = useUi((u) => u.dictating), close = () => useUi.getState().set({ dictating: false });
  return on ? <Listening onClose={close} /> : null;
}
function Listening({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null), bar = useRef<HTMLDivElement>(null), t = useTheme(), { level, set, add } = useDictation(), mic = useRef<{ read: () => number; stop: () => void } | null>(null);
  const [state, setState] = useState<'listening' | 'cleaning' | 'done'>('listening'), [words, setWords] = useState(0), [clean, setClean] = useState(0), [source, setSource] = useState<'sample' | 'mic' | 'blocked'>('sample'), [pos, setPos] = useState<{ x: number; y: number } | null>(null), raw = SAMPLE.exact.split(' ');
  useEffect(() => { bar.current?.focus(); return () => mic.current?.stop(); }, []);
  useEffect(() => { if (state !== 'listening' || words >= raw.length) return; const id = setTimeout(() => setWords((w) => w + 1), 170 + (words % 4) * 40); return () => clearTimeout(id); }, [words, state]);
  useEffect(() => { if (state !== 'cleaning') return; if (level === 'exact') { finish(); return; } const t0 = performance.now(), id = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / 900); setClean(k); if (k === 1) { clearInterval(id); finish(); } }, 40); return () => clearInterval(id); }, [state]);
  const finish = () => { setState('done'); const out = SAMPLE[level]; add(out); useUi.getState().set({ compose: { text: out } }); useUi.getState().go('chat'); useLab.getState().toast({ title: 'Added to the prompt', body: level === 'exact' ? undefined : 'Cleaned up. You can go back to your exact words.', kind: 'audio', action: level === 'exact' ? undefined : { label: 'Use my exact words', run: () => useUi.getState().set({ compose: { text: SAMPLE.exact } }) } }); setTimeout(onClose, t.motion === 'still' ? 0 : 260); };
  const useMic = async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }), c = new AudioContext(), a = c.createAnalyser(), d = new Uint8Array(512); a.fftSize = 512; c.createMediaStreamSource(s).connect(a); mic.current = { read: () => { a.getByteTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v - 128)); return Math.min(1, m / 60); }, stop: () => { s.getTracks().forEach((x) => x.stop()); void c.close(); } }; setSource('mic'); } catch { setSource('blocked'); } };
  useEffect(() => { // the string: amplitude is the voice level, nothing else
    const c = ref.current!, d = devicePixelRatio || 1, w = 220, h = 44; c.width = w * d; c.height = h * d; const g = c.getContext('2d')!; g.scale(d, d); let raf = 0, a = 0;
    const draw = (now: number) => { const T = now / 1000, speech = state === 'listening' && words < raw.length, target = mic.current ? mic.current.read() : speech ? 0.35 + 0.65 * Math.abs(Math.sin(T * 5.3) * Math.sin(T * 2.1 + 1)) : 0.03; a += (target - a) * 0.22; g.clearRect(0, 0, w, h); for (let k = 0; k < 5; k++) { g.strokeStyle = k === 2 ? t.dyes[KIND_ORDER.indexOf('audio')]! : t.ink; g.globalAlpha = k === 2 ? 1 : 0.22; g.lineWidth = k === 2 ? 2.2 : 1; g.beginPath(); for (let x = 0; x <= w; x += 4) { const e = Math.sin((x / w) * Math.PI), y = h / 2 + (k - 2) * 2 + (t.motion === 'still' ? 0 : e * a * 17 * Math.sin(x * (0.055 + k * 0.004) + T * (16 + k * 2)) * (1 - Math.abs(k - 2) * 0.22)); if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); } raf = requestAnimationFrame(draw); };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf); }, [state, words, t.key, t.motion]);
  const drag = useRef<[number, number] | null>(null);
  return <div ref={bar} className="dictate k-audio" data-state={state} role="dialog" aria-label="Dictation" tabIndex={-1} style={pos ? { left: pos.x, top: pos.y, bottom: 'auto', translate: 'none' } : undefined} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter' && state === 'listening' && e.target === bar.current) setState('cleaning'); }}>
    <div className="dictate-top" onPointerDown={(e) => { if ((e.target as Element).closest('button')) return; const r = bar.current!.getBoundingClientRect(); drag.current = [e.clientX - r.left, e.clientY - r.top]; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag.current) setPos({ x: Math.max(8, Math.min(innerWidth - 480, e.clientX - drag.current[0])), y: Math.max(8, Math.min(innerHeight - 120, e.clientY - drag.current[1])) }); }} onPointerUp={() => { drag.current = null; }}>
      <canvas ref={ref} aria-hidden="true" style={{ width: 220, height: 44 }} /><span className="grow" role="status">{state === 'listening' ? 'Listening' : state === 'cleaning' ? 'Cleaning up' : 'Done'}</span>
      <Button small tone="dye" disabled={state !== 'listening'} onClick={() => setState('cleaning')}>Finish</Button><IconButton label="Cancel dictation" hint="Esc" icon="close" onClick={onClose} /></div>
    {state === 'cleaning' && level !== 'exact' && <Bar label="Cleaning up" value={clean} kind="estimated" size="thin" />}
    <p className="live" aria-live="polite">{raw.slice(0, words).map((w, i) => <span key={i} data-new={i >= words - 2 || undefined}>{w} </span>)}{!words && <span className="soft">Start speaking</span>}</p>
    <div className="row spread wrap"><Seg label="Clean-up" value={level} options={[['exact', 'Exact'], ['clean', 'Clean'], ['polished', 'Polished']] as const} onChange={set} /><span className="soft row" style={{ fontSize: 'var(--t-s)' }}>{source === 'blocked' ? <>Microphone blocked. Allow it in Windows settings.</> : source === 'mic' ? <><Icon name="mic" />Your microphone moves the thread</> : <>Sample sentence. <button type="button" className="link" onClick={() => void useMic()}>Try your microphone</button></>}</span></div>
  </div>;
}
