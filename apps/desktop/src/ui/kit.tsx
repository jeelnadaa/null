import { Component, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import type { BarKind, Job, Kind } from '../engine/types';
import { KIND_LABEL } from '../weave/colour';

// ------------------------------------------------------------------ icons, drawn for this app: straight threads, square ends
const PATHS = {
  chat: 'M3 5h14v9H9l-4 3v-3H3z M6.5 8h7 M6.5 11h4.5', library: 'M3 4h6v5H3z M11 4h6v8h-6z M3 11h6v5H3z M11 14h6v2h-6z', pipelines: 'M2.5 4h5v4h-5z M12.5 12h5v4h-5z M7.5 6H10v8h2.5', models: 'M3 4h14v12H3z M6 7.5h.01 M10 7.5h.01 M14 7.5h.01 M6 12.5h.01 M10 12.5h.01',
  activity: 'M2 10h4l2-5 4 10 2-5h4', statistics: 'M3 17V9 M8 17V4 M13 17v-6 M18 17H2', dictation: 'M10 3v8 M7 5v4 M13 5v4 M4 9.5v1.5a6 6 0 0 0 12 0V9.5 M10 17v-1', agents: 'M4 6h12v8H4z M10 3v3 M7.5 9.5v1 M12.5 9.5v1 M2 9v3 M18 9v3', settings: 'M3 6h8 M15 6h2 M11 4v4h3V4z M3 14h2 M9 14h8 M5.500 12v4h3v-4z',
  plus: 'M10 4v12 M4 10h12', close: 'M5 5l10 10 M15 5L5 15', search: 'M4 8.500a4.500 4.500 0 1 0 9 0a4.500 4.500 0 1 0-9 0 M12 12l5 5', send: 'M10 16V4 M5 9l5-5 5 5', mic: 'M8 3h4v8H8z M5 9v2a5 5 0 0 0 10 0V9 M10 16v2', play: 'M6 4l10 6-10 6z', pause: 'M6 4v12 M13 4v12', star: 'M10 3l2.200 4.600 5 .7-3.600 3.500.9 5L10 14.400 5.500 16.800l.9-5L2.800 8.300l5-.7z',
  trash: 'M4 6h12 M8 6V4h4v2 M5.500 6l1 11h7l1-11', edit: 'M4 16l1-4 8.500-8.500 3 3L8 15z', upscale: 'M4 9V4h5 M16 11v5h-5 M4 4l5 5 M16 16l-5-5', cutout: 'M7 4a3 3 0 1 0 .01 0 M3 16c0-4 8-4 8 0 M14 4h3v3 M14 16h3v-3', video: 'M3 5h14v10H3z M6 5v10 M14 5v10', cube: 'M10 3l6 3.500v7L10 17l-6-3.500v-7z M4 6.500l6 3.500 6-3.500 M10 10v7', more: 'M4.500 10h.01 M10 10h.01 M15.500 10h.01',
  down: 'M10 3v10 M5.500 9l4.500 4.500L14.500 9 M4 17h12', left: 'M12 5l-5 5 5 5', right: 'M8 5l5 5-5 5', check: 'M4 10.500l4 4 8-9', sidebar: 'M3 4h14v12H3z M8 4v12', stage: 'M3 4h14v12H3z M12 4v12', sun: 'M7 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M10 3v2 M10 15v2 M3 10h2 M15 10h2', sound: 'M4 8v4h3l4 3V5L7 8z M14 7.500a4 4 0 0 1 0 5', mute: 'M4 8v4h3l4 3V5L7 8z M14 8l4 4 M18 8l-4 4', undo: 'M4 8h8a4 4 0 0 1 0 8H8 M7 5L4 8l3 3', copy: 'M7 7h9v10H7z M4 13V3h9', link: 'M8 12l4-4 M9 5.500L11 4l5 5-1.500 2 M11 14.500L9 16l-5-5 1.500-2', lock: 'M5 9h10v8H5z M7 9V6a3 3 0 0 1 6 0v3', folder: 'M3 5h5l2 2h7v9H3z', up: 'M10 16V4 M5 9l5-5 5 5', stop: 'M5 5h10v10H5z', compare: 'M10 3v14 M3 6h5v8H3z M12 6h5v8h-5z', info: 'M10 9v5 M10 6h.01 M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0', image: 'M3 4h14v12H3z M3 13l4-4 4 4 2-2 4 4', audio: 'M3 8v4 M6.500 5v10 M10 7v6 M13.500 3v14 M17 8v4', language: 'M3 5h14 M3 9h14 M3 13h9',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => <svg className="i" viewBox="0 0 20 20" aria-hidden="true"><path d={PATHS[name]} /></svg>;
export const KIND_ICON: Record<Kind, IconName> = { image: 'image', video: 'video', audio: 'audio', '3d': 'cube', language: 'language' };

// ------------------------------------------------------------------ controls
type Btn = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'quiet' | 'dye' | 'danger'; small?: boolean; icon?: IconName };
export const Button = ({ tone, small, icon, className = '', children, ...p }: Btn) => <button type="button" {...p} className={`btn ${tone ?? ''} ${small ? 'small' : ''} ${className}`}>{icon && <Icon name={icon} />}{children}</button>;
/** Icon buttons always carry a name. It is read aloud and shown as the tooltip. */
export const IconButton = ({ label, icon, hint, className = '', ...p }: Omit<Btn, 'tone' | 'small'> & { label: string; icon: IconName; hint?: string }) => <button type="button" aria-label={label} data-tip={label} data-key={hint} {...p} className={`icon ${className}`}><Icon name={icon} /></button>;

export function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string, IconName?])[]; onChange: (v: T) => void }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, text, icon]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{icon && <Icon name={icon} />}<span>{text}</span></button>)}</div>;
}
export const Switch = ({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) => (
  <label className="row spread" style={{ minHeight: 'var(--hit)', cursor: 'pointer' }}><span>{label}{hint && <span className="soft" style={{ display: 'block', fontSize: 'var(--t-s)' }}>{hint}</span>}</span><input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>);
export function Slider({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  const id = useId();
  return <div><div className="row spread"><label htmlFor={id}>{label}</label><output className="mono" htmlFor={id}>{value}{unit}</output></div><input id={id} className="slider" type="range" min={min} max={max} step={step} value={value} style={{ '--v': `${((value - min) / (max - min)) * 100}%` } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} /></div>;
}
/** One choice in a dropdown. `does` is a short line under it; `group` puts it under a heading. */
export interface Choice { value: string; label: string; does?: string; group?: string; side?: ReactNode; off?: boolean; kind?: Kind }
/** A dropdown of our own: headings, a line of explanation per choice, search for long lists, and full keyboard use. */
export function Dropdown({ label, value, choices, onChange, small, wide, shown }: { label: string; value: string; choices: Choice[]; onChange: (v: string) => void; small?: boolean; wide?: boolean; shown?: ReactNode }) {
  const id = useId(), anchor = `--d${id.replace(/[^a-z0-9]/gi, '')}`, box = useRef<HTMLDivElement>(null), [q, setQ] = useState(''), [at, setAt] = useState(0), [isOpen, setOpen] = useState(false), now = choices.find((c) => c.value === value);
  const list = choices.filter((c) => !q || `${c.label} ${c.does ?? ''} ${c.group ?? ''}`.toLowerCase().includes(q.toLowerCase())), many = choices.length > 9;
  const pick = (c?: Choice) => { if (!c || c.off) return; onChange(c.value); box.current?.hidePopover(); };
  const keys = (e: React.KeyboardEvent) => {
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (move) { e.preventDefault(); setAt((i) => (i + move + list.length) % Math.max(1, list.length)); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setAt(e.key === 'Home' ? 0 : list.length - 1); }
    if (e.key === 'Enter') { e.preventDefault(); pick(list[at]); }
  };
  // the highlighted choice is announced: focus follows it, or with the search box focused, the box points at it
  useEffect(() => { const el = box.current?.querySelector<HTMLElement>(`[data-i="${at}"]`); el?.scrollIntoView({ block: 'nearest' }); if (el && box.current?.matches(':popover-open') && document.activeElement?.getAttribute('role') === 'option') el.focus(); }, [at]);
  let group: string | undefined;
  return <><button type="button" className={`select drop ${small ? 'small' : ''}`} aria-haspopup="listbox" aria-expanded={isOpen} aria-label={`${label}: ${now?.label ?? ''}`} data-tip={now?.does} popoverTarget={id} style={{ anchorName: anchor } as CSSProperties}>{shown ?? <span className="clip">{now?.label ?? label}</span>}<i aria-hidden="true" /></button>
    <div id={id} ref={box} popover="auto" className={`menu drop-list ${wide ? 'wide' : ''}`} style={{ positionAnchor: anchor } as CSSProperties} onKeyDown={keys} onToggle={(e) => { setOpen(e.newState === 'open'); if (e.newState === 'open') { setQ(''); const i = Math.max(0, choices.findIndex((c) => c.value === value)); setAt(i); setTimeout(() => (box.current?.querySelector(many ? 'input' : '[aria-selected=true]') as HTMLElement | null)?.focus(), 0); } }}>
      {many && <input className="input" role="combobox" aria-expanded="true" aria-controls={`${id}-l`} aria-activedescendant={list[at] ? `${id}-o${at}` : undefined} aria-label={`Search ${label}`} placeholder="Search" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} />}
      <div role="listbox" id={`${id}-l`} aria-label={label} tabIndex={-1}>{list.map((c, i) => { const head = c.group !== group ? (group = c.group) : undefined; return <div key={c.value} role="presentation">{head && <p className="drop-head">{head}</p>}
        <div role="option" id={`${id}-o${i}`} tabIndex={-1} data-i={i} aria-selected={c.value === value} aria-disabled={c.off || undefined} className={`${i === at ? 'at' : ''} ${c.kind ? `k-${c.kind}` : ''}`} onPointerMove={() => i !== at && setAt(i)} onClick={() => pick(c)}><span className="grow"><span className="drop-label">{c.label}</span>{c.does && <span className="drop-does">{c.does}</span>}</span>{c.side}</div></div>; })}
        {!list.length && <p className="soft drop-head">Nothing matches “{q}”.</p>}</div></div></>;
}
export const Select = ({ label, value, options, onChange }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void }) => <Dropdown label={label} value={value} onChange={onChange} choices={options.map(([v, l]) => ({ value: v, label: l }))} />;
export const Tag = ({ kind, children }: { kind: Kind; children?: ReactNode }) => <span className={`tag k-${kind}`}>{children ?? KIND_LABEL[kind]}</span>;

