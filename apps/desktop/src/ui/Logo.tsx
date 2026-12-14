import type { Kind } from '../engine/types';
import { KIND_ORDER } from '../weave/colour';
import { mark, WORD, wordmark, type Shape } from './logo-shapes';

const SMALL = mark('small'), FULL = mark('full'), WORDS = wordmark(), PLAIN = wordmark(false);
const draw = (s: Shape[], one?: number) => { let n = 0; return s.map((p) => (p.thread ? <path key={p.d} className={`lt k-${KIND_ORDER[one ?? (p.c as number)]}`} d={p.d} strokeWidth={p.w} pathLength={1} style={{ '--i': n++ } as React.CSSProperties} /> : <path key={p.d} className={p.w ? 'ls' : 'lf'} d={p.d} strokeWidth={p.w || undefined} />)); };

/** The woven null sign. Uses the person's own dyes. While something is being made, its thread takes that type's colour. */
export const Mark = ({ size, kind }: { size: number; kind?: Kind }) => <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">{size < 40 ? draw(SMALL, kind ? KIND_ORDER.indexOf(kind) : 0) : draw(FULL, kind && KIND_ORDER.indexOf(kind))}</svg>;
export const Wordmark = ({ height, kind }: { height: number; kind?: Kind }) => <svg className="logo" height={height} width={(height * WORD.w) / WORD.h} viewBox={`0 0 ${WORD.w} ${WORD.h}`} aria-hidden="true">{draw(height < 26 ? PLAIN : WORDS, kind ? KIND_ORDER.indexOf(kind) : 0)}</svg>;
