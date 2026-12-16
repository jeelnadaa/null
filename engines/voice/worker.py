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


def pieces(text, limit=60):
    """One piece per sentence, so speech stays steady, progress is real, and one sentence can be spoken again alone.
    Very short sentences are joined to the one before."""
    import re

    out = []
    for part in re.split(r"(?<=[.!?…।。！？])\s+|\n+", text.strip()):
        if out and len(out[-1]) + len(part) < limit:
            out[-1] += " " + part
        elif part.strip():
            out.append(part.strip())
    return out or [text]


class Voice:
    """One text-to-speech model, speaking one sentence at a time, so sentences can be changed one by one later."""

    def __init__(self, m, progress):
        self.m, self.job, self.progress, self.rate = m, m["id"], progress, 24000
        engine, where = m["engine"], device()
        if engine == "kokoro":
            import torch
            from kokoro import KModel, KPipeline

            root = m["folder"]
            model = MODELS.get(self.job, ("kokoro", root), lambda: KModel(repo_id="hexgrad/Kokoro-82M", config=f"{root}/config.json", model=f"{root}/kokoro-v1_0.pth").to(where).eval())
            voice = m.get("voice") or "af_heart"
            self.pipe = KPipeline(lang_code=voice[0], repo_id="hexgrad/Kokoro-82M", model=model)
            self.pack = torch.load(m.get("pack") or f"{root}/voices/{voice}.pt", weights_only=True)
        elif engine == "qwen3-tts":
            import torch
            from qwen_tts import Qwen3TTSModel

            kind = torch.bfloat16 if where == "cuda" else torch.float32
            self.model = MODELS.get(self.job, ("qwen3-tts", m["folder"]), lambda: Qwen3TTSModel.from_pretrained(m["folder"], device_map=where, dtype=kind, attn_implementation="sdpa"))
            self.clone = None
            if m.get("mode") == "clone":
                # the voice of a recording, read once. With its words the model continues the recording itself, which copies
                # the voice more closely; without them it uses only the sound of the voice.
                words = (m.get("sample_text") or "").strip() or None
                self.clone = self.model.create_voice_clone_prompt(ref_audio=m["sample"], ref_text=words, x_vector_only_mode=words is None)
        elif engine == "chatterbox":
            import chatterbox.tts_turbo as turbo
            import librosa
            import numpy as np

            class Float32Librosa:
                """Chatterbox was made for an older librosa that kept sound in 32-bit numbers. The newer one gives
                64-bit numbers, which its speech tokenizer refuses, so its audio is turned back into 32-bit."""

                def __getattr__(self, name):
                    return getattr(librosa, name)

                def load(self, *a, **k):
                    y, sr = librosa.load(*a, **k)
                    return y.astype(np.float32), sr

                def resample(self, *a, **k):
                    return librosa.resample(*a, **k).astype(np.float32)

            turbo.librosa = Float32Librosa()

            def make():
                # its files may be in two folders: null's and the Hugging Face cache
                files, read = m.get("files") or {}, turbo.load_file
                turbo.load_file = lambda path, *a, **k: read(files.get(os.path.basename(str(path)), path), *a, **k)
                try:
                    return turbo.ChatterboxTurboTTS.from_local(m["folder"], where)
                finally:
                    turbo.load_file = read

            self.model = MODELS.get(self.job, ("chatterbox", m["folder"]), make)
            self.rate = self.model.sr
            # Chatterbox keeps the last voice it was given, so its own voice is kept aside and put back
            import copy

            if not hasattr(self.model, "null_own_voice"):
                self.model.null_own_voice = copy.deepcopy(self.model.conds)
            if m.get("sample"):
                self.model.prepare_conditionals(m["sample"], exaggeration=0.5)
            else:
                self.model.conds = copy.deepcopy(self.model.null_own_voice)
        else:
            raise ValueError(f"Unknown voice engine {engine}")

    def say(self, text, done_before):
        """Speaks one piece and returns its samples."""
        import numpy as np

        m = self.m
        if m["engine"] == "kokoro":
            out = []
            for part in self.pipe(text, voice=self.pack, speed=float(m.get("speed") or 1)):
                out.append(part.audio.cpu().numpy())
                self.progress(done_before + sum(map(len, out)) / self.rate)
            return np.concatenate(out) if out else np.zeros(1, dtype=np.float32)
        if m["engine"] == "qwen3-tts":
            frames = [0]

            def count(*_):
                frames[0] += 1
                if frames[0] % 6 == 0:
                    self.progress(done_before + frames[0] / 12.5)  # it writes 12.5 frames a second

            hook = self.model.model.talker.register_forward_hook(count)
            try:
                language, mode = m.get("language") or "Auto", m.get("mode") or "custom"
                if m.get("seed"):
                    import torch

                    torch.manual_seed(int(m["seed"]))  # the same seed for every sentence keeps a described voice the same
                if mode == "clone":
                    wavs, self.rate = self.model.generate_voice_clone(text=text, language=language, voice_clone_prompt=self.clone)
                elif mode == "design":
                    wavs, self.rate = self.model.generate_voice_design(text=text, instruct=m.get("design") or "", language=language)
                else:
                    wavs, self.rate = self.model.generate_custom_voice(text=text, language=language, speaker=m.get("voice") or "ryan", instruct=m.get("style") or None)
            finally:
                hook.remove()
            return np.asarray(wavs[0], dtype=np.float32)
        # chatterbox: [laugh], [sigh] and the other tags are part of the text
        import torch

        if m.get("seed"):
            torch.manual_seed(int(m["seed"]))
        wav = self.model.generate(text, temperature=float(m.get("temperature") or 0.8))
        self.progress(done_before + wav.shape[-1] / self.rate)
        return wav.squeeze().cpu().numpy().astype(np.float32)


