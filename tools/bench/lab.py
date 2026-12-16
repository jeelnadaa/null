"""Talks to the running core from a terminal, for real end-to-end checks.
python lab.py GET system | POST engines/comfy/install | run image.generate prompt="a chair" quality=draft | watch engines"""
import glob, json, os, sys, time, urllib.error, urllib.request

from live import find as app

URL, KEY = app()

def call(method, path, body=None, agent=None, again=True):
    h = {"authorization": f"Bearer {KEY}", "content-type": "application/json", **({"x-null-agent": agent} if agent else {})}
    r = urllib.request.Request(URL + path, method=method, headers=h, data=None if method == "GET" else json.dumps(body or {}).encode())
    try:
        with urllib.request.urlopen(r, timeout=600) as x:
            return json.loads(x.read() or b"null")
    except urllib.error.HTTPError as e:
        return {"http": e.code, **json.loads(e.read() or b"{}")}
    except (ConnectionAbortedError, ConnectionResetError) as e:
        # the machine dropped the connection; once is tried again, and said, so a repeated fault still shows
        if not again:
            raise
        print(f"  (the connection for {method} {path} was dropped: {e}; trying once more)", flush=True)
        time.sleep(2)
        return call(method, path, body, agent, again=False)

def run(capability, **a):
    quality, source, model, fetch = a.pop("quality", "quality"), a.pop("source", None), a.pop("model", None), bool(a.pop("fetch", False))
    prompt = a.pop("prompt", "")
    params = {k: json.loads(v) if isinstance(v, str) and v[:1].isdigit() else v for k, v in a.items()}
    j = call("POST", "/v1/jobs", {"capability": capability, "prompt": prompt, "quality": quality, "source": source, "model": model, "fetch": fetch, "params": params})
    if "id" not in j:
        return j
    last = None
    while j["state"] in ("queued", "running", "waiting"):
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
