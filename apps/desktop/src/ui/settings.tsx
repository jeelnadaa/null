import { useEffect, useRef, useState, type PointerEvent as PE } from 'react';
import { modelById, type Way } from '../engine/catalog';
import { call } from '../engine/link';
import { useLab } from '../engine/store';
import type { Asset } from '../engine/types';
import { Button, bytes, Dialog, Dropdown, Slider, Switch, type Choice } from './kit';

/** The longest edge of a painted area. The core fits it to the picture. */
const MASK_SIDE = 1536;

/**
 * The settings the chosen model really has, and nothing else. `source` is the file it works on:
 * a part of a recording is limited to its length, and an area is painted on its picture.
 */
export function Settings({ way, values, onChange, onReset, source }: { way: Way; values: Record<string, unknown>; onChange: (k: string, v: unknown) => void; onReset: () => void; source?: Asset }) {
  const lab = useLab(), m = modelById(way.model), [painting, setPainting] = useState(false), length = source?.kind === 'audio' ? source.seconds : undefined;
  const voices = lab.assets.filter((a) => a.kind === 'audio' && (a.seconds ?? 0) >= 6 && !a.deletedAt);
  return <fieldset className="settings"><legend className="row spread"><span>{m?.name} settings</span><button type="button" className="link-btn" onClick={onReset}>Reset</button></legend>
    <p className="soft">{way.does}</p>
    <div className="settings-grid">{way.params.map((x) => {
      const v = values[x.id], help = x.help && <span className="soft help">{x.help}</span>;
      if (x.kind === 'choice') {
        const choices: Choice[] = x.options.map((o) => {
          const extra = o.needs ? modelById(o.needs) : undefined, d = o.needs ? lab.downloads[o.needs] : undefined;
          const side = extra && !lab.ready.has(extra.id) ? <span className="side soft">{d && d.state !== 'paused' && d.state !== 'failed' ? `${Math.round((100 * (d.done ?? 0)) / Math.max(1, extra.size))}%` : `${bytes(extra.size)} download`}</span> : undefined;
          return { value: o.value, label: o.label, does: o.does, side, group: o.group };
        });
        return <div key={x.id}><label>{x.label}</label><Dropdown label={x.label} value={String(v ?? x.default)} onChange={(y) => onChange(x.id, y)} choices={choices} />{help}</div>;
      }
      if (x.kind === 'number') {
        // a part of a recording cannot go past its end
        const part = (x.id === 'start' || x.id === 'end') && length !== undefined, max = part ? Math.max(x.step, Math.floor(length! / x.step) * x.step) : x.max;
        const value = Math.min(Number(v ?? x.default), max);
        return <div key={x.id}><Slider label={x.label} value={value} min={x.min} max={max} step={x.step} unit={x.unit ?? ''} onChange={(y) => onChange(x.id, y)} />{help}{x.id === 'end' && length !== undefined && <PartBar length={length} start={Number(values.start ?? 0)} end={value} />}</div>;
      }
      if (x.kind === 'toggle') return <div key={x.id}><Switch label={x.label} hint={x.help} checked={Boolean(v ?? x.default)} onChange={(y) => onChange(x.id, y)} /></div>;
      if (x.kind === 'seed') return <div key={x.id}><label htmlFor={`s-${x.id}`}>{x.label}</label><input id={`s-${x.id}`} className="input mono" inputMode="numeric" placeholder="New each time" value={String(v ?? '')} onChange={(e) => onChange(x.id, e.target.value.replace(/\D/g, ''))} />{help}</div>;
      if (x.kind === 'mask') {
        const can = source?.kind === 'image';
        return <div key={x.id}><label>{x.label}</label><div className="row wrap">{can ? <Button small onClick={() => setPainting(true)}>{v ? 'Paint again' : 'Paint where to change'}</Button> : <span className="soft">Attach a picture first.</span>}{Boolean(v) && <><span className="chip">Painted</span><button type="button" className="link-btn" onClick={() => onChange(x.id, '')}>Clear</button></>}</div>{help}</div>;
      }
      if (x.kind === 'recording') {
        const choices: Choice[] = [{ value: '', label: `${m?.name ?? 'The model'}'s own voice`, does: 'No recording' }, ...voices.map((a) => ({ value: a.id, label: a.name, does: `${Math.round(a.seconds ?? 0)} s, ${a.model || 'brought in'}` }))];
        return <div key={x.id}><label>{x.label}</label><Dropdown label={x.label} value={String(v ?? '')} onChange={(y) => onChange(x.id, y)} choices={choices} />{help}{!voices.length && <span className="soft help">No recording of 6 seconds or more is in the library yet. Add one with the plus button.</span>}</div>;
      }
      return <div key={x.id} className="wide"><label htmlFor={`s-${x.id}`}>{x.label}</label><textarea id={`s-${x.id}`} className="input" rows={x.lines ?? 2} placeholder={x.placeholder} value={String(v ?? '')} onChange={(e) => onChange(x.id, e.target.value)} />{help}</div>;
    })}</div>
    {painting && source && <Painter picture={source} onDone={(id) => { onChange('mask', id); setPainting(false); }} onClose={() => setPainting(false)} />}
  </fieldset>;
}

