// Finds dye sets whose worst pair stays easy to tell apart, including with red-green colour blindness,
// and that keep 3:1 contrast on every surface they sit on. Usage: node scripts/dyes.mjs
import { contrast, rgb, separation } from '../src/weave/colour.ts';
const hex = (L, C, h) => { const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  const r = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; if (r.some((x) => x < -.001 || x > 1.001)) return null;
  return '#' + r.map((x) => Math.round(255 * (x <= .0031308 ? 12.92 * Math.max(0, x) : 1.055 * Math.min(1, x) ** (1 / 2.4) - .055)).toString(16).padStart(2, '0')).join('').toUpperCase(); };
// Starting points, as lightness, chroma, hue. The search moves them as little as it can.
const SETS = {
  Natural: { light: [[.57, .165, 30], [.47, .14, 260], [.56, .115, 80], [.5, .105, 168], [.5, .15, 325]], dark: [[.66, .155, 32], [.62, .135, 260], [.78, .13, 84], [.66, .115, 168], [.74, .12, 325]] },
  Harbour: { light: [[.53, .13, 48], [.55, .12, 238], [.58, .1, 95], [.44, .09, 160], [.45, .14, 300]], dark: [[.67, .125, 50], [.62, .125, 240], [.82, .115, 95], [.7, .12, 160], [.72, .11, 300]] },
  Orchard: { light: [[.54, .16, 10], [.5, .12, 260], [.56, .105, 72], [.47, .115, 148], [.46, .14, 318]], dark: [[.66, .15, 12], [.62, .13, 260], [.8, .12, 80], [.72, .13, 150], [.76, .11, 318]] },
  Mineral: { light: [[.5, .14, 36], [.5, .15, 258], [.57, .11, 90], [.49, .09, 180], [.48, .14, 348]], dark: [[.64, .13, 40], [.62, .15, 256], [.82, .12, 92], [.7, .1, 180], [.74, .11, 348]] },
};
const MIN = { normal: 15.5, cvd: 8 };
const SURFACE = { light: ['#dfe1e1', '#ffffff'], dark: ['#232527', '#0d0e0f'] };
const rnd = (a, b) => a + Math.random() * (b - a);
for (const [name, set] of Object.entries(SETS)) for (const mode of ['light', 'dark']) {
  const start = set[mode]; let best = null, low = Infinity;
  const cost = (p) => { const c = p.map((x) => hex(...x)); if (c.some((x) => !x)) return Infinity; const s = separation(c), thin = c.reduce((n, x) => n + SURFACE[mode].reduce((m, g) => m + Math.max(0, 3.05 - contrast(rgb(x), rgb(g))), 0), 0);
    const miss = Math.max(0, MIN.normal - s.normal) + Math.max(0, MIN.cvd - s.cvd) + thin * 20;
    return miss * 50 + p.reduce((n, x, i) => n + ((x[0] - start[i][0]) / .05) ** 2 + ((x[1] - start[i][1]) / .03) ** 2 + ((x[2] - start[i][2]) / 8) ** 2, 0); };
  for (let round = 0; round < 14; round++) {
    let cur = start.map((x) => [...x]), v = cost(cur);
    for (let i = 0; i < 7000; i++) { const k = Math.floor(Math.random() * 5), t = 1 - i / 7000 + .04, n = cur.map((x) => [...x]); n[k] = [n[k][0] + rnd(-.08, .08) * t, Math.max(.075, n[k][1] + rnd(-.03, .03) * t), n[k][2] + rnd(-10, 10) * t]; const w = cost(n); if (w <= v) { cur = n; v = w; } }
    if (v < low) { low = v; best = cur; }
  }
  const c = best.map((x) => hex(...x)), s = separation(c); console.log(name, mode, JSON.stringify(c).replaceAll('"', "'").replaceAll(',', ', '), `worst pair ${s.normal.toFixed(1)}, colour-blind ${s.cvd.toFixed(1)}`);
}
