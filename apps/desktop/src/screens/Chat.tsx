import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CAPABILITIES, capability, modelById, route } from '../engine/catalog';
import { PROJECTS } from '../engine/data';
import { usePrefs } from '../engine/prefs';
import { preview, projectName, REPLIES, useLab } from '../engine/store';
import type { Asset, Job, Kind, Message, Quality } from '../engine/types';
import { Loom } from '../loom/Loom';
import { ModelView } from '../loom/ModelView';
import { ago, bytes, Button, Icon, IconButton, JobBar, jobLine, KIND_ICON, left, LICENCE, Menu, Seg, span, Tag } from '../ui/kit';
import { useUi } from '../ui/nav';
import { Clip, PlayButton, usePlayer, Wave, Words } from '../ui/media';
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
  const lab = useLab(), p = usePrefs(), list = lab.threads.filter((t) => t.project === lab.project);
  return <aside className="threads" aria-label="Conversations"><Button tone="quiet" icon="plus" onClick={lab.newThread}>New conversation</Button>
    <ul>{list.map((t) => { const as = lab.messages.filter((m) => m.thread === t.id && m.assetId).slice(-3).map((m) => lab.assets.find((a) => a.id === m.assetId)).filter(Boolean) as Asset[]; return <li key={t.id}><button type="button" aria-current={t.id === lab.thread || undefined} onClick={() => lab.openThread(t.id)}><span className="thumbs">{as.map((a) => (a.src?.endsWith('webp') || a.poster ? <img key={a.id} src={a.poster ?? a.src} alt="" width="26" height="26" /> : <i key={a.id} className={`k-${a.kind}`} />))}{!as.length && <i />}</span><span className="clip">{t.title}</span><span className="mono soft">{ago(t.at)}</span></button></li>; })}</ul>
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
  const tries: [string, Kind][] = [['A small reading room seen from above, morning light', 'image'], ['Slow waves at sunrise, long lens, video', 'video'], ['A calm plucked-string song that loops', 'audio'], ['Help me describe a harbour at night', 'language']];
  return <div className="feed empty"><div><WovenText size={78} kind="image">{'What are\nwe making?'}</WovenText><p className="soft">Describe it below. Pictures, video, sound and 3D all start the same way.</p><ul>{tries.map(([t, k]) => <li key={t}><button type="button" className={`try k-${k}`} onClick={() => useUi.getState().set({ compose: { text: t } })}><i aria-hidden="true" /><span>{t}</span><Icon name="up" /></button></li>)}</ul></div></div>;
}

/** A job while it runs: the cloth follows real steps, the bar shows every stage, the words say what is happening. */
function Working({ job, done }: { job: Job; done: string }) {
  const lab = useLab(), p = job.phases[job.phase]!, src = preview(job), fail = job.state === 'failed';
  if (job.kind === 'language') { const text = done || REPLIES.default!, n = job.state === 'done' ? Infinity : p.id === 'generate' ? Math.floor(job.phaseFrac * text.split(' ').length) : 0; return <div className={`work k-language`}><p className="prose" aria-live="off">{text.split(' ').slice(0, n).join(' ')}{job.state !== 'done' && <i className="caret" aria-hidden="true" />}</p>{job.state !== 'done' && <><JobBar job={job} size="thin" /><WorkLine job={job} /></>}</div>; }
  return <article className={`piece work k-${job.kind}`} aria-label={job.title} aria-busy={job.state === 'running'}>
    {fail ? <div className="fail"><Icon name="info" /><div><strong>{job.error}</strong><p className="soft">{job.fix}</p><div className="row wrap" style={{ marginTop: 'var(--s3)' }}><Button small onClick={() => lab.retry(job.id)}>Try at 1024 × 1024</Button><Button small tone="quiet" onClick={() => lab.cancel(job.id)}>Leave it</Button></div></div></div>
      : job.state === 'cancelled' ? <div className="fail"><Icon name="stop" /><div><strong>Cancelled</strong><p className="soft">Nothing was saved.</p><Button small tone="quiet" onClick={() => lab.retry(job.id)}>Start again</Button></div></div>
      : <div className="frame" data-kind={job.kind} data-cap={job.capability}>{job.kind === 'audio' ? <div className="sound"><Wave asset={{ id: job.id, name: job.title, peaks: lab.assets.find((a) => a.synth === (job.capability === 'audio.music' ? 'song' : 'rain'))?.peaks ?? [], ...(job.capability === 'audio.speak' ? { peaks: lab.assets.find((a) => a.text)?.peaks } : {}) }} height={120} compact reveal={p.id === 'generate' ? job.phaseFrac : p.id === 'save' ? 1 : 0} /></div> : job.kind === '3d' ? <Loom job={job} /> : <Cloth job={job} kind={job.kind} src={src} label={`${job.title}, ${Math.round(job.overall * 100)} percent`} />}{p.id === 'load' && job.state === 'running' && <span className="frame-note mono">{Math.round((job.vramMb / 1024) * 10) / 10} GB loaded</span>}</div>}
    {!fail && job.state !== 'cancelled' && <JobBar job={job} />}<WorkLine job={job} /></article>;
}
function WorkLine({ job }: { job: Job }) {
  const lab = useLab(), waiting = lab.jobs.filter((j) => j.state === 'queued'), place = waiting.findIndex((j) => j.id === job.id);
  return <div className="row spread work-line"><span role="status">{job.state === 'queued' ? `Waiting, ${place === 0 ? 'next' : `${place + 1} in line`}` : jobLine(job)}</span><span className="row">{job.state === 'running' && <span className="mono soft">{Math.floor(job.overall * 100)}% · {left(job.etaMs)}</span>}{(job.state === 'running' || job.state === 'queued') && <Button small tone="quiet" onClick={() => lab.cancel(job.id)}>Cancel</Button>}</span></div>;
}

