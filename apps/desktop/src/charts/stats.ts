import type { Run } from '../engine/types';
import { KIND_LABEL, KIND_ORDER } from '../weave/colour';

/** Below this many runs a typical value is not trustworthy, and the interface says so. */
export const FEW = 5;
const sorted = (v: number[]) => [...v].sort((a, b) => a - b);
export const quantile = (v: number[], q: number) => { if (!v.length) return null; const s = sorted(v), i = (s.length - 1) * q, lo = Math.floor(i); return s[lo]! + (s[Math.min(s.length - 1, lo + 1)]! - s[lo]!) * (i - lo); };
const median = (v: number[]) => quantile(v, 0.5), sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const ok = (r: Run[]) => r.filter((x) => x.status === 'Finished');

export const secs = (s: number) => (s < 10 ? `${s.toFixed(1)} s` : s < 100 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')}` : `${(s / 3600).toFixed(1)} h`);
const pct = (v: number) => `${Math.round(v * 100)}%`, int = (v: number) => Math.round(v).toLocaleString();

export interface Measure { id: string; label: string; group: string; fmt: (v: number) => string; calc: (r: Run[]) => number | null; /** a typical value: needs enough runs to mean something */ typical?: boolean; additive?: boolean; estimate?: boolean; lowIsGood?: boolean; /** more or less of it is neither good nor bad */ neutral?: boolean }
export const MEASURES: Measure[] = [
  { id: 'runs', label: 'Jobs', group: 'Use', fmt: int, calc: (r) => r.length, additive: true, neutral: true },
  { id: 'kept', label: 'Results kept', group: 'Use', fmt: pct, calc: (r) => { const o = ok(r); return o.length ? o.filter((x) => x.kept).length / o.length : null; }, typical: true },
  { id: 'time', label: 'Typical time', group: 'Speed', fmt: secs, calc: (r) => median(ok(r).map((x) => x.total)), typical: true, lowIsGood: true },
  { id: 'slow', label: 'Slowest tenth', group: 'Speed', fmt: secs, calc: (r) => quantile(ok(r).map((x) => x.total), 0.9), typical: true, lowIsGood: true },
  { id: 'work', label: 'Typical generation time', group: 'Speed', fmt: secs, calc: (r) => median(ok(r).map((x) => x.work)), typical: true, lowIsGood: true },
  { id: 'wait', label: 'Typical queue wait', group: 'Speed', fmt: secs, calc: (r) => median(r.map((x) => x.wait)), typical: true, lowIsGood: true },
  { id: 'load', label: 'Time spent loading', group: 'Speed', fmt: secs, calc: (r) => (r.length ? sum(r.map((x) => x.load)) : null), additive: true, lowIsGood: true },
  { id: 'gpu', label: 'GPU time', group: 'Hardware', fmt: secs, calc: (r) => (r.length ? sum(r.map((x) => x.load + x.work)) : null), additive: true, neutral: true },
  { id: 'vram', label: 'Peak GPU memory', group: 'Hardware', fmt: (v) => `${v.toFixed(1)} GB`, calc: (r) => (r.length ? Math.max(...r.map((x) => x.vram)) : null) },
  { id: 'ram', label: 'Peak RAM', group: 'Hardware', fmt: (v) => `${v.toFixed(1)} GB`, calc: (r) => (r.length ? Math.max(...r.map((x) => x.ram)) : null) },
  { id: 'energy', label: 'Energy', group: 'Hardware', fmt: (v) => (v < 1000 ? `${Math.round(v)} Wh` : `${(v / 1000).toFixed(1)} kWh`), calc: (r) => (r.length ? sum(r.map((x) => x.wh)) : null), additive: true, estimate: true, neutral: true },
  { id: 'success', label: 'Finished', group: 'Reliability', fmt: pct, calc: (r) => (r.length ? ok(r).length / r.length : null), typical: true },
  { id: 'failed', label: 'Failures', group: 'Reliability', fmt: int, calc: (r) => r.filter((x) => x.status === 'Failed').length, additive: true, lowIsGood: true },
];
export const measure = (id: string) => MEASURES.find((m) => m.id === id)!;

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], day = 86_400_000;
export const weekStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
export const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const date = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export interface Dimension { id: string; label: string; get: (r: Run) => string; order?: string[] | 'number'; }
export const DIMENSIONS: Dimension[] = [
  { id: 'type', label: 'Type', get: (r) => KIND_LABEL[r.kind], order: KIND_ORDER.map((k) => KIND_LABEL[k]) },
  { id: 'capability', label: 'Task', get: (r) => r.capability }, { id: 'model', label: 'Model', get: (r) => r.model }, { id: 'project', label: 'Project', get: (r) => r.project },
  { id: 'size', label: 'Size or length', get: (r) => r.size, order: ['768', '1024', '1280', '1536', '2048', '480p', '544p', '704p', 'Short', 'Long', '30 s', '2 min'] },
  { id: 'quality', label: 'Quality', get: (r) => r.quality, order: ['Draft', 'Quality', 'Maximum'] }, { id: 'source', label: 'Asked by', get: (r) => r.source }, { id: 'status', label: 'Outcome', get: (r) => r.status, order: ['Finished', 'Failed', 'Cancelled'] },
  { id: 'cause', label: 'Failure cause', get: (r) => r.cause ?? 'No failure' }, { id: 'weekday', label: 'Weekday', get: (r) => DAYS[(new Date(r.at).getDay() + 6) % 7]!, order: DAYS },
  { id: 'hour', label: 'Hour', get: (r) => String(new Date(r.at).getHours()).padStart(2, '0'), order: Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')) },
  { id: 'week', label: 'Week', get: (r) => String(weekStart(r.at)), order: 'number' }, { id: 'from', label: 'Made from', get: (r) => (r.from === 'text' ? 'Words' : KIND_LABEL[r.from]), order: ['Words', ...KIND_ORDER.map((k) => KIND_LABEL[k])] },
];
export const dimension = (id: string) => DIMENSIONS.find((d) => d.id === id)!;
export const nameOf = (d: Dimension, key: string) => (d.id === 'week' ? date(Number(key)) : key);

export interface Cell { key: string; runs: Run[]; value: number | null; few: boolean }
export function group(runs: Run[], d: Dimension, m: Measure): Cell[] {
  const g = new Map<string, Run[]>(); for (const r of runs) { const k = d.get(r); (g.get(k) ?? g.set(k, []).get(k)!).push(r); }
  const cells = [...g].map(([key, rs]) => ({ key, runs: rs, value: m.calc(rs), few: Boolean(m.typical) && rs.length < FEW }));
  if (d.order === 'number') return cells.sort((a, b) => Number(a.key) - Number(b.key));
  if (Array.isArray(d.order)) { const o = d.order; return cells.sort((a, b) => o.indexOf(a.key) - o.indexOf(b.key)); }
  return cells.sort((a, b) => b.runs.length - a.runs.length);
}
export interface Grid { rows: string[]; cols: string[]; cell: (r: string, c: string) => Cell; max: number; min: number }
export function cross(runs: Run[], r: Dimension, c: Dimension, m: Measure): Grid {
  const rows = group(runs, r, m).map((x) => x.key), cols = (Array.isArray(c.order) && c.id === 'hour' ? c.order : group(runs, c, m).map((x) => x.key)), map = new Map<string, Run[]>();
  for (const x of runs) { const k = `${r.get(x)}\u0000${c.get(x)}`; (map.get(k) ?? map.set(k, []).get(k)!).push(x); }
  const cells = new Map<string, Cell>(); let max = -Infinity, min = Infinity;
  for (const a of rows) for (const b of cols) { const rs = map.get(`${a}\u0000${b}`) ?? [], value = rs.length ? m.calc(rs) : null; if (value !== null) { max = Math.max(max, value); min = Math.min(min, value); } cells.set(`${a}\u0000${b}`, { key: `${a} × ${b}`, runs: rs, value, few: Boolean(m.typical) && rs.length > 0 && rs.length < FEW }); }
  return { rows, cols, cell: (a, b) => cells.get(`${a}\u0000${b}`)!, max, min };
}

/** Plain findings, worked out by fixed rules. Each one keeps the runs it came from. */
export interface Finding { text: string; runs: Run[]; title: string }
export function findings(runs: Run[]): Finding[] {
  const out: Finding[] = [], total = sum(runs.map((r) => r.load + r.work)); if (runs.length < 30) return out;
  const swaps = runs.filter((r) => r.load > 1), load = sum(swaps.map((r) => r.load)); if (load / total > 0.04) out.push({ title: 'Jobs that loaded a model', runs: swaps, text: `Loading models took ${Math.round((load / total) * 100)}% of GPU time, across ${swaps.length.toLocaleString()} loads. Queueing similar jobs together would cut this.` });
  const oom = runs.filter((r) => r.cause === 'Out of memory'); if (oom.length) { const g = cross(oom, dimension('model'), dimension('size'), measure('runs')); let best: Cell | null = null; for (const r of g.rows) for (const c of g.cols) { const x = g.cell(r, c); if (x.runs.length > (best?.runs.length ?? 0)) best = x; } if (best) { const r = best.runs[0]!, all = runs.filter((x) => x.model === r.model && x.size === r.size); out.push({ title: `${r.model} at ${r.size}`, runs: all, text: `${r.model} at ${r.size} ran out of memory in ${best.runs.length} of ${all.length} jobs. One size smaller is safer on this GPU.` }); } }
  const now = Date.now(), recent = runs.filter((r) => now - r.at < 30 * day), before = runs.filter((r) => now - r.at >= 30 * day && now - r.at < 60 * day);
  for (const m of group(recent, dimension('model'), measure('runs')).slice(0, 4)) { const a = measure('work').calc(m.runs), old = before.filter((r) => r.model === m.key), b = measure('work').calc(old); if (a && b && old.length >= 20 && Math.abs(a / b - 1) > 0.07) { out.push({ title: `${m.key}, last 60 days`, runs: [...old, ...m.runs], text: `${m.key} is ${Math.round(Math.abs(a / b - 1) * 100)}% ${a < b ? 'faster' : 'slower'} than the month before (${secs(b)} to ${secs(a)} of generation).` }); break; } }
  return out;
}
export const csv = (runs: Run[]) => ['time,type,task,model,project,asked by,quality,size,outcome,cause,total s,wait s,load s,work s,peak gpu gb,energy wh,kept', ...runs.map((r) => [new Date(r.at).toISOString(), r.kind, r.capability, r.model, r.project, r.source, r.quality, r.size, r.status, r.cause ?? '', r.total.toFixed(1), r.wait.toFixed(1), r.load.toFixed(1), r.work.toFixed(1), r.vram.toFixed(1), r.wh.toFixed(2), r.kept].map((x) => (/[",\n]/.test(String(x)) ? `"${String(x).replaceAll('"', '""')}"` : x)).join(','))].join('\n');
