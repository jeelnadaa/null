import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Run } from '../engine/types';
import { contrast, hex, KIND_LABEL, KIND_ORDER, mix, rgb } from '../weave/colour';
import { useTheme } from '../weave/theme';
import { Icon } from '../ui/kit';
import { cross, dayStart, dimension, FEW, group, measure, nameOf, quantile, secs, weekStart, type Cell, type Dimension, type Measure } from './stats';

export type Open = (title: string, runs: Run[]) => void;
const day = 86_400_000;

/** Every chart sits in one of these: a question, the answer, and the same numbers as a table. */
export function Card({ title, note, children, table, wide, tools }: { title: string; note?: string; children: ReactNode; table?: [head: string[], rows: (string | number)[][]]; wide?: 1 | 2 | 3; tools?: ReactNode }) {
  const [asTable, setTable] = useState(false);
  return <section className="card" data-wide={wide}><header><div><h3>{title}</h3>{note && <p className="soft">{note}</p>}</div><div className="row">{tools}{table && <button type="button" className="chip" aria-pressed={asTable} onClick={() => setTable(!asTable)}>{asTable ? 'Chart' : 'Table'}</button>}</div></header>
    {asTable && table ? <div className="table-box" tabIndex={0} role="region" aria-label={`${title}, table`}><table className="data"><thead><tr>{table[0].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{table[1].map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody></table></div> : children}</section>;
}

export function Tile({ label, value, was, lowIsGood, neutral, spark, onClick, note }: { label: string; value: string; was?: number | null; lowIsGood?: boolean; neutral?: boolean; spark?: number[]; onClick?: () => void; note?: string }) {
  const good = neutral || was == null || Math.abs(was) < 0.01 ? null : was > 0 !== Boolean(lowIsGood), max = Math.max(...(spark ?? [1]), 0.0001);
  return <button type="button" className="stat" onClick={onClick}><span className="soft">{label}</span><strong>{value}</strong>{spark && <svg viewBox={`0 0 ${spark.length * 4} 24`} preserveAspectRatio="none" aria-hidden="true">{spark.map((v, i) => <rect key={i} x={i * 4} width="2" y={24 - Math.max(1, (v / max) * 24)} height={Math.max(1, (v / max) * 24)} style={{ '--i': i } as CSSProperties} />)}</svg>}<span className="delta">{was == null ? note ?? ' ' : Math.abs(was) < 0.005 ? 'Same as before' : <><b data-good={good ?? undefined}>{was > 0 ? '▲' : was < 0 ? '▼' : ''} {Math.abs(Math.round(was * 100))}%</b> <span className="soft">than before</span></>}</span></button>;
}

/** Ranked bars on one shared baseline. */
export function Ranked({ cells, d, m, open, limit = 12 }: { cells: Cell[]; d: Dimension; m: Measure; open: Open; limit?: number }) {
  const list = (Array.isArray(d.order) || d.order === 'number' ? cells : [...cells].sort((a, b) => (b.value ?? -1) - (a.value ?? -1))).slice(0, limit), max = Math.max(...list.map((c) => c.value ?? 0), 0.0001);
  return <ul className="ranked">{list.map((c, i) => { const k = c.runs[0]?.kind, same = c.runs.every((r) => r.kind === k); return <li key={c.key} className={same && (d.id === 'model' || d.id === 'capability' || d.id === 'type') ? `k-${k}` : 'k-ink'}><button type="button" onClick={() => open(nameOf(d, c.key), c.runs)} data-tip={`${c.runs.length} jobs${c.few ? '. Too few to be sure.' : ''}`}><span className="clip">{nameOf(d, c.key)}</span><span className="track"><i style={{ scale: `${(c.value ?? 0) / max} 1`, '--i': i } as CSSProperties} data-few={c.few || undefined} /></span><span className="mono">{c.value == null ? 'no data' : m.fmt(c.value)}{c.few && '*'}</span></button></li>; })}</ul>;
}

/** Jobs over time, split by type. Days for short periods, weeks for long ones. */
export function OverTime({ runs, from, to, open }: { runs: Run[]; from: number; to: number; open: Open }) {
  const weekly = to - from > 46 * day, start = weekly ? weekStart : dayStart, bins: number[] = []; for (let t = start(from + 1); t <= to; ) { bins.push(t); const n = new Date(t); n.setDate(n.getDate() + (weekly ? 7 : 1)); t = n.getTime(); }
  const by = bins.map((b) => { const rs = runs.filter((r) => start(r.at) === b); return { b, rs, parts: KIND_ORDER.map((k) => rs.filter((r) => r.kind === k).length) }; }), max = Math.max(...by.map((x) => x.rs.length), 1), top = nice(max), H = 190, W = 1000, w = W / bins.length;
  const label = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), every = Math.ceil(bins.length / 8);
  return <div className="chart"><Legend /><div className="plot" style={{ height: H + 26 }}><Axis top={top} h={H} /><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} role="img" aria-label={`Jobs per ${weekly ? 'week' : 'day'} by type`}>{by.map((x, i) => { let y = H; return <g key={x.b} style={{ '--i': i } as CSSProperties} className="col">{x.parts.map((n, k) => { const h = (n / top) * H; y -= h; return n ? <rect key={k} x={i * w + Math.min(2, w * 0.12)} width={Math.max(1.5, w - Math.min(4, w * 0.24))} y={y} height={Math.max(0.8, h - 1.5)} className={`f-${KIND_ORDER[k]}`} /> : null; })}</g>; })}</svg>
    <div className="hits">{by.map((x) => <button type="button" key={x.b} aria-label={`${label(x.b)}: ${x.rs.length} jobs`} data-tip={`${weekly ? 'Week of ' : ''}${label(x.b)}: ${x.rs.length} jobs. ${x.parts.map((n, k) => (n ? `${KIND_LABEL[KIND_ORDER[k]!]} ${n}` : '')).filter(Boolean).join(', ')}`} onClick={() => open(`${weekly ? 'Week of ' : ''}${label(x.b)}`, x.rs)} />)}</div><div className="x-labels" aria-hidden="true">{bins.map((b, i) => (i % every === 0 ? <span key={b} style={{ left: `${((i + 0.5) / bins.length) * 100}%` }}>{label(b)}</span> : null))}</div></div></div>;
}
const Legend = () => <ul className="legend">{KIND_ORDER.map((k) => <li key={k} className={`tag k-${k}`}>{KIND_LABEL[k]}</li>)}</ul>;
const nice = (v: number) => { const p = 10 ** Math.floor(Math.log10(v)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 8 ? 8 : 10) * p; };
const Axis = ({ top, h, fmt = (v) => String(Math.round(v)) }: { top: number; h: number; fmt?: (v: number) => string }) => <div className="axis" aria-hidden="true" style={{ height: h }}>{[1, 0.5, 0].map((f) => <span key={f} style={{ top: `${(1 - f) * 100}%` }}><em>{fmt(top * f)}</em></span>)}</div>;

