"""Talks to the running core from a terminal, for real end-to-end checks.
python lab.py GET system | POST engines/comfy/install | run image.generate prompt="a chair" quality=draft | watch engines"""
import glob, json, os, sys, time, urllib.error, urllib.request

def app():
    for f in sorted(glob.glob(os.path.expanduser("~/.null/running-*.json")), key=os.path.getmtime, reverse=True):
        r = json.load(open(f))
        return f"http://127.0.0.1:{r['port']}", r["key"]
    sys.exit("null is not running")

URL, KEY = app()

def call(method, path, body=None, agent=None):
    h = {"authorization": f"Bearer {KEY}", "content-type": "application/json", **({"x-null-agent": agent} if agent else {})}
    r = urllib.request.Request(URL + path, method=method, headers=h, data=None if method == "GET" else json.dumps(body or {}).encode())
    try:
        with urllib.request.urlopen(r, timeout=600) as x:
            return json.loads(x.read() or b"null")
    except urllib.error.HTTPError as e:
        return {"http": e.code, **json.loads(e.read() or b"{}")}

def run(capability, **a):
    quality, source, model = a.pop("quality", "quality"), a.pop("source", None), a.pop("model", None)
    j = call("POST", "/v1/jobs", {"capability": capability, "prompt": a.pop("prompt", ""), "quality": quality, "source": source, "model": model, "params": {k: json.loads(v) if v[:1].isdigit() else v for k, v in a.items()}})
    if "id" not in j:
        return j
    last = None
    while j["state"] in ("queued", "running"):
        time.sleep(0.5)
        j = call("GET", f"/v1/jobs/{j['id']}")
        p = j["phases"][j["phase"]]
        line = (p["label"], int(j["overall"] * 20))
        if line != last:
            print(f"  {j['overall']*100:5.1f}%  {p['label']:<24} step {j['step']:g}/{p.get('steps') or 0:g}  left {j['etaMs']/1000:.0f}s  {j['vramMb']} MB  previews {j['preview']}", flush=True)
            last = line
    took = (j.get("endedAt", 0) - j.get("startedAt", 0)) / 1000
    print(j["state"], f"{took:.1f}s", j.get("error") or "", j.get("fix") or "", (j.get("text") or "")[:400])
    return call("GET", f"/v1/assets/{j['result']}") if j.get("result") else {}

if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "run":
        print(json.dumps(run(a[1], **dict(x.split("=", 1) for x in a[2:])), ensure_ascii=False)[:900])
    elif a[0] == "watch":
        seen = None
        while True:
            e = {x["id"]: x for x in call("GET", "/v1/models")["engines"]}
            now = "  ".join(f"{i}: {x['state']} {x['label']} {x['frac']*100:.0f}% {x.get('error') or ''}" for i, x in e.items())
            if now != seen:
                print(time.strftime("%H:%M:%S"), now, flush=True)
                seen = now
            if not any(x["state"] == "installing" for x in e.values()):
                break
            time.sleep(5)
    else:
        print(json.dumps(call(a[0], "/v1/" + a[1].removeprefix("/v1/"), json.loads(a[2]) if len(a) > 2 else None), ensure_ascii=False, indent=1)[:6000])
