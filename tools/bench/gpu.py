"""GPU tests: every feature that runs a real model, checked end to end through a test core.

Run before a release, on a machine with the models (they are never downloaded in bulk; each test
fetches only what it needs, one model at a time):

    python tools/bench/gpu.py all            # every test
    python tools/bench/gpu.py paint clip     # some of them
    python tools/bench/gpu.py clean          # remove the test home

The tests never touch your library. They use a test home in target/gpu-home that links the models,
engines and download cache of the real home (NULL_REAL, default D:/AI-Lab), start their own core on
port 5191 and stop it at the end. Each test prints PASS or FAIL with the reason; the files they make
are kept in target/gpu-tests for listening and looking. The exit code is the number of failures."""
import io, json, os, shutil, subprocess, sys, time, urllib.request

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
REAL = os.environ.get("NULL_REAL", "D:/AI-Lab")
HOME = os.path.join(REPO, "target", "gpu-home")
HERE = os.path.join(REPO, "target", "gpu-tests")
PORT = "5191"
LINKS = ["models", "cache/uv", "engines/comfy", "engines/llama", "engines/voice", "engines/python", "engines/uv"]
results = {}


def is_link(p):
    try:
        return bool(os.readlink(p))
    except OSError:
        return False


def link(name):
    to, at = os.path.join(REAL, name), os.path.join(HOME, name)
    if not os.path.exists(to) or os.path.lexists(at):
        return
    os.makedirs(os.path.dirname(at), exist_ok=True)
    if os.name == "nt":  # a junction needs no special rights
        subprocess.run(["cmd", "/c", "mklink", "/J", at.replace("/", "\\"), to.replace("/", "\\")], check=True, capture_output=True)
    else:
        os.symlink(to, at)


def clean():
    """Removes the test home. Links go first, as links, so nothing in the real home is touched."""
    for name in LINKS:
        p = os.path.join(HOME, name)
        if is_link(p):
            os.rmdir(p) if os.name == "nt" else os.unlink(p)
    if any(is_link(os.path.join(d, x)) for d, ds, _ in os.walk(HOME) for x in ds):
        raise SystemExit("a link is left in the test home; remove it by hand first")
    shutil.rmtree(HOME, ignore_errors=True)
    print("test home removed")


def start():
    for name in LINKS:
        link(name)
    os.makedirs(HERE, exist_ok=True)
    subprocess.run(["cargo", "build", "-q", "-p", "null-core", "--example", "serve"], cwd=REPO, check=True)
    exe = os.path.join(REPO, "target", "debug", "examples", "serve" + (".exe" if os.name == "nt" else ""))
    log = open(os.path.join(HERE, "core.log"), "w", encoding="utf-8")
    core = subprocess.Popen([exe], cwd=REPO, stdout=log, stderr=subprocess.STDOUT, env={**os.environ, "NULL_HOME": HOME, "PORT": PORT, "RUST_LOG": "warn"})
    for _ in range(60):
        time.sleep(1)
        if "ready port=" in open(os.path.join(HERE, "core.log"), encoding="utf-8").read():
            return core
        if core.poll() is not None:
            raise SystemExit("the test core did not start; see target/gpu-tests/core.log")
    raise SystemExit("the test core did not answer in a minute")


def stop(core):
    core.terminate()
    core.wait(20)
    import glob
    for f in glob.glob(os.path.expanduser("~/.null/running-*.json")):  # the note the test core left behind
        try:
            if str(json.load(open(f))["port"]) == PORT:
                os.remove(f)
        except (OSError, ValueError, KeyError):
            pass


def ffmpeg():
    d = os.path.join(REAL, "engines/comfy/.venv/Lib/site-packages/imageio_ffmpeg/binaries")
    return next((os.path.join(d, f) for f in os.listdir(d) if f.startswith("ffmpeg")), "ffmpeg") if os.path.isdir(d) else "ffmpeg"


FFMPEG = ffmpeg()
VOICE_PY = os.path.join(HOME, "engines/voice/.venv/Scripts/python.exe" if os.name == "nt" else "engines/voice/.venv/bin/python")


