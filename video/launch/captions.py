"""Captions for the launch film: the words on screen and the one spoken line, timed to timeline.json.
Writes out/film.srt and site/media/null-launch.vtt. Run: python captions.py"""
import json
from pathlib import Path
HERE = Path(__file__).resolve().parent
tl = json.loads((HERE / 'timeline.json').read_text(encoding='utf-8')); S = tl['scenes']; v = tl['voice']
cues = [
    (0.0, S['title'], '[Plucked strings. A loom weaves the null sign.]'),
    (S['title'], S['name'], 'Made here. Thread by thread.'),
    (S['name'], S['picture'], 'null makes pictures, video, sound, 3D and words on your own graphics card.'),
    (S['picture'], S['edit'], 'Weaving a picture in 8 steps. A real 25 s job, shown faster.'),
    (S['edit'], S['video'], '“Change the fabric to violet velvet.” Only the part you name changes.'),
    (S['video'], v['t'], 'Frames arrive row by row. (Wan 2.2)'),
    (v['t'], v['t'] + 4.4, 'The lamp has been lit every night since 1891.'),
    (v['t'] + 4.4, S['three'] + .2, 'Nobody remembers who lit it first.'),
    (S['three'] + .2, S['router'], 'One picture. A model you can turn. (TRELLIS.2)'),
    (S['router'], S['bars'], 'Describe it. null picks the loom.'),
    (S['bars'], S['private'], 'Every wait has a real bar.'),
    (S['private'], S['climax'], 'Nothing leaves your computer. No cloud, no accounts, no telemetry.'),
    (S['climax'], S['end'], 'Pictures. Video. Sound. Speech. 3D. Words. One loom.'),
    (S['end'], tl['duration'], 'null. Made here, thread by thread. github.com/jeelnadaa/null'),
]
import textwrap
def wrap(t):
    lines = textwrap.wrap(t, 42)
    assert len(lines) <= 2, t
    return '\n'.join(lines)
cues = [(a, b, wrap(t)) for a, b, t in cues]
def ts(t, sep): h, m, s = int(t // 3600), int(t % 3600 // 60), t % 60; return f'{h:02d}:{m:02d}:{int(s):02d}{sep}{int(round((s % 1) * 1000)):03d}'
(HERE / 'out').mkdir(exist_ok=True)
(HERE / 'out' / 'film.srt').write_text('\n'.join(f'{i + 1}\n{ts(a, ",")} --> {ts(b, ",")}\n{t}\n' for i, (a, b, t) in enumerate(cues)), encoding='utf-8')
(HERE.parents[1] / 'site' / 'media' / 'null-launch.vtt').write_text('WEBVTT\n\n' + '\n'.join(f'{ts(a, ".")} --> {ts(b, ".")}\n{t}\n' for a, b, t in cues), encoding='utf-8')
print(len(cues), 'cues')
