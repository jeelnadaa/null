"""Writes registry/capabilities.json: what null can do, which models can do it, when to choose each one, and the settings each one takes.
The window, the core and the language model all read this file, so they always agree. Run it after changing anything here.
Times (ms) are measured on an RTX 3070 Ti Laptop and are only a first guess: null learns the real ones from each job."""
import json, pathlib

OUT = pathlib.Path(__file__).resolve().parents[2] / "registry/capabilities.json"


def phase(id, ms, label, bar="estimated", unit=None, passes=None):
    p = {"id": id, "ms": ms, "label": label, "bar": bar}
    if unit:
        p["unit"] = unit
    if passes:
        p["passes"] = passes
    return p


LOAD = lambda ms: phase("load", ms, "Loading into memory")
SAVE = lambda ms=400: phase("save", ms, "Saving")
FINISH = lambda ms: phase("decode", ms, "Finishing")
Q = lambda d, q, m: {"draft": d, "quality": q, "maximum": m}

# ---------------------------------------------------------------------- settings people can change
def choice(id, label, options, default, help=""):
    # an option may name a model that must be downloaded when it is chosen, as a fourth item
    return {"id": id, "label": label, "kind": "choice", "options": [{"value": o[0], "label": o[1], "does": o[2], **({"needs": o[3]} if len(o) > 3 else {})} for o in options], "default": default, "help": help}
def number(id, label, low, high, step, default, unit="", help=""):
    return {"id": id, "label": label, "kind": "number", "min": low, "max": high, "step": step, "default": default, "unit": unit, "help": help}
def text(id, label, help="", lines=3, placeholder=""):
    return {"id": id, "label": label, "kind": "text", "lines": lines, "help": help, "placeholder": placeholder}
def toggle(id, label, default, help=""):
    return {"id": id, "label": label, "kind": "toggle", "default": default, "help": help}

MASK = {"id": "mask", "label": "Where to change", "kind": "mask", "help": "Paint over the part that should change. Everything you do not paint stays exactly as it was."}
PART = [number("start", "Change only from", 0, 600, 0.5, 0, " s", "Leave both at 0 to change the whole recording."), number("end", "to", 0, 600, 0.5, 0, " s", "Only this part is made again. The rest stays exactly as it was, with a short blend at each edge.")]
SAMPLE = [{"id": "sample", "label": "Voice from a recording", "kind": "recording", "help": "Speaks in the voice of a recording from the library, at least 6 seconds of one person talking clearly."},
          toggle("consent", "I may use this voice", False, "It is my own voice, or its owner agreed. Needed for a voice from a recording.")]
DESIGN = text("design", "The voice", "Who is speaking: age, kind of voice, how they sound. For example: a calm older woman with a low, warm voice.", 2, "A calm older woman with a low, warm voice")
SEED = {"id": "seed", "label": "Seed", "kind": "seed", "help": "The same seed and words give the same result. Leave it empty for a new one each time."}
SHAPE = choice("shape", "Shape", [("", "From the words", "square unless the words say wide, tall or portrait"), ("square", "Square", "1:1"), ("portrait", "Portrait", "2:3, for people and posters"), ("landscape", "Landscape", "3:2, like a photo"), ("wide", "Wide", "16:9, for screens"), ("tall", "Tall", "9:16, for phones")], "", "“Wide” or “portrait” in the prompt also chooses it.")
CHANGE = lambda default: number("change", "How much may change", 0.1, 0.9, 0.05, default, "", "Low keeps the original and changes small details. High follows your words more and changes more.")
KEEP = toggle("keep", "Keep everything else exactly", True, "After the change, null copies back every part of the picture that was not meant to change, pixel for pixel.")

QWEN_VOICES = [("ryan", "Ryan", "Man, English, clear and calm"), ("aiden", "Aiden", "Young man, English, bright"), ("serena", "Serena", "Woman, warm, Chinese and English"), ("vivian", "Vivian", "Young woman, lively, Chinese and English"), ("uncle_fu", "Uncle Fu", "Older man, deep, Chinese"),
               ("ono_anna", "Ono Anna", "Woman, Japanese"), ("sohee", "Sohee", "Woman, Korean"), ("eric", "Eric", "Man, Sichuan dialect"), ("dylan", "Dylan", "Man, Beijing dialect")]
