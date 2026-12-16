import { useEffect, useRef, useState } from 'react';
import { projectName, useLab } from '../engine/store';
import type { Asset } from '../engine/types';
import { ModelView, type ViewMode } from '../loom/ModelView';
import { ago, bytes, Dialog, Dropdown, Icon, IconButton, KIND_ICON, LICENCE, Seg, Slider, span, Tag } from '../ui/kit';
import { saveCopy } from '../ui/files';
import { Clip, PlayButton, usePlayer, Wave, Words } from '../ui/media';
import { useUi } from '../ui/nav';
import { Cloth } from '../weave/Cloth';
import { Actions } from './Chat';

/** One asset, large. Compare it with an earlier version, look at it as cloth, or turn it in 3D. */
export function Viewer() {
  const { viewing, set } = useUi(), assets = useLab((s) => s.assets), keep = useRef<Asset | undefined>(undefined), a = assets.find((x) => x.id === viewing); if (a) keep.current = a;
  const step = (d: number) => { if (!a) return; const i = assets.indexOf(a); set({ viewing: assets[(i + d + assets.length) % assets.length]!.id }); };
  return <Dialog open={Boolean(a)} onClose={() => set({ viewing: null })} label={keep.current?.name ?? 'Viewer'} className="viewer">{keep.current && <Inside key={keep.current.id} a={keep.current} step={step} close={() => set({ viewing: null })} />}</Dialog>;
}
function Inside({ a, step, close }: { a: Asset; step: (d: number) => void; close: () => void }) {
  const lab = useLab(), children = lab.assets.filter((x) => x.from === a.id && !x.deletedAt), [mode, setMode] = useState<'picture' | 'compare' | 'cloth'>('picture'), [threads, setThreads] = useState(110), [view, setView] = useState<ViewMode>('material'), [tris, setTris] = useState(0);
  const earlier = versionsBefore(a, lab.assets), same = earlier.filter((x) => x.kind === a.kind && a.kind !== '3d'), [beforeId, setBefore] = useState(same.at(-1)?.id), before = same.find((x) => x.id === beforeId) ?? same.at(-1);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input, [role=application], [role=slider], select')) return; if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const pair = Boolean(before), comparing = mode === 'compare' && before;
  return <div className={`view k-${a.kind}`}><div className="view-stage">
    {comparing && a.kind === 'audio' ? <CompareSound before={before} after={a} /> : comparing ? <Compare before={before} after={a} /> : a.kind === 'image' && mode === 'cloth' ? <div className="view-cloth" style={{ aspectRatio: `${a.width}/${a.height}` }}><Cloth src={a.src} threads={threads} label={`${a.name} as cloth, ${threads} threads`} /></div> : a.kind === 'image' ? <img src={a.src} alt={a.prompt || a.name} className={a.tags.includes('cut-out') ? 'cut' : ''} /> : a.kind === 'video' ? <Clip asset={a} /> : a.kind === '3d' ? <ModelView label={a.name} src={a.src} mode={view} onTriangles={setTris} /> : <div className="view-sound"><div className="row"><PlayButton asset={a} /><span className="mono">{(a.seconds ?? 0).toFixed(1)} s</span></div><Wave asset={a} height={240} />{a.text && <Words asset={a} />}</div>}
    <div className="view-tools">{a.kind === 'image' ? <Seg label="Look" value={mode} options={[['picture', 'Picture'], ...(pair ? [['compare', 'Before and after'] as const] : []), ['cloth', 'As cloth']] as const} onChange={setMode} /> : pair && <Seg label="Look" value={mode === 'compare' ? 'compare' : 'picture'} options={[['picture', a.kind === 'audio' ? 'This one' : 'Clip'], ['compare', 'Before and after']] as const} onChange={setMode} />}
      {comparing && same.length > 1 && <Dropdown small label="Compare with" value={before.id} choices={same.map((x, i) => ({ value: x.id, label: i === 0 ? `The first, ${x.name}` : `${x.how ?? 'Version'}, ${x.name}`, does: ago(x.createdAt) }))} onChange={setBefore} />}{a.kind === 'image' && mode === 'cloth' && <div style={{ width: 220 }}><Slider label="Threads" value={threads} min={16} max={320} onChange={setThreads} /></div>}
      {a.kind === '3d' && <><Seg label="Surface" value={view} options={[['material', 'Material'], ['clay', 'Clay'], ['wire', 'Wireframe'], ['normals', 'Normals']] as const} onChange={setView} /><span className="mono soft">{tris ? `${tris.toLocaleString()} triangles` : ''}</span></>}</div>
    <IconButton label="Previous" icon="left" className="prev" onClick={() => step(-1)} /><IconButton label="Next" icon="right" className="next" onClick={() => step(1)} /></div>
    <aside className="stack"><div className="row spread"><Tag kind={a.kind} /><IconButton label="Close" icon="close" hint="Esc" onClick={close} /></div><textarea rows={1} className="title-input wraps" aria-label="Name" key={a.name} defaultValue={a.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== a.name) lab.rename(a.id, v); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />{a.prompt && <p className="prompt">{a.prompt}</p>}
      <div className="row wrap"><Actions asset={a} after={close} /><button type="button" className="chip" onClick={() => void saveCopy(a)}><Icon name="down" />Save a copy</button><button type="button" className="chip" aria-pressed={a.favourite} onClick={() => lab.favourite(a.id)}><Icon name="star" />Favourite</button><button type="button" className="chip" onClick={() => { close(); lab.remove(a.id); }}><Icon name="trash" />Move to the bin</button></div>
      <dl className="facts tall"><div><dt>Model</dt><dd>{a.model}</dd></div>{a.seed > 0 && <div><dt>Seed</dt><dd className="mono">{a.seed}</dd></div>}{a.width && a.kind !== '3d' && <div><dt>Size</dt><dd className="mono">{a.width} × {a.height}</dd></div>}<div><dt>File</dt><dd className="mono">{bytes(a.bytes)}</dd></div>{a.ms > 0 && <div><dt>Time to make</dt><dd className="mono">{span(a.ms)}</dd></div>}<div><dt>Made</dt><dd>{ago(a.createdAt)}{a.agent && `, by ${a.agent}`}</dd></div><div><dt>Project</dt><dd>{projectName(a.project)}</dd></div><div><dt>Licence</dt><dd>{LICENCE[a.licence]}</dd></div></dl>
      {(earlier.length > 0 || children.length > 0) && <section><h3>Versions</h3><ol className="related versions">{earlier.map((x, i) => <Rel key={x.id} a={x} how={i === 0 ? 'The first' : x.how ?? 'Changed'} />)}<Rel a={a} how={earlier.length ? `${a.how ?? 'Changed'}, this one` : 'The first, this one'} here />{children.map((c) => <Rel key={c.id} a={c} how={`Made from this: ${(c.how ?? 'variation').toLowerCase()}`} later />)}</ol></section>}</aside></div>;
}
const Rel = ({ a, how, here, later }: { a: Asset; how: string; here?: boolean; later?: boolean }) => <li className={later ? 'later' : undefined}><button type="button" aria-current={here ? 'true' : undefined} disabled={here} onClick={() => useUi.getState().set({ viewing: a.id })}>{a.poster ? <img src={a.poster} alt="" /> : <Icon name={KIND_ICON[a.kind]} />}<span><span className="soft">{how}</span><br />{a.name}<span className="soft mono"> · {ago(a.createdAt)}</span></span></button></li>;

