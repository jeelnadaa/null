import { address, call, shell, tauri } from '../engine/link';
import { useLab } from '../engine/store';
import type { Asset } from '../engine/types';

/** Saves a copy where the person chooses. A browser puts it with its downloads. */
export async function saveCopy(a: Asset) {
  if (tauri) {
    const folder = await shell<string | null>('choose_folder', { title: `Save ${a.name}` }); if (!folder) return;
    try { const { path } = await call<{ path: string }>('POST', `assets/${a.id}/export`, { folder }); useLab.getState().toast({ title: 'Saved', body: path, action: { label: 'Show it', run: () => void shell('show_file', { path }) } }); } catch (e) { useLab.getState().toast({ title: 'Could not save it', body: e instanceof Error ? e.message : '', tone: 'bad' }); }
    return;
  }
  const l = document.createElement('a'); l.href = address(`assets/${a.id}/file`); l.download = `${a.name}.${a.file.split('.').pop()}`; l.click();
}
/** Opens a page in the person's own browser. */
export const openLink = (url: string) => (tauri ? void shell('open_link', { url }) : void window.open(url, '_blank', 'noopener'));
/** A folder of null's own, in the system's file window. */
export const openFolder = (name: 'home' | 'models' | 'library' | 'logs') => void shell('open_folder', { name });
