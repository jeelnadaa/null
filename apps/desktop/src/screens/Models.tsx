import { useEffect, useRef, useState } from 'react';
import { FILE_SIZES, MODELS, type Model } from '../engine/catalog';
import { useLab } from '../engine/store';
import type { Kind } from '../engine/types';
import { Bar, Button, bytes, Dialog, FIT, Icon, KIND_ICON, LICENCE, Seg, Select, Tag } from '../ui/kit';
import { KIND_LABEL, KIND_ORDER } from '../weave/colour';
import { useTheme } from '../weave/theme';

const COLS = 34, ROWS = 8;
/** Every model has its own card: the same holes the model manager punches while downloading. */
const holes = (id: string) => { let x = 2166136261; for (const c of id) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return Array.from({ length: COLS * ROWS }, () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % 100 < 50; }); };

function Punch({ id, kind, value, ready }: { id: string; kind: Kind; value: number; ready: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), t = useTheme(), shown = useRef(ready ? 1 : value), raf = useRef(0), to = ready ? 1 : value;
  useEffect(() => {
    const c = ref.current!, d = Math.min(2, devicePixelRatio || 1), h = holes(id), w = 238, H = 58; if (c.width !== w * d) { c.width = w * d; c.height = H * d; } const g = c.getContext('2d')!, dye = t.dyes[KIND_ORDER.indexOf(kind)]!, sx = w / COLS, sy = H / ROWS;
    const draw = () => { const still = t.motion === 'still'; shown.current = still || Math.abs(to - shown.current) < 0.002 ? to : shown.current + (to - shown.current) * 0.14; const f = shown.current * COLS; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, H); for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) { const on = h[y * COLS + x], hit = on && f > x, pop = hit && f - x < 1.5 && to < 1 ? 1.35 : 1; g.globalAlpha = hit ? 1 : on ? 0.3 : 0.14; g.fillStyle = hit ? dye : t.ink; g.beginPath(); g.arc((x + 0.5) * sx, (y + 0.5) * sy, (hit ? 2.3 : on ? 1.9 : 0.9) * pop, 0, 7); g.fill(); } if (shown.current !== to) raf.current = requestAnimationFrame(draw); };
    cancelAnimationFrame(raf.current); draw(); return () => cancelAnimationFrame(raf.current);
  }, [to, t.key, t.motion]);
  return <canvas ref={ref} className="punch" aria-hidden="true" />;
}