/** Every version this one was made from, the first one first. Deleted versions are skipped, and a loop cannot hang it. */
export function versionsBefore(a: Asset, all: Asset[]): Asset[] {
  const out: Asset[] = [], seen = new Set([a.id]);
  for (let at = all.find((x) => x.id === a.from); at && !seen.has(at.id); at = all.find((x) => x.id === at!.from)) { seen.add(at.id); if (!at.deletedAt) out.unshift(at); }
  return out;
}

/** Drag the edge, or focus it and use the arrow keys. Clips play together, the earlier one following the later. */
function Compare({ before, after }: { before: Asset; after: Asset }) {
  const [x, setX] = useState(50), box = useRef<HTMLDivElement>(null), on = useRef(false), at = (cx: number) => { const r = box.current!.getBoundingClientRect(); setX(Math.max(0, Math.min(100, ((cx - r.left) / r.width) * 100))); };
  const lead = useRef<HTMLVideoElement>(null), follow = useRef<HTMLVideoElement>(null), [playing, setPlaying] = useState(false), clip = after.kind === 'video';
  useEffect(() => {
    if (!clip) return;
    let raf = 0; const sync = () => { const a = lead.current, b = follow.current; if (a && b) { if (Math.abs(b.currentTime - a.currentTime) > 0.06) b.currentTime = Math.min(a.currentTime, b.duration || a.currentTime); if (a.paused !== b.paused) void (a.paused ? b.pause() : b.play().catch(() => {})); } raf = requestAnimationFrame(sync); };
    raf = requestAnimationFrame(sync); return () => cancelAnimationFrame(raf);
  }, [clip]);
  const toggle = () => { const a = lead.current; if (a) void (a.paused ? a.play().catch(() => {}) : a.pause()); };
  const layer = (v: Asset, cls?: string) => (clip ? <video ref={cls ? follow : lead} src={v.src} poster={v.poster} muted loop playsInline preload="auto" className={cls} aria-label={`${cls ? 'Before' : 'After'}: ${v.name}`} {...(cls ? {} : { onPlay: () => setPlaying(true), onPause: () => setPlaying(false) })} /> : <img src={v.src} alt={`${cls ? 'Before' : 'After'}: ${v.prompt}`} draggable={false} className={cls} />);
  return <div className="compare-room"><div className="compare" ref={box} style={{ '--x': `${x}%`, '--r': `${after.width ?? 1} / ${after.height ?? 1}` } as React.CSSProperties} onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; on.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e.clientX); }} onPointerMove={(e) => on.current && at(e.clientX)} onPointerUp={() => { on.current = false; }}>{layer(after)}{layer(before, 'before')}<span className="mono l">Before</span><span className="mono r">After</span><div className="seam" role="slider" tabIndex={0} aria-label="Before and after" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x)} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 4 : e.key === 'ArrowLeft' ? -4 : 0; if (d) { e.preventDefault(); e.stopPropagation(); setX((v) => Math.max(0, Math.min(100, v + d))); } }} />{clip && <IconButton label={playing ? 'Pause both' : 'Play both'} icon={playing ? 'pause' : 'play'} className="over" onClick={toggle} />}</div></div>;
}