// ------------------------------------------------------------------ progress
/** One bar for every wait in the app. `kind` says how it was measured, and an estimate always looks like one. */
export function Bar({ value, label, kind = 'exact', state = 'run', size }: { value: number; label: string; kind?: BarKind; state?: 'run' | 'done' | 'still'; size?: 'thin' }) {
  return <span className="bar" data-kind={kind} data-state={state} data-size={size} style={{ '--v': value } as CSSProperties}><progress max={1} value={value} aria-label={label} /><i aria-hidden="true" /></span>;
}
/** The whole job as one bar, with a segment for every real stage. */
export function JobBar({ job, size }: { job: Job; size?: 'thin' }) {
  return <div className="stages" role="group" aria-label={`${job.title}, stages`}>{job.phases.map((p, i) => {
    const v = job.state === 'done' || i < job.phase ? 1 : i === job.phase ? job.phaseFrac : 0;
    return <span key={p.id} style={{ '--w': Math.sqrt(p.ms) } as CSSProperties}><Bar label={p.label} value={v} kind={p.bar} size={size} state={i === job.phase && job.state === 'running' ? 'run' : v === 1 ? 'done' : 'still'} /></span>; })}</div>;
}
export const left = (ms: number) => (ms < 1500 ? 'Almost done' : ms < 60_000 ? `${Math.ceil(ms / 1000)} s left` : `${Math.round(ms / 60_000)} min left`);
export function jobLine(j: Job): string {
  const p = j.phases[j.phase]!;
  if (j.state === 'queued') return 'Waiting in the queue'; if (j.state === 'cancelled') return 'Cancelled'; if (j.state === 'failed') return j.error ?? 'Failed'; if (j.state === 'done') return 'Finished'; if (j.note) return j.note;
  const count = (v: number) => (Number.isInteger(v) ? v : v.toFixed(1));
  // words are counted as they come: how many there will be is not known
  return p.steps ? `${p.label}, ${count(Math.min(p.steps, p.unit === 'steps' ? j.step + 1 : j.step))} of ${count(p.steps)} ${p.unit ?? ''}`.trim() : p.unit === 'words' && j.step ? `${p.label}, ${j.step} words` : p.label;
}