export default function Models() {
  const lab = useLab(), [kind, setKind] = useState<Kind | 'all'>('all'), [show, setShow] = useState('all'), [gone, setGone] = useState<Model | null>(null), [info, setInfo] = useState<Model | null>(null);
  const list = MODELS.filter((m) => (kind === 'all' || m.type === kind) && (show === 'all' || (show === 'ready' && lab.ready.has(m.id)) || (show === 'missing' && !lab.ready.has(m.id)) || (show === 'safe' && m.licence === 'open')));
  const files = new Set(MODELS.filter((m) => lab.ready.has(m.id)).flatMap((m) => m.files)), used = [...files].reduce((n, f) => n + (FILE_SIZES[f]?.size ?? 0), 0), active = Object.entries(lab.downloads), disk = 282e9 + 0;
  const keep = gone ? MODELS.filter((m) => m !== gone && lab.ready.has(m.id) && m.files.some((f) => gone.files.includes(f))) : [];
  return <div className="page models"><header className="page-top"><h1>Models</h1><p className="soft">{lab.ready.size} of {MODELS.length} on this PC, {bytes(used)}. Nothing downloads without your click.</p></header>
    <div className="disk"><div className="row spread"><span>{bytes(used)} of models</span><span className="mono soft">{bytes(disk)} free</span></div><div className="disk-bar" role="img" aria-label={`${bytes(used)} used by models`}>{KIND_ORDER.map((k) => { const s = [...new Set(MODELS.filter((m) => m.type === k && lab.ready.has(m.id)).flatMap((m) => m.files))].reduce((n, f) => n + (FILE_SIZES[f]?.size ?? 0), 0); return <i key={k} className={`k-${k}`} style={{ width: `${(s / (disk + used)) * 100}%` }} data-tip={`${KIND_LABEL[k]}: ${bytes(s)}`} />; })}</div></div>
    <div className="tools"><Seg label="Type" value={kind} options={[['all', 'All'], ...KIND_ORDER.map((k) => [k, KIND_LABEL[k], KIND_ICON[k]] as const)]} onChange={setKind} /><span className="grow" /><Select label="Show" value={show} options={[['all', 'Everything'], ['ready', 'On this PC'], ['missing', 'Not downloaded'], ['safe', 'Commercial use allowed']]} onChange={setShow} /></div>
    <ul className="model-grid">{list.map((m) => { const d = lab.downloads[m.id], ready = lab.ready.has(m.id), v = d ? (d.state === 'checking' ? 1 : d.done / m.size) : 0; return <li key={m.id}><article className={`model k-${m.type}`} data-ready={ready || undefined} aria-label={`${m.name} ${m.variant}`}>
      <div className="model-card"><Punch id={m.id} kind={m.type} value={v} ready={ready} /></div><h2>{m.name} <span>{m.variant}</span></h2><p className="soft">{m.does}</p>
      <div className="row wrap model-tags"><span className="chip">{FIT[m.fit]}</span><span className="chip" data-l={m.licence}>{LICENCE[m.licence]}</span></div>
      <div className="model-foot">{d ? <><Bar label={`${m.name} download`} value={d.state === 'checking' ? d.done / m.size : v} state={d.state === 'paused' ? 'still' : 'run'} size="thin" /><div className="row spread"><span className="mono" role="status">{d.state === 'checking' ? 'Checking' : d.state === 'paused' ? `Paused at ${Math.round(v * 100)}%` : `${bytes(d.done)} of ${bytes(m.size)}`}</span>{d.state !== 'checking' && <Button small tone="quiet" aria-label={`${d.state === 'paused' ? 'Resume' : 'Pause'} ${m.name}`} onClick={() => (d.state === 'paused' ? lab.download(m.id) : lab.pauseDownload(m.id))}>{d.state === 'paused' ? 'Resume' : 'Pause'}</Button>}</div></>
        : <div className="row spread"><span className="mono">{bytes(m.size)}</span><span className="row"><button type="button" className="link soft" aria-label={`Details of ${m.name} ${m.variant}`} onClick={() => setInfo(m)}>Details</button>{ready ? <Button small tone="quiet" aria-label={`Delete ${m.name} ${m.variant}`} onClick={() => setGone(m)}>Delete</Button> : <Button small aria-label={`Download ${m.name} ${m.variant}`} onClick={() => lab.download(m.id)}>Download</Button>}</span></div>}</div></article></li>; })}</ul>
    {!list.length && <div className="none-found"><p>No models match.</p><Button tone="quiet" onClick={() => { setKind('all'); setShow('all'); }}>Clear the filters</Button></div>}
    {active.length > 0 && <p className="vh" role="status">{active.length} downloads running</p>}
    <Dialog open={Boolean(gone)} onClose={() => setGone(null)} label="Delete a model">{gone && <div className="dlg"><h2>Delete {gone.name} {gone.variant}?</h2><p>{gone.does} will need another model, or this one again. It can be downloaded again later.</p>{keep.length > 0 && <p className="soft">Shared files stay, because {keep.slice(0, 3).map((k) => k.name).join(', ')}{keep.length > 3 ? ` and ${keep.length - 3} more` : ''} use them.</p>}<footer><Button tone="quiet" autoFocus onClick={() => setGone(null)}>Keep it</Button><Button tone="danger" onClick={() => { lab.deleteModel(gone.id); lab.toast({ title: `${gone.name} deleted`, kind: gone.type }); setGone(null); }}>Delete</Button></footer></div>}</Dialog>
    <Dialog open={Boolean(info)} onClose={() => setInfo(null)} label="Model details">{info && <div className="dlg"><Tag kind={info.type} /><h2>{info.name} {info.variant}</h2><p>{info.does}</p>{info.note && <p><Icon name="info" /> {info.note}</p>}<dl className="facts tall"><div><dt>Size</dt><dd className="mono">{bytes(info.size)}</dd></div><div><dt>On this PC</dt><dd>{FIT[info.fit]}</dd></div><div><dt>Licence</dt><dd>{info.licenceName}. {LICENCE[info.licence]}.</dd></div></dl><div className="table-box" tabIndex={0} role="region" aria-label="Files"><table className="data"><tbody>{info.files.map((f) => <tr key={f}><th scope="row" className="mono">{f.split('/').slice(-2).join('/')}</th><td>{bytes(FILE_SIZES[f]?.size ?? 0)}</td></tr>)}</tbody></table></div><footer><Button tone="quiet" onClick={() => setInfo(null)}>Close</Button></footer></div>}</Dialog></div>;
}