export const actionsFor = (a: Asset): string[] => (a.kind === 'image' ? ['image.edit', 'image.upscale', 'image.cutout', 'video.generate', '3d.create'] : a.kind === 'video' ? ['video.interpolate'] : []);
const SHORT: Record<string, [string, string]> = { 'image.edit': ['Edit', 'edit'], 'image.upscale': ['Upscale', 'upscale'], 'image.cutout': ['Cut out', 'cutout'], 'video.generate': ['Animate', 'video'], '3d.create': ['Make 3D', 'cube'], 'video.interpolate': ['Smooth', 'activity'] };
export function Actions({ asset, after }: { asset: Asset; after?: () => void }) {
  const lab = useLab(), go = useUi((u) => u.go);
  return <>{actionsFor(asset).map((c) => <button type="button" key={c} className={`chip k-${capability(c).kind}`} onClick={() => { if (useUi.getState().screen !== 'chat') go('chat'); after?.(); if (c === 'image.edit') { lab.attach(asset.id); useUi.getState().set({ compose: { capability: c } }); } else lab.send('', { forced: 'auto', quality: 'quality', capability: c, source: asset.id }); }}><Icon name={SHORT[c]![1] as 'edit'} />{SHORT[c]![0]}</button>)}</>;
}

/** A finished piece, with its selvedge: the edge of the cloth, where mills note what it is. */
export function Result({ asset, job, onShow, compact }: { asset: Asset; job?: Job; onShow?: (id: string) => void; compact?: boolean }) {
  const lab = useLab(), set = useUi((u) => u.set), player = usePlayer(), fresh = job && job.endedAt && Date.now() - job.endedAt < 1500, from = lab.assets.find((a) => a.id === asset.from);
  const open = () => set({ viewing: asset.id });
  return <article className={`piece k-${asset.kind}`} data-fresh={fresh || undefined} aria-label={asset.name} onPointerEnter={() => onShow?.(asset.id)}>
    {asset.kind === 'image' ? <button type="button" className="frame" aria-label={`Open ${asset.name}`} onClick={open} draggable onDragStart={(e) => e.dataTransfer.setData('text/asset', asset.id)} style={{ aspectRatio: compact ? '16/9' : `${asset.width}/${Math.min(asset.height!, asset.width! * 1.1)}` }}><img src={asset.src} alt={asset.prompt} loading="lazy" className={asset.tags.includes('cut-out') ? 'cut' : ''} />{fresh && <Cloth src={asset.src} kind="image" threads={300} className="unweave" />}</button>
      : asset.kind === 'video' ? <div className="frame" style={{ aspectRatio: '16/9' }}><Clip asset={asset} /></div>
      : asset.kind === '3d' ? <div className="frame" style={{ aspectRatio: '4/3' }}><ModelView label={asset.name} /></div>
      : <div className="frame sound"><PlayButton asset={asset} /><div className="grow"><Wave asset={asset} height={84} />{asset.text && <Words asset={asset} />}</div></div>}
    <footer className="selvedge"><span className="dots" aria-hidden="true">{['image', 'video', 'audio', '3d', 'language'].map((k) => <i key={k} className={`k-${k}`} data-on={k === asset.kind || k === from?.kind || undefined} />)}</span><span className="mono clip">{asset.model} <b>{asset.seed}</b> {asset.width && asset.kind === 'image' ? `${asset.width}×${asset.height} ` : ''}{span(asset.ms)}</span><span className="mono clip licence" data-l={asset.licence}>{LICENCE[asset.licence]}</span></footer>
    <div className="row wrap piece-acts"><Actions asset={asset} /><span className="row ends"><IconButton label={asset.favourite ? 'Remove from favourites' : 'Add to favourites'} icon="star" aria-pressed={asset.favourite} className={asset.favourite ? 'on' : ''} onClick={() => lab.favourite(asset.id)} /><Menu label={`More for ${asset.name}`} items={[{ text: 'Open', icon: 'image', run: open }, { text: 'Use in the next prompt', icon: 'up', run: () => lab.attach(asset.id) }, { text: 'Copy the prompt', icon: 'copy', run: () => { void navigator.clipboard.writeText(asset.prompt); lab.toast({ title: 'Prompt copied' }); } }, 'line', { text: 'Move to the bin', icon: 'trash', run: () => { if (player.id === asset.id) player.stop(); lab.remove(asset.id); } }]} /></span></div>
  </article>;
}
function Wall({ messages, onShow }: { messages: Message[]; onShow: (id: string) => void }) {
  const { assets, jobs } = useLab(), set = useUi((u) => u.set), items = messages.filter((m) => m.assetId || (m.jobId && m.who === 'lab')).reverse();
  if (!items.length) return <Empty />;
  return <div className="feed wall">{items.map((m) => { const a = assets.find((x) => x.id === m.assetId), j = jobs.find((x) => x.id === m.jobId); return a ? <button type="button" key={m.id} className={`tile k-${a.kind}`} onClick={() => set({ viewing: a.id })} onPointerEnter={() => onShow(a.id)} aria-label={`Open ${a.name}`}>{a.kind === 'audio' ? <Wave asset={a} compact height={150} /> : <img src={a.poster ?? a.src} alt="" />}<span><Icon name={KIND_ICON[a.kind]} />{a.name}</span></button> : j && j.kind !== 'language' ? <div key={m.id} className={`tile k-${j.kind}`}><Cloth job={j} kind={j.kind} src={preview(j)} /><span>{jobLine(j)}</span></div> : null; })}</div>;
}

