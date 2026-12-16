import { describe, expect, it } from 'vitest';
import registry from '../../../../registry/models.json';
import { cross, dimension, DIMENSIONS, group, measure, MEASURES, quantile } from '../charts/stats';
import { checkDyes } from '../weave/colour';
import { cloneDraft, drawdown, longestFloat, PRESETS, REPEAT } from '../weave/draft';
import { capability, CAPABILITIES, choose, modelById, modelsOf, route, wayOf } from './catalog';
import type { Run } from './types';
import { DYES } from './dyes';

const run = (o: Partial<Run>): Run => ({ at: new Date(2026, 11, 14, 10).getTime(), kind: 'image', capability: 'Make an image', model: 'A', project: 'P', source: 'App', quality: 'Quality', size: '1024', status: 'Finished', total: 10, wait: 1, load: 2, work: 6, save: 1, vram: 6, ram: 9, wh: 1, kept: true, from: 'text', ...o });

describe('weaving', () => {
  it('multiplies threading, lifts and rows into cloth', () => {
    const plain = drawdown(PRESETS[0]!);
    expect(plain).toHaveLength(REPEAT * REPEAT);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(plain[y * REPEAT + x]).toBe((x + y) % 2 === 0);
  });
  it('measures loose threads and never edits a ready-made weave', () => {
    expect(longestFloat(PRESETS[0]!)).toBe(1); expect(longestFloat(PRESETS[1]!)).toBe(2);
    const c = cloneDraft(PRESETS[1]!); c.tieup[0]![0] = !c.tieup[0]![0]; c.threading[0] = 3; expect(PRESETS[1]!.tieup[0]![0]).toBe(true); expect(PRESETS[1]!.threading[0]).toBe(0);
  });
});

describe('choosing what to make', () => {
  it.each([['Slow waves at sunrise, long lens, video', 'video.generate'], ['A calm plucked-string song that loops', 'audio.music'], ['Help me describe a harbour at night', 'language.chat'], ['A lighthouse on a bare rock, grey morning', 'image.generate'], ['Rain on a tin roof', 'audio.effects'], ['can you make me an image of a cat', 'image.generate'], ['A song about the monsoon with a female singer', 'audio.song'], ['Say [laugh] hello there', 'audio.speak'], ['Why is the sky blue?', 'language.chat']])('%s', (text, cap) => expect(route(text, 'auto').capability).toBe(cap));
  it('respects an explicit type and an attached picture', () => { expect(route('waves video', 'image').capability).toBe('image.generate'); expect(route('make it blue', 'auto', 'image').capability).toBe('image.edit'); expect(route('turn this into a 3d model', 'auto', 'image').capability).toBe('3d.create'); expect(route('remove the background', 'auto').capability).not.toBe('image.cutout'); expect(route('fine tune the details', 'auto', '3d').capability).toBe('3d.revise'); expect(route('make the second line warmer', 'auto', 'audio').capability).toBe('audio.revise'); expect(route('a cat', 'auto', 'video').capability).toBe('video.revise'); });
  it('never picks by itself a voice that needs a recording or a description', () => {
    const speak = capability('audio.speak')!, all = new Set(speak.ways.flatMap((w) => modelsOf(w)));
    expect(speak.ways.filter((w) => w.required?.length).map((w) => w.model).sort()).toEqual(['qwen3-tts-base', 'qwen3-tts-design']);
    expect(choose(speak, 'quality', new Set(['qwen3-tts-base', 'qwen3-tts-design']), false)?.model).toBe('qwen3-tts-custom');
    expect(choose(speak, 'quality', all, false)?.required).toBeUndefined();
  });
  it('only uses models that are in the registry', () => { for (const c of CAPABILITIES) for (const w of c.ways) expect(modelById(w.model), c.id).toBeTruthy(); for (const m of registry.models) for (const f of m.files) expect(f in registry.files, f).toBe(true); });
});

describe('statistics', () => {
  it('uses the middle value and ignores unfinished jobs', () => { expect(quantile([1, 2, 100], 0.5)).toBe(2); expect(measure('time').calc([run({ total: 10 }), run({ total: 20 }), run({ total: 999, status: 'Failed' })])).toBe(15); });
  it('says no data instead of zero', () => { expect(measure('time').calc([])).toBeNull(); const g = cross([run({ model: 'A', size: '768' }), run({ model: 'B', size: '1024' })], dimension('model'), dimension('size'), measure('time')); expect(g.cell('A', '1024').value).toBeNull(); });
  it('adds up the same from every direction', () => { const rs = [run({}), run({ model: 'B' }), run({ model: 'B', kind: 'video', size: '480p' }), run({ project: 'Q', status: 'Failed', cause: 'Out of memory' })]; for (const d of DIMENSIONS) expect(group(rs, d, measure('runs')).reduce((n, c) => n + c.value!, 0), d.id).toBe(4); for (const a of DIMENSIONS) for (const b of DIMENSIONS) if (a !== b) { const g = cross(rs, a, b, measure('runs')); expect(g.rows.flatMap((r) => g.cols.map((c) => g.cell(r, c).value ?? 0)).reduce((x, y) => x + y, 0), `${a.id} × ${b.id}`).toBe(4); } });
  it('marks values from too few runs', () => { expect(group([run({})], dimension('model'), measure('time'))[0]!.few).toBe(true); expect(group([run({})], dimension('model'), measure('runs'))[0]!.few).toBe(false); });
  it('formats every measure', () => { for (const m of MEASURES) expect(m.fmt(m.calc([run({})]) ?? 0)).toMatch(/\d/); });
});

describe('colours', () => {
  it('every ready-made dye set is readable and tells types apart', () => { for (const d of DYES) { expect(checkDyes(d.light, '#e9eaea'), `${d.name} light`).toEqual([]); expect(checkDyes(d.dark, '#131415'), `${d.name} dark`).toEqual([]); } });
  it('catches dyes that look alike', () => expect(checkDyes(['#C8402F', '#C9412F', '#A4770A', '#0F8A6D', '#9A3F93'], '#e9eaea').length).toBeGreaterThan(0));
});

describe('settings that bring their own download', () => {
  const kokoro = wayOf('audio.speak', 'kokoro')!;
  it('a voice that is not part of Kokoro is downloaded with it', () => {
    expect(modelsOf(kokoro, {})).toEqual(['kokoro']);
    expect(modelsOf(kokoro, { voice: 'af_heart' })).toEqual(['kokoro']);
    expect(modelsOf(kokoro, { voice: 'bf_lily' })).toEqual(['kokoro', 'kokoro-voice-bf_lily']);
  });
  it('every such download is a known, hidden model, and no Japanese voice is offered', () => {
    const needs = CAPABILITIES.flatMap((c) => c.ways.flatMap((w) => w.params.flatMap((p) => (p.kind === 'choice' ? p.options.map((o) => o.needs).filter(Boolean) : []))));
    expect(needs.length).toBe(44);
    for (const n of needs) expect(modelById(n!)?.hidden).toBe(true);
    const voices = kokoro.params.find((p) => p.id === 'voice');
    expect(voices?.kind === 'choice' && voices.options.some((o) => o.value.startsWith('j'))).toBe(false);
  });
});