/** A matrix is a weaving draft: rows crossing columns, darker where there is more. The value is always printed,
 *  in pure black or white, because one of the two always reaches 4.5:1. */
export function Matrix({ runs, r, c, m, open, labels = true }: { runs: Run[]; r: Dimension; c: Dimension; m: Measure; open: Open; labels?: boolean }) {
  const t = useTheme(), g = cross(runs, r, c, m), base = rgb(t.dark ? '#1a1b1d' : '#f4f5f5'), ink = rgb(t.ink), root = g.max / Math.max(g.min, 0.0001) > 30;
  const level = (v: number) => { const f = root ? Math.sqrt(Math.max(0, v) / g.max) : g.max === g.min ? 0.6 : (v - Math.min(g.min, 0)) / (g.max - Math.min(g.min, 0)); return 0.05 + 0.9 * f; };
  return <div className="matrix-box" tabIndex={0} role="region" aria-label={`${m.label} by ${r.label.toLowerCase()} and ${c.label.toLowerCase()}`}><table className="matrix" data-bare={!labels || undefined}><thead><tr><td /><>{g.cols.map((x, i) => <th key={x} scope="col">{labels || i % 3 === 0 ? <span>{nameOf(c, x)}</span> : null}</th>)}</></tr></thead><tbody>{g.rows.map((a, y) => <tr key={a}><th scope="row"><span className="clip">{nameOf(r, a)}</span></th>{g.cols.map((b, x) => { const z = g.cell(a, b), bad = z.runs.some((q) => q.cause === 'Out of memory'); if (z.value == null) return <td key={b} className="none"><span className="vh">no data</span></td>; const fill = mix(base, ink, level(z.value)), text = contrast(fill, [0, 0, 0]) > contrast(fill, [1, 1, 1]) ? '#000' : '#fff'; return <td key={b}><button type="button" style={{ background: hex(fill), color: text, '--i': x + y } as CSSProperties} data-tip={`${nameOf(r, a)} × ${nameOf(c, b)}: ${m.fmt(z.value)} from ${z.runs.length} jobs${z.few ? '. Too few to be sure.' : ''}${bad ? ' Some ran out of memory.' : ''}`} aria-label={`${nameOf(r, a)}, ${nameOf(c, b)}: ${m.fmt(z.value)}, ${z.runs.length} jobs`} onClick={() => open(`${nameOf(r, a)} × ${nameOf(c, b)}`, z.runs)}>{labels && <>{m.fmt(z.value)}{z.few && '*'}</>}{bad && labels && m.id !== 'runs' && <i className="oom" aria-hidden="true" />}</button></td>; })}</tr>)}</tbody></table></div>;
}

