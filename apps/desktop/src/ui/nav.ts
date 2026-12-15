import { flushSync } from 'react-dom';
import { create } from 'zustand';

export const SCREENS = [['chat', 'Chat', 'chat'], ['library', 'Library', 'library'], ['pipelines', 'Pipelines', 'pipelines'], ['models', 'Models', 'models'], ['activity', 'Activity', 'activity'], ['agents', 'Agents', 'agents'], ['statistics', 'Statistics', 'statistics'], ['dictation', 'Dictation', 'dictation'], ['settings', 'Settings', 'settings']] as const;
export type Screen = (typeof SCREENS)[number][0];
export const parse = (): { screen: Screen; arg: string } => { const [s, ...a] = location.hash.replace(/^#\/?/, '').split('/'); return { screen: SCREENS.some((x) => x[0] === s) ? (s as Screen) : 'chat', arg: a.map(decodeURIComponent).join('/') }; };

interface Ui { screen: Screen; arg: string; palette: boolean; keys: boolean; viewing: string | null; dictating: boolean; /** text or a task waiting for the prompt box, from any screen */ compose: { text?: string; capability?: string; pipeline?: string; params?: Record<string, Record<string, unknown>> } | null; go: (s: Screen, arg?: string) => void; set: (u: Partial<Ui>) => void }
export const useUi = create<Ui>((set, get) => ({
  ...parse(), palette: false, keys: false, viewing: null, dictating: false, compose: null, set: (u) => set(u),
  go: (screen, arg = '') => {
    const same = get().screen === screen, apply = () => { history.pushState(null, '', `#/${screen}${arg ? '/' + encodeURIComponent(arg) : ''}`); set({ screen, arg, palette: false }); };
    if (same || document.documentElement.dataset.motion === 'still' || !document.startViewTransition) { apply(); return; }
    // the shed opens: the new screen comes in between the threads of the old one
    const t = document.startViewTransition(() => flushSync(apply)); t.ready.catch(() => {}); t.finished.then(() => document.getElementById('screen')?.focus({ preventScroll: true })).catch(() => {});
  },
}));

