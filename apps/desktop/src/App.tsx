import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CAPABILITIES } from './engine/catalog';
import { KEYS, usePrefs } from './engine/prefs';
import { cue } from './engine/sound';
import { memory, start, useLab } from './engine/store';
import { Chat } from './screens/Chat';
import { DictationBar } from './screens/DictationBar';
import { Viewer } from './screens/Viewer';
import { Button, Dialog, Icon, IconButton, KIND_ICON, left, Safe, Select, Tips, type IconName } from './ui/kit';
import { Mark, Wordmark } from './ui/Logo';
import { parse, SCREENS, useUi } from './ui/nav';
import { watchUpdates } from './ui/update';
import { KIND_ORDER } from './weave/colour';
import { useApplyLook, useTheme } from './weave/theme';

const Library = lazy(() => import('./screens/Library')), Pipelines = lazy(() => import('./screens/Pipelines')), Models = lazy(() => import('./screens/Models')), Activity = lazy(() => import('./screens/Activity'));
const Statistics = lazy(() => import('./screens/Statistics')), Dictation = lazy(() => import('./screens/Dictation')), Agents = lazy(() => import('./screens/Agents')), Settings = lazy(() => import('./screens/Settings')), Welcome = lazy(() => import('./screens/Welcome'));

export default function App() {
  useApplyLook();
  const ui = useUi(), prefs = usePrefs(), state = useLab((s) => s.link);
  useEffect(() => { const f = () => useUi.setState(parse()); addEventListener('popstate', f); addEventListener('hashchange', f); return () => { removeEventListener('popstate', f); removeEventListener('hashchange', f); }; }, []);
  useEffect(() => { document.title = `${SCREENS.find((s) => s[0] === ui.screen)![1]} · null`; }, [ui.screen]);

  const run = useCallback((id: string) => { const u = useUi.getState(), p = usePrefs.getState();
    ({ command: () => u.set({ palette: !u.palette }), new: () => { useLab.getState().newThread(); u.go('chat'); }, dictate: () => u.set({ dictating: !u.dictating }), stage: () => p.set({ stage: !p.stage }), sidebar: () => p.set({ sidebar: !p.sidebar }), shortcuts: () => u.set({ keys: !u.keys }), chat: () => u.go('chat'), library: () => u.go('library'), statistics: () => u.go('statistics'), settings: () => u.go('settings') } as Record<string, () => void>)[id]?.(); }, []);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (!e.ctrlKey && !e.metaKey) return; const k = `Ctrl+${e.key.length === 1 ? e.key.toUpperCase() : e.key}`, hit = Object.entries(usePrefs.getState().keys).find(([, v]) => v === k); if (hit) { e.preventDefault(); run(hit[0]); return; } const n = Number(e.key); if (n >= 1 && n <= 9) { e.preventDefault(); useUi.getState().go(SCREENS[n - 1]![0]); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [run]);

  useEffect(() => { void start(); watchUpdates(); }, []);
  if (state !== 'ready' && state !== 'lost') return <Opening />;
  if (!prefs.onboarded) return <Suspense fallback={<Loading />}><Welcome /><Tips /></Suspense>;
  return <div className="app">
    <a className="skip" href="#screen" onClick={(e) => { e.preventDefault(); document.getElementById('screen')?.focus(); }}>Skip to the content</a>
    <TitleBar /><Rail />{state === 'lost' && <p className="lost" role="alert">The engine room is not answering. Trying again.</p>}
    <main id="screen" tabIndex={-1} className={`screen s-${ui.screen}`}><Safe key={ui.screen} name={ui.screen}><Suspense fallback={<Loading />}>{{ chat: <Chat />, library: <Library />, pipelines: <Pipelines />, models: <Models />, activity: <Activity />, statistics: <Statistics />, dictation: <Dictation />, agents: <Agents />, settings: <Settings /> }[ui.screen]}</Suspense></Safe></main>
    <Palette run={run} /><Keys /><Viewer /><DictationBar /><Toasts /><Tips />
  </div>;
}
const Loading = () => <div className="loading"><span className="bar" data-kind="estimated" data-size="thin"><progress aria-label="Opening" /></span></div>;

function Opening() {
  const { link, problem } = useLab();
  return <main className="opening"><Mark size={72} /><Wordmark height={64} />{link === 'failed' ? <><p>null could not start its engine room.</p><p className="soft">{problem}</p><Button onClick={() => void start()}>Try again</Button></> : <Loading />}</main>;
}