/** The middle half of runs as a band, the typical run as a line. */
export function Trend({ runs, open }: { runs: Run[]; open: Open }) {
  const ok = runs.filter((r) => r.status === 'Finished'), weeks = group(ok, dimension('week'), measure('time')), W = 1000, H = 190; if (weeks.length < 2) return <p className="soft">Not enough weeks yet to show a trend.</p>;
  const q = weeks.map((w) => [0.25, 0.5, 0.75].map((p) => quantile(w.runs.map((r) => r.total), p)!)), top = nice(Math.max(...q.map((x) => x[2]!)) * 1.05), X = (i: number) => (i / (weeks.length - 1)) * W, Y = (v: number) => H - (v / top) * H;
  return <div className="chart"><div className="plot" style={{ height: H + 26 }}><Axis top={top} h={H} fmt={(v) => (v ? secs(v) : '0')} /><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} role="img" aria-label="Typical time per week, with the middle half of runs"><path className="band" d={`M${q.map((x, i) => `${X(i)},${Y(x[2]!)}`).join('L')}L${[...q].reverse().map((x, i) => `${X(q.length - 1 - i)},${Y(x[0]!)}`).join('L')}Z`} /><path className="line" pathLength={1} d={`M${q.map((x, i) => `${X(i)},${Y(x[1]!)}`).join('L')}`} /></svg>
    <div className="hits edge">{weeks.map((w, i) => <button type="button" key={w.key} aria-label={`Week of ${nameOf(dimension('week'), w.key)}: ${secs(q[i]![1]!)}`} data-tip={`Week of ${nameOf(dimension('week'), w.key)}: typically ${secs(q[i]![1]!)}, ${w.runs.length} jobs`} onClick={() => open(`Week of ${nameOf(dimension('week'), w.key)}`, w.runs)}><i style={{ top: Y(q[i]![1]!) }} /></button>)}</div><div className="x-labels edge" aria-hidden="true">{weeks.map((w, i) => (i % Math.ceil(weeks.length / 6) === 0 ? <span key={w.key} style={{ left: `${(i / (weeks.length - 1)) * 100}%` }}>{nameOf(dimension('week'), w.key)}</span> : null))}</div></div></div>;
}

