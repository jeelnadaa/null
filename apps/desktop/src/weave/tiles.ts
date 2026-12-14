import { drawdown, REPEAT, type Draft } from './draft';
import { hex, KIND_ORDER, mix, rgb, type RGB } from './colour';

/** Draws one repeat of the current weave and hands it to CSS, so bars and surfaces share the same cloth. */
export function tile(draft: Draft, warp: RGB, weft: RGB, size = 4): string {
  const s = size * 2, c = document.createElement('canvas');
  c.width = c.height = REPEAT * s;
  const g = c.getContext('2d')!, d = drawdown(draft);
  g.fillStyle = hex(mix(mix(warp, weft, 0.5), [0, 0, 0], 0.5));
  g.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < REPEAT; y++) for (let x = 0; x < REPEAT; x++) {
    const over = d[y * REPEAT + x]!, base = over ? warp : weft, X = x * s, Y = y * s;
    const grad = over ? g.createLinearGradient(X, 0, X + s, 0) : g.createLinearGradient(0, Y, 0, Y + s);
    grad.addColorStop(0, hex(mix(base, [0, 0, 0], 0.28)));
    grad.addColorStop(0.45, hex(mix(base, [1, 1, 1], 0.1)));
    grad.addColorStop(1, hex(mix(base, [0, 0, 0], 0.34)));
    g.fillStyle = grad;
    if (over) g.fillRect(X + 0.75, Y, s - 1.5, s); else g.fillRect(X, Y + 0.75, s, s - 1.5);
  }
  return `url(${c.toDataURL()})`;
}

export function applyTiles(draft: Draft, dyes: string[], ink: string, ground: string) {
  const root = document.documentElement.style, k = rgb(ink), b = rgb(ground);
  KIND_ORDER.forEach((id, i) => { const d = rgb(dyes[i]!); root.setProperty(`--cloth-${id === '3d' ? 'd3' : id}`, tile(draft, d, mix(d, k, 0.3))); });
  root.setProperty('--cloth-ink', tile(draft, k, mix(k, b, 0.35)));
  root.setProperty('--cloth-ground', tile(draft, mix(b, k, 0.06), mix(b, k, 0.025), 5));
}
