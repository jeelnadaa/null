"""Every capability once, through the running core, as a person would use it. Prints what worked and how long it took."""
import sys, time
sys.argv = ["lab", "GET", "jobs"]
from lab import call, run

made, report = {}, []
def step(name, capability, **a):
    print(f"\n== {name}", flush=True)
    t = time.time()
    r = run(capability, **a)
    made[name] = r.get("id")
    report.append((name, capability, time.time() - t, "ok" if r.get("id") or r == {} else f"FAILED {r}"))

step("picture", "image.generate", prompt="A single rounded armchair in teal fabric with wooden legs, plain light background, studio product photograph", quality="draft")
step("again, warm", "image.generate", prompt="A lighthouse on a bare rock, grey morning, widescreen", quality="quality")
step("largest", "image.generate", prompt="Three glazed vases in window light, poster", quality="maximum")
step("cut-out", "image.cutout", source=made["picture"])
step("sound", "audio.effects", prompt="Rain on a tin roof, distant thunder", quality="quality")
step("voice", "audio.speak", prompt="The lamp has been lit every night since 1891. Nobody remembers who lit it first.")
step("quick voice", "audio.speak", prompt="The lamp has been lit every night since 1891. Nobody remembers who lit it first.", quality="draft")
step("write down", "audio.transcribe", source=made["voice"])
step("answer", "language.chat", prompt="In two sentences, how do I describe soft window light in a picture prompt?")
step("look", "language.chat", prompt="What is in this picture? One sentence.", source=made["picture"])
step("3D", "3d.create", source=made["cut-out"], quality="quality")
step("video", "video.animate", source=made["again, warm"], prompt="Waves move slowly around the rock, the light turns", quality="draft")
step("smooth", "video.interpolate", source=made["video"])
print()
for n, c, s, r in report:
    print(f"{n:<14}{c:<20}{s:7.1f}s  {r[:160]}")
