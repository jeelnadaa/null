"""Runs one workflow on a running ComfyUI and reports real time, VRAM, RAM and progress events.
Usage: python run.py <port> <workflow id> key=value ..."""
import asyncio, json, pathlib, struct, subprocess, sys, time, uuid
import aiohttp, psutil
ROOT = pathlib.Path(__file__).resolve().parents[2]
async def main(port, wid, args):
    w = json.loads((ROOT / f"registry/workflows/{wid}.json").read_text(encoding="utf-8")); p = {**w["params"], "job": "bench-" + wid.split("@")[0].replace(".", "-")}
    for a in args: k, v = a.split("=", 1); p[k] = type(p[k])(v) if k in p and not isinstance(p[k], str) else v
    fill = lambda x: p[x[1:]] if isinstance(x, str) and x.startswith("$") else {k: fill(v) for k, v in x.items()} if isinstance(x, dict) else [fill(v) for v in x] if isinstance(x, list) else x
    stage = {n: s["id"] for s in w["stages"] for n in s["nodes"]}; B = f"http://127.0.0.1:{port}"; cid = uuid.uuid4().hex; peak = {"vram": 0, "ram": 0}; stop = False
    async def watch():
        while not stop:
            o = subprocess.run(["nvidia-smi", "--query-gpu=memory.used,temperature.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True).stdout.split(","); peak["vram"] = max(peak["vram"], int(o[0])); peak["temp"] = max(peak.get("temp", 0), int(o[1])); peak["ram"] = max(peak["ram"], psutil.virtual_memory().used / 2**30); await asyncio.sleep(0.5)
    async with aiohttp.ClientSession() as s, s.ws_connect(f"{B}/ws?clientId={cid}", max_msg_size=0) as ws:
        t = asyncio.create_task(watch()); t0 = time.time(); r = await s.post(f"{B}/prompt", json={"prompt": fill(w["graph"]), "client_id": cid}); j = await r.json()
        if r.status != 200: print(json.dumps(j, indent=1)[:3000]); stop = True; await t; return
        pid = j["prompt_id"]; cur = None; began = t0; times = {}; previews = 0; kinds = set()
        async for m in ws:
            if m.type == aiohttp.WSMsgType.BINARY: previews += 1; continue
            d = json.loads(m.data); kinds.add(d["type"]); x = d["data"]
            if x.get("prompt_id") not in (None, pid): continue
            if d["type"] == "executing":
                st = stage.get(x["node"]) or cur
                if x["node"] is None: times[cur] = times.get(cur, 0) + time.time() - began; break
                if st != cur: times[cur] = times.get(cur, 0) + time.time() - began; began = time.time(); cur = st
            if d["type"] == "execution_error": print("ERROR", x["node_type"], x["exception_type"], x["exception_message"][:1500]); print("".join(x["traceback"])[-1200:]); stop = True; await t; return
        stop = True; await t; times.pop(None, None); h = (await (await s.get(f"{B}/history/{pid}")).json())[pid]
        print(wid, f"{time.time() - t0:.1f}s", {k: round(v, 1) for k, v in times.items()}, f"VRAM {peak['vram']} MB, RAM {peak['ram']:.1f} GB, {peak['temp']} C, previews {previews}", json.dumps(h["outputs"].get("save"))[:300])
asyncio.run(main(int(sys.argv[1]), sys.argv[2], sys.argv[3:]))
