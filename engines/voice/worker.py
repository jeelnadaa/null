"""Speech worker for null. One JSON object per line in, one per line out.

in   {"id", "op": "speak" | "transcribe" | "listen" | "feed" | "finish" | "stop" | "load" | "unload", ...}
out  {"id", "phase", "step", "steps", "unit"}   progress
     {"id", "done": {...}}  or  {"id", "error": "...", "kind": "memory" | "other"}
     {"id", "text", "sure"}                     live dictation: everything heard, and the part that will not change

Audio goes through files, except live dictation, which is fed as base64 16 kHz mono float32.
"""
import base64, gc, json, os, sys, threading, traceback

# Keep the real pipes for ourselves. Libraries print whenever they like, and on Windows anything that looks at
# standard input while we wait on it, such as starting a helper program, would wait forever.
OUT = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
IN = os.fdopen(os.dup(0), "rb")
os.dup2(2, 1)
os.dup2(os.open(os.devnull, os.O_RDONLY), 0)
sys.stdout, sys.stdin = sys.stderr, open(os.devnull)
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

LOCK = threading.Lock()


def say(**message):
    with LOCK:
        OUT.write(json.dumps(message, ensure_ascii=False) + "\n")
        OUT.flush()


class Stopped(Exception):
    pass


STOP = set()


def check(job):
    if job in STOP:
        raise Stopped()


def device():
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


class Models:
    """Keeps one model in memory at a time."""

    def __init__(self):
        self.key, self.model = None, None

    def get(self, job, key, make):
        if self.key != key:
            self.drop()
            say(id=job, phase="load", step=0, steps=1)
            self.model, self.key = make(), key
        say(id=job, phase="load", step=1, steps=1)
        return self.model

    def drop(self):
        self.key = self.model = None
        gc.collect()
        if "torch" in sys.modules:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()


MODELS = Models()


def pieces(text, limit=280):
    """Cuts long text at sentence ends, so speech stays steady and progress is real."""
    import re

    out = []
    for part in re.split(r"(?<=[.!?…।。！？])\s+|\n+", text.strip()):
        if out and len(out[-1]) + len(part) < limit:
            out[-1] += " " + part
        elif part.strip():
            out.append(part.strip())
    return out or [text]


def speak(m):
    import numpy as np
    import soundfile as sf

    job, parts = m["id"], pieces(m["text"])
    expected = max(1.0, len(m["text"]) / 15)  # seconds, at an ordinary reading speed
    made, rate = [], 24000

    def progress(seconds):
        check(job)
        say(id=job, phase="generate", step=round(seconds, 1), steps=round(max(expected, seconds), 1), unit="seconds", kind="estimated")

    if m["engine"] == "kokoro":
        import torch
        from kokoro import KModel, KPipeline

        root = m["folder"]
        model = MODELS.get(job, ("kokoro", root), lambda: KModel(repo_id="hexgrad/Kokoro-82M", config=f"{root}/config.json", model=f"{root}/kokoro-v1_0.pth").to(device()).eval())
        voice = m.get("voice") or "af_heart"
        pipe = KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M", model=model)
        pack = torch.load(f"{root}/voices/{voice}.pt", weights_only=True)
        for part in pipe(m["text"], voice=pack, speed=float(m.get("speed") or 1)):
            made.append(part.audio.cpu().numpy())
            progress(sum(map(len, made)) / rate)
    elif m["engine"] == "qwen3-tts":
        import torch
        from qwen_tts import Qwen3TTSModel

        where = device()
        kind = torch.bfloat16 if where == "cuda" else torch.float32
        model = MODELS.get(job, ("qwen3-tts", m["folder"]), lambda: Qwen3TTSModel.from_pretrained(m["folder"], device_map=where, dtype=kind, attn_implementation="sdpa"))
        state = {"frames": 0}

        def count(*_):
            state["frames"] += 1
            if state["frames"] % 6 == 0:
                progress(sum(map(len, made)) / rate + state["frames"] / 12.5)  # the model writes 12.5 frames a second

        hook = model.model.talker.register_forward_hook(count)
        try:
            for part in parts:
                state["frames"] = 0
                if m.get("sample"):
                    wavs, rate = model.generate_voice_clone(text=part, language=m.get("language") or "Auto", ref_audio=m["sample"], ref_text=m.get("sample_text") or None, x_vector_only_mode=not m.get("sample_text"))
                elif m.get("design"):
                    wavs, rate = model.generate_voice_design(text=part, language=m.get("language") or "Auto", instruct=m["design"])
                else:
                    wavs, rate = model.generate_custom_voice(text=part, language=m.get("language") or "Auto", speaker=m.get("voice") or "Ryan", instruct=m.get("style") or None)
                made.append(wavs[0])
        finally:
            hook.remove()
    else:
        raise ValueError(f"Unknown voice engine {m['engine']}")

    say(id=job, phase="save", step=0, steps=1)
    pause = np.zeros(int(rate * 0.18), dtype=np.float32)
    joined = np.concatenate([x for a in made for x in (np.asarray(a, dtype=np.float32), pause)][:-1])
    sf.write(m["out"], joined, rate, subtype="PCM_16")
    return {"file": m["out"], "seconds": len(joined) / rate}


