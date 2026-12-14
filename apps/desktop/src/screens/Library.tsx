import { useMemo, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { useLab } from '../engine/store';
import type { Asset, Kind } from '../engine/types';
import { ago, Button, Icon, KIND_ICON, Seg, Select, span } from '../ui/kit';
import { Clip, Wave } from '../ui/media';
import { useUi } from '../ui/nav';
import { WovenText } from '../weave/Cloth';
import { KIND_LABEL } from '../weave/colour';

/** Lays pieces in rows of equal height without cropping them. */
function rows(items: Asset[], width: number, target: number, gap = 10) {
  const out: { a: Asset; w: number }[][] = []; let row: Asset[] = [], sum = 0; const ratio = (a: Asset) => (a.kind === 'audio' ? 1.5 : a.kind === '3d' ? 1 : (a.width ?? 1) / (a.height ?? 1));
  const flush = (last: boolean) => { if (!row.length) return; const h = last && sum * target < width * 0.75 ? target : (width - gap * (row.length - 1)) / sum; out.push(row.map((a) => ({ a, w: ratio(a) * h }))); row = []; sum = 0; };
  for (const a of items) { row.push(a); sum += ratio(a); if (sum * target + gap * (row.length - 1) >= width) flush(false); } flush(true); return out;
}

export default function Library() {
  const lab = useLab(), set = useUi((u) => u.set), [q, setQ] = useState(''), [kind, setKind] = useState<Kind | 'all'>('all'), [project, setProject] = useState('all'), [sort, setSort] = useState('new'), [fav, setFav] = useState(false), [size, setSize] = useState<'s' | 'm' | 'l'>('m'), [width, setWidth] = useState(1100), [picked, setPicked] = useState<string[]>([]);
  const items = useMemo(() => { const s = q.trim().toLowerCase(); return lab.assets.filter((a) => (kind === 'all' || a.kind === kind) && (project === 'all' || a.project === project) && (!fav || a.favourite) && (!s || `${a.name} ${a.prompt} ${a.tags.join(' ')} ${a.model} ${a.seed}`.toLowerCase().includes(s))).sort((a, b) => (sort === 'new' ? b.createdAt - a.createdAt : sort === 'slow' ? b.ms - a.ms : a.name.localeCompare(b.name))); }, [lab.assets, q, kind, project, sort, fav]);
  // pieces slide to their new places when filters change
  const move = (f: () => void) => { if (document.documentElement.dataset.motion === 'still' || !document.startViewTransition) f(); else document.startViewTransition({ update: () => flushSync(f), types: ['shuffle'] }); };
  const layout = rows(items, width, { s: 130, m: 210, l: 330 }[size]); let i = 0;
  return <div className="page library"><header className="page-top"><h1>Library</h1><p className="soft">{items.length} of {lab.assets.length} pieces</p></header>
    <div className="tools"><label className="search"><Icon name="search" /><span className="vh">Search the library</span><input type="search" className="input" placeholder="Search words, tags, models or seeds" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <Seg label="Type" value={kind} options={[['all', 'All'], ...(['image', 'video', 'audio', '3d'] as const).map((k) => [k, KIND_LABEL[k], KIND_ICON[k]] as const)]} onChange={(k) => move(() => setKind(k))} /><button type="button" className="chip" aria-pressed={fav} onClick={() => move(() => setFav(!fav))}><Icon name="star" />Favourites</button><span className="grow" />
      <Select label="Project" value={project} options={[['all', 'All projects'], ...lab.projects.map((p) => [p.id, p.name] as const)]} onChange={(v) => move(() => setProject(v))} /><Select label="Sort" value={sort} options={[['new', 'Newest first'], ['name', 'By name'], ['slow', 'Longest to make']]} onChange={(v) => move(() => setSort(v))} /><Seg label="Size" value={size} options={[['s', 'S'], ['m', 'M'], ['l', 'L']] as const} onChange={(v) => move(() => setSize(v))} /></div>
    <div ref={(el) => { if (!el) return; const o = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width))); o.observe(el); return () => o.disconnect(); }}>{layout.map((r, n) => <div className="shelf" key={n}>{r.map(({ a, w }) => { const on = picked.includes(a.id); return <figure key={a.id} className={`tile k-${a.kind}`} data-picked={on || undefined} style={{ width: w, '--i': Math.min(i++, 18), '--vt': items.length < 40 ? `v-${a.id}` : 'none' } as CSSProperties}>
      <button type="button" aria-label={`Open ${a.name}`} onClick={() => set({ viewing: a.id })} draggable onDragStart={(e) => e.dataTransfer.setData('text/asset', a.id)} style={{ aspectRatio: a.kind === 'audio' ? 1.5 : a.kind === '3d' ? 1 : `${a.width}/${a.height}` }}>{a.kind === 'audio' ? <Wave asset={a} compact height={120} /> : a.kind === 'video' ? <Clip asset={a} hover /> : a.poster ? <img src={a.poster} alt={a.prompt || a.name} loading="lazy" className={a.tags.includes('cut-out') ? 'cut' : ''} /> : <span className="blank"><Icon name={KIND_ICON[a.kind]} /></span>}</button>
      <figcaption><Icon name={KIND_ICON[a.kind]} /><span className="clip">{a.name}</span><span className="mono">{size === 's' ? '' : sort === 'slow' ? span(a.ms) : ago(a.createdAt)}</span></figcaption><input type="checkbox" className="check" aria-label={`Select ${a.name}`} checked={on} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== a.id) : [...p, a.id]))} /></figure>; })}</div>)}</div>
    {!items.length && <div className="none-found"><WovenText as="p" size={64}>No match</WovenText><p className="soft">Nothing here fits {q ? `“${q}”` : 'these filters'}.</p><Button tone="quiet" onClick={() => move(() => { setQ(''); setKind('all'); setProject('all'); setFav(false); })}>Clear the filters</Button></div>}
    {picked.length > 0 && <div className="tray"><strong>{picked.length} selected</strong><Button tone="quiet" small onClick={() => setPicked([])}>Clear</Button><Button tone="quiet" small icon="star" onClick={() => { picked.forEach((id) => { if (!lab.assets.find((a) => a.id === id)?.favourite) lab.favourite(id); }); setPicked([]); }}>Favourite</Button><Button small icon="up" disabled={picked.length !== 1} onClick={() => { lab.attach(picked[0]!); setPicked([]); useUi.getState().go('chat'); }}>Use in a prompt</Button></div>}
  </div>;
}