LANGS = [("", "Detect by itself", ""), ("english", "English", ""), ("chinese", "Chinese", ""), ("japanese", "Japanese", ""), ("korean", "Korean", ""), ("german", "German", ""), ("french", "French", ""), ("spanish", "Spanish", ""), ("italian", "Italian", ""), ("portuguese", "Portuguese", ""), ("russian", "Russian", "")]
LANG_OF = {"a": "American English", "b": "British English", "e": "Spanish", "f": "French", "h": "Hindi", "i": "Italian", "p": "Brazilian Portuguese", "z": "Chinese"}
# Kokoro's voices, by language. Japanese is left out: its reader has no ready-made build for Windows on ARM.
KOKORO_VOICES = [("af_alloy", "Alloy", "Woman, American English", "kokoro-voice-af_alloy"), ("af_aoede", "Aoede", "Woman, American English", "kokoro-voice-af_aoede"), ("af_bella", "Bella", "Woman, American English, lively, one of the clearest", "kokoro-voice-af_bella"), ("af_heart", "Heart", "Woman, American English, warm, the clearest"), ("af_jessica", "Jessica", "Woman, American English", "kokoro-voice-af_jessica"), ("af_kore", "Kore", "Woman, American English", "kokoro-voice-af_kore"), ("af_nicole", "Nicole", "Woman, American English, soft, close to the microphone", "kokoro-voice-af_nicole"), ("af_nova", "Nova", "Woman, American English", "kokoro-voice-af_nova"), ("af_river", "River", "Woman, American English", "kokoro-voice-af_river"), ("af_sarah", "Sarah", "Woman, American English", "kokoro-voice-af_sarah"), ("af_sky", "Sky", "Woman, American English", "kokoro-voice-af_sky"), ("am_adam", "Adam", "Man, American English", "kokoro-voice-am_adam"), ("am_echo", "Echo", "Man, American English", "kokoro-voice-am_echo"), ("am_eric", "Eric", "Man, American English", "kokoro-voice-am_eric"), ("am_fenrir", "Fenrir", "Man, American English", "kokoro-voice-am_fenrir"), ("am_liam", "Liam", "Man, American English", "kokoro-voice-am_liam"), ("am_michael", "Michael", "Man, American English"), ("am_onyx", "Onyx", "Man, American English", "kokoro-voice-am_onyx"), ("am_puck", "Puck", "Man, American English", "kokoro-voice-am_puck"), ("am_santa", "Santa", "Man, American English, jolly", "kokoro-voice-am_santa"), ("bf_alice", "Alice", "Woman, British English", "kokoro-voice-bf_alice"), ("bf_emma", "Emma", "Woman, British English, clear"), ("bf_isabella", "Isabella", "Woman, British English", "kokoro-voice-bf_isabella"), ("bf_lily", "Lily", "Woman, British English", "kokoro-voice-bf_lily"), ("bm_daniel", "Daniel", "Man, British English", "kokoro-voice-bm_daniel"), ("bm_fable", "Fable", "Man, British English", "kokoro-voice-bm_fable"), ("bm_george", "George", "Man, British English", "kokoro-voice-bm_george"), ("bm_lewis", "Lewis", "Man, British English", "kokoro-voice-bm_lewis"), ("ef_dora", "Dora", "Woman, Spanish", "kokoro-voice-ef_dora"), ("em_alex", "Alex", "Man, Spanish", "kokoro-voice-em_alex"), ("em_santa", "Santa", "Man, Spanish, jolly", "kokoro-voice-em_santa"), ("ff_siwis", "Siwis", "Woman, French", "kokoro-voice-ff_siwis"), ("hf_alpha", "Alpha", "Woman, Hindi"), ("hf_beta", "Beta", "Woman, Hindi", "kokoro-voice-hf_beta"), ("hm_omega", "Omega", "Man, Hindi"), ("hm_psi", "Psi", "Man, Hindi", "kokoro-voice-hm_psi"), ("if_sara", "Sara", "Woman, Italian", "kokoro-voice-if_sara"), ("im_nicola", "Nicola", "Man, Italian", "kokoro-voice-im_nicola"), ("pf_dora", "Dora", "Woman, Brazilian Portuguese", "kokoro-voice-pf_dora"), ("pm_alex", "Alex", "Man, Brazilian Portuguese", "kokoro-voice-pm_alex"), ("pm_santa", "Santa", "Man, Brazilian Portuguese, jolly", "kokoro-voice-pm_santa"), ("zf_xiaobei", "Xiao Bei", "Woman, Chinese", "kokoro-voice-zf_xiaobei"), ("zf_xiaoni", "Xiao Ni", "Woman, Chinese", "kokoro-voice-zf_xiaoni"), ("zf_xiaoxiao", "Xiao Xiao", "Woman, Chinese", "kokoro-voice-zf_xiaoxiao"), ("zf_xiaoyi", "Xiao Yi", "Woman, Chinese", "kokoro-voice-zf_xiaoyi"), ("zm_yunjian", "Yun Jian", "Man, Chinese", "kokoro-voice-zm_yunjian"), ("zm_yunxi", "Yun Xi", "Man, Chinese", "kokoro-voice-zm_yunxi"), ("zm_yunxia", "Yun Xia", "Man, Chinese", "kokoro-voice-zm_yunxia"), ("zm_yunyang", "Yun Yang", "Man, Chinese", "kokoro-voice-zm_yunyang")]
TAGS = {
    "sounds": [("[laugh]", "a laugh"), ("[chuckle]", "a quiet laugh"), ("[sigh]", "a sigh"), ("[gasp]", "a gasp"), ("[groan]", "a groan"), ("[cough]", "a cough"), ("[sniff]", "a sniff"), ("[clear throat]", "clears the throat"), ("[shush]", "a shush"), ("[crying]", "crying")],
    "styles": [("[happy]", "happily"), ("[angry]", "angrily"), ("[sarcastic]", "sarcastically"), ("[surprised]", "surprised"), ("[fear]", "afraid"), ("[whispering]", "in a whisper"), ("[dramatic]", "dramatically"), ("[narration]", "like a narrator"), ("[advertisement]", "like an advert")],
}