export function Spread({ runs, open }: { runs: Run[]; open: Open }) {
  const v = runs.filter((r) => r.status === 'Finished'); if (v.length < FEW) return <p className="soft">Needs at least {FEW} finished jobs.</p>;
  const lim = quantile(v.map((r) => r.total), 0.98)!, n = 24, step = lim / n, bins = Array.from({ length: n }, (_, i) => v.filter((r) => Math.min(n - 1, Math.floor(r.total / step)) === i)), max = Math.max(...bins.map((b) => b.length)), med = quantile(v.map((r) => r.total), 0.5)!, p90 = quantile(v.map((r) => r.total), 0.9)!;
  return <div className="spread-chart">{bins.map((b, i) => <button type="button" key={i} style={{ '--h': b.length / max, '--i': i } as CSSProperties} aria-label={`${secs(i * step)} to ${secs((i + 1) * step)}: ${b.length} jobs`} data-tip={`${secs(i * step)} to ${secs((i + 1) * step)}: ${b.length} jobs`} onClick={() => open(`${secs(i * step)} to ${secs((i + 1) * step)}`, b)} />)}<span className="mark-line" style={{ left: `${(med / lim) * 100}%` }}><em>Typical {secs(med)}</em></span><span className="mark-line low" style={{ left: `${Math.min(97, (p90 / lim) * 100)}%` }}><em>Slowest tenth {secs(p90)}</em></span></div>;
}

type Spot = { x: number; y: number; w: number; r: number };
/** Puts each name on the first side where it covers neither another name nor another mark. */
function place(s: Spot[]): ('right' | 'left' | 'above' | 'below')[] {
  const box = (p: Spot, at: string) => { const h = 16, g = p.r + 5; return at === 'right' ? [p.x + g, p.y - h / 2, p.x + g + p.w, p.y + h / 2] : at === 'left' ? [p.x - g - p.w, p.y - h / 2, p.x - g, p.y + h / 2] : at === 'above' ? [p.x - p.w / 2, p.y - g - h, p.x + p.w / 2, p.y - g] : [p.x - p.w / 2, p.y + g, p.x + p.w / 2, p.y + g + h]; };
  const hit = (a: number[], b: number[]) => a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!, used: number[][] = s.map((p) => [p.x - p.r - 4, p.y - p.r, p.x + p.r + 4, p.y + p.r]);
  return s.map((p, i) => { for (const at of ['right', 'left', 'above', 'below'] as const) { const b = box(p, at); if (b[0]! >= -10 && b[2]! <= 830 && !used.some((u, k) => k !== i && hit(b, u))) { used.push(b); return at; } } return 'right'; });
}

/** Is the slow model worth it? Time against how often its results are kept. */
export function Worth({ runs, open }: { runs: Run[]; open: Open }) {
  const g = group(runs, dimension('model'), measure('time')).filter((c) => c.value && c.runs.length >= FEW), lo = Math.log10(1), hi = Math.log10(900), W = 100, spots = place(g.map((c) => ({ x: ((Math.log10(c.value!) - lo) / (hi - lo)) * 780, y: (1 - (measure('kept').calc(c.runs) ?? 0)) * 360, w: c.key.replace(/ (TI2V|Image)/, '').length * 7.4, r: (8 + Math.sqrt(c.runs.length) * 1.1) / 2 })));
  return <div className="scatter" role="group" aria-label="Typical time against results kept, one mark per model"><div className="grid-y" aria-hidden="true">{[100, 75, 50, 25, 0].map((p) => <span key={p} style={{ bottom: `${p}%` }}><em>{p}%</em></span>)}</div><div className="grid-x" aria-hidden="true">{[1, 10, 60, 600].map((s) => <span key={s} style={{ left: `${((Math.log10(s) - lo) / (hi - lo)) * W}%` }}><em>{s < 60 ? `${s} s` : `${s / 60} min`}</em></span>)}</div>
    {g.map((c, i) => { const keep = measure('kept').calc(c.runs) ?? 0, x = ((Math.log10(c.value!) - lo) / (hi - lo)) * W, y = keep * 100; return <button type="button" key={c.key} className={`k-${c.runs[0]!.kind}`} style={{ left: `${x}%`, bottom: `${y}%`, '--z': `${8 + Math.sqrt(c.runs.length) * 1.1}px`, '--i': i } as CSSProperties} data-at={spots[i]} data-tip={`${c.key}: ${secs(c.value!)}, ${Math.round(keep * 100)}% kept, ${c.runs.length} jobs`} aria-label={`${c.key}: typically ${secs(c.value!)}, ${Math.round(keep * 100)} percent kept`} onClick={() => open(c.key, c.runs)}><i /><span>{c.key.replace(/ (TI2V|Image)/, '')}</span></button>; })}</div>;
}

