import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PRESETS, type Draft } from '../weave/draft';
import { DYES } from './dyes';

export { DYES } from './dyes';

export type Motion = 'full' | 'calm' | 'still';
export type Layout = 'conversation' | 'stage' | 'wall';
export interface Look { theme: 'system' | 'light' | 'dark'; contrast: boolean; dyes: string; custom: { light: string[]; dark: string[] } | null; draft: Draft; density: 'roomy' | 'standard' | 'compact'; text: number; motion: Motion; threeD: boolean; ambient: boolean; layout: Layout; sidebar: boolean; stage: boolean; sidebarW: number; stageW: number; flip: boolean; selvedge: string; sound: boolean }
interface Prefs extends Look { demoSpeed: number; onboarded: boolean; keys: Record<string, string>; profiles: { name: string; look: Look }[]; set: (p: Partial<Prefs>) => void; reset: () => void; saveProfile: (name: string) => void; useProfile: (name: string) => void; dropProfile: (name: string) => void }

export const KEYS: Record<string, [label: string, key: string]> = {
  command: ['Open the command palette', 'Ctrl+K'], new: ['New conversation', 'Ctrl+N'], dictate: ['Dictate into the prompt', 'Ctrl+D'], stage: ['Show or hide the stage', 'Ctrl+.'], sidebar: ['Show or hide conversations', 'Ctrl+B'],
  chat: ['Go to Chat', 'Ctrl+1'], library: ['Go to Library', 'Ctrl+2'], statistics: ['Go to Statistics', 'Ctrl+7'], settings: ['Go to Settings', 'Ctrl+,'], shortcuts: ['Show shortcuts', 'Ctrl+/'],
};
const LOOK: Look = { theme: 'system', contrast: false, dyes: 'natural', custom: null, draft: PRESETS[1]!, density: 'standard', text: 100, motion: 'full', threeD: true, ambient: true, layout: 'conversation', sidebar: true, stage: true, sidebarW: 232, stageW: 440, flip: false, selvedge: 'null', sound: false };
const lookOf = (p: Look): Look => Object.fromEntries(Object.keys(LOOK).map((k) => [k, p[k as keyof Look]])) as unknown as Look;

export const usePrefs = create<Prefs>()(persist((set, get) => ({
  ...LOOK, demoSpeed: 1, onboarded: false, keys: Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [k, v[1]])), profiles: [],
  set: (p) => set(p), reset: () => set({ ...LOOK }),
  saveProfile: (name) => set({ profiles: [...get().profiles.filter((p) => p.name !== name), { name, look: lookOf(get()) }] }),
  useProfile: (name) => { const p = get().profiles.find((x) => x.name === name); if (p) set({ ...p.look }); },
  dropProfile: (name) => set({ profiles: get().profiles.filter((p) => p.name !== name) }),
}), { name: 'ai-lab-look', version: 1 }));

export const systemDark = matchMedia('(prefers-color-scheme: dark)');
export const isDark = (p: Pick<Look, 'theme'>) => (p.theme === 'system' ? systemDark.matches : p.theme === 'dark');
export const dyesOf = (p: Look, dark = isDark(p)) => { const s = DYES.find((d) => d.id === p.dyes) ?? DYES[0]!, c = p.custom ?? s; return dark ? c.dark : c.light; };
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const motionOf = (p: Pick<Look, 'motion'>): Motion => (reducedMotion.matches ? 'still' : p.motion);
