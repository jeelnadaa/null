"""Makes every logo file in design/logo: SVG, PNG and the Windows icon."""
import io, pathlib, subprocess
from PIL import Image
from playwright.sync_api import sync_playwright
here = pathlib.Path(__file__).parent; out = here.parents[2] / "design/logo"
subprocess.run(["node", "--no-warnings", str(here / "logo.mjs")], check=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    def png(name, w, h=None):
        h = h or w; pg.set_viewport_size({"width": w, "height": h}); pg.set_content(f'<style>body{{margin:0}}svg{{display:block;width:{w}px;height:{h}px}}</style>' + (out / name).read_text()); return pg.screenshot(omit_background=True)
    sizes = {n: Image.open(io.BytesIO(png("null-icon-small.svg" if n <= 40 else "null-icon.svg", n))).convert("RGBA") for n in (16, 20, 24, 32, 40, 48, 64, 128, 256, 512, 1024)}
    for n in (32, 128, 256, 512, 1024): sizes[n].save(out / f"null-icon-{n}.png")
    ico = [16, 20, 24, 32, 40, 48, 64, 128, 256]; sizes[256].save(out / "null.ico", sizes=[(n, n) for n in ico], append_images=[sizes[n] for n in ico[:-1]])
    (out / "null-lockup-on-dark.png").write_bytes(png("null-lockup-on-dark.svg", 1040, 304)); (out / "null-lockup-on-light.png").write_bytes(png("null-lockup-on-light.svg", 1040, 304)); b.close()
i = Image.open(out / "null.ico"); print("ico sizes:", sorted(s[0] for s in i.info["sizes"])); print(len(list(out.iterdir())), "files")
