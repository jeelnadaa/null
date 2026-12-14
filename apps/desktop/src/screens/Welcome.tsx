import { useEffect, useState } from 'react';
import { DYES, isDark, usePrefs } from '../engine/prefs';
import { cue } from '../engine/sound';
import type { Job, Kind } from '../engine/types';
import { Loom } from '../loom/Loom';
import { Button, Icon, Seg, Switch } from '../ui/kit';
import { Mark, Wordmark } from '../ui/Logo';
import { WovenText } from '../weave/Cloth';
import { KIND_LABEL, KIND_ORDER } from '../weave/colour';
import { PRESETS } from '../weave/draft';
import { useTheme } from '../weave/theme';

const STEPS = ['Welcome', 'Your look', 'Your PC'] as const;

/** First run: meet the loom, choose a look, see what this PC can do. Three short steps, and all of it can be skipped. */
export default function Welcome() {
  const p = usePrefs(), t = useTheme(), [i, setI] = useState(0), [kind, setKind] = useState<Kind>('image'), [f, setF] = useState(0);
  useEffect(() => { if (t.motion === 'still') { setF(1); return; } let raf = 0, t0 = performance.now(); const go = (n: number) => { const v = Math.min(1, (n - t0) / 11000); setF(v); if (v < 1) raf = requestAnimationFrame(go); else setTimeout(() => setKind((k) => { const o: Kind[] = ['image', 'audio', '3d']; return o[(o.indexOf(k) + 1) % 3]!; }), 1800); }; raf = requestAnimationFrame(go); return () => cancelAnimationFrame(raf); }, [kind, t.motion]);
  const cap = kind === 'image' ? 'image.generate' : kind === 'audio' ? 'audio.music' : '3d.create', steps = kind === 'image' ? 9 : 12, load = 0.14, w = Math.max(0, (f - load) / (1 - load)), s3 = ['points', 'surface', 'material'];
  const phase = f < load ? { id: 'load', frac: f / load } : kind === '3d' ? { id: s3[Math.min(2, Math.floor(w * 3))]!, frac: (w * 3) % 1 || (w === 1 ? 1 : 0) } : { id: 'generate', frac: Math.min(0.9999, w) };
  const job = { id: `w-${kind}`, capability: cap, kind, title: 'Welcome', prompt: 'reading room', modelId: kind === 'image' ? 'z-image-turbo' : kind === 'audio' ? 'ace-step-1.5' : 'trellis-2', state: f >= 1 ? 'done' : 'running', phases: [{ id: phase.id, label: '', ms: 1, steps, bar: 'exact' }], phase: 0, phaseFrac: phase.frac, step: 0, vramMb: Math.round(7000 * Math.min(1, f / load)), overall: f, seed: 1 } as unknown as Job;
  return <main className="welcome"><div className="welcome-loom" aria-hidden="true"><Loom job={job} /></div><section className="welcome-text" key={i}>
    {i === 0 ? <><h1 aria-label="null" className="stack"><Mark size={104} /><Wordmark height={150} /></h1><p className="lead">Describe something. Watch it being made, thread by thread, on your own GPU.</p><p className="soft">Pictures, video, sound, 3D and words. Nothing leaves this computer.</p></>
      : i === 1 ? <><WovenText size={64} kind="audio">Your look</WovenText><div className="stack"><Seg label="Theme" value={p.theme} options={[['system', 'Match Windows'], ['light', 'Light'], ['dark', 'Dark']] as const} onChange={(theme) => p.set({ theme })} /><Seg label="Weave" value={PRESETS.some((d) => d.id === p.draft.id) ? p.draft.id : 'twill'} options={PRESETS.slice(0, 5).map((d) => [d.id, d.name] as const)} onChange={(id) => p.set({ draft: PRESETS.find((d) => d.id === id)! })} /><ul className="dye-sets">{DYES.map((d) => <li key={d.id}><button type="button" aria-pressed={p.dyes === d.id} onClick={() => p.set({ dyes: d.id, custom: null })}><span>{(isDark(p) ? d.dark : d.light).map((c) => <i key={c} style={{ background: c }} />)}</span>{d.name}</button></li>)}</ul><Seg label="Motion" value={p.motion} options={[['full', 'Full motion'], ['calm', 'Calm'], ['still', 'Still']] as const} onChange={(motion) => p.set({ motion })} /><Switch label="Plucked-string sounds" checked={p.sound} onChange={(sound) => { p.set({ sound }); if (sound) cue.done('image'); }} /></div><p className="soft">All of this, and the weave itself, can be changed later in Settings.</p></>
      : <><WovenText size={64} kind="3d">Your PC</WovenText><ul className="fits">{([['image', 'Runs well'], ['audio', 'Runs well'], ['language', 'Runs well'], ['3d', 'Runs, to be measured'], ['video', 'Runs slowly, short clips']] as [Kind, string][]).map(([k, v]) => <li key={k} className={`k-${k}`}><span className="tag">{KIND_LABEL[k]}</span><span>{v}</span></li>)}</ul><p>RTX 3070 Ti Laptop, 8 GB. No models are included: the app asks before each download, the first time you need one.</p><p className="soft">This is a design prototype with sample results. The engines come next.</p></>}
    <footer className="row"><ol className="dots" aria-label={`Step ${i + 1} of 3`}>{STEPS.map((s, n) => <li key={s} data-on={n <= i || undefined} className={`k-${KIND_ORDER[n]}`}><span className="vh">{s}</span></li>)}</ol><span className="grow" />{i > 0 && <Button tone="quiet" onClick={() => setI(i - 1)}>Back</Button>}{i < 2 && <Button tone="quiet" onClick={() => p.set({ onboarded: true })}>Skip</Button>}<Button onClick={() => (i < 2 ? setI(i + 1) : p.set({ onboarded: true }))}>{i === 0 ? 'Choose your look' : i === 1 ? 'Next' : 'Start making'}{i === 2 && <Icon name="right" />}</Button></footer></section></main>;
}
