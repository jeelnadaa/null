export interface DyeSet { id: string; name: string; light: string[]; dark: string[] }
/** Order: image, video, audio, 3D, language. Made with scripts/dyes.mjs: every pair, not only neighbours, stays apart
 *  for typical sight and for red-green colour blindness, with at least 3:1 contrast on every surface. Tested in engine.test.ts. */
export const DYES: DyeSet[] = [
  { id: 'natural', name: 'Natural', light: ['#AF2E26', '#2C5FB4', '#9E7314', '#017559', '#893A8C'], dark: ['#E16852', '#5485D7', '#DEB049', '#37A885', '#D190D4'] },
  { id: 'harbour', name: 'Harbour', light: ['#9A3E02', '#037AB0', '#917E2D', '#216747', '#623E96'], dark: ['#D17840', '#2C8BC4', '#DBC368', '#50B584', '#B198E1'] },
  { id: 'orchard', name: 'Orchard', light: ['#B63859', '#3669B2', '#A17025', '#1D672F', '#743586'], dark: ['#D35E72', '#5685D4', '#F5C15C', '#62BB78', '#CE9BDF'] },
  { id: 'mineral', name: 'Mineral', light: ['#A73608', '#2460B7', '#94791F', '#0E7768', '#842064'], dark: ['#CD6E4C', '#4386DE', '#E0C262', '#4CAF98', '#E98FC8'] },
];