/** Where the time goes, as one bar. */
export function Stages({ runs }: { runs: Run[] }) {
  const parts = ([['Waiting', 'wait'], ['Loading', 'load'], ['Generating', 'work'], ['Saving', 'save']] as const).map(([l, k]) => [l, runs.reduce((n, r) => n + r[k], 0)] as const), all = parts.reduce((n, p) => n + p[1], 0) || 1;
  return <div><div className="split" role="img" aria-label={parts.map(([l, v]) => `${l} ${Math.round((v / all) * 100)} percent`).join(', ')}>{parts.map(([l, v], i) => <span key={l} data-p={i} style={{ flexGrow: Math.max(0.004, v / all) }} />)}</div><ul className="split-key">{parts.map(([l, v], i) => <li key={l}><i data-p={i} /><span>{l}</span><span className="mono">{Math.round((v / all) * 100)}%</span><span className="mono soft">{secs(v / Math.max(1, runs.length))} each</span></li>)}</ul></div>;
}

/** The last day of GPU work, drawn to scale, so idle gaps and model changes are visible. */
export function DayLine({ runs, open }: { runs: Run[]; open: Open }) {
  const end = Math.max(...runs.map((r) => r.at + r.total * 1000), 0), from = end - day, rs = runs.filter((r) => r.at >= from); if (!rs.length) return <p className="soft">Nothing ran in this day.</p>;
  const hours = Array.from({ length: 9 }, (_, i) => from + (i * day) / 8);
  return <div className="day-line">{KIND_ORDER.map((k) => <div key={k} className={`lane k-${k}`}><span>{KIND_LABEL[k]}</span><div>{rs.filter((r) => r.kind === k).map((r, i) => <button type="button" key={i} data-bad={r.status === 'Failed' || undefined} style={{ left: `${((r.at - from) / day) * 100}%`, width: `max(3px, ${((r.total * 1000) / day) * 100}%)` }} data-tip={`${r.capability}, ${r.model}: ${secs(r.total)}${r.status !== 'Finished' ? `, ${r.status.toLowerCase()}` : ''}`} aria-label={`${r.capability} with ${r.model}, ${secs(r.total)}, ${r.status}`} onClick={() => open(`${r.capability}, ${r.model}`, [r])} />)}</div></div>)}<div className="lane hours" aria-hidden="true"><span /><div>{hours.map((h) => <em key={h} style={{ left: `${((h - from) / day) * 100}%` }}>{new Date(h).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</em>)}</div></div></div>;
}

/** A year at a glance: one square per day. */
export function Calendar({ runs, open }: { runs: Run[]; open: Open }) {
  const t = useTheme(), days = new Map<number, Run[]>(); for (const r of runs) { const d = dayStart(r.at); (days.get(d) ?? days.set(d, []).get(d)!).push(r); }
  const max = Math.max(...[...days.values()].map((d) => d.length), 1), weeks: number[][] = []; let w = weekStart(Date.now() - 17 * 7 * day); while (w <= Date.now()) { weeks.push(Array.from({ length: 7 }, (_, i) => { const x = new Date(w); x.setDate(x.getDate() + i); return x.getTime(); })); const n = new Date(w); n.setDate(n.getDate() + 7); w = n.getTime(); }
  const base = rgb(t.dark ? '#1a1b1d' : '#f4f5f5'), ink = rgb(t.ink);
  return <div className="calendar" role="group" aria-label="Jobs per day">{weeks.map((k, i) => <div key={k[0]} style={{ '--i': i } as CSSProperties}>{k.map((d) => { const rs = days.get(d) ?? [], l = `${new Date(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: ${rs.length} jobs`; return d > Date.now() ? <span key={d} /> : <button type="button" key={d} tabIndex={rs.length ? 0 : -1} aria-label={l} data-tip={l} style={{ background: hex(mix(base, ink, rs.length ? 0.12 + 0.8 * Math.sqrt(rs.length / max) : 0.05)) }} onClick={() => rs.length && open(l, rs)} />; })}</div>)}</div>;
}
export const Note = ({ children }: { children: ReactNode }) => <p className="note-line soft"><Icon name="info" />{children}</p>;
