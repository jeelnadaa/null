"""Make a GLB lighter for the web: textures resized and re-encoded (JPEG when opaque, PNG otherwise).
Geometry is kept exactly. usage: python shrink_glb.py in.glb out.glb [max_size]"""
import io, json, struct, sys
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
MAX = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
b = open(src, 'rb').read()
jlen = struct.unpack('<I', b[12:16])[0]
gj = json.loads(b[20:20 + jlen])
bin_start = 20 + jlen + 8
binc = b[bin_start:bin_start + struct.unpack('<I', b[20 + jlen:24 + jlen])[0]]

views = gj['bufferViews']
image_views = {img['bufferView']: i for i, img in enumerate(gj.get('images', [])) if 'bufferView' in img}
out = bytearray()
for vi, v in enumerate(views):
    data = binc[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
    if vi in image_views:
        im = Image.open(io.BytesIO(data)); im.load()
        if max(im.size) > MAX: im.thumbnail((MAX, MAX), Image.LANCZOS)
        opaque = im.mode in ('RGB', 'L') or (im.mode == 'RGBA' and im.getextrema()[3][0] == 255)
        buf = io.BytesIO()
        if opaque: im.convert('RGB').save(buf, 'JPEG', quality=84, optimize=True); mime = 'image/jpeg'
        else: im.save(buf, 'PNG', optimize=True); mime = 'image/png'
        data = buf.getvalue(); gj['images'][image_views[vi]]['mimeType'] = mime
    while len(out) % 4: out.append(0)
    v['byteOffset'] = len(out); v['byteLength'] = len(data); out += data
while len(out) % 4: out.append(0)
gj['buffers'][0]['byteLength'] = len(out)
js = json.dumps(gj, separators=(',', ':')).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
total = 12 + 8 + len(js) + 8 + len(out)
with open(dst, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, total))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(out), 0x004E4942)); f.write(out)
print(f'{src} {len(b)} -> {dst} {total}')