def say(name, ok, why=""):
    ok = bool(ok)
    results[name] = (ok, why)
    print(("PASS " if ok else "FAIL ") + name + (f": {why}" if why else ""), flush=True)
    json.dump(results, open(os.path.join(HERE, "results.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)


def fetch(asset_id):
    return urllib.request.urlopen(f"{URL}/v1/assets/{asset_id}/file?key={KEY}").read()


def save(asset_id, name):
    p = os.path.join(HERE, name)
    open(p, "wb").write(fetch(asset_id))
    return p


def upload(path):
    out = subprocess.run(["curl", "-s", "-H", f"authorization: Bearer {KEY}", "-F", f"file=@{path}", f"{URL}/v1/assets"], capture_output=True, text=True)
    return json.loads(out.stdout)["assets"][0]


def post_png(path_api, png_bytes):
    out = subprocess.run(["curl", "-s", "-H", f"authorization: Bearer {KEY}", "-H", "content-type: image/png", "--data-binary", "@-", f"{URL}/v1/{path_api}"], input=png_bytes, capture_output=True)
    return json.loads(out.stdout)


def pcm(path, rate=48000):
    import numpy as np
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-ac", "2", "-ar", str(rate), "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def probe(path):
    err = subprocess.run([FFMPEG, "-hide_banner", "-i", path], capture_output=True, text=True).stderr
    import re
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err)
    fps = re.search(r"([\d.]+) fps", err)
    return {"seconds": int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]) if d else None, "fps": float(fps[1]) if fps else None, "audio": "Audio:" in err}


def frames(path, size=(160, 90)):
    """Every frame of a clip, small, as an array (frames, h, w, 3)."""
    import numpy as np
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vf", f"scale={size[0]}:{size[1]}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.uint8).reshape(-1, size[1], size[0], 3).astype(float)


def job_of(asset_id):
    return next((j for j in call("GET", "/v1/state")["jobs"] if j.get("result") == asset_id), None)


def ready(ids):
    for i in ids:
        call("POST", f"/v1/models/{i}/download")
    reg = json.load(open(os.path.join(REPO, "registry/models.json"), encoding="utf-8"))
    for _ in range(400):
        files = call("GET", "/v1/state")["downloads"]["files"]
        need = [m["id"] for m in reg["models"] if m["id"] in ids and not all(files.get(x, {}).get("s") == "ready" for x in m["files"])]
        if not need:
            return
        time.sleep(5)
    raise SystemExit(f"not ready: {need}")


# ------------------------------------------------------------------ Kokoro in every offered language
def kokoro():
    lines = {"bf_lily": ("en", "The garden looks lovely after the rain."), "ef_dora": ("es", "El jardín está precioso después de la lluvia."), "ff_siwis": ("fr", "Le jardin est magnifique après la pluie."),
             "if_sara": ("it", "Il giardino è bellissimo dopo la pioggia."), "pf_dora": ("pt", "O jardim está lindo depois da chuva."), "zf_xiaobei": ("zh", "雨后的花园很漂亮。"), "hf_beta": ("hi", "बारिश के बाद बगीचा बहुत सुंदर लगता है।")}
    j = call("POST", "/v1/jobs", {"capability": "audio.speak", "prompt": "hello", "model": "kokoro", "params": {"voice": "ef_dora"}})
    say("kokoro: a voice that is not here is asked for first", j.get("http") == 409 or j.get("code") == "model_required", json.dumps(j)[:200])
    ready(["kokoro", "whisper-large-v3"])
    for v, (lang, text) in lines.items():
        a = run("audio.speak", prompt=text, model="kokoro", voice=v, fetch=True)
        if not a.get("id"):
            say(f"kokoro {v}", False, json.dumps(a)[:300]); continue
        j = call("POST", "/v1/jobs", {"capability": "audio.transcribe", "prompt": "", "source": a["id"]})
        while j.get("state") in ("queued", "running"):
            time.sleep(1); j = call("GET", f"/v1/jobs/{j['id']}")
        heard = (j.get("output") or {}).get("language") or ""
        say(f"kokoro {v} speaks {lang}", heard == lang and (a.get("seconds") or 0) > 1, f"heard {heard!r}: {(j.get('text') or '')[:80]}")


