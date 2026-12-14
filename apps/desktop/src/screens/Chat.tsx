import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CAPABILITIES, capability, choose, modelById, route, usual } from '../engine/catalog';
import { usePrefs } from '../engine/prefs';
import { learned, preview, projectName, useLab } from '../engine/store';
import type { Asset, Job, Kind, Message, Quality, Thread } from '../engine/types';
import { Loom } from '../loom/Loom';
import { ModelView } from '../loom/ModelView';
import { ago, Bar, bytes, Button, Dialog, Icon, IconButton, JobBar, jobLine, KIND_ICON, left, LICENCE, Menu, Seg, span, Tag, type IconName } from '../ui/kit';
import { useUi } from '../ui/nav';
import { Clip, PlayButton, usePlayer, Wave, Words } from '../ui/media';
import { saveCopy } from '../ui/files';
import { Cloth, WovenText } from '../weave/Cloth';
import { KIND_LABEL } from '../weave/colour';

export function Chat() {
  const p = usePrefs(), lab = useLab(), job = lab.jobs.find((j) => j.state === 'running'), [shown, setShown] = useState<string | null>(null);
  const mine = lab.messages.filter((m) => m.thread === lab.thread), last = [...mine].reverse().find((m) => m.assetId), asset = lab.assets.find((a) => a.id === (shown ?? last?.assetId));
  useEffect(() => setShown(null), [lab.thread, job?.id]);
  const wide = p.layout !== 'stage';
  return <div className="chat" data-layout={p.layout} data-flip={p.flip || undefined} style={{ '--side': p.sidebar && p.layout !== 'wall' ? `${p.sidebarW}px` : '0px', '--stage': p.stage && p.layout !== 'wall' ? `${p.stageW}px` : '0px' } as CSSProperties}>
    {p.sidebar && p.layout !== 'wall' && <Threads />}
    <section className="talk" aria-label="Conversation">
      <header className="talk-top"><IconButton label={p.sidebar ? 'Hide conversations' : 'Show conversations'} icon="sidebar" hint={p.keys.sidebar} aria-pressed={p.sidebar} onClick={() => p.set({ sidebar: !p.sidebar })} /><h1 className="clip">{lab.threads.find((t) => t.id === lab.thread)?.title ?? 'New conversation'}</h1>
        <Seg label="Arrangement" value={p.layout} options={[['conversation', 'Talk'], ['stage', 'Stage'], ['wall', 'Wall']] as const} onChange={(layout) => p.set({ layout })} /><IconButton label={p.stage ? 'Hide the stage' : 'Show the stage'} icon="stage" hint={p.keys.stage} aria-pressed={p.stage} onClick={() => p.set({ stage: !p.stage })} /></header>
      {p.layout === 'wall' ? <Wall messages={mine} onShow={setShown} /> : <Feed messages={mine} onShow={setShown} compact={!wide} />}
      <Composer />
    </section>
    {p.stage && p.layout !== 'wall' && <Stage job={job} asset={asset} />}
  </div>;
}

