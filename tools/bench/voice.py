"""Runs the speech worker for real: speaks a text, writes it down again, then dictates it live.
Usage: python voice.py <python of the voice engine> <models folder> <work folder>"""
import base64, json, pathlib, subprocess, sys, time

ROOT = pathlib.Path(__file__).resolve().parents[2]
python, models, work = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
hub = pathlib.Path.home() / ".cache/huggingface/hub"
TEXT = "The loom starts with one thread. Every picture, sound and shape you make here stays on this computer."


def folder(repo, name):
    own = models / "hf" / repo.replace("/", "--")
    if (own / name).exists():
        return own.as_posix()
    return next((p.parent.as_posix() for p in (hub / f"models--{repo.replace('/', '--')}" / "snapshots").glob(f"*/{name}")), None)


p = subprocess.Popen([python, str(ROOT / "engines/voice/worker.py")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(work / "voice.log", "w"), text=True, encoding="utf-8", bufsize=1)


def ask(quiet=False, **m):
    t, seen = time.time(), []
    p.stdin.write(json.dumps(m) + "\n")
    p.stdin.flush()
    while True:
        e = json.loads(p.stdout.readline())
        if "done" in e or "error" in e:
            if not quiet:
                print(f"{m['op']:<11}{m.get('engine', ''):<10}{time.time() - t:6.2f}s  events {len(seen)}  {json.dumps(e, ensure_ascii=False)[:260]}", flush=True)
            return e, seen
        seen.append(e)


print("worker", p.stdout.readline().strip())
qwen, kokoro = folder("Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice", "config.json"), folder("hexgrad/Kokoro-82M", "kokoro-v1_0.pth")
wav = str(work / "qwen.wav")
for _ in range(2):
    ask(id="s", op="speak", engine="qwen3-tts", folder=qwen, text=TEXT, out=wav)
if kokoro:
    ask(id="k", op="speak", engine="kokoro", folder=kokoro, text=TEXT, out=str(work / "kokoro.wav"))
whisper = folder("Systran/faster-whisper-large-v3", "model.bin")
for _ in range(2):
    ask(id="t", op="transcribe", engine="whisper", folder=whisper, audio=wav)
ask(id="u", op="unload")

pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", wav, "-ar", "16000", "-ac", "1", "-f", "f32le", "-"], capture_output=True).stdout
asr = folder("handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf", "nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf") + "/nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf"
ask(id="l", op="load", model=asr)
p.stdin.write(json.dumps(dict(id="d", op="listen", model=asr)) + "\n")
t0 = time.time()
step = 1600 * 4  # a tenth of a second
for i in range(0, len(pcm), step):
    p.stdin.write(json.dumps(dict(id="d", op="feed", pcm=base64.b64encode(pcm[i : i + step]).decode())) + "\n")
p.stdin.flush()
e, seen = ask(id="d", op="finish")
print(f"live: {len(pcm) / 64000:.1f}s of speech in {time.time() - t0:.2f}s, {len(seen)} updates; third update: {seen[2]['text'] if len(seen) > 2 else seen}")
p.stdin.close()