# ------------------------------------------------------------------ a voice from a recording
def clone():
    import numpy as np
    passage = "The old lighthouse keeper climbed the stairs every evening. He polished the great lamp, checked the oil, and watched the ships pass far out at sea. On calm nights he wrote letters to his sister."
    sample = run("audio.speak", prompt=passage, model="kokoro", voice="bm_george", fetch=True)
    short = run("audio.speak", prompt="Good evening.", model="kokoro", voice="bm_george")
    say("clone: sample made", (sample.get("seconds") or 0) >= 6, f"{sample.get('seconds')} s")
    r = call("POST", "/v1/jobs", {"capability": "audio.speak", "prompt": "Hello there.", "model": "chatterbox-turbo", "params": {"sample": sample["id"]}})
    say("clone: refused without consent", r.get("http") == 400 and "may use" in (r.get("error") or ""), (r.get("error") or "")[:120])
    r = call("POST", "/v1/jobs", {"capability": "audio.speak", "prompt": "Hello there.", "model": "chatterbox-turbo", "params": {"sample": short["id"], "consent": True}})
    say("clone: refused when too short", r.get("http") == 400 and "too short" in (r.get("error") or ""), (r.get("error") or "")[:120])
    text = "We will meet at the station at six. Bring a warm coat, it gets cold by the water. I will be the one with the red umbrella."
    x0 = run("audio.speak", prompt=text, model="chatterbox-turbo", seed="5", fetch=True)
    x1 = run("audio.speak", prompt=text, model="chatterbox-turbo", seed="5", sample=sample["id"], consent=True)
    x2 = run("audio.speak", prompt=text, model="chatterbox-turbo", seed="5")
    x3 = run("audio.revise", prompt=text.replace("six", "seven"), source=x1["id"])
    files = {k: save(v["id"], f"clone-{k}.wav") for k, v in {"sample": sample, "x0": x0, "x1": x1, "x2": x2, "x3": x3}.items() if v.get("id")}
    tags = call("GET", f"/v1/assets/{x1['id']}").get("tags", []), call("GET", f"/v1/assets/{x3['id']}").get("tags", [])
    say("clone: labelled", "voice from a recording" in tags[0] and "voice from a recording" in tags[1] and "made voice" in tags[0], json.dumps(tags))
    script = r'''
import sys, json, numpy as np, librosa, torch
from chatterbox.models.voice_encoder import VoiceEncoder
from safetensors.torch import load_file
ve = VoiceEncoder(); ve.load_state_dict(load_file(sys.argv[1])); ve.eval()
names = sys.argv[2:]
emb = {n: ve.embeds_from_wavs([librosa.load(n, sr=16000)[0]], sample_rate=16000).mean(0) for n in names}
emb = {n: e / np.linalg.norm(e) for n, e in emb.items()}
print(json.dumps({a.split("clone-")[-1][:-4] + "-" + b.split("clone-")[-1][:-4]: float(emb[a] @ emb[b]) for a in names for b in names if a < b}))
'''
    ve = "D:/AI-Lab/models/hf/ResembleAI--chatterbox-turbo/ve.safetensors"
    out = subprocess.run([VOICE_PY, "-c", script, ve, *files.values()], capture_output=True, text=True, cwd=HERE)
    try:
        s = json.loads(out.stdout.strip().splitlines()[-1])
    except Exception:
        say("clone: voices compared", False, out.stderr[-400:]); return
    print("   similarity:", s)
    g = lambda a, b: s.get(f"{a}-{b}", s.get(f"{b}-{a}"))
    say("clone: speaks in the recording's voice", g("sample", "x1") > g("sample", "x0") + 0.1, f"sample~x1 {g('sample', 'x1'):.2f}, sample~x0 {g('sample', 'x0'):.2f}")
    say("clone: its own voice comes back afterwards", g("x0", "x2") > 0.9 and g("x2", "sample") < g("x1", "sample") - 0.1, f"x0~x2 {g('x0', 'x2'):.2f}")
    say("clone: a change keeps the recorded voice", g("x1", "x3") > 0.85, f"x1~x3 {g('x1', 'x3'):.2f}")