// ------------------------------------------------------------------ conversations
function Threads() {
  const lab = useLab(), p = usePrefs(), list = lab.threads.filter((t) => t.project === lab.project), [naming, setNaming] = useState<Thread | null>(null), [gone, setGone] = useState<Thread | null>(null);
  return <aside className="threads" aria-label="Conversations"><Button tone="quiet" icon="plus" onClick={lab.newThread}>New conversation</Button>
    <ul>{list.map((t) => { const as = lab.messages.filter((m) => m.thread === t.id && m.assetId).slice(-3).map((m) => lab.assets.find((a) => a.id === m.assetId)).filter(Boolean) as Asset[]; return <li key={t.id}><button type="button" aria-current={t.id === lab.thread || undefined} onClick={() => lab.openThread(t.id)}><span className="thumbs">{as.map((a) => (a.poster ? <img key={a.id} src={a.poster} alt="" width="26" height="26" /> : <i key={a.id} className={`k-${a.kind}`} />))}{!as.length && <i />}</span><span className="clip">{t.title}</span><span className="mono soft">{ago(t.at)}</span></button><Menu label={`More for ${t.title}`} items={[{ text: 'Rename', icon: 'edit', run: () => setNaming(t) }, { text: 'Delete the conversation', icon: 'trash', run: () => setGone(t) }]} /></li>; })}</ul>
    <Dialog open={Boolean(naming)} onClose={() => setNaming(null)} label="Rename">{naming && <form className="dlg" onSubmit={(e) => { e.preventDefault(); lab.renameThread(naming.id, String(new FormData(e.currentTarget).get('title'))); setNaming(null); }}><h2>Rename the conversation</h2><input className="input" name="title" aria-label="Name" defaultValue={naming.title} autoFocus /><footer><Button tone="quiet" onClick={() => setNaming(null)}>Cancel</Button><Button type="submit">Save</Button></footer></form>}</Dialog>
    <Dialog open={Boolean(gone)} onClose={() => setGone(null)} label="Delete a conversation">{gone && <div className="dlg"><h2>Delete “{gone.title}”?</h2><p>The words are deleted for good. Everything that was made here stays in the library.</p><footer><Button tone="quiet" autoFocus onClick={() => setGone(null)}>Keep it</Button><Button tone="danger" onClick={() => { lab.dropThread(gone.id); setGone(null); }}>Delete</Button></footer></div>}</Dialog>
    <Resizer label="Conversations width" value={p.sidebarW} min={190} max={340} dir={p.flip ? -1 : 1} onChange={(sidebarW) => p.set({ sidebarW })} /></aside>;
}
/** Drag, or focus and use the arrow keys. Double-click resets. */
function Resizer({ label, value, min, max, dir, onChange }: { label: string; value: number; min: number; max: number; dir: 1 | -1; onChange: (v: number) => void }) {
  const from = useRef<[number, number] | null>(null), fit = (v: number) => Math.round(Math.max(min, Math.min(max, v)));
  return <div className="resizer" data-dir={dir} role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0} onPointerDown={(e) => { from.current = [e.clientX, value]; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (from.current) onChange(fit(from.current[1] + (e.clientX - from.current[0]) * dir)); }} onPointerUp={() => { from.current = null; }} onDoubleClick={() => onChange(fit((min + max) / 2))} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0; if (d) { e.preventDefault(); onChange(fit(value + d * dir)); } }} />;
}

// ------------------------------------------------------------------ the conversation
function Feed({ messages, onShow, compact }: { messages: Message[]; onShow: (id: string) => void; compact: boolean }) {
  const ref = useRef<HTMLDivElement>(null), jobs = useLab((s) => s.jobs), assets = useLab((s) => s.assets), thread = useLab((s) => s.thread), n = messages.length, stick = useRef(true);
  useLayoutEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight; stick.current = true; }, [thread]);
  useEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTo({ top: el.scrollHeight, behavior: document.documentElement.dataset.motion === 'full' ? 'smooth' : 'auto' }); }, [n, jobs.find((j) => j.id === messages.at(-1)?.jobId)?.state]);
  useEffect(() => { const list = ref.current?.firstElementChild; if (!list) return; const o = new ResizeObserver(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }); o.observe(list); return () => o.disconnect(); }, [thread, n > 0]); // stay at the end while a piece grows
  if (!n) return <Empty />;
  return <div className="feed" ref={ref} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160; }}><ol>{messages.map((m, i) => {
    if (m.who === 'you') { const from = assets.find((a) => a.id === m.attach); return <li key={m.id} className="ask"><p>{m.text}</p><span className="mono soft">{from && <>on <button type="button" className="link" onClick={() => onShow(from.id)}>{from.name}</button>, </>}{ago(m.at)}</span></li>; }
    const job = jobs.find((j) => j.id === m.jobId), asset = assets.find((a) => a.id === m.assetId); if (!job && !asset && !m.text) return null;
    return <li key={m.id} className="got" style={i < n - 4 ? { contentVisibility: 'auto', containIntrinsicSize: 'auto 480px' } as CSSProperties : undefined}>{asset ? <Result asset={asset} job={job} onShow={onShow} compact={compact} /> : job ? <Working job={job} done={m.text} /> : <p className="prose">{m.text}</p>}</li>;
  })}</ol></div>;
}
function Empty() {
  const tries: [string, Kind][] = [['A small reading room seen from above, morning light', 'image'], ['Slow waves at sunrise, long lens, video', 'video'], ['Say: the lamp has been lit every night since 1891', 'audio'], ['Help me describe a harbour at night', 'language']];
  return <div className="feed empty"><div><WovenText size={78} kind="image">{'What are\nwe making?'}</WovenText><p className="soft">Describe it below. Pictures, video, sound and 3D all start the same way.</p><ul>{tries.map(([t, k]) => <li key={t}><button type="button" className={`try k-${k}`} onClick={() => useUi.getState().set({ compose: { text: t } })}><i aria-hidden="true" /><span>{t}</span><Icon name="up" /></button></li>)}</ul></div></div>;
}

