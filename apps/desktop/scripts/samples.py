"""Renders the prototype's sample pictures and clip. Everything is original and made by samples.html."""
import base64, pathlib, subprocess, sys, shutil, tempfile
from playwright.sync_api import sync_playwright
here = pathlib.Path(__file__).parent; out = here.parent / "public/samples"; out.mkdir(parents=True, exist_ok=True)
names = ["room", "vessels", "dunes", "stairs", "sea", "lighthouse", "armchair"]
only = sys.argv[1:] 
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=vulkan", "--ignore-gpu-blocklist"]); pg = b.new_page(); pg.set_default_timeout(300000); pg.goto((here / "samples.html").as_uri())
    for i, n in enumerate(names):
        if only and n not in only: continue
        w, h = (1280, 720) if n in ("sea", "dunes") else (1024, 1024)
        (out / f"{n}.webp").write_bytes(base64.b64decode(pg.evaluate(f"shot({i},{w},{h},2.0)"))); print(n, (out / f"{n}.webp").stat().st_size // 1024, "KB")
    for n, i, size, v in [("room-night", 0, (1024, 1024), [0, 1, 2]), ("vessels-2", 1, (768, 1024), [.5, 1.35, 0]), ("stairs-2", 3, (768, 1024), [-.16, 1.2, 0]), ("stairs-3", 3, (1024, 1024), [0, 1, 3]),
                          ("dunes-2", 2, (1024, 1024), [1.2, 1.25, 0]), ("lighthouse-2", 5, (768, 1024), [-.9, 1.05, 2]), ("armchair-2", 6, (1024, 1024), [0, 1, 1]), ("armchair-3", 6, (1024, 1024), [-1.25, 1, 3])]:
        if only and n not in only: continue
        (out / f"{n}.webp").write_bytes(base64.b64decode(pg.evaluate(f"shot({i},{size[0]},{size[1]},2.0,.9,{v})"))); print(n)
    # real cut-outs: the renderer knows which surface belongs to the subject (a negative zoom asks for transparency)
    for n, i, size, v in [("armchair-cut", 6, (1024, 1024), [0, -1, 0]), ("armchair-2-cut", 6, (1024, 1024), [0, -1, 1]), ("armchair-3-cut", 6, (1024, 1024), [-1.25, -1, 3]), ("vessels-cut", 1, (1024, 1024), [0, -1, 0]),
                          ("lighthouse-cut", 5, (1024, 1024), [0, -1, 0]), ("room-cut", 0, (1024, 1024), [0, -1, 0]), ("stairs-cut", 3, (1024, 1024), [0, -1, 0])]:
        if only and n not in only: continue
        (out / f"{n}.webp").write_bytes(base64.b64decode(pg.evaluate(f"shot({i},{size[0]},{size[1]},2.0,.9,{v})"))); print(n)
    if not only or "clip" in only:
        d = pathlib.Path(tempfile.mkdtemp())
        for f in range(96): (d / f"{f:03}.webp").write_bytes(base64.b64decode(pg.evaluate(f"shot(4,640,360,{2 + f / 24},0.92)")))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "24", "-i", str(d / "%03d.webp"), "-c:v", "libvpx-vp9", "-crf", "34", "-b:v", "0", "-pix_fmt", "yuv420p", str(out / "sea.webm")], check=True)
        shutil.rmtree(d); print("clip", (out / "sea.webm").stat().st_size // 1024, "KB")
    b.close()
