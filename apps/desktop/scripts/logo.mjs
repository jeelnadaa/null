// Writes the logo files from src/ui/logo-shapes.ts. Run scripts/logo.py, which calls this and then makes the PNG and ICO files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { DYES_DARK, DYES_LIGHT, mark, svgPaths, WORD, wordmark } from '../src/ui/logo-shapes.ts';
const out = new URL('../../../design/logo/', import.meta.url); mkdirSync(out, { recursive: true });
const svg = (w, h, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="null">${extra}${body}</svg>\n`, put = (n, s) => writeFileSync(new URL(n, out), s);
const INK = { dark: ['#ECEDED', DYES_DARK], light: ['#16181A', DYES_LIGHT] };
for (const [on, [ink, dyes]] of Object.entries(INK)) {
  put(`null-mark-on-${on}.svg`, svg(64, 64, svgPaths(mark('full'), ink, dyes)));
  put(`null-mark-small-on-${on}.svg`, svg(64, 64, svgPaths(mark('small'), ink, dyes)));
  put(`null-wordmark-on-${on}.svg`, svg(WORD.w, WORD.h, svgPaths(wordmark(), ink, dyes)));
  put(`null-lockup-on-${on}.svg`, svg(76 + 18 + WORD.w, 76, `<g transform="scale(1.1875)">${svgPaths(mark('full'), ink, dyes)}</g><g transform="translate(94 0)">${svgPaths(wordmark(), ink, dyes)}</g>`));
  put(`null-mark-mono-on-${on}.svg`, svg(64, 64, svgPaths(mark('full'), ink, 'mono')));
}
// App icon: a dark tile, so it reads on any taskbar. Small sizes use the one-thread mark.
const tile = (kind, pad) => svg(64, 64, `<rect width="64" height="64" rx="7" fill="#131415"/><g transform="translate(${pad} ${pad}) scale(${(64 - pad * 2) / 64})">${svgPaths(mark(kind), '#ECEDED', DYES_DARK)}</g>`);
put('null-icon.svg', tile('full', 8)); put('null-icon-small.svg', tile('small', 4));
// Browser tab icon: follows the light or dark theme by itself.
const s = mark('small'), css = `<style>.i{fill:#16181A}.t{stroke:#AF2E26}@media(prefers-color-scheme:dark){.i{fill:#ECEDED}.t{stroke:#E16852}}</style>`;
const icon = svg(64, 64, s.map((p) => (p.w ? `<path class="t" fill="none" stroke-width="${p.w}" d="${p.d}"/>` : `<path class="i" d="${p.d}"/>`)).join(''), css);
for (const p of ['../public/icon.svg', '../../../tools/model-manager/public/icon.svg']) writeFileSync(new URL(p, import.meta.url), icon);
console.log('svg files written');
