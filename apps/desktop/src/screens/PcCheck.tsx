import type { System } from '../engine/types';
import { Icon } from '../ui/kit';

/** What null found, in plain words, with steps for everything that needs attention. */
export function PcCheck({ sys, full }: { sys: System; full?: boolean }) {
  const { verdict: v } = sys, bad = v.checks.filter((c) => !c.ok), shown = full ? v.checks : [...bad, ...v.checks.filter((c) => c.ok)].slice(0, Math.max(4, bad.length));
  return <div className="pc-check" data-level={v.level}><div><h3>{v.title}</h3><p className="soft">{v.detail}</p></div>
    <ul>{shown.map((c) => <li key={c.id} data-ok={c.ok || undefined}><Icon name={c.ok ? 'check' : 'info'} /><div><strong>{c.title}</strong> <span className="soft">{c.detail}</span>{c.fix.length > 0 && (c.fix.length > 1 || full ? <details open={!full && v.level === 'none'}><summary>How to fix this</summary><ol>{c.fix.map((f) => <li key={f}>{f}</li>)}</ol></details> : <p>{c.fix[0]}</p>)}</div></li>)}</ul></div>;
}