def nvidia_libraries():
    """faster-whisper needs these on the search path on Windows."""
    if os.name != "nt":
        return
    import importlib.util

    for name in ("nvidia.cublas", "nvidia.cudnn"):
        spec = importlib.util.find_spec(name)
        for place in (spec.submodule_search_locations if spec else []) or []:
            folder = os.path.join(place, "bin")
            if os.path.isdir(folder):
                os.add_dll_directory(folder)
                os.environ["PATH"] = folder + os.pathsep + os.environ["PATH"]


def transcribe(m):
    job = m["id"]
    nvidia_libraries()
    from faster_whisper import WhisperModel

    where = "cuda" if device() == "cuda" else "cpu"
    model = MODELS.get(job, ("whisper", m["folder"]), lambda: WhisperModel(m["folder"], device=where, compute_type="int8_float16" if where == "cuda" else "int8"))
    parts, info = model.transcribe(m["audio"], language=m.get("language") or None, task=m.get("task") or "transcribe", word_timestamps=bool(m.get("words")), vad_filter=True, initial_prompt=m.get("vocabulary") or None)
    segments = []
    for s in parts:
        check(job)
        segments.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip(), **({"words": [[round(w.start, 2), round(w.end, 2), w.word] for w in s.words]} if s.words else {})})
        say(id=job, phase="generate", step=round(s.end, 1), steps=round(info.duration, 1), unit="seconds", kind="exact")
    return {"text": " ".join(s["text"] for s in segments), "language": info.language, "seconds": info.duration, "segments": segments}


class Ear:
    """Live dictation. The model stays loaded between sentences, because people do not wait."""

    def __init__(self):
        self.model = self.session = self.stream = self.path = None
        self.job, self.heard = None, 0

    def load(self, m):
        import transcribe_cpp as t

        if self.path != m["model"]:
            # the processor keeps up easily, so dictation never waits for the graphics card
            self.model = t.Model(m["model"], backend=m.get("backend") or "cpu")
            self.session, self.path = self.model.session(), m["model"]
        return {"device": str(getattr(self.model.device, "description", self.model.backend))}

    def listen(self, m):
        import transcribe_cpp as t

        self.load(m)
        self.close()
        # looking 3 frames ahead hears similar words apart better than the faster and the slower settings
        self.stream = self.session.stream(language=m.get("language") or None, vocabulary=m.get("vocabulary") or None, family=t.ParakeetStreamOptions(att_context_right=3))
        self.stream.__enter__()
        self.job, self.heard = m["id"], 0

    def feed(self, m):
        import numpy as np

        if not self.stream:
            return
        pcm = np.frombuffer(base64.b64decode(m["pcm"]), dtype=np.float32)
        self.heard += len(pcm)
        if self.stream.feed(pcm).result_changed:
            text = self.stream.text()
            say(id=self.job, text=text.display.strip(), sure=text.committed.strip())

    def finish(self):
        import numpy as np

        if not self.stream:
            return {"text": "", "seconds": 0}
        self.stream.feed(np.zeros(8000, dtype=np.float32))  # half a second of quiet lets the last word settle
        self.stream.finalize()
        text = self.stream.text()
        self.close()
        return {"text": (text.full or text.display).strip(), "seconds": self.heard / 16000}

    def close(self):
        if self.stream:
            self.stream.__exit__(None, None, None)
            self.stream = None


EAR = Ear()


def handle(m):
    job, op = m.get("id"), m["op"]
    try:
        check(job)
        if op == "speak":
            say(id=job, done=speak(m))
        elif op == "transcribe":
            say(id=job, done=transcribe(m))
        elif op == "load":
            say(id=job, done=EAR.load(m))
        elif op == "listen":
            EAR.listen(m)
        elif op == "feed":
            EAR.feed(m)
        elif op == "finish":
            say(id=job, done=EAR.finish())
        elif op == "unload":
            MODELS.drop()
            say(id=job, done={})
        else:
            raise ValueError(f"Unknown request {op}")
    except Stopped:
        say(id=job, error="Stopped", kind="stopped")
    except (Exception, SystemExit) as e:  # some libraries try to end the whole program
        traceback.print_exc()
        text = str(e) or type(e).__name__
        memory = "out of memory" in text.lower()
        if memory:
            MODELS.drop()
        say(id=job, error=text[:600], kind="memory" if memory else "other")
    finally:
        STOP.discard(job)


def main():
    import queue

    work = queue.Queue()

    def read():
        for line in IN:
            try:
                m = json.loads(line)
            except ValueError:
                continue
            if m.get("op") == "stop":
                STOP.add(m["id"])
            else:
                work.put(m)
        os._exit(0)  # the app closed the pipe, so nobody is listening any more

    threading.Thread(target=read, daemon=True).start()
    say(ready=True)
    while True:
        handle(work.get())


if __name__ == "__main__":
    main()