def speak(m, keep=None):
    """Speaks the text. With `keep`, sentences that did not change are taken from the old recording instead."""
    import numpy as np
    import soundfile as sf

    job, parts = m["id"], pieces(m["text"])
    expected = max(1.0, len(m["text"]) / 15)  # seconds, at an ordinary reading speed

    def progress(seconds):
        check(job)
        say(id=job, phase="generate", step=round(seconds, 1), steps=round(max(expected, seconds), 1), unit="seconds", kind="estimated")

    old, old_rate, reuse = None, None, {}
    if keep:
        old, old_rate = sf.read(keep["audio"], dtype="float32", always_2d=False)
        if old.ndim > 1:
            old = old.mean(axis=1)
        for start, end, text in keep.get("parts") or []:
            reuse.setdefault(text, (start, end))
        if keep.get("parts"):
            expected = max(1.0, sum(len(p) for p in parts if p not in reuse) / 15)
    voice = None
    made, timing, spoken = [], [], 0
    for part in parts:
        if part in reuse:
            start, end = reuse.pop(part)
            audio = old[int(start * old_rate):int(end * old_rate)]
            if voice is None or voice.rate == old_rate:
                made.append((audio, old_rate))
                continue
        if voice is None:
            say(id=job, phase="load", step=0, steps=1)
            voice = Voice(m, progress)
            say(id=job, phase="load", step=1, steps=1)
        audio = voice.say(part, spoken)
        spoken += len(audio) / voice.rate
        made.append((audio, voice.rate))
    rate = (voice.rate if voice else old_rate) or 24000
    say(id=job, phase="save", step=0, steps=1)
    pause, out, at = np.zeros(int(rate * 0.18), dtype=np.float32), [], 0.0
    for i, ((audio, r), text) in enumerate(zip(made, parts)):
        if r != rate:  # an old piece at another rate: stretch it to fit
            audio = np.interp(np.linspace(0, len(audio), int(len(audio) * rate / r), endpoint=False), np.arange(len(audio)), audio).astype(np.float32)
        out.append(audio)
        timing.append([round(at, 3), round(at + len(audio) / rate, 3), text])
        at += len(audio) / rate
        if i < len(made) - 1:
            out.append(pause)
            at += len(pause) / rate
    joined = np.concatenate(out) if out else np.zeros(1, dtype=np.float32)
    sf.write(m["out"], joined, rate, subtype="PCM_16")
    return {"file": m["out"], "seconds": len(joined) / rate, "parts": timing}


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
        elif op == "respeak":
            say(id=job, done=speak(m, keep={"audio": m["audio"], "parts": m.get("parts")}))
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