/** Two recordings, one heard at a time. Switching keeps the moment, so the change can be heard straight away. */
function CompareSound({ before, after }: { before: Asset; after: Asset }) {
  const p = usePlayer(), [hear, setHear] = useState<'before' | 'after'>('after'), playing = p.id === before.id || p.id === after.id, now = hear === 'before' ? before : after;
  const pick = (h: 'before' | 'after') => { setHear(h); if (playing) void p.play(h === 'before' ? before : after, Math.min(p.t, ((h === 'before' ? before : after).seconds ?? p.t) - 0.05)); };
  useEffect(() => () => { const id = usePlayer.getState().id; if (id === before.id || id === after.id) usePlayer.getState().stop(); }, [before.id, after.id]);
  return <div className="view-sound compare-sound"><div className="row"><IconButton label={playing ? 'Stop' : `Play ${hear === 'before' ? 'before' : 'after'}`} icon={playing ? 'stop' : 'play'} onClick={() => (playing ? p.stop() : void p.play(now))} /><Seg label="Hear" value={hear} options={[['before', 'Before'], ['after', 'After']] as const} onChange={pick} /><span className="mono">{playing ? `${p.t.toFixed(1)} s` : `${(now.seconds ?? 0).toFixed(1)} s`}</span></div>
    {([['before', before], ['after', after]] as const).map(([h, v]) => <div key={h} className={`compare-wave${hear === h ? ' on' : ''}`}><span className="mono soft">{h === 'before' ? 'Before' : 'After'}</span><Wave asset={v} height={110} /></div>)}</div>;
}