// ------------------------------------------------------------------ title bar
/** Choose a project, or make one. A project keeps its own conversations, library and licence rule. */
function ProjectPick() {
  const lab = useLab(), [open, setOpen] = useState<'new' | 'edit' | null>(null), p = open === 'edit' ? lab.projects.find((x) => x.id === lab.project) : undefined;
  return <div className="row project-pick"><Select label="Project" value={lab.project} options={[...lab.projects.map((p) => [p.id, p.name] as const), ['+', 'New project…'] as const]} onChange={(v) => (v === '+' ? setOpen('new') : lab.setProject(v))} /><IconButton label="Project settings" icon="edit" onClick={() => setOpen('edit')} />
    <Dialog open={open !== null} onClose={() => setOpen(null)} label="Project">{open && <form className="dlg" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget), made = await lab.saveProject({ id: p?.id ?? '', name: String(f.get('name')), commercial: f.get('commercial') === 'on' }); if (made) { if (!p) lab.setProject(made.id); setOpen(null); } }}><h2>{p ? 'Project settings' : 'New project'}</h2><label className="stack"><span>Name</span><input className="input" name="name" defaultValue={p?.name} required maxLength={60} autoFocus /></label><label className="row"><input type="checkbox" className="check" name="commercial" defaultChecked={p?.commercial} /><span>This work is commercial<span className="soft" style={{ display: 'block' }}>Models for personal use only are then never used here.</span></span></label><footer>{p && lab.projects.length > 1 && <Button tone="danger" onClick={() => { lab.dropProject(p.id); setOpen(null); }}>Delete</Button>}<span className="grow" /><Button tone="quiet" onClick={() => setOpen(null)}>Cancel</Button><Button type="submit">{p ? 'Save' : 'Create'}</Button></footer></form>}</Dialog></div>;
}
function TitleBar() {
  const lab = useLab(), job = lab.jobs.find((j) => j.state === 'running'), waiting = lab.jobs.filter((j) => j.state === 'queued').length, go = useUi((u) => u.go), set = useUi((u) => u.set), keys = usePrefs((p) => p.keys);
  return <header className="titlebar">
    <button type="button" className="brand" aria-label="null, go to Chat" onClick={() => go('chat')}><Mark size={28} kind={job?.kind} /><Wordmark height={21} kind={job?.kind} /></button>
    <ProjectPick />
    <button type="button" className="find" onClick={() => set({ palette: true })}><Icon name="search" /><span>Search or run anything</span><kbd>{keys.command}</kbd></button>
    <button type="button" className={`now k-${job?.kind ?? 'ink'}`} onClick={() => go('activity')} aria-label={job ? `${job.title}, ${Math.round(job.overall * 100)} percent. Open activity.` : 'Nothing is running. Open activity.'}>
      {job ? <><span className="now-fill" style={{ scale: `${job.overall} 1` }} /><Icon name={KIND_ICON[job.kind]} /><span className="clip">{job.title}</span><span className="mono">{left(job.etaMs)}{waiting ? `, ${waiting} waiting` : ''}</span></> : <><Icon name="activity" /><span>Nothing running</span></>}</button>
    <Memory />
  </header>;
}
/** Graphics memory drawn as 64 threads. */
function Memory() {
  const jobs = useLab((s) => s.jobs), gpu = useLab((s) => s.gpu), m = memory({ jobs, gpu }), size = Math.round(m.total / 1024), ref = useRef<HTMLCanvasElement>(null), t = useTheme(), N = 64, other = Math.round((m.other / m.total) * N), mine = Math.round((m.used / m.total) * N), total = (m.used + m.other) / 1024;
  const shown = useRef(new Float32Array(N)), raf = useRef(0);
  useEffect(() => { const c = ref.current!, d = devicePixelRatio || 1, w = 160, h = 22; if (c.width !== w * d) { c.width = w * d; c.height = h * d; } const g = c.getContext('2d')!, dye = t.dyes[m.kind ? KIND_ORDER.indexOf(m.kind) : 0]!;
    const draw = () => { let move = false; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); for (let i = 0; i < N; i++) { const to = i < other ? 0.5 : i < other + mine ? 1 : 0.22; const v = shown.current[i]!, nv = t.motion === 'still' ? to : v + (to - v) * 0.2; shown.current[i] = nv; if (Math.abs(nv - to) > 0.01) move = true; const len = h * Math.max(0.3, nv); g.globalAlpha = i < other + mine ? 1 : 0.4; g.fillStyle = i < other ? t.ink : i < other + mine ? dye : t.ink; g.fillRect(i * 2.5, (h - len) / 2, 1.4, len); } if (move) raf.current = requestAnimationFrame(draw); };
    cancelAnimationFrame(raf.current); draw(); return () => cancelAnimationFrame(raf.current); }, [other, mine, t.key, m.kind, t.motion]);
  if (!gpu?.vramMb) return null;
  return <div className="memory" data-tip={`${total.toFixed(1)} of ${size} GB in use${gpu?.temp ? `, ${gpu.temp} °C` : ''}${gpu?.hot ? '. The card is hot and slows itself down.' : '.'}`} tabIndex={0} role="meter" aria-label="GPU memory" aria-valuemin={0} aria-valuemax={size} aria-valuenow={Number(total.toFixed(1))} aria-valuetext={`${total.toFixed(1)} of ${size} gigabytes in use`}><canvas ref={ref} aria-hidden="true" /><span className="mono">{total.toFixed(1)} GB</span></div>;
}