/** Where the part to change sits in the recording. */
function PartBar({ length, start, end }: { length: number; start: number; end: number }) {
  const on = end > start + 0.4, a = (100 * start) / length, b = (100 * Math.min(end, length)) / length;
  return <div className="part-bar" role="img" aria-label={on ? `Changes ${start} to ${end} seconds of ${Math.round(length)}` : 'Changes the whole recording'}><i style={on ? { left: `${a}%`, width: `${b - a}%` } : { left: 0, width: '100%' }} /></div>;
}

/** Paint over the part of a picture that should change. White is sent to the core as "change here". */
export function Painter({ picture, onDone, onClose }: { picture: Asset; onDone: (id: string) => void; onClose: () => void }) {
  const img = useRef<HTMLImageElement>(null), cv = useRef<HTMLCanvasElement>(null), last = useRef<[number, number] | null>(null);
  const [size, setSize] = useState(48), [erase, setErase] = useState(false), [painted, setPainted] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const fit = () => {
    const i = img.current, c = cv.current; if (!i || !c || !i.naturalWidth) return;
    const k = Math.min(1, MASK_SIDE / Math.max(i.naturalWidth, i.naturalHeight));
    c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
  };
  useEffect(() => { if (img.current?.complete) fit(); }, []);
  const at = (e: PE<HTMLCanvasElement>): [number, number] => { const c = cv.current!, r = c.getBoundingClientRect(); return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height]; };
  const stroke = (from: [number, number], to: [number, number]) => {
    const c = cv.current!, g = c.getContext('2d')!, scale = c.width / c.getBoundingClientRect().width;
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over'; g.strokeStyle = '#ff4830'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = size * scale;
    g.beginPath(); g.moveTo(...from); g.lineTo(...to); g.stroke();
    if (!erase) setPainted(true);
  };
  const clear = () => { const c = cv.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); setPainted(false); };
  const use = async () => {
    const c = cv.current!, out = document.createElement('canvas'); out.width = c.width; out.height = c.height;
    const src = c.getContext('2d')!.getImageData(0, 0, c.width, c.height), g = out.getContext('2d')!, mask = g.createImageData(c.width, c.height);
    let any = false;
    for (let i = 0; i < src.data.length; i += 4) { const on = src.data[i + 3]! > 20; any ||= on; const v = on ? 255 : 0; mask.data[i] = v; mask.data[i + 1] = v; mask.data[i + 2] = v; mask.data[i + 3] = 255; }
    if (!any) { setError('Paint over the part that should change first.'); return; }
    g.putImageData(mask, 0, 0);
    setBusy(true); setError('');
    try {
      const blob = await new Promise<Blob>((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error('The painted area could not be made.'))), 'image/png'));
      const { id } = await call<{ id: string }>('POST', 'masks', blob);
      onDone(id);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return <Dialog open onClose={onClose} label="Paint where to change" className="painting"><div className="dlg painter">
    <h2>Paint where to change</h2><p className="soft">Everything you do not paint stays exactly as it is.</p>
    <div className="painter-stage"><div className="painter-frame"><img ref={img} src={picture.src} alt={picture.name} onLoad={fit} draggable={false} />
      <canvas ref={cv} aria-label="Painting area. Drag over the picture to paint." onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); last.current = p; stroke(p, p); }} onPointerMove={(e) => { if (!last.current) return; const p = at(e); stroke(last.current, p); last.current = p; }} onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} /></div></div>
    <div className="row wrap painter-tools"><div className="seg" role="group" aria-label="Brush"><button type="button" aria-pressed={!erase} onClick={() => setErase(false)}>Paint</button><button type="button" aria-pressed={erase} onClick={() => setErase(true)}>Erase</button></div>
      <div className="grow"><Slider label="Brush size" value={size} min={8} max={160} step={4} unit=" px" onChange={setSize} /></div><Button small tone="quiet" onClick={clear}>Clear</Button></div>
    {error && <p className="bad" role="alert">{error}</p>}
    <footer><Button tone="quiet" onClick={onClose}>Cancel</Button><Button disabled={!painted || busy} onClick={() => void use()}>{busy ? 'Saving…' : 'Use this area'}</Button></footer>
  </div></Dialog>;
}
