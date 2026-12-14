import { useEffect, useSyncExternalStore } from 'react';
import { dyesOf, isDark, motionOf, reducedMotion, systemDark, usePrefs } from '../engine/prefs';
import { clothRenderer } from './clothgl';
import { applyTiles } from './tiles';

export const GROUND = { light: { ink: '#16181a', ground: '#e9eaea' }, dark: { ink: '#eceded', ground: '#131415' } };
const media = (m: MediaQueryList) => useSyncExternalStore((f) => { m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => m.matches);

export function useTheme() {
  const p = usePrefs(); media(systemDark); media(reducedMotion);
  const dark = isDark(p), dyes = dyesOf(p, dark), g = dark ? GROUND.dark : GROUND.light;
  return { dark, dyes, ...g, draft: p.draft, motion: motionOf(p), key: `${dark}${dyes.join('')}${p.draft.id}${JSON.stringify(p.draft.tieup)}${p.draft.threading}${p.draft.treadling}` };
}

/** Puts every look setting on the page. Called once, at the top of the app. */
export function useApplyLook() {
  const p = usePrefs(), t = useTheme();
  useEffect(() => {
    const r = document.documentElement, s = r.style;
    r.dataset.theme = t.dark ? 'dark' : 'light'; r.dataset.density = p.density; r.dataset.motion = t.motion; r.dataset.contrast = p.contrast ? 'more' : 'normal';
    s.setProperty('--text', String(p.text / 100)); ['image', 'video', 'audio', 'd3', 'language'].forEach((k, i) => s.setProperty(`--${k}`, t.dyes[i]!));
  });
  useEffect(() => { applyTiles(t.draft, t.dyes, t.ink, t.ground); clothRenderer().setDraft(t.draft); }, [t.key]);
}