// ------------------------------------------------------------------ rail: each destination hangs on a thread you can pluck
function Rail() {
  const { screen, go } = useUi(), keys = usePrefs((p) => p.keys), approvals = useLab((s) => s.approvals.length), running = useLab((s) => s.jobs.some((j) => j.state === 'running' || j.state === 'queued'));
  return <nav className="rail" aria-label="Main"><Strings />{SCREENS.map(([id, label, icon], i) => <button type="button" key={id} className={id === 'settings' ? 'last' : ''} aria-current={screen === id ? 'page' : undefined} onClick={() => go(id)} data-key={keys[id] ?? `Ctrl+${i + 1}`}>
    <Icon name={icon as IconName} /><span>{label}</span>{id === 'agents' && approvals > 0 && <em aria-label={`${approvals} waiting for you`}>{approvals}</em>}{id === 'activity' && running && <em className="dot" aria-label="Running" />}</button>)}</nav>;
}
function Strings() {
  const ref = useRef<HTMLCanvasElement>(null), t = useTheme();
  useEffect(() => {
    const c = ref.current!, host = c.parentElement!, g = c.getContext('2d')!, n = 5, amp = new Float32Array(n), at = new Float32Array(n), when = new Float32Array(n); let raf = 0, w = 0, h = 0, lastX = -1;
    const draw = (now: number) => { raf = 0; const d = devicePixelRatio || 1; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); let move = false; for (let i = 0; i < n; i++) { const x0 = 7 + i * ((w - 14) / (n - 1)), T = (now - when[i]!) / 1000, a = amp[i]! * Math.exp(-3.4 * T); if (a > 0.15) move = true; g.strokeStyle = t.dyes[i]!; g.globalAlpha = 0.5; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, 0); if (a > 0.15) for (let y = 0; y <= h; y += 10) { const k = y < at[i]! ? y / at[i]! : (h - y) / (h - at[i]!); g.lineTo(x0 + a * Math.sin(T * 62) * Math.sin(k * 1.57), y); } g.lineTo(x0, h); g.stroke(); } if (move) raf = requestAnimationFrame(draw); };
    const size = () => { const d = devicePixelRatio || 1; w = host.clientWidth; h = host.clientHeight; c.width = w * d; c.height = h * d; draw(performance.now()); };
    const over = (e: PointerEvent) => { const r = host.getBoundingClientRect(), x = e.clientX - r.left; if (lastX >= 0 && t.motion !== 'still') for (let i = 0; i < n; i++) { const x0 = 7 + i * ((w - 14) / (n - 1)); if ((lastX - x0) * (x - x0) < 0) { amp[i] = 4; at[i] = Math.max(20, Math.min(h - 20, e.clientY - r.top)); when[i] = performance.now(); if (usePrefs.getState().sound) cue.pluck(KIND_ORDER[i]!, 0.05); raf ||= requestAnimationFrame(draw); } } lastX = x; };
    const out = () => { lastX = -1; }, ro = new ResizeObserver(size); ro.observe(host); host.addEventListener('pointermove', over); host.addEventListener('pointerleave', out); return () => { cancelAnimationFrame(raf); ro.disconnect(); host.removeEventListener('pointermove', over); host.removeEventListener('pointerleave', out); };
  }, [t.key, t.motion]);
  return <canvas ref={ref} aria-hidden="true" />;
}