// ------------------------------------------------------------------ overlays
export function Dialog({ open, onClose, label, className = '', children }: { open: boolean; onClose: () => void; label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), isOpen = useRef(open);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  isOpen.current = open;
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open, mounted]);
  if (!mounted) return null;
  return <dialog ref={ref} className={className} aria-label={label} closedby="any" onClose={() => { onClose(); setTimeout(() => { if (!isOpen.current) setMounted(false); }, 320); }}>{children}</dialog>;
}
/** A button with a menu. Arrow keys move, Esc closes, focus returns to the button. */
export function Menu({ label, icon = 'more', items }: { label: string; icon?: IconName; items: ({ text: string; icon?: IconName; run: () => void } | 'line')[] }) {
  const id = useId(), ref = useRef<HTMLDivElement>(null), anchor = `--m${id.replace(/[^a-z0-9]/gi, '')}`;
  const keys = (e: React.KeyboardEvent) => { const all = [...ref.current!.querySelectorAll('button')], i = all.indexOf(document.activeElement as HTMLButtonElement); const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null; if (to !== null) { e.preventDefault(); all[(to + all.length) % all.length]?.focus(); } };
  return <><button type="button" className="icon" aria-label={label} data-tip={label} aria-haspopup="menu" popoverTarget={id} style={{ anchorName: anchor } as CSSProperties}><Icon name={icon} /></button>
    <div id={id} ref={ref} popover="auto" role="menu" aria-label={label} className="menu" style={{ positionAnchor: anchor } as CSSProperties} onKeyDown={keys} onToggle={(e) => { if (e.newState === 'open') ref.current?.querySelector('button')?.focus(); }}>
      {items.map((it, i) => (it === 'line' ? <hr key={i} /> : <button type="button" role="menuitem" tabIndex={-1} key={it.text} onClick={() => { ref.current?.hidePopover(); it.run(); }}>{it.icon && <Icon name={it.icon} />}{it.text}</button>))}</div></>;
}
/** One tooltip for the whole app. Works on hover and on keyboard focus. */
export function Tips() {
  const ref = useRef<HTMLDivElement>(null), [tip, setTip] = useState<[string, string?]>(['']);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, on: HTMLElement | null = null;
    const hide = () => { clearTimeout(timer); if (on?.style.getPropertyValue('anchor-name') === '--tip') on.style.removeProperty('anchor-name'); on = null; if (ref.current?.matches(':popover-open')) ref.current.hidePopover(); };
    const show = (e: Event) => { const el = (e.target as Element).closest?.<HTMLElement>('[data-tip]'); if (el === on) return; hide(); if (!el || (e.type === 'focusin' && !el.matches(':focus-visible'))) return; on = el; timer = setTimeout(() => { if (!el.isConnected || el.getAttribute('aria-expanded') === 'true') return; setTip([el.dataset.tip!, el.dataset.key]); const own = el.style.getPropertyValue('anchor-name'); if (!own) el.style.setProperty('anchor-name', '--tip'); ref.current?.style.setProperty('position-anchor', own || '--tip'); ref.current?.showPopover(); }, e.type === 'focusin' ? 120 : 420); };
    document.addEventListener('pointerover', show); document.addEventListener('focusin', show); document.addEventListener('pointerdown', hide); document.addEventListener('focusout', hide); document.addEventListener('keydown', hide);
    return () => { hide(); document.removeEventListener('pointerover', show); document.removeEventListener('focusin', show); document.removeEventListener('pointerdown', hide); document.removeEventListener('focusout', hide); document.removeEventListener('keydown', hide); };
  }, []);
  return <div id="tip" ref={ref} popover="manual" aria-hidden="true">{tip[0]}{tip[1] && <kbd>{tip[1]}</kbd>}</div>;
}

// ------------------------------------------------------------------ safety net
/** If one screen breaks, the rest of the app keeps working and says what happened. */
export class Safe extends Component<{ children: ReactNode; name: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(`${this.props.name} stopped:`, error); }
  render() { return this.state.error ? <div className="none-found" style={{ padding: 40 }} role="alert"><h1 style={{ fontSize: 'var(--t-2xl)' }}>This screen stopped</h1><p className="soft">Your work and the queue are safe. The details are in the log.</p><pre className="mono">{this.state.error.message}</pre><Button onClick={() => this.setState({ error: null })}>Open it again</Button></div> : this.props.children; }
}

// ------------------------------------------------------------------ words
export const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
export const span = (ms: number) => (ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
export const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${Math.round(n / 1e3)} KB`);
export const LICENCE = { open: 'Commercial use allowed', conditional: 'Conditions apply', region: 'Restricted by country', noncommercial: 'Personal use only' } as const;
export const FIT: Record<string, string> = { A: 'Runs well', B: 'Runs well, loads in stages', C: 'Slow, streams from memory', X: 'Experimental', CPU: 'Runs on the processor' };