/** The sound is not known until it is made, so the threads stand evenly and fill up with real progress. */
const EVEN = Array.from({ length: 180 }, (_, i) => 0.34 + 0.08 * Math.sin(i * 0.9));
/** A job while it runs: the cloth follows real steps, the bar shows every stage, the words say what is happening. */
function Working({ job, done }: { job: Job; done: string }) {
  const lab = useLab(), p = job.phases[job.phase]!, src = preview(job), fail = job.state === 'failed', text = done || job.text || '', written = job.kind === 'language' || job.capability === 'audio.transcribe';
  if (fail || job.state === 'cancelled') return <article className={`piece work k-${job.kind}`} aria-label={job.title}><div className="fail"><Icon name={fail ? 'info' : 'stop'} /><div><strong>{fail ? job.error : 'Cancelled'}</strong><p className="soft">{fail ? job.fix : 'Nothing was saved.'}</p><div className="row wrap" style={{ marginTop: 'var(--s3)' }}><Button small onClick={() => lab.retry(job.id)}>{fail ? 'Try again' : 'Start again'}</Button>{fail && job.quality !== 'draft' && <Button small tone="quiet" onClick={() => lab.retry(job.id, 'draft')}>Try in Draft</Button>}</div></div></div></article>;
  if (written && (text || job.kind === 'language')) return <div className={`work k-${job.kind}`}><p className="prose" aria-live="off">{text}{job.state !== 'done' && <i className="caret" aria-hidden="true" />}</p>{job.state === 'done' ? <div className="row"><Button small tone="quiet" icon="copy" onClick={() => { void navigator.clipboard.writeText(text); lab.toast({ title: 'Copied' }); }}>Copy</Button>{job.output?.segments && <Button small tone="quiet" icon="down" onClick={() => saveText(`${job.title}.srt`, subtitles(job.output!.segments!))}>Save as subtitles</Button>}</div> : <>{job.waiting ? <Waiting job={job} /> : <JobBar job={job} size="thin" />}<WorkLine job={job} /></>}</div>;
  return <article className={`piece work k-${job.kind}`} aria-label={job.title} aria-busy={job.state === 'running'}>
    <div className="frame" data-kind={job.kind} data-cap={job.capability}>{job.kind === 'audio' ? <div className="sound"><Wave asset={{ id: job.id, name: job.title, peaks: EVEN }} height={120} compact reveal={p.id === 'generate' ? job.phaseFrac : p.id === 'load' ? 0 : 1} /></div> : job.kind === '3d' ? <Loom job={job} /> : <Cloth job={job} kind={job.kind} src={src} label={`${job.title}, ${Math.round(job.overall * 100)} percent`} />}{p.id === 'load' && job.state === 'running' && <span className="frame-note mono">{(job.vramMb / 1024).toFixed(1)} GB loaded</span>}</div>
    {job.waiting ? <Waiting job={job} /> : <JobBar job={job} />}<WorkLine job={job} /></article>;
}
/** A job that waits for its model shows that download, and starts by itself afterwards. */
function Waiting({ job }: { job: Job }) {
  const lab = useLab(), [what, id] = job.waiting!.split(':') as [string, string], m = modelById(id), d = lab.downloads[id], e = lab.engines.find((x) => x.id === id);
  if (what === 'engine') return <div className="stack"><Bar label={`Installing ${e?.name ?? 'the engine'}`} value={e?.frac ?? 0} kind="estimated" state={e?.state === 'installing' ? 'run' : 'still'} /><div className="row spread"><span>{e?.state === 'failed' ? e.error : `${e?.name}: ${e?.label || 'Waiting'}`}</span>{e?.state !== 'installing' && <Button small onClick={() => lab.installEngine(id)}>{e?.state === 'failed' ? 'Try again' : 'Install'}</Button>}</div></div>;
  if (!m) return null;
  const paused = !d || d.state === 'paused' || d.state === 'failed';
  return <div className="stack"><Bar label={`${m.name} download`} value={(d?.done ?? 0) / m.size} state={paused ? 'still' : 'run'} /><div className="row spread"><span className={d?.state === 'failed' ? 'bad' : ''}>{d?.state === 'failed' ? d.error : d?.state === 'checking' ? `Checking ${m.name}` : `${m.name}: ${bytes(d?.done ?? 0)} of ${bytes(m.size)}`}</span>{paused ? <Button small onClick={() => lab.download(id)}>{d?.state === 'failed' ? 'Try again' : 'Download'}</Button> : <span className="mono soft">{lab.speed > 1e5 ? `${bytes(lab.speed)}/s` : ''}</span>}</div></div>;
}
const clock = (t: number) => `${[t / 3600, (t / 60) % 60, t % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':')},${String(Math.round((t % 1) * 1000) % 1000).padStart(3, '0')}`;
const subtitles = (s: NonNullable<NonNullable<Job['output']>['segments']>) => s.map((x, i) => `${i + 1}\n${clock(x.start)} --> ${clock(x.end)}\n${x.text}\n`).join('\n');
const saveText = (name: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name.replace(/[\\/:*?"<>|]/g, ' '); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
function WorkLine({ job }: { job: Job }) {
  const lab = useLab(), line = lab.jobs.filter((j) => j.state === 'queued' && !j.waiting), place = line.findIndex((j) => j.id === job.id);
  return <div className="row spread work-line"><span role="status">{job.waiting ? 'Starts by itself when this is ready' : job.state === 'queued' ? `Waiting, ${place <= 0 ? 'next' : `${place + 1} in line`}` : jobLine(job)}</span><span className="row">{job.state === 'running' && <span className="mono soft">{Math.floor(job.overall * 100)}% · {left(job.etaMs)}</span>}{(job.state === 'running' || job.state === 'queued') && <Button small tone="quiet" onClick={() => lab.cancel(job.id)}>Cancel</Button>}</span></div>;
}

/** What can be made from this piece: whatever the core can do with its kind. */
export const actionsFor = (a: Asset): string[] => CAPABILITIES.filter((c) => c.needs === a.kind).map((c) => c.id);
const SHORT: Record<string, [string, IconName]> = { 'image.edit': ['Edit', 'edit'], 'image.upscale': ['Upscale', 'upscale'], 'image.cutout': ['Cut out', 'cutout'], 'video.animate': ['Animate', 'video'], '3d.create': ['Make 3D', 'cube'], 'video.interpolate': ['Smooth', 'activity'], 'audio.transcribe': ['Write down', 'edit'] };
/** These need words first, so they go to the prompt box. */
const ASKS = ['image.edit', 'video.animate'];
export function Actions({ asset, after }: { asset: Asset; after?: () => void }) {
  const lab = useLab(), go = useUi((u) => u.go);
  return <>{actionsFor(asset).map((c) => { const x = capability(c)!, w = choose(x, 'quality', lab.ready, false), [name, icon] = SHORT[c] ?? [x.label, KIND_ICON[x.kind]]; return <button type="button" key={c} className={`chip k-${x.kind}`} onClick={() => { if (useUi.getState().screen !== 'chat') go('chat'); after?.(); if (ASKS.includes(c) || !w || !lab.ready.has(w.model)) { lab.attach(asset.id); useUi.getState().set({ compose: { capability: c } }); } else void lab.send('', { quality: 'quality', capability: c, source: asset.id }); }}><Icon name={icon} />{name}</button>; })}</>;
}

/** A finished piece, with its selvedge: the edge of the cloth, where mills note what it is. */
export function Result({ asset, job, onShow, compact }: { asset: Asset; job?: Job; onShow?: (id: string) => void; compact?: boolean }) {
  const lab = useLab(), set = useUi((u) => u.set), player = usePlayer(), fresh = job && job.endedAt && Date.now() - job.endedAt < 1500, from = lab.assets.find((a) => a.id === asset.from);
  const open = () => set({ viewing: asset.id });
  return <article className={`piece k-${asset.kind}`} data-fresh={fresh || undefined} aria-label={asset.name} onPointerEnter={() => onShow?.(asset.id)}>
    {asset.kind === 'image' ? <button type="button" className="frame" aria-label={`Open ${asset.name}`} onClick={open} draggable onDragStart={(e) => e.dataTransfer.setData('text/asset', asset.id)} style={{ aspectRatio: compact ? '16/9' : `${asset.width}/${Math.min(asset.height!, asset.width! * 1.1)}` }}><img src={asset.src} alt={asset.prompt || asset.name} loading="lazy" className={asset.tags.includes('cut-out') ? 'cut' : ''} />{fresh && <Cloth src={asset.src} kind="image" threads={300} className="unweave" />}</button>
      : asset.kind === 'video' ? <div className="frame" style={{ aspectRatio: '16/9' }}><Clip asset={asset} /></div>
      : asset.kind === '3d' ? <div className="frame" style={{ aspectRatio: '4/3' }}><ModelView label={asset.name} src={asset.src} /></div>
      : <div className="frame sound"><PlayButton asset={asset} /><div className="grow"><Wave asset={asset} height={84} />{asset.text && <Words asset={asset} />}</div></div>}
    <footer className="selvedge"><span className="dots" aria-hidden="true">{['image', 'video', 'audio', '3d', 'language'].map((k) => <i key={k} className={`k-${k}`} data-on={k === asset.kind || k === from?.kind || undefined} />)}</span><span className="mono clip">{asset.model} {asset.seed ? <b>{asset.seed}</b> : null} {asset.width && asset.kind === 'image' ? `${asset.width}×${asset.height} ` : ''}{asset.ms ? span(asset.ms) : ''}</span><span className="mono clip licence" data-l={asset.licence}>{LICENCE[asset.licence]}</span></footer>
    <div className="row wrap piece-acts"><Actions asset={asset} /><span className="row ends"><IconButton label={asset.favourite ? 'Remove from favourites' : 'Add to favourites'} icon="star" aria-pressed={asset.favourite} className={asset.favourite ? 'on' : ''} onClick={() => lab.favourite(asset.id)} /><Menu label={`More for ${asset.name}`} items={[{ text: 'Open', icon: 'image', run: open }, { text: 'Use in the next prompt', icon: 'up', run: () => lab.attach(asset.id) }, ...(asset.prompt ? [{ text: 'Copy the prompt', icon: 'copy' as const, run: () => { void navigator.clipboard.writeText(asset.prompt); lab.toast({ title: 'Prompt copied' }); } }] : []), { text: 'Save a copy', icon: 'down', run: () => void saveCopy(asset) }, 'line', { text: 'Move to the bin', icon: 'trash', run: () => { if (player.id === asset.id) player.stop(); lab.remove(asset.id); } }]} /></span></div>
  </article>;
}
function Wall({ messages, onShow }: { messages: Message[]; onShow: (id: string) => void }) {
  const { assets, jobs } = useLab(), set = useUi((u) => u.set), items = messages.filter((m) => m.assetId || (m.jobId && m.who === 'lab')).reverse();
  if (!items.length) return <Empty />;
  return <div className="feed wall">{items.map((m) => { const a = assets.find((x) => x.id === m.assetId), j = jobs.find((x) => x.id === m.jobId); return a ? <button type="button" key={m.id} className={`tile k-${a.kind}`} onClick={() => set({ viewing: a.id })} onPointerEnter={() => onShow(a.id)} aria-label={`Open ${a.name}`}>{a.kind === 'audio' ? <Wave asset={a} compact height={150} /> : a.poster ? <img src={a.poster} alt="" /> : <Icon name={KIND_ICON[a.kind]} />}<span><Icon name={KIND_ICON[a.kind]} />{a.name}</span></button> : j && j.kind !== 'language' ? <div key={m.id} className={`tile k-${j.kind}`}><Cloth job={j} kind={j.kind} src={preview(j)} /><span>{jobLine(j)}</span></div> : null; })}</div>;
}

// ------------------------------------------------------------------ composer
function Composer() {
  const lab = useLab(), ui = useUi(), p = usePrefs(), [text, setText] = useState(''), [forced, setForced] = useState<Kind | 'auto'>('auto'), [quality, setQuality] = useState<Quality>('quality'), [cap, setCap] = useState<string | null>(null), [over, setOver] = useState(false), [busy, setBusy] = useState(false), box = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null);
  const att = lab.assets.find((a) => a.id === lab.attached), plan = useMemo(() => (cap ? { capability: cap, sure: true } : route(text, forced, att?.kind)), [text, forced, cap, att?.kind]), c = capability(plan.capability)!, project = lab.projects.find((x) => x.id === lab.project);
  const way = choose(c, quality, lab.ready, project?.commercial ?? false), m = way && modelById(way.model), eng = lab.engines.find((e) => e.id === way?.engine), have = Boolean(m && lab.ready.has(m.id)), set = !eng || eng.state === 'ready' || eng.state === 'old', need = c.needs && att?.kind !== c.needs ? c.needs : null;
  useEffect(() => { const c = ui.compose; if (!c) return; if (c.capability) { setCap(c.capability); setForced(capability(c.capability)!.kind); } if (c.text !== undefined) { setText(c.text); if (!c.capability) { setCap(null); setForced('auto'); } } ui.set({ compose: null }); box.current?.focus(); }, [ui.compose]);
  const ready = (text.trim() || (att && (c.needs || c.id === 'language.chat'))) && !need && m && !busy;
  const send = async () => { if (!ready) return; setBusy(true); const sent = await lab.send(text.trim(), { quality, capability: c.id, fetch: !have || !set }); setBusy(false); if (sent) { setText(''); setCap(null); setForced('auto'); } };
  const bring = async (f: FileList | File[]) => { if (!f.length) return; setBusy(true); const got = await lab.bring(f); setBusy(false); if (got[0]) { lab.attach(got[0].id); if (got.length > 1) lab.toast({ title: `${got.length} files added to the library` }); } };
  const time = way && m ? learned(c.id, m.id, quality) ?? usual(way, quality) : 0, size = (have ? 0 : m ? Math.max(0, m.size - (lab.downloads[m.id]?.done ?? 0)) : 0) + (set ? 0 : eng!.size);
  return <form className={`composer k-${c.kind}`} data-over={over || undefined} onSubmit={(e) => { e.preventDefault(); void send(); }} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData('text/asset'); if (id) lab.attach(id); else void bring(e.dataTransfer.files); }} onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void bring(e.clipboardData.files); } }}>
    <div className="row spread wrap composer-top"><Seg label="What to make" value={forced} options={[['auto', 'Auto'], ...(['image', 'video', 'audio', '3d', 'language'] as const).map((k) => [k, KIND_LABEL[k], KIND_ICON[k]] as const)]} onChange={(k) => { setForced(k); setCap(null); }} /><Seg label="Quality" value={quality} options={[['draft', 'Draft'], ['quality', 'Quality'], ['maximum', 'Maximum']] as const} onChange={setQuality} /></div>
    {att && <div className="attached">{att.poster ? <img src={att.poster} alt="" width="34" height="34" /> : <Icon name={KIND_ICON[att.kind]} />}<span className="clip">Working from <strong>{att.name}</strong></span><IconButton label={`Stop using ${att.name}`} icon="close" onClick={() => lab.attach(null)} /></div>}
    <div className="composer-box"><textarea ref={box} rows={2} value={text} aria-label="Describe what to make" placeholder={att ? (c.id === 'video.animate' ? 'What should move?' : 'What should happen with it?') : `${c.hint}…`} onChange={(e) => { setText(e.target.value); if (cap && e.target.value.length < 2 && !att) setCap(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
      <input ref={file} type="file" multiple accept="image/png,image/jpeg,image/webp,video/*,audio/*,.glb" className="vh" tabIndex={-1} aria-label="Files to add" onChange={(e) => { void bring([...(e.target.files ?? [])]); e.target.value = ''; }} /><IconButton label="Add a file" icon="plus" onClick={() => file.current?.click()} /><IconButton label="Dictate" hint={p.keys.dictate} icon="mic" aria-pressed={ui.dictating} onClick={() => ui.set({ dictating: !ui.dictating })} /><button type="submit" className="go" aria-label={size ? `Download ${m?.name} and start` : c.label} disabled={!ready}><Icon name={size ? 'down' : 'send'} /></button></div>
    <p className="plan" data-sure={plan.sure || undefined}><Tag kind={c.kind}>{c.label}</Tag>{m ? <span>{m.name} <span className="soft">{m.variant}</span></span> : <span className="bad">No model for this allows commercial use, and {projectName(lab.project)} is commercial</span>}{need ? <span className="soft">Choose a {need === 'image' ? 'picture' : need === 'audio' ? 'recording' : need} first: drop one here, or open the library</span> : size ? <span>Downloads {bytes(size)} first, then starts</span> : <span className="mono soft">about {span(time)}</span>}{!plan.sure && text && <span className="soft">Not sure? Pick a type above.</span>}
      <select className="select small" aria-label="Change what this does" value={c.id} onChange={(e) => { setCap(e.target.value); setForced(capability(e.target.value)!.kind); }}>{CAPABILITIES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></p>
  </form>;
}

// ------------------------------------------------------------------ stage
function Stage({ job, asset }: { job?: Job; asset?: Asset }) {
  const p = usePrefs(), lab = useLab(), playing = usePlayer((s) => s.id === asset?.id && Boolean(s.id)), shown = job ? undefined : asset, next = lab.jobs.filter((j) => j.state === 'queued');
  const line: Asset[] = []; let a = shown; while (a && line.length < 5) { line.unshift(a); const f: string | undefined = a.from; a = lab.assets.find((x) => x.id === f); }
  return <aside className={`stage k-${job?.kind ?? shown?.kind ?? 'ink'}`} aria-label="Stage">
    {p.threeD ? <Loom job={job} shown={shown} playing={playing} /> : <div className="loom flat">{job && job.kind !== 'audio' ? <Cloth job={job} kind={job.kind} src={preview(job)} /> : shown?.kind === 'audio' ? <Wave asset={shown} height={200} /> : shown?.poster ? <img src={shown.poster} alt={shown.name} /> : null}</div>}
    <div className="stage-info">{job ? <><h2 className="clip">{job.title}</h2><JobBar job={job} /><div className="row spread"><span>{jobLine(job)}</span><span className="mono soft">{left(job.etaMs)}</span></div><dl className="facts"><div><dt>Model</dt><dd>{job.model}</dd></div><div><dt>Memory</dt><dd className="mono">{(job.vramMb / 1024).toFixed(1)} GB</dd></div><div><dt>Seed</dt><dd className="mono">{job.seed}</dd></div>{job.agent && <div><dt>Asked by</dt><dd>{job.agent}</dd></div>}</dl></>
      : shown ? <><h2 className="clip">{shown.name}</h2>{line.length > 1 && <ol className="lineage" aria-label="How it was made">{line.map((x) => <li key={x.id}><button type="button" data-tip={x.how ?? 'Made'} aria-label={`${x.name}, ${x.how ?? 'made from words'}`} aria-current={x.id === shown.id || undefined} onClick={() => useUi.getState().set({ viewing: x.id })}>{x.poster ? <img src={x.poster} alt="" /> : <Icon name={KIND_ICON[x.kind]} />}<span>{x.how ?? 'Made'}</span></button></li>)}</ol>}<p className="soft prompt">{shown.prompt}</p><dl className="facts"><div><dt>Model</dt><dd>{shown.model}</dd></div><div><dt>Time</dt><dd className="mono">{span(shown.ms)}</dd></div><div><dt>Seed</dt><dd className="mono">{shown.seed}</dd></div></dl></>
      : <><h2>At rest</h2><p className="soft">Move across the threads. The next job will be made here.</p></>}
      {next.length > 0 && <p className="soft">{next.length} waiting. Next: {next[0]!.title}</p>}</div>
    <Resizer label="Stage width" value={p.stageW} min={320} max={720} dir={p.flip ? 1 : -1} onChange={(stageW) => p.set({ stageW })} />
  </aside>;
}
