"""Writes timeline.json: the one source of timing for the picture and the sound of the null launch film.

The score is a punched roll. Every note is a hole; the film shows the holes passing the reader, and score_null.py
plays the same holes. 120 bpm, so a beat is 0.5 s and a bar is 2 s. Key of D, pentatonic, as the app's own plucks.
Run: python build_roll.py
"""
import json
from pathlib import Path

BPM, BEAT = 120, 0.5
# the 11 columns of the roll, low to high (the page's pluck scale)
COLS = [146.83, 164.81, 185.00, 220.00, 246.94, 293.66, 329.63, 369.99, 440.00, 493.88, 587.33]
D3, E3, Fs3, A3, B3, D4, E4, Fs4, A4, B4, D5 = range(11)
# chords as columns: D, Bm, G(→ B D E), A(→ A E F#)
CH = {'D': [D3, Fs3, A3, D4, Fs4, A4, D5], 'Bm': [B3, D4, Fs4, B4, Fs3], 'G': [B3, D4, E4, B4, D3], 'A': [A3, E4, A4, E3, Fs4]}
PROG = ['D', 'Bm', 'G', 'A']

notes, perc = [], []
def n(t, c, v=1.0, kind='pluck'): notes.append({'t': round(t, 4), 'c': c, 'v': round(v, 2), 'k': kind})
def bar_of(t): return PROG[int(t // 2) % 4]

# A. 0–10: the loom starts. Sparse arpeggio on eighths, a bass pluck per bar.
for b in range(5):
    t0 = b * 2.0; ch = CH[bar_of(t0)]
    n(t0, ch[0], .9, 'bass')
    for i, step in enumerate([0, 2, 3, 5, 6]):
        n(t0 + step * .25 + .5, ch[(i + 1) % len(ch)], .55 + .1 * (i % 2))
# the hook: a strum on frame 1
for i, c in enumerate([D3, A3, D4, Fs4]): n(i * .03, c, .8)

# B. 10–21: groove. Eighths arpeggio, bass on 1 and 3, the loom's rhythm underneath.
for b in range(5, 11):
    t0 = b * 2.0; ch = CH[bar_of(t0)]
    if t0 >= 21: break
    n(t0, ch[0], 1, 'bass'); n(t0 + 1, ch[0], .8, 'bass')
    for e in range(8):
        t = t0 + e * .25
        if t >= 21: break
        n(t, ch[(e * 2 + b) % len(ch)], .5 + (.25 if e % 2 == 0 else 0))
# C. 21–28: a voice speaks; the roll thins to one soft note a beat, high and quiet
t = 21.0
while t < 28.0:
    ch = CH[bar_of(t)]; n(t, ch[-1 - int(t * 2) % 2], .32); t += 1.0
# D. 28–34: back in, rising
for b in range(14, 17):
    t0 = b * 2.0; ch = CH[bar_of(t0)]
    n(t0, ch[0], 1, 'bass'); n(t0 + 1, ch[0], .8, 'bass')
    for e in range(8): n(t0 + e * .25, sorted(ch)[min(len(ch) - 1, e // 2 + (b - 14))], .55 + .05 * e)
# E. 34–39.5: breakdown, half notes up high
for i, t in enumerate([34.0, 35.0, 36.0, 37.0, 38.0, 39.0]): n(t, [A4, Fs4, D5, B4, A4, D5][i], .6)
# (39.5–40.0 silence before the payoff)
# F. 40–43.5: climax. Sixteenth runs up and down the roll.
run = [D3, Fs3, A3, D4, E4, Fs4, A4, B4, D5, B4, A4, Fs4, D4, A3, Fs3, E3]
for i in range(int(3.5 / .125)):
    t = 40.0 + i * .125; n(t, run[i % len(run)], .55 + .3 * ((i % 4) == 0))
for t in (40.0, 41.0, 42.0, 43.0): n(t, D3 if t != 42.0 else B3, 1, 'bass')
# G. 43.5: the sonic logo, the app's own "done" (root, fifth, octave), then it rings
for i, c in enumerate([D4, A4, D5]): n(43.6 + i * .09, c, .95, 'logo')
n(43.6, D3, .9, 'bass')

# the loom's rhythm: beater (thud) on 1 and 3, shuttle box (clack) on 2 and 4, a swish before each clack at the climax
for t in [x * BEAT for x in range(int(47.5 / BEAT))]:
    beat = int(round(t / BEAT)) % 4
    on = (10 <= t < 21) or (28 <= t < 34) or (40 <= t < 43.5)
    if on and beat in (0, 2): perc.append({'t': t, 'kind': 'beater'})
    if on and beat in (1, 3): perc.append({'t': t, 'kind': 'clack'})
    if 40 <= t < 43.5 and beat in (1, 3): perc.append({'t': t - .25, 'kind': 'swish'})
perc += [{'t': 0.0, 'kind': 'swish'}, {'t': 4.0, 'kind': 'beater'}, {'t': 8.0, 'kind': 'beater'}, {'t': 39.42, 'kind': 'swish'}, {'t': 40.0, 'kind': 'boom'}, {'t': 43.6, 'kind': 'beater'}]
# shuttle passes while things are woven (picture events with a sound)
for t in [x * .25 for x in range(0, 16)]: perc.append({'t': t, 'kind': 'pick', 'g': .5})
for t in [11 + x * .5 for x in range(8)]: perc.append({'t': t, 'kind': 'pick', 'g': .9})

notes.sort(key=lambda x: x['t']); perc.sort(key=lambda x: x['t'])
tl = {
    '_doc': 'Written by build_roll.py. Picture (composition.html) and sound (score_null.py) both read it.',
    'bpm': BPM, 'fps': 60, 'duration': 47.5, 'cols': COLS,
    'scenes': {'mark': 0.0, 'title': 4.0, 'name': 8.0, 'picture': 10.0, 'edit': 15.0, 'video': 18.0, 'voice': 21.0, 'three': 28.0, 'router': 32.0, 'bars': 34.0, 'private': 36.5, 'hush': 39.5, 'climax': 40.0, 'end': 43.5},
    'voice': {'t': 21.3, 'file': 'assets/lamp-voice.mp3', 'words': [['The', 0.0], ['lamp', .26], ['has', .6], ['been', .82], ['lit', 1.04], ['every', 1.32], ['night', 1.84], ['since', 2.22], ['1891.', 2.52], ['Nobody', 4.62], ['remembers', 4.94], ['who', 5.5], ['lit', 5.8], ['it', 6.0], ['first.', 6.14]]},
    'blur': [[3.8, 4.25], [7.8, 8.25], [9.8, 10.25], [14.8, 15.25], [17.8, 18.25], [20.8, 21.25], [27.8, 28.25], [31.8, 32.25], [33.8, 34.25], [36.3, 36.75], [39.9, 40.6], [43.3, 43.8]],
    'notes': notes, 'perc': perc,
}
Path(__file__).with_name('timeline.json').write_text(json.dumps(tl, indent=1), encoding='utf-8')
print(len(notes), 'notes,', len(perc), 'hits')
