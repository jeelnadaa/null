/** A weaving draft, as weavers have written them for centuries: which shaft each warp thread uses
 *  (threading), which treadle each row uses (treadling), and which shafts each treadle lifts (tie-up).
 *  Multiplying the three gives the cloth. Everything woven in the app uses the current draft. */
export interface Draft {
  id: string;
  name: string;
  shafts: number;
  threading: number[];
  treadling: number[];
  /** tieup[treadle][shaft] */
  tieup: boolean[][];
}

export const REPEAT = 16;

const seq = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const rows = (...r: string[]) => r.map((s) => [...s].map((c) => c === 'x'));
const point = (n: number) => seq(REPEAT, (i) => { const p = (n - 1) * 2, k = i % p; return k < n ? k : p - k; });

export const PRESETS: Draft[] = [
  { id: 'plain', name: 'Plain', shafts: 4, threading: seq(REPEAT, (i) => i % 4), treadling: seq(REPEAT, (i) => i % 4), tieup: rows('x.x.', '.x.x', 'x.x.', '.x.x') },
  { id: 'twill', name: 'Twill', shafts: 4, threading: seq(REPEAT, (i) => i % 4), treadling: seq(REPEAT, (i) => i % 4), tieup: rows('xx..', '.xx.', '..xx', 'x..x') },
  { id: 'herringbone', name: 'Herringbone', shafts: 4, threading: seq(REPEAT, (i) => (i < 8 ? i % 4 : (19 - i) % 4)), treadling: seq(REPEAT, (i) => i % 4), tieup: rows('xx..', '.xx.', '..xx', 'x..x') },
  { id: 'satin', name: 'Satin', shafts: 8, threading: seq(REPEAT, (i) => i % 8), treadling: seq(REPEAT, (i) => (i * 3) % 8), tieup: seq(8, (i) => i).map((t) => seq(8, (s) => s).map((s) => s !== t)) },
  { id: 'diamond', name: 'Diamond', shafts: 8, threading: point(8), treadling: point(8), tieup: seq(8, (i) => i).map((t) => seq(8, (s) => s).map((s) => ((s - t + 8) % 8) < 4)) },
  { id: 'basket', name: 'Basket', shafts: 4, threading: seq(REPEAT, (i) => (i >> 1) % 4), treadling: seq(REPEAT, (i) => (i >> 1) % 4), tieup: rows('x.x.', '.x.x', 'x.x.', '.x.x') },
  { id: 'birdseye', name: 'Bird’s eye', shafts: 4, threading: point(4), treadling: point(4), tieup: rows('xx..', '.xx.', '..xx', 'x..x') },
];

/** true where the warp thread passes over. Row-major, REPEAT × REPEAT. */
export function drawdown(d: Draft): boolean[] {
  const out: boolean[] = [];
  for (let y = 0; y < REPEAT; y++) for (let x = 0; x < REPEAT; x++) out.push(Boolean(d.tieup[d.treadling[y]!]?.[d.threading[x]!]));
  return out;
}

/** Longest run of one thread over the other. Long floats look loose, so the editor warns about them. */
export function longestFloat(d: Draft): number {
  const g = drawdown(d); let best = 0;
  for (let a = 0; a < REPEAT; a++) for (const vertical of [true, false]) {
    let run = 0, last: boolean | null = null;
    for (let b = 0; b < REPEAT * 2; b++) {
      const v = vertical ? g[(b % REPEAT) * REPEAT + a]! : g[a * REPEAT + (b % REPEAT)]!;
      run = v === last ? run + 1 : 1; last = v; best = Math.max(best, run);
    }
  }
  return Math.min(best, REPEAT);
}

export const cloneDraft = (d: Draft): Draft => ({ ...d, id: 'custom', name: 'Your weave', threading: [...d.threading], treadling: [...d.treadling], tieup: d.tieup.map((r) => [...r]) });
