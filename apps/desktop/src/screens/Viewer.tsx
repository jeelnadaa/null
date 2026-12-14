import { useEffect, useRef, useState } from 'react';
import { projectName, useLab } from '../engine/store';
import type { Asset } from '../engine/types';
import { ModelView, type ViewMode } from '../loom/ModelView';
import { ago, bytes, Dialog, Icon, IconButton, KIND_ICON, LICENCE, Seg, Slider, span, Tag } from '../ui/kit';
import { saveCopy } from '../ui/files';
import { Clip, PlayButton, Wave, Words } from '../ui/media';
import { useUi } from '../ui/nav';
import { Cloth } from '../weave/Cloth';
import { Actions } from './Chat';

/** One asset, large. Compare with its parent, look at it as cloth, or turn it in 3D. */
export function Viewer() {
  const { viewing, set } = useUi(), assets = useLab((s) => s.assets), keep = useRef<Asset | undefined>(undefined), a = assets.find((x) => x.id === viewing); if (a) keep.current = a;
  const step = (d: number) => { if (!a) return; const i = assets.indexOf(a); set({ viewing: assets[(i + d + assets.length) % assets.length]!.id }); };
  return <Dialog open={Boolean(a)} onClose={() => set({ viewing: null })} label={keep.current?.name ?? 'Viewer'} className="viewer">{keep.current && <Inside key={keep.current.id} a={keep.current} step={step} close={() => set({ viewing: null })} />}</Dialog>;
}
function Inside({ a, step, close }: { a: Asset; step: (d: number) => void; close: () => void }) {
  const lab = useLab(), parent = lab.assets.find((x) => x.id === a.from), children = lab.assets.filter((x) => x.from === a.id), [mode, setMode] = useState<'picture' | 'compare' | 'cloth'>('picture'), [threads, setThreads] = useState(110), [view, setView] = useState<ViewMode>('material'), [tris, setTris] = useState(0);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input, [role=application], [role=slider], select')) return; if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const pair = parent?.kind === 'image' && a.kind === 'image';
  return <div className={`view k-${a.kind}`}><div className="view-stage">
    {a.kind === 'image' && mode === 'compare' && parent ? <Compare before={parent} after={a} /> : a.kind === 'image' && mode === 'cloth' ? <div className="view-cloth" style={{ aspectRatio: `${a.width}/${a.height}` }}><Cloth src={a.src} threads={threads} label={`${a.name} as cloth, ${threads} threads`} /></div> : a.kind === 'image' ? <img src={a.src} alt={a.prompt || a.name} className={a.tags.includes('cut-out') ? 'cut' : ''} /> : a.kind === 'video' ? <Clip asset={a} /> : a.kind === '3d' ? <ModelView label={a.name} src={a.src} mode={view} onTriangles={setTris} /> : <div className="view-sound"><div className="row"><PlayButton asset={a} /><span className="mono">{(a.seconds ?? 0).toFixed(1)} s</span></div><Wave asset={a} height={240} />{a.text && <Words asset={a} />}</div>}
    <div className="view-tools">{a.kind === 'image' && <Seg label="Look" value={mode} options={[['picture', 'Picture'], ...(pair ? [['compare', 'Before and after'] as const] : []), ['cloth', 'As cloth']] as const} onChange={setMode} />}{a.kind === 'image' && mode === 'cloth' && <div style={{ width: 220 }}><Slider label="Threads" value={threads} min={16} max={320} onChange={setThreads} /></div>}
      {a.kind === '3d' && <><Seg label="Surface" value={view} options={[['material', 'Material'], ['clay', 'Clay'], ['wire', 'Wireframe'], ['normals', 'Normals']] as const} onChange={setView} /><span className="mono soft">{tris ? `${tris.toLocaleString()} triangles` : ''}</span></>}</div>
    <IconButton label="Previous" icon="left" className="prev" onClick={() => step(-1)} /><IconButton label="Next" icon="right" className="next" onClick={() => step(1)} /></div>
    <aside className="stack"><div className="row spread"><Tag kind={a.kind} /><IconButton label="Close" icon="close" hint="Esc" onClick={close} /></div><textarea rows={1} className="title-input wraps" aria-label="Name" key={a.name} defaultValue={a.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== a.name) lab.rename(a.id, v); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />{a.prompt && <p className="prompt">{a.prompt}</p>}
      <div className="row wrap"><Actions asset={a} after={close} /><button type="button" className="chip" onClick={() => void saveCopy(a)}><Icon name="down" />Save a copy</button><button type="button" className="chip" aria-pressed={a.favourite} onClick={() => lab.favourite(a.id)}><Icon name="star" />Favourite</button><button type="button" className="chip" onClick={() => { close(); lab.remove(a.id); }}><Icon name="trash" />Move to the bin</button></div>
      <dl className="facts tall"><div><dt>Model</dt><dd>{a.model}</dd></div>{a.seed > 0 && <div><dt>Seed</dt><dd className="mono">{a.seed}</dd></div>}{a.width && a.kind !== '3d' && <div><dt>Size</dt><dd className="mono">{a.width} × {a.height}</dd></div>}<div><dt>File</dt><dd className="mono">{bytes(a.bytes)}</dd></div>{a.ms > 0 && <div><dt>Time to make</dt><dd className="mono">{span(a.ms)}</dd></div>}<div><dt>Made</dt><dd>{ago(a.createdAt)}{a.agent && `, by ${a.agent}`}</dd></div><div><dt>Project</dt><dd>{projectName(a.project)}</dd></div><div><dt>Licence</dt><dd>{LICENCE[a.licence]}</dd></div></dl>
      {(parent || children.length > 0) && <section><h3>Related</h3><ul className="related">{parent && <Rel a={parent} how="Made from" />}{children.map((c) => <Rel key={c.id} a={c} how={c.how ?? 'Variation'} />)}</ul></section>}</aside></div>;
}
const Rel = ({ a, how }: { a: Asset; how: string }) => <li><button type="button" onClick={() => useUi.getState().set({ viewing: a.id })}>{a.poster ? <img src={a.poster} alt="" /> : <Icon name={KIND_ICON[a.kind]} />}<span><span className="soft">{how}</span><br />{a.name}</span></button></li>;

/** Drag the edge, or focus it and use the arrow keys. */
function Compare({ before, after }: { before: Asset; after: Asset }) {
  const [x, setX] = useState(50), box = useRef<HTMLDivElement>(null), on = useRef(false), at = (cx: number) => { const r = box.current!.getBoundingClientRect(); setX(Math.max(0, Math.min(100, ((cx - r.left) / r.width) * 100))); };
  return <div className="compare" ref={box} style={{ '--x': `${x}%`, aspectRatio: `${after.width}/${after.height}` } as React.CSSProperties} onPointerDown={(e) => { on.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e.clientX); }} onPointerMove={(e) => on.current && at(e.clientX)} onPointerUp={() => { on.current = false; }}><img src={after.src} alt={`After: ${after.prompt}`} draggable={false} /><img src={before.src} alt={`Before: ${before.prompt}`} className="before" draggable={false} /><span className="mono l">Before</span><span className="mono r">After</span><div className="seam" role="slider" tabIndex={0} aria-label="Before and after" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x)} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 4 : e.key === 'ArrowLeft' ? -4 : 0; if (d) { e.preventDefault(); e.stopPropagation(); setX((v) => Math.max(0, Math.min(100, v + d))); } }} /></div>;
}