# ---------------------------------------------------------------------- the ways each task can be done
def way(model, engine, does, phases, workflow=None, settings=None, params=(), draft=False, also=(), maximum=None, engine_version=None, required=()):
    w = {"model": model, "engine": engine, "does": does, "workflow": workflow, "settings": settings or {}, "params": list(params), "phases": phases}
    if draft:
        w["draft"] = True  # the quick choice in Draft quality
    if also:
        w["also"] = list(also)  # other models the job needs
    if maximum:
        w["maximumPhases"] = maximum
    if engine_version:
        w["engineVersion"] = engine_version
    if required:
        w["required"] = list(required)  # settings it cannot do without, so it is chosen only when they are given
    return w

def cap(id, kind, label, hint, does, ways, needs=None, vram=6000, revises=None):
    c = {"id": id, "kind": kind, "label": label, "hint": hint, "does": does, "needs": needs, "vramMb": vram, "ways": ways}
    if revises:
        c["revises"] = True  # changes something that exists, and keeps the rest
    return c

WAN = Q({"frames": 33, "steps": 12, "reuse": 0.3}, {"frames": 49, "steps": 20, "reuse": 0.2}, {"frames": 81, "steps": 30, "reuse": 0})
# skips steps that would change the picture very little (EasyCache, built into ComfyUI)
REUSE = number("reuse", "Reuse similar steps", 0, 0.5, 0.05, 0.2, "", "Skips steps that would change the clip very little. 0 makes every step. Higher is faster, with a little less detail.")
WAN_PARAMS = [number("frames", "Length", 17, 121, 16, 49, " frames", "24 frames are one second. Longer clips take much longer."), choice("size", "Size", [("480", "832 × 480", "the quick size"), ("704", "1280 × 704", "sharper, about three times slower")], "480"), number("steps", "Steps", 8, 40, 1, 20), REUSE, text("negative", "Avoid", "What should not appear.", 2), SEED]
WAN_PHASES = [LOAD(8300), phase("generate", 222000, "Weaving frames", "exact", "steps"), FINISH(69000), SAVE(1300)]
TRELLIS = [number("triangles", "Triangles", 20000, 400000, 10000, 120000, "", "More keeps finer shape, and makes the file larger."), choice("texture", "Texture size", [("1024", "1024", "small file"), ("2048", "2048", "the usual"), ("4096", "4096", "sharpest, slower")], "2048"), SEED]
ACE_PARAMS = [number("seconds", "Length", 10, 180, 5, 40, " s"), number("bpm", "Tempo", 50, 200, 1, 110, " bpm"), choice("key", "Key", [(k, k, "") for k in ("C major", "G major", "D major", "A major", "E major", "F major", "B♭ major", "A minor", "E minor", "B minor", "D minor", "G minor", "C minor")], "C major"),
              choice("language", "Language of the words", [("en", "English", ""), ("hi", "Hindi", ""), ("es", "Spanish", ""), ("fr", "French", ""), ("de", "German", ""), ("ja", "Japanese", ""), ("ko", "Korean", ""), ("zh", "Chinese", "")], "en"), number("steps", "Steps", 20, 80, 5, 50), SEED]

