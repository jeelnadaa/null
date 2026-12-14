import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { shell, tauri } from '../engine/link';
import { useLab } from '../engine/store';
import { Bar, Button, Switch } from './kit';

interface Found { version: string; notes: string }
interface State { found: Found | null; phase: 'idle' | 'checking' | 'none' | 'loading' | 'ready' | 'failed'; done: number; total: number; error: string; auto: boolean }
/** Where the updater is. The desktop app does the work and reports here. */
export const useUpdate = create<State>(() => ({ found: null, phase: 'idle', done: 0, total: 0, error: '', auto: true }));
const set = useUpdate.setState;

const updateNow = () => void shell('update_now').catch((e) => useLab.getState().toast({ title: String(e) }));
/** Listens to the updater. Called once, when the app opens. */
export function watchUpdates() {
  if (!tauri) return;
  void tauri.event.listen<Partial<State>>('update', (e) => { const was = useUpdate.getState().phase; set(e.payload); if (e.payload.phase === 'ready' && was !== 'ready') useLab.getState().toast({ title: `null ${useUpdate.getState().found?.version} is ready`, body: 'It is installed the next time null starts.', action: { label: 'Restart now', run: updateNow } }); });
  void shell<Partial<State>>('update_state').then((s) => s && set(s));
}

export function Updates() {
  const u = useUpdate(), version = useLab((s) => s.system?.version), [busy, setBusy] = useState(false);
  useEffect(() => { if (u.phase !== 'checking') setBusy(false); }, [u.phase]);
  return <section className="card"><header><div><h2>Updates</h2><p className="soft">This is null {version}. New versions come from its GitHub releases and are checked by signature.</p></div>{tauri && u.phase !== 'ready' && <Button small tone="quiet" disabled={busy || u.phase === 'loading'} onClick={() => { setBusy(true); void shell('update_check'); }}>{busy ? 'Checking' : 'Check now'}</Button>}</header>
    {!tauri ? <p className="soft">The desktop app updates itself.</p> : <><Switch label="Update by itself" hint="Downloads in the background and installs at the next start. Running jobs are never interrupted." checked={u.auto} onChange={(auto) => { set({ auto }); void shell('update_auto', { on: auto }); }} />
      <div role="status">{u.phase === 'none' && <p className="good">You have the newest version.</p>}{u.phase === 'failed' && <p className="bad">{u.error}</p>}{u.phase === 'loading' && <div className="stack"><Bar label="Downloading the update" value={u.total ? u.done / u.total : 0} kind={u.total ? 'exact' : 'estimated'} /><span className="mono soft">null {u.found?.version}</span></div>}
        {u.phase === 'ready' && <div className="stack"><p><strong>null {u.found?.version} is ready.</strong> It is installed the next time null starts.</p><div><Button small onClick={updateNow}>Restart and update now</Button></div></div>}
        {u.phase === 'idle' && u.found && <div className="stack"><p><strong>null {u.found.version}</strong> is available.</p><div><Button small onClick={() => void shell('update_get')}>Download it</Button></div></div>}</div>
      {u.found?.notes && <details><summary>What is new</summary><pre className="prose">{u.found.notes}</pre></details>}</>}</section>;
}