// ------------------------------------------------------------------ command palette
function Palette({ run }: { run: (id: string) => void }) {
  const { palette, set, go } = useUi(), lab = useLab(), keys = usePrefs((p) => p.keys), [q, setQ] = useState(''), [at, setAt] = useState(0), list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (palette) { setQ(''); setAt(0); } }, [palette]);
  const items = useMemo(() => {
    const all: { text: string; group: string; icon: IconName; key?: string; kind?: string; go: () => void }[] = [
      ...CAPABILITIES.map((c) => ({ text: c.label, group: 'Make', icon: KIND_ICON[c.kind], kind: c.kind as string, go: () => { set({ compose: { capability: c.id } }); go('chat'); } })),
      ...lab.pipelines.map((x) => ({ text: x.name, group: 'Run a pipeline', icon: 'pipelines' as IconName, go: () => { set({ compose: { pipeline: x.id } }); go('chat'); } })),
      ...SCREENS.map(([id, label, icon], i) => ({ text: label, group: 'Go to', icon: icon as IconName, key: keys[id] ?? `Ctrl+${i + 1}`, go: () => go(id) })),
      ...Object.entries(KEYS).filter(([id]) => !SCREENS.some((s) => s[0] === id) && id !== 'command').map(([id, [label]]) => ({ text: label, group: 'Do', icon: 'check' as IconName, key: keys[id], go: () => run(id) })),
      ...lab.assets.map((a) => ({ text: a.name, group: 'Library', icon: KIND_ICON[a.kind], kind: a.kind as string, go: () => set({ viewing: a.id }) })),
      ...lab.threads.map((t) => ({ text: t.title, group: 'Conversations', icon: 'chat' as IconName, go: () => { lab.setProject(t.project); lab.openThread(t.id); go('chat'); } })),
    ];
    const s = q.trim().toLowerCase(); return (s ? all.filter((x) => x.text.toLowerCase().includes(s)).sort((a, b) => Number(b.text.toLowerCase().startsWith(s)) - Number(a.text.toLowerCase().startsWith(s))) : all.filter((x) => x.group !== 'Library')).slice(0, 40);
  }, [q, lab.assets, lab.threads, lab.pipelines, keys]);
  const pick = (i: number) => { const it = items[i]; if (!it) return; set({ palette: false }); it.go(); };
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return <Dialog open={palette} onClose={() => set({ palette: false })} label="Command palette" className="palette">
    <div className="row"><Icon name="search" /><input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="pal" aria-activedescendant={items[at] ? `pal-${at}` : undefined} aria-label="Search or run anything" placeholder="Search or run anything" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(items.length - 1, a + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); } if (e.key === 'Enter') { e.preventDefault(); pick(at); } }} /><kbd>Esc</kbd></div>
    <ul id="pal" role="listbox" aria-label="Results" ref={list}>{items.map((it, i) => <li key={it.group + it.text + i} id={`pal-${i}`} role="option" aria-selected={i === at} className={it.kind ? `k-${it.kind}` : ''} style={{ '--i': Math.min(i, 14) } as CSSProperties} onPointerMove={() => i !== at && setAt(i)} onClick={() => pick(i)}><Icon name={it.icon} /><span className="grow clip">{it.text}</span><span className="soft">{it.group}</span>{it.key && <kbd>{it.key}</kbd>}</li>)}{!items.length && <li className="none soft">Nothing matches “{q}”.</li>}</ul>
  </Dialog>;
}
function Keys() {
  const { keys: open, set } = useUi(), keys = usePrefs((p) => p.keys);
  return <Dialog open={open} onClose={() => set({ keys: false })} label="Shortcuts"><div className="dlg"><h2>Shortcuts</h2><dl className="keys">{Object.entries(KEYS).map(([id, [label]]) => <div key={id}><dt>{label}</dt><dd><kbd>{keys[id]}</kbd></dd></div>)}<div><dt>Go to any screen</dt><dd><kbd>Ctrl+1 to 9</kbd></dd></div></dl><footer><button type="button" className="link" onClick={() => { set({ keys: false }); useUi.getState().go('settings', 'shortcuts'); }}>Change shortcuts</button></footer></div></Dialog>;
}
function Toasts() {
  const { toasts, dismiss } = useLab();
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast k-${t.kind ?? 'ink'}`}><div><strong>{t.title}</strong>{t.body && <p className="soft">{t.body}</p>}{t.action && <button type="button" className="link" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}</div><IconButton label="Dismiss" icon="close" onClick={() => dismiss(t.id)} /></div>)}</div>;
}
