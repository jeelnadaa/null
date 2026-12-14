import type { Kind } from '../engine/types';

export const KIND_ORDER: Kind[] = ['image', 'video', 'audio', '3d', 'language'];
export const KIND_LABEL: Record<Kind, string> = { image: 'Image', video: 'Video', audio: 'Audio', '3d': '3D', language: 'Language' };
export type RGB = [number, number, number];

export const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
export const hex = (c: RGB) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Live check for custom dyes: contrast, and how far apart two dyes look (Machado 2009 simulation, OKLab distance).
const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const lum = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

const NORMAL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const PROTAN = [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998];
const DEUTAN = [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881];

function lab(c: RGB, m: number[]): RGB {
  const l = c.map(lin) as RGB;
  const [r, g, b] = [0, 3, 6].map((i) => Math.max(0, m[i]! * l[0] + m[i + 1]! * l[1] + m[i + 2]! * l[2])) as RGB;
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S, 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S, 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S];
}
const apart = (a: RGB, b: RGB, m: number[]) => { const p = lab(a, m), q = lab(b, m); return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** Plain-language problems with a set of five dyes, or an empty list. */
export function checkDyes(set: string[], ground: string): string[] {
  const c = set.map(rgb), g = rgb(ground), out: string[] = [];
  c.forEach((x, i) => { if (contrast(x, g) < 3) out.push(`${KIND_LABEL[KIND_ORDER[i]!]} is too close to the background.`); });
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    const a = KIND_LABEL[KIND_ORDER[i]!], b = KIND_LABEL[KIND_ORDER[j]!];
    if (apart(c[i]!, c[j]!, NORMAL) < 12) out.push(`${a} and ${b} look alike.`);
    else if (Math.min(apart(c[i]!, c[j]!, PROTAN), apart(c[i]!, c[j]!, DEUTAN)) < 6) out.push(`${a} and ${b} look alike to some colour-blind people.`);
  }
  return out;
}

/** Smallest difference between any two dyes: for typical sight, and for the two common kinds of colour blindness. */
export function separation(set: string[]): { normal: number; cvd: number } {
  const c = set.map(rgb); let normal = Infinity, cvd = Infinity;
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    normal = Math.min(normal, apart(c[i]!, c[j]!, NORMAL));
    cvd = Math.min(cvd, apart(c[i]!, c[j]!, PROTAN), apart(c[i]!, c[j]!, DEUTAN));
  }
  return { normal, cvd };
}