// ------------------------------------------------------------------ composer
function Composer() {
  const lab = useLab(), ui = useUi(), p = usePrefs(), [text, setText] = useState(''), [forced, setForced] = useState<Kind | 'auto'>('auto'), [quality, setQuality] = useState<Quality>('quality'), [cap, setCap] = useState<string | null>(null), [over, setOver] = useState(false), box = useRef<HTMLTextAreaElement>(null);
  const att = lab.assets.find((a) => a.id === lab.attached), plan = useMemo(() => (cap ? { capability: cap, sure: true } : route(text, forced, att?.kind)), [text, forced, cap, att?.kind]), c = capability(plan.capability), m = modelById(c.model)!, have = lab.ready.has(m.id), need = c.needs && !att;
  useEffect(() => { const c = ui.compose; if (!c) return; if (c.capability) { setCap(c.capability); setForced(capability(c.capability).kind); } if (c.text !== undefined) { setText(c.text); if (!c.capability) { setCap(null); setForced('auto'); } } ui.set({ compose: null }); box.current?.focus(); }, [ui.compose]);
  const ready = (text.trim() || (att && cap && cap !== 'image.edit')) && !need, project = PROJECTS.find((x) => x.id === lab.project)!, blocked = project.commercial && m.licence === 'noncommercial';
  const send = () => { if (!ready || blocked) return; if (!have) { lab.download(m.id); lab.toast({ title: `Downloading ${m.name}`, body: 'Your job starts by itself when it is ready.', kind: m.type }); return; } lab.send(text.trim(), { forced, quality, capability: c.id }); setText(''); setCap(null); setForced('auto'); };
  const time = c.phases(quality).reduce((t, x) => t + x.ms, 0);
  return <form className={`composer k-${c.kind}`} data-over={over || undefined} onSubmit={(e) => { e.preventDefault(); send(); }} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData('text/asset'); if (id) lab.attach(id); else if (e.dataTransfer.files.length) lab.toast({ title: 'Importing files comes with the real engine', body: 'In this prototype you can drag anything from the library.' }); }}>
    <div className="row spread wrap composer-top"><Seg label="What to make" value={forced} options={[['auto', 'Auto'], ...(['image', 'video', 'audio', '3d', 'language'] as const).map((k) => [k, KIND_LABEL[k], KIND_ICON[k]] as const)]} onChange={(k) => { setForced(k); setCap(null); }} /><Seg label="Quality" value={quality} options={[['draft', 'Draft'], ['quality', 'Quality'], ['maximum', 'Maximum']] as const} onChange={setQuality} /></div>
    {att && <div className="attached"><img src={att.poster ?? att.src} alt="" width="34" height="34" /><span className="clip">Working from <strong>{att.name}</strong></span><IconButton label={`Stop using ${att.name}`} icon="close" onClick={() => lab.attach(null)} /></div>}
    <div className="composer-box"><textarea ref={box} rows={2} value={text} aria-label="Describe what to make" placeholder={att ? 'What should change?' : `${c.hint}…`} onChange={(e) => { setText(e.target.value); if (cap && e.target.value.length < 2 && !att) setCap(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <IconButton label="Dictate" hint={p.keys.dictate} icon="mic" aria-pressed={ui.dictating} onClick={() => ui.set({ dictating: !ui.dictating })} /><button type="submit" className="go" aria-label={have ? c.label : `Download ${m.name}`} disabled={!ready || blocked}><Icon name={have ? 'send' : 'down'} /></button></div>
    <p className="plan" data-sure={plan.sure || undefined}><Tag kind={c.kind}>{c.label}</Tag><span>{m.name} <span className="soft">{m.variant}</span></span>{need ? <span className="soft">Choose a picture first: drag one here, or open the library</span> : blocked ? <span className="bad">{m.name} is for personal use only, and {projectName(lab.project)} is commercial</span> : have ? <span className="mono soft">about {span(time)}</span> : <span>Needs a {bytes(m.size)} download first</span>}{!plan.sure && text && <span className="soft">Not sure? Pick a type above.</span>}
      <select className="select small" aria-label="Change what this does" value={c.id} onChange={(e) => { setCap(e.target.value); setForced(capability(e.target.value).kind); }}>{CAPABILITIES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></p>
  </form>;
}

// ------------------------------------------------------------------ stage
function Stage({ job, asset }: { job?: Job; asset?: Asset }) {
  const p = usePrefs(), lab = useLab(), playing = usePlayer((s) => s.id === asset?.id && Boolean(s.id)), shown = job ? undefined : asset, next = lab.jobs.filter((j) => j.state === 'queued');
  const line: Asset[] = []; let a = shown; while (a && line.length < 5) { line.unshift(a); const f: string | undefined = a.from; a = lab.assets.find((x) => x.id === f); }
  return <aside className={`stage k-${job?.kind ?? shown?.kind ?? 'ink'}`} aria-label="Stage">
    {p.threeD ? <Loom job={job} shown={shown} playing={playing} /> : <div className="loom flat">{job && job.kind !== 'audio' ? <Cloth job={job} kind={job.kind} src={preview(job)} /> : shown?.kind === 'audio' ? <Wave asset={shown} height={200} /> : shown ? <img src={shown.poster ?? shown.src} alt={shown.name} /> : null}</div>}
    <div className="stage-info">{job ? <><h2 className="clip">{job.title}</h2><JobBar job={job} /><div className="row spread"><span>{jobLine(job)}</span><span className="mono soft">{left(job.etaMs)}</span></div><dl className="facts"><div><dt>Model</dt><dd>{job.model}</dd></div><div><dt>Memory</dt><dd className="mono">{(job.vramMb / 1024).toFixed(1)} GB</dd></div><div><dt>Seed</dt><dd className="mono">{job.seed}</dd></div>{job.agent && <div><dt>Asked by</dt><dd>{job.agent}</dd></div>}</dl></>
      : shown ? <><h2 className="clip">{shown.name}</h2>{line.length > 1 && <ol className="lineage" aria-label="How it was made">{line.map((x) => <li key={x.id}><button type="button" data-tip={x.how ?? 'Made'} aria-label={`${x.name}, ${x.how ?? 'made from words'}`} aria-current={x.id === shown.id || undefined} onClick={() => useUi.getState().set({ viewing: x.id })}><img src={x.poster ?? x.src} alt="" /><span>{x.how ?? 'Made'}</span></button></li>)}</ol>}<p className="soft prompt">{shown.prompt}</p><dl className="facts"><div><dt>Model</dt><dd>{shown.model}</dd></div><div><dt>Time</dt><dd className="mono">{span(shown.ms)}</dd></div><div><dt>Seed</dt><dd className="mono">{shown.seed}</dd></div></dl></>
      : <><h2>At rest</h2><p className="soft">Move across the threads. The next job will be made here.</p></>}
      {next.length > 0 && <p className="soft">{next.length} waiting. Next: {next[0]!.title}</p>}</div>
    <Resizer label="Stage width" value={p.stageW} min={320} max={720} dir={p.flip ? 1 : -1} onChange={(stageW) => p.set({ stageW })} />
  </aside>;
}
