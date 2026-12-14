/** The null logo as geometry. One source for the app, the icon files and the documents.
 *
 *  Mark: the null sign, woven. The slash is thread and passes over and under the ring. Wherever one
 *  strand goes under, it is really cut, so the logo works on any background without masks.
 *  Wordmark: four letters as upright threads, with one thread woven through them. */

export interface Shape {
  d: string;
  /** line width, or 0 for a filled shape */ w: number;
  /** ink, or a dye: 0 image, 1 video, 2 audio, 3 3D, 4 language */ c: 'ink' | 0 | 1 | 2 | 3 | 4;
  /** belongs to the moving thread */ thread?: boolean;
}
const f = (n: number) => Number(n.toFixed(2));
const C = 32, K = Math.SQRT1_2;
/** A point by its place along the slash (up and to the right) and across it (down and to the right). */
const at = (along: number, side: number) => `${f(C + K * (along + side))} ${f(C + K * (side - along))}`;

/** `full`: five threads, for 40 px and up. `small`: one thick thread. Both in a 64 × 64 box. */
export function mark(kind: 'full' | 'small'): Shape[] {
  const small = kind === 'small', R = small ? 16.2 : 19, ring = small ? 7.6 : 9, gap = small ? 1.9 : 1.1, reach = small ? 32 : 31.6;
  const n = small ? 1 : 5, w = small ? 7.2 : 2.55, pitch = w + 1, r1 = R - ring / 2, r2 = R + ring / 2, half = w / 2 + gap, out: Shape[] = [];
  const side = (i: number) => (i - (n - 1) / 2) * pitch, on = (r: number, s: number) => Math.sqrt(r * r - s * s);

  for (let i = 0; i < n; i++) { // even threads go over at the top right and under at the bottom left; odd ones the opposite
    const s = side(i), over = i % 2 === 0, end = reach - Math.abs(s) * 0.12, inner = on(r1 - gap, s), outer = on(r2 + gap, s);
    for (const [a, b] of over ? [[-end, -outer], [-inner, end]] : [[-end, inner], [outer, end]]) out.push({ d: `M${at(a!, s)}L${at(b!, s)}`, w, c: i as 0, thread: true });
  }

  // The ring, cut along the edges of every thread that passes over it.
  const arc = (r: number, to: string, large: 0 | 1, sweep: 0 | 1) => `A${f(r)} ${f(r)} 0 ${large} ${sweep} ${to}`, ink = (d: string) => out.push({ d: d + 'Z', w: 0, c: 'ink' });
  const p = (r: number, s: number, up: 1 | -1) => at(up * on(r, s), s);
  if (small) { ink(`M${p(r2, half, 1)}${arc(r2, p(r2, -half, 1), 1, 1)}L${p(r1, -half, 1)}${arc(r1, p(r1, half, 1), 1, 0)}`); return out; }
  const left = (top: number, low: number) => ink(`M${p(r2, low, -1)}${arc(r2, p(r2, top, 1), 0, 1)}L${p(r1, top, 1)}${arc(r1, p(r1, low, -1), 0, 0)}`);
  const right = (top: number, low: number) => ink(`M${p(r2, top, 1)}${arc(r2, p(r2, low, -1), 0, 1)}L${p(r1, low, -1)}${arc(r1, p(r1, top, 1), 0, 0)}`);
  const bridge = (a: number, b: number, up: 1 | -1) => ink(`M${p(r2, a, up)}${arc(r2, p(r2, b, up), 0, up === 1 ? 1 : 0)}L${p(r1, b, up)}${arc(r1, p(r1, a, up), 0, up === 1 ? 0 : 1)}`);
  left(side(0) - half, side(1) - half); right(side(4) + half, side(3) + half);
  bridge(side(0) + half, side(2) - half, 1); bridge(side(2) + half, side(4) - half, 1); bridge(side(1) + half, side(3) - half, -1);
  return out;
}

export const WORD = { w: 166, h: 76 };
/** "null" in a 166 × 76 box. The letters are cut where the thread passes over them. */
export function wordmark(thread = true): Shape[] {
  const S = 12.4, r = 13.4, top = 24, base = 72, asc = 4, y = 47.6, t = 4.6, gap = 2.2, cut = t / 2 + gap, n = 13.4, u = 60, l1 = 106.4, l2 = 130, out: Shape[] = [];
  const line = (d: string) => out.push({ d, w: S, c: 'ink' }), nArc = top + S / 2 + r, uArc = base - S / 2 - r;
  const stem = (x: number, a: number, b: number, over: boolean) => { if (thread && over) { line(`M${x} ${a}V${f(y - cut)}`); line(`M${x} ${f(y + cut)}V${b}`); } else line(`M${x} ${a}V${b}`); };
  stem(n, top, base, true);
  // n and u are the same shape, turned: a full stem, then a shoulder that leaves it square and comes round
  line(`M${f(n - S / 2)} ${f(top + S / 2)}H${f(n + r)}A${r} ${r} 0 0 1 ${f(n + 2 * r)} ${f(nArc)}V${base}`);
  line(`M${f(u + 2 * r)} ${top}V${base}`);
  line(`M${f(u + 2 * r + S / 2)} ${f(base - S / 2)}H${f(u + r)}A${r} ${r} 0 0 1 ${u} ${f(uArc)}V${thread ? f(y + cut) : top}`);
  if (thread) line(`M${u} ${top}V${f(y - cut)}`);
  stem(l1, asc, base, true); stem(l2, asc, base, false);
  if (thread) { // over, under, over, under, over, under
    let x = 0; for (const under of [n + 2 * r, u + 2 * r, l2]) { out.push({ d: `M${f(x)} ${y}H${f(under - S / 2 - gap)}`, w: t, c: 0, thread: true }); x = under + S / 2 + gap; }
    out.push({ d: `M${f(x)} ${y}H${f(l2 + S / 2 + gap + 8)}`, w: t, c: 0, thread: true });
  }
  return out;
}

export const DYES_DARK = ['#E16852', '#5485D7', '#DEB049', '#37A885', '#D190D4'], DYES_LIGHT = ['#AF2E26', '#2C5FB4', '#9E7314', '#017559', '#893A8C'];
/** As plain SVG shapes, for files. `mono` draws everything in one colour. */
export const svgPaths = (s: Shape[], ink: string, dyes: string[] | 'mono') => s.map((p) => { const c = p.c === 'ink' || dyes === 'mono' ? ink : dyes[p.c]; return p.w ? `<path d="${p.d}" fill="none" stroke="${c}" stroke-width="${p.w}"/>` : `<path d="${p.d}" fill="${c}"/>`; }).join('');