# ------------------------------------------------------------------ a part of a song or a sound
def part():
    import numpy as np
    ready(["ace-step-1.5", "stable-audio-3-sfx", "qwen3.5-4b"])
    lyrics = "[verse]\nMorning light on the river\nBoats are waking slow\n[chorus]\nCarry me home, carry me home\nWhere the willow trees grow"
    song = run("audio.song", prompt="gentle folk song, acoustic guitar, female voice", lyrics=lyrics, seconds="30", quality="draft", seed="9")
    sfx = run("audio.effects", prompt="steady rain on a tin roof", seconds="10", quality="draft", seed="4")
    for name, src, start, end, prompt in [("song", song, 10.0, 18.0, "with a soft cello"), ("sound", sfx, 3.0, 6.0, "a loud thunder clap")]:
        r = run("audio.revise", prompt=prompt, source=src["id"], start=start, end=end, change="0.9", quality="draft")
        if not r.get("id"):
            say(f"part of a {name}", False, json.dumps(r)[:300]); continue
        a, b = pcm(save(src["id"], f"part-{name}-a")), pcm(save(r["id"], f"part-{name}-b.flac"))
        n = min(len(a), len(b)); rate = 48000
        outside = np.r_[0:int((start - 0.5) * rate), int((end + 0.5) * rate):n]
        inside = np.r_[int((start + 0.5) * rate):int((end - 0.5) * rate)]
        same = float(np.abs(a[outside] - b[outside]).max())
        diff = float(np.sqrt(np.mean((a[inside] - b[inside]) ** 2)))
        say(f"part of a {name}: the rest is kept exactly", same < 1e-4, f"largest difference outside {same:.2e}")
        say(f"part of a {name}: the part changed", diff > 0.005, f"difference inside {diff:.4f}")
        say(f"part of a {name}: same length and named", abs(len(a) - len(b)) < rate * 0.05 and r.get("how", "").startswith("Changed from"), f"{len(a)} vs {len(b)}, how {r.get('how')!r}")
    bad = call("POST", "/v1/jobs", {"capability": "audio.revise", "prompt": "x", "source": sfx["id"], "params": {"start": 20, "end": 25}, "model": "stable-audio-3-sfx"})
    say("part: past the end is refused", bad.get("http") == 400, (bad.get("error") or "")[:100])