CAPS = [
    cap("image.generate", "image", "Make an image", "A reading room in morning light", "Makes a picture from words.", [
        way("z-image-turbo", "comfy", "Photographs and realistic scenes, fast. The best first choice.", [LOAD(5000), phase("generate", 10500, "Weaving the image", "exact", "steps"), FINISH(1600), SAVE()], "image.generate@z-image-turbo",
            Q({"steps": 5, "pixels": 589824}, {"steps": 8, "pixels": 1048576}, {"steps": 10, "pixels": 1638400}), [SHAPE, number("steps", "Steps", 4, 16, 1, 8, "", "More steps add a little detail."), SEED], draft=True),
        way("flux-3-klein", "comfy", "Follows long, exact descriptions best: how many of something, where things are, characters and styles.", [LOAD(9000), phase("generate", 24000, "Weaving the image", "exact", "steps"), FINISH(1600), SAVE()], "image.generate@flux-3-klein",
            Q({"steps": 10, "pixels": 589824}, {"steps": 16, "pixels": 1048576}, {"steps": 20, "pixels": 1638400}), [SHAPE, number("steps", "Steps", 8, 28, 1, 16), SEED]),
    ], vram=7300),
    cap("image.edit", "image", "Edit an image", "Make the fabric violet", "Changes one thing in a picture and keeps the rest as it was.", [
        way("flux-3-klein", "comfy", "The best editor: understands what to change and where, and leaves the rest alone.", [LOAD(9000), phase("generate", 24000, "Changing the image", "exact", "steps"), FINISH(1600), SAVE()], "image.edit@flux-3-klein",
            Q({"steps": 10, "megapixels": 0.6}, {"steps": 16}, {"steps": 20, "megapixels": 1.5}), [MASK, KEEP, number("steps", "Steps", 8, 28, 1, 16), SEED]),
        way("flux-2-klein-4b", "comfy", "Quicker, and its licence allows any commercial use.", [LOAD(4300), phase("generate", 9000, "Changing the image", "exact", "steps"), FINISH(1500), SAVE()], "image.edit@flux-2-klein-4b",
            Q({"megapixels": 0.6}, {}, {"megapixels": 1.5, "steps": 6}), [MASK, KEEP, number("steps", "Steps", 2, 8, 1, 4), SEED], draft=True),
    ], needs="image", vram=7000, revises=True),
    cap("image.upscale", "image", "Upscale", "Four times larger", "Makes a picture larger and sharper.", [
        way("real-esrgan", "comfy", "Quick and sharp. Keeps every detail that is there.", [LOAD(600), phase("generate", 7000, "Sharpening tiles", "exact", "tiles"), SAVE(2500)], "image.upscale@real-esrgan",
            Q({"scale": 0.5}, {}, {}), [choice("scale", "Size", [("0.5", "Twice as large", ""), ("1", "Four times as large", "")], "1")], draft=True),
    ], needs="image", vram=3000),
    cap("image.cutout", "image", "Remove background", "Keep only the subject", "Cuts out the main subject and makes the background transparent.", [
        way("birefnet-v2", "comfy", "Finds the subject and keeps fine edges such as hair.", [LOAD(900), phase("generate", 2600, "Finding the subject"), SAVE(600)], "image.cutout@birefnet-v2", draft=True),
    ], needs="image", vram=5000),
    cap("video.generate", "video", "Make a video", "Slow waves at sunrise", "Makes a short silent clip from words.", [
        way("wan-2.2-5b", "comfy", "Natural motion and light. A two-second clip takes about five minutes.", WAN_PHASES, "video.generate@wan-2.2-5b", WAN, WAN_PARAMS, draft=True),
    ], vram=7300),
    cap("video.animate", "video", "Animate a picture", "The curtain moves in the wind", "Brings a still picture to life.", [
        way("wan-2.2-5b", "comfy", "Starts from your picture and keeps how it looks.", WAN_PHASES, "video.animate@wan-2.2-5b", WAN, WAN_PARAMS, draft=True),
    ], needs="image", vram=7300),
    cap("video.revise", "video", "Change a video", "Make the sky stormy", "Changes details of a clip and keeps its motion and framing.", [
        way("wan-2.2-5b", "comfy", "Redraws the clip from itself. Low change keeps it close to the original. Clips longer than 5 seconds, up to a minute, are changed 5 seconds at a time, and the sound is kept.", [LOAD(8300), phase("read", 15000, "Reading the clip"), phase("generate", 150000, "Weaving frames", "exact", "steps"), FINISH(69000), SAVE(1300)], "video.revise@wan-2.2-5b",
            Q({"steps": 12, "reuse": 0.3}, {"steps": 20, "reuse": 0.2}, {"steps": 30, "reuse": 0}), [CHANGE(0.45), number("steps", "Steps", 8, 40, 1, 20), REUSE, SEED], draft=True),
    ], needs="video", vram=7300, revises=True),
    cap("video.interpolate", "video", "Smooth motion", "Twice the frames", "Adds frames between frames, for smoother motion.", [
        way("rife", "comfy", "Fast, and adds no new content.", [LOAD(600), phase("generate", 1800, "Adding frames", "exact", "frames"), SAVE(1700)], "video.interpolate@rife", params=[choice("times", "Frames", [("2", "Twice as many", "48 a second"), ("3", "Three times", "72 a second"), ("4", "Four times", "96 a second, for slow motion")], "2")], draft=True),
    ], needs="video", vram=5600),
    cap("audio.speak", "audio", "Speak text", "Read this aloud", "Reads text aloud.", [
        way("qwen3-tts-custom", "voice", "The most natural voices, in ten languages. A style line changes how it speaks.", [LOAD(14000), phase("generate", 12000, "Speaking", unit="seconds"), SAVE(300)], params=[choice("voice", "Voice", QWEN_VOICES, "ryan"), choice("language", "Language", LANGS, ""), text("style", "How to speak", "For example: slowly and warmly, like telling a bedtime story.", 2)]),
        way("qwen3-tts-base", "voice", "Speaks in the voice of a recording, in ten languages. A recording whose words null knows (speech made by null, or up to 20 seconds that were written down) is copied more closely.", [LOAD(14000), phase("generate", 12000, "Speaking", unit="seconds"), SAVE(300)], params=[*SAMPLE, choice("language", "Language", LANGS, ""), SEED], required=["sample"]),
        way("qwen3-tts-design", "voice", "A new voice made from your description, in ten languages.", [LOAD(14000), phase("generate", 12000, "Speaking", unit="seconds"), SAVE(300)], params=[DESIGN, choice("language", "Language", LANGS, ""), SEED], required=["design"]),
        way("chatterbox-turbo", "voice", "English with sounds and moods: write [laugh], [sigh] or [whispering] in the text.", [LOAD(9000), phase("generate", 6000, "Speaking", unit="seconds"), SAVE(300)], params=[*SAMPLE, number("temperature", "Liveliness", 0.3, 1.2, 0.05, 0.8, "", "Higher sounds freer and less even."), SEED], engine_version="3"),
        way("kokoro", "voice", "Very quick and light. Good for drafts and long texts.", [LOAD(6000), phase("generate", 2000, "Speaking", unit="seconds"), SAVE(200)], params=[choice("voice", "Voice", KOKORO_VOICES, "af_heart", "Five voices come with Kokoro. Each other voice is a small download of half a megabyte."), number("speed", "Speed", 0.6, 1.6, 0.05, 1.0, "×")], draft=True, engine_version="3"),
    ], vram=5200),
    cap("audio.song", "audio", "Make a song", "A cheerful song about the monsoon", "Composes a song with a singing voice. Write the words, or let null write them.", [
        way("ace-step-1.5", "comfy", "Sings in many languages. Without words of yours, Qwen writes them from your description.", [phase("lyrics", 15000, "Writing the words", "staged"), LOAD(9000), phase("plan", 20000, "Writing the score", "exact", "notes"), phase("generate", 25000, "Composing", "exact", "steps"), FINISH(2500), SAVE(500)], "audio.music@ace-step-1.5",
            Q({"steps": 25, "seconds": 30}, {"seconds": 60}, {"seconds": 120, "steps": 60}), [text("lyrics", "Words", "Leave empty and null writes them. Mark parts with [verse], [chorus] and [bridge].", 6, "[verse]\n…\n[chorus]\n…"), *ACE_PARAMS], also=["qwen3.5-4b"], draft=True),
    ], vram=7000),
    cap("audio.music", "audio", "Make music", "A calm plucked-string loop", "Composes instrumental music, without singing.", [
        way("ace-step-1.5", "comfy", "Any style or instrument. Name the mood, the instruments and the tempo.", [LOAD(9000), phase("plan", 20000, "Writing the score", "exact", "notes"), phase("generate", 25000, "Composing", "exact", "steps"), FINISH(2500), SAVE(500)], "audio.music@ace-step-1.5",
            Q({"steps": 25, "seconds": 20}, {"seconds": 40}, {"seconds": 90, "steps": 60}), [p for p in ACE_PARAMS if p["id"] != "language"], draft=True),
    ], vram=7000),
    cap("audio.effects", "audio", "Make a sound", "Rain on a tin roof", "Makes a sound effect or an ambience.", [
        way("stable-audio-3-sfx", "comfy", "Sound effects and ambiences up to 30 seconds.", [LOAD(6000), phase("generate", 1200, "Shaping the sound", "exact", "steps"), FINISH(1500), SAVE()], "audio.effects@stable-audio-3-sfx",
            Q({"seconds": 5}, {"seconds": 8}, {"seconds": 12}), [number("seconds", "Length", 1, 30, 1, 8, " s"), number("steps", "Steps", 4, 30, 1, 8), SEED], draft=True),
    ], vram=3100),
    cap("audio.revise", "audio", "Change a sound", "Brighter, with more drums", "Changes a recording, or only one part of it, and keeps the rest. Speech made by null changes only the sentences you change.", [
        way("ace-step-1.5", "comfy", "For music: keeps the melody and the timing, and changes what you describe.", [LOAD(9000), phase("plan", 20000, "Writing the score", "exact", "notes"), phase("generate", 20000, "Composing", "exact", "steps"), FINISH(2500), SAVE(500)], "audio.revise@ace-step-1.5", params=[CHANGE(0.35), *PART, text("lyrics", "Words", "Keep or change the sung words. To change one line, change it here and choose its part above.", 4), SEED], draft=True),
        way("stable-audio-3-sfx", "comfy", "For sound effects: the same sound, changed as you describe.", [LOAD(6000), phase("generate", 1200, "Shaping the sound", "exact", "steps"), FINISH(1500), SAVE()], "audio.revise@stable-audio-3-sfx", params=[CHANGE(0.4), *PART, SEED]),
        way("qwen3-tts-custom", "voice", "For speech made by null: speaks only the sentences you changed, in the same voice.", [LOAD(14000), phase("generate", 6000, "Speaking", unit="seconds"), SAVE(300)]),
        way("qwen3-tts-base", "voice", "For speech made in the voice of a recording with Qwen3-TTS: speaks only the sentences you changed, in the same voice.", [LOAD(14000), phase("generate", 6000, "Speaking", unit="seconds"), SAVE(300)]),
        way("qwen3-tts-design", "voice", "For speech in a voice made from a description: speaks only the sentences you changed, in the same voice.", [LOAD(14000), phase("generate", 6000, "Speaking", unit="seconds"), SAVE(300)]),
        way("chatterbox-turbo", "voice", "For speech made with Chatterbox: speaks only the sentences you changed, in the same voice.", [LOAD(9000), phase("generate", 4000, "Speaking", unit="seconds"), SAVE(300)], engine_version="3"),
        way("kokoro", "voice", "For speech made with Kokoro: speaks only the sentences you changed.", [LOAD(6000), phase("generate", 1500, "Speaking", unit="seconds"), SAVE(200)]),
    ], needs="audio", vram=7000, revises=True),
    cap("audio.transcribe", "audio", "Write down speech", "What is said in this recording", "Turns a recording into text with times, ready for subtitles.", [
        way("whisper-large-v3", "voice", "Accurate in about a hundred languages, and can translate into English.", [LOAD(8000), phase("generate", 6000, "Writing it down", "exact", "seconds")], params=[choice("language", "Language", [("", "Detect by itself", "")] + [(c, n, "") for c, n in (("en", "English"), ("hi", "Hindi"), ("es", "Spanish"), ("fr", "French"), ("de", "German"), ("ja", "Japanese"), ("zh", "Chinese"))], ""), choice("task", "Then", [("transcribe", "Keep the language", ""), ("translate", "Translate into English", "")], "transcribe")], draft=True),
    ], needs="audio", vram=3400),
    cap("3d.create", "3d", "Make it 3D", "A model of this chair", "Turns a picture of one object into a textured 3D model.", [
        way("trellis-2", "comfy", "Textured models from one picture. Works best with one object on a plain background.", [LOAD(5300), phase("points", 13200, "Finding the shape", "exact", "steps"), phase("surface", 65000, "Winding the surface", "exact", "steps"), phase("material", 39000, "Adding materials", "exact", "steps"), phase("bake", 19000, "Baking textures"), SAVE(1400)], "3d.create@trellis-2",
            Q({"triangles": 60000, "texture": 1024}, {}, {"_workflow": "3d.create@trellis-2.maximum"}), TRELLIS, draft=True,
            maximum=[LOAD(5300), phase("points", 13200, "Finding the shape", "exact", "steps"), phase("surface", 630000, "Winding the surface", "exact", "steps", [0.1, 0.9]), phase("material", 389000, "Adding materials", "exact", "steps"), phase("bake", 30000, "Baking textures"), SAVE(2100)]),
    ], needs="image", vram=7900),
    cap("3d.revise", "3d", "Change a 3D model", "Make the legs metal", "Changes the picture a model was made from, keeps the rest of it, and builds the model again.", [
        way("trellis-2", "comfy", "Edits the source picture with FLUX 3 Klein, then rebuilds with the same settings.", [LOAD(9000), phase("edit", 24000, "Changing the picture", "exact", "steps"), phase("points", 13200, "Finding the shape", "exact", "steps"), phase("surface", 65000, "Winding the surface", "exact", "steps"), phase("material", 39000, "Adding materials", "exact", "steps"), phase("bake", 19000, "Baking textures"), SAVE(1400)], "3d.revise@trellis-2",
            Q({"triangles": 60000, "texture": 1024}, {}, {"triangles": 200000, "texture": 4096}), TRELLIS, also=["flux-3-klein"], draft=True),
    ], needs="3d", vram=7900, revises=True),
    cap("language.chat", "language", "Ask or write", "Help me describe a scene", "Answers questions and writes text. It can also look at a picture.", [
        way("qwen3.5-4b", "llama", "Knows null and its models, writes prompts, and describes pictures.", [LOAD(5000), phase("read", 400, "Reading"), phase("generate", 9000, "Writing", "staged", "words")], params=[toggle("think", "Think first", False, "Slower, and better for hard questions."), number("temperature", "Creativity", 0, 1.5, 0.05, 0.7)], draft=True),
    ], vram=4600),
    cap("language.revise", "language", "Change a text", "Make it shorter, keep the facts", "Changes a text as asked, and keeps the rest word for word.", [
        way("qwen3.5-4b", "llama", "Changes only what you ask, and returns the whole text.", [LOAD(5000), phase("read", 400, "Reading"), phase("generate", 9000, "Writing", "staged", "words")], draft=True),
    ], needs="text", vram=4600, revises=True),
]

for c in CAPS:
    for w in c["ways"]:
        w["params"] = [dict(p) for p in w["params"]]
        # long voice lists are grouped by language in the menu
        for p in w["params"]:
            if p["id"] == "voice" and w["model"] == "kokoro":
                p["options"] = [{**o, "group": LANG_OF[o["value"][0]]} for o in p["options"]]
OUT.write_text(json.dumps({"tags": TAGS, "capabilities": CAPS}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
print(f"{len(CAPS)} capabilities, {sum(len(c['ways']) for c in CAPS)} ways")
