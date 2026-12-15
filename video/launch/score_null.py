"""The score of the null launch film, made from timeline.json and nothing else (no samples, no licences).

Melody: Karplus-Strong plucked strings, one per hole in the punched roll.
Rhythm: the loom itself. The beater packing the weft (a low wooden thud), the shuttle landing in its box (a clack),
the shuttle in flight (a swish). The voice line is null's own output (Qwen3-TTS), placed at its time; music ducks under it.
Mastered to -14 LUFS, true peak about -1.5 dBTP. Run: python score_null.py  ->  out/score.wav
"""
import json, subprocess, tempfile
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
SR = 48000
tl = json.loads((HERE / 'timeline.json').read_text(encoding='utf-8'))
DUR = tl['duration'] + 1.5
N = int(DUR * SR)
L, R = np.zeros(N), np.zeros(N)
rng = np.random.default_rng(1891)

def lowpass(x, a):  # one-pole, a in 0..1 (bigger = brighter)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)): acc += a * (x[i] - acc); y[i] = acc
    return y

def ks(freq, secs, damp=.996, bright=.5):
    """Plucked string. Computed a period at a time, so it is quick in numpy."""
    n, p = int(secs * SR), max(2, int(round(SR / freq)))
    y = np.zeros(n + p)
    y[:p] = lowpass(rng.uniform(-1, 1, p), bright)
    for i in range(p, n + p, p):
        seg = y[i - p:i]; nxt = np.roll(seg, -1); nxt[-1] = y[i - p]  # wraps within the period
        m = min(p, n + p - i); y[i:i + m] = (0.5 * damp * (seg + nxt))[:m]
    y = y[:n]; y[-400:] *= np.linspace(1, 0, 400)
    return y / (np.abs(y).max() + 1e-9)

def bandnoise(secs, lo, hi):
    n = int(secs * SR); x = rng.standard_normal(n); X = np.fft.rfft(x); f = np.fft.rfftfreq(n, 1 / SR)
    X[(f < lo) | (f > hi)] = 0; return np.fft.irfft(X, n)

def env(n, a=.002, d=.2):
    t = np.arange(n) / SR; return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)

def put(sig, t, gain=1., pan=0.):
    i = int(t * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    L[i:j] += sig[:j - i] * gain * l * 1.41; R[i:j] += sig[:j - i] * gain * r * 1.41

COLS = tl['cols']
cache = {}
def string(c, kind):
    k = (c, kind)
    if k not in cache:
        f = COLS[c]
        if kind == 'bass': cache[k] = ks(f / 2, 2.6, .998, .25) * .9
        elif kind == 'logo': a = ks(f, 3.8, .9985, .55); b = ks(f * 2, 2.2, .997, .6); a[:len(b)] += .35 * b; cache[k] = a
        else: cache[k] = ks(f, 1.8, .996, .5)
    return cache[k]

# melody and bass, from the holes
for nt in tl['notes']:
    pan = (nt['c'] / 10 - .5) * 1.1 if nt['k'] != 'bass' else 0
    put(string(nt['c'], nt['k']), nt['t'], .26 * nt['v'] * (1.25 if nt['k'] == 'logo' else 1), pan)

# the loom's own percussion
def beater():
    n = int(.45 * SR); t = np.arange(n) / SR; f = 62 * np.exp(-t * 9) + 40
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, .001, .14)
    wood = bandnoise(.03, 700, 2600) * env(int(.03 * SR), .0005, .008)
    out = body.copy(); out[:len(wood)] += wood * .6; return out
def clack():
    a = bandnoise(.05, 1200, 4200) * env(int(.05 * SR), .0003, .009); b = np.zeros(int(.07 * SR)); b[:len(a)] += a; b[int(.011 * SR):int(.011 * SR) + len(a)] += a[:len(b) - int(.011 * SR)] * .55; return b
def swish():
    n = int(.32 * SR); x = rng.standard_normal(n); out = np.zeros(n); seg = n // 8
    for k in range(8):  # a band that sweeps upward as the shuttle crosses
        lo = 300 * 1.5 ** k; part = bandnoise(seg / SR, lo, lo * 2.2); out[k * seg:k * seg + len(part)] += part
    return out * np.sin(np.linspace(0, np.pi, n)) ** 2 * .7
def pick(): return bandnoise(.012, 5000, 11000) * env(int(.012 * SR), .0002, .003)
def boom():
    n = int(1.6 * SR); t = np.arange(n) / SR; f = 50 * np.exp(-t * 2) + 34
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, .002, .6) + np.pad(beater(), (0, n - len(beater())))
PERC = {'beater': (beater(), .55), 'clack': (clack(), .32), 'swish': (swish(), .22), 'pick': (pick(), .10), 'boom': (boom(), .8)}
for p in tl['perc']:
    s, g = PERC[p['kind']]; put(s, p['t'], g * p.get('g', 1), {'clack': .25, 'swish': -.2}.get(p['kind'], 0))

# a soft bowed bed under the voice and the breakdown: D, A, D, F# in slow sines
def pad(t0, t1, gain):
    n = int((t1 - t0) * SR); t = np.arange(n) / SR; x = np.zeros(n)
    for f, a in [(73.42, .5), (110, .35), (146.83, .3), (185, .18), (220, .15)]:
        x += a * np.sin(2 * np.pi * f * t + np.sin(2 * np.pi * .2 * t) * .4)
    shape = np.minimum(1, t / 1.2) * np.minimum(1, (t[-1] - t) / 1.0); put(x * shape, t0, gain)
pad(20.6, 28.6, .05); pad(34.0, 39.45, .07)

# a room for the strings: a short, dark reverb
ir_n = int(1.8 * SR); ir = rng.standard_normal(ir_n) * np.exp(-np.arange(ir_n) / SR / .42); ir = lowpass(ir, .25); ir /= np.abs(ir).sum() / 30
def conv(x): F = 1 << int(np.ceil(np.log2(len(x) + ir_n))); return np.fft.irfft(np.fft.rfft(x, F) * np.fft.rfft(ir, F), F)[:len(x)]
L, R = L + conv(L) * .22, R + conv(R) * .22

# the voice: null's own speech, music ducked beneath it
v = tl['voice']
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(HERE / v['file']), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
voice = np.frombuffer(raw, dtype=np.float32).astype(float); voice /= np.abs(voice).max() + 1e-9
duck = np.ones(N); i0, i1 = int(v['t'] * SR), int((v['t'] + len(voice) / SR) * SR)
ramp = int(.25 * SR); duck[i0 - ramp:i0] = np.linspace(1, .38, ramp); duck[i0:i1] = .38; duck[i1:i1 + ramp] = np.linspace(.38, 1, ramp)
L *= duck; R *= duck
put(voice, v['t'], .62)

mix = np.stack([L, R], 1); mix /= np.abs(mix).max() / .9
with tempfile.TemporaryDirectory() as d:
    raw_path = Path(d) / 'raw.wav'
    import wave
    with wave.open(str(raw_path), 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
    out = HERE / 'out' / 'score.wav'; out.parent.mkdir(exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(raw_path), '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', str(SR), '-t', str(tl['duration']), str(out)], check=True)
print('wrote', HERE / 'out' / 'score.wav')