# ------------------------------------------------------------------ paint where to change
def paint():
    import numpy as np
    from PIL import Image
    ready(["z-image-turbo", "flux-3-klein"])
    img = run("image.generate", prompt="a red apple on the left and a green pear on the right, on a wooden table, plain wall", model="z-image-turbo", quality="draft", seed="21")
    pic = Image.open(io.BytesIO(fetch(img["id"]))).convert("RGBA")
    w, h = pic.size
    mask = Image.new("L", (w // 2, h // 2), 0)
    mask.paste(255, (0, 0, w // 4, h // 2))  # the left half, at half size
    buf = io.BytesIO(); mask.save(buf, "PNG")
    m = post_png("masks", buf.getvalue())
    say("paint: area saved", str(m.get("id", "")).startswith("m-"), json.dumps(m))
    r = run("image.edit", prompt="make the fruit bright blue", source=img["id"], mask=m["id"])
    out = Image.open(io.BytesIO(fetch(r["id"]))).convert("RGBA")
    a, b = np.asarray(pic).astype(int), np.asarray(out).astype(int)
    margin = max(4, w // 60)
    right = (np.abs(a[:, w // 2 + margin:] - b[:, w // 2 + margin:])).max()
    left = np.abs(a[:, : w // 2 - margin] - b[:, : w // 2 - margin]).mean()
    say("paint: outside the painted area, every pixel is the original", right == 0, f"largest difference {right}")
    say("paint: inside, it changed", left > 3, f"mean difference {left:.1f}")
    say("paint: named", r.get("how") == "Edited where you painted", r.get("how"))
    gone = call("POST", "/v1/jobs", {"capability": "image.edit", "prompt": "x", "source": img["id"], "params": {"mask": "m-nothing"}})
    say("paint: a missing area is refused", gone.get("http") == 400, (gone.get("error") or "")[:100])
    Image.fromarray(np.concatenate([a, b], 1).astype("uint8")).save(os.path.join(HERE, "paint.png"))


# ------------------------------------------------------------------ long clips, in parts, with sound
def clip():
    ready(["wan-2.2-5b"])
    src = os.path.join(HERE, "long.mp4")
    subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=9", "-f", "lavfi", "-i", "sine=frequency=440:duration=9", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", src], check=True)
    a = upload(src)
    notes = set()
    j = call("POST", "/v1/jobs", {"capability": "video.revise", "prompt": "the same pattern, painted in watercolour", "source": a["id"], "quality": "draft", "params": {"change": 0.4}})
    phases = [p["id"] for p in j.get("phases", [])]
    say("clip: planned in two parts", phases == ["load", "read", "generate~1", "decode~1", "generate~2", "decode~2", "join"], json.dumps(phases))
    last = -1.0
    back = False
    while j.get("state") in ("queued", "running"):
        time.sleep(1)
        j = call("GET", f"/v1/jobs/{j['id']}")
        if j.get("note"):
            notes.add(j["note"])
        if j.get("overall", 0) + 1e-9 < last:
            back = True
        last = max(last, j.get("overall", 0))
    say("clip: finished", j.get("state") == "done", j.get("error") or "")
    if j.get("state") != "done":
        return
    p = probe(save(j["result"], "long-changed.mp4"))
    say("clip: as long as the original, at 24 frames a second, with its sound", abs(p["seconds"] - 9.0) < 0.2 and p["fps"] == 24 and p["audio"], json.dumps(p))
    say("clip: the bar never went back", not back)
    import numpy as np
    f = frames(os.path.join(HERE, "long-changed.mp4"))
    step = np.abs(np.diff(f, axis=0)).mean(axis=(1, 2, 3))  # how much each frame differs from the one before
    near = step[100:122].max()  # the parts share frames 103 to 120
    elsewhere = np.r_[step[5:95], step[130:-5]].max()
    say("clip: no jump where the parts meet", near <= elsewhere * 1.5, f"largest change near the join {near:.1f}, elsewhere {elsewhere:.1f}")
    say("clip: says it is loading the model before the first step", "Loading the model" in notes, json.dumps(sorted(notes)))
    long = os.path.join(HERE, "too-long.mp4")
    subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10:duration=65", "-c:v", "libx264", "-pix_fmt", "yuv420p", long], check=True)
    big = call("POST", "/v1/jobs", {"capability": "video.revise", "prompt": "x", "source": upload(long)["id"]})
    say("clip: over a minute is refused", big.get("http") == 400 and "minute" in (big.get("error") or ""), (big.get("error") or json.dumps(big))[:120])


# ------------------------------------------------------------------ pipelines: a model per step, folders, schedules
def pipes():
    import datetime, shutil
    project = call("GET", "/v1/state")["project"]
    p = {"id": "t-steps", "name": "Test steps", "what": "", "steps": [{"id": 1, "cap": "audio.speak", "model": "kokoro", "params": {"voice": "bf_lily", "speed": 1.2}}]}
    call("POST", "/v1/pipelines", p)
    r = call("POST", "/v1/pipelines/t-steps/run", {"prompt": "A short test of the chosen voice.", "project": project})
    for _ in range(120):
        g = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["id"] == r["id"]][0]
        if g["state"] != "going":
            break
        time.sleep(2)
    j = next(x for x in call("GET", "/v1/state")["jobs"] if x.get("result") == g["results"].get("1"))
    say("pipeline: a step uses its own model and settings", j["modelId"] == "kokoro" and j["params"].get("voice") == "bf_lily" and j["params"].get("speed") == 1.2, json.dumps({k: j.get(k) for k in ("modelId", "params")})[:200])
    # a start from a folder
    folder = os.path.join(HERE, "watch").replace("\\", "/")
    shutil.rmtree(folder, ignore_errors=True); os.makedirs(folder)
    shutil.copy(save(j["result"], "before.wav"), os.path.join(folder, "already-here.wav"))
    words = {"id": "t-words", "name": "Words only", "what": "", "steps": [{"id": 1, "cap": "image.generate"}], "trigger": {"kind": "folder", "folder": folder, "at": "", "prompt": "x", "project": project, "on": True}}
    w = call("POST", "/v1/pipelines", words)
    say("pipeline: a folder start for a words pipeline is refused and switched off", bool(w.get("problem")) and not w["pipeline"]["trigger"]["on"], w.get("problem"))
    notes = {"id": "t-folder", "name": "Folder notes", "what": "", "from": "audio", "steps": [{"id": 1, "cap": "audio.transcribe"}], "trigger": {"kind": "folder", "folder": folder, "at": "", "prompt": "", "project": project, "on": True}}
    w = call("POST", "/v1/pipelines", notes)
    say("pipeline: folder start accepted", not w.get("problem"), w.get("problem"))
    time.sleep(40)
    runs = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["pipe"] == "t-folder"]
    say("pipeline: a file that was already there starts nothing", not runs, json.dumps(runs)[:200])
    shutil.copy(os.path.join(folder, "already-here.wav"), os.path.join(folder, "new-talk.wav"))
    started = None
    for _ in range(40):
        time.sleep(3)
        runs = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["pipe"] == "t-folder"]
        if runs:
            started = runs[0]; break
    say("pipeline: a new file starts a run", started is not None)
    if started:
        for _ in range(100):
            g = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["id"] == started["id"]][0]
            if g["state"] != "going":
                break
            time.sleep(3)
        say("pipeline: the run from the folder finished", g["state"] == "done" and bool(g.get("texts", {}).get("1")), (g.get("texts", {}).get("1") or "")[:80])
    time.sleep(35)
    again = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["pipe"] == "t-folder"]
    say("pipeline: the same file starts no second run", len(again) == 1, f"{len(again)} runs")
    # a daily start, a minute from now
    at = (datetime.datetime.now() + datetime.timedelta(minutes=1)).strftime("%H:%M")
    daily = {"id": "t-daily", "name": "Daily test", "what": "", "steps": [{"id": 1, "cap": "language.chat"}], "trigger": {"kind": "daily", "folder": "", "at": at, "prompt": "Say hello in five words.", "project": project, "on": True}}
    call("POST", "/v1/pipelines", daily)
    fired = None
    for _ in range(50):
        time.sleep(3)
        runs = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["pipe"] == "t-daily"]
        if runs:
            fired = datetime.datetime.now(); break
    say("pipeline: a daily start set for later today runs today", fired is not None, f"at {at}, ran {fired}")
    time.sleep(40)
    runs = [x for x in call("GET", "/v1/state")["pipelineRuns"] if x["pipe"] == "t-daily"]
    say("pipeline: and only once", len(runs) == 1, f"{len(runs)} runs")
    for pid in ("t-steps", "t-words", "t-folder", "t-daily"):
        call("DELETE", f"/v1/pipelines/{pid}")



TESTS = ["kokoro", "clone", "part", "paint", "clip", "pipes"]

if __name__ == "__main__":
    names = sys.argv[1:] or ["all"]
    if names == ["clean"]:
        clean(); sys.exit(0)
    names = TESTS if names == ["all"] else names
    unknown = [n for n in names if n not in TESTS]
    if unknown:
        raise SystemExit(f"no test called {', '.join(unknown)}; the tests are: {', '.join(TESTS)}")
    core = start()
    try:
        os.environ["NULL_PORT"] = PORT
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from lab import call, run, URL, KEY  # noqa: E402  (finds the test core by its port)
        for name in names:
            try:
                globals()[name]()
            except Exception as e:
                import traceback; traceback.print_exc()
                say(name, False, f"crashed: {e}")
    finally:
        stop(core)
    bad = [k for k, (ok, _) in results.items() if not ok]
    print(f"\n{len(results) - len(bad)} passed, {len(bad)} failed" + ("".join(f"\n  FAIL {k}" for k in bad)), flush=True)
    sys.exit(len(bad))
