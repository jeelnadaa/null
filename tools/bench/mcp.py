"""Speaks MCP to null the way an agent does. python mcp.py <null.exe> [full]  (full also makes a picture, cuts it out and saves it)"""
import json, os, subprocess, sys
p = subprocess.Popen([os.path.abspath(sys.argv[1]), "mcp", "--agent", "test-agent"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
n = 0
def send(m, params=None, notify=False):
    global n
    n += 1
    p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": m, **({} if notify else {"id": n}), **({"params": params} if params is not None else {})}) + "\n"); p.stdin.flush()
    if notify: return
    while True:
        r = json.loads(p.stdout.readline())
        if r.get("id") == n: return r
def use(name, **a):
    r = send("tools/call", {"name": name, "arguments": a})["result"]
    text = r["content"][0]["text"]
    return (json.loads(text) if not r.get("isError") else {"refused": text}), [c for c in r["content"] if c["type"] == "image"]
r = send("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "bench", "version": "1"}})["result"]
print(r["serverInfo"]["name"], r["serverInfo"]["version"], r["protocolVersion"]); send("notifications/initialized", notify=True)
print("tools:", ", ".join(t["name"] for t in send("tools/list", {})["result"]["tools"]))
print("ready:", [c["id"] for c in use("list_capabilities")[0]["capabilities"] if any(m["ready"] for m in c["models"])])
print("not its asset:", use("get_asset", id="nope")[0]); print("missing folder:", use("export_asset", ids=["nope"], folder="C:/nope")[0])
j = use("create", capability="image.generate", prompt="A red wooden toy train on a plain white table, product photograph", quality="draft")[0]; print("create:", {k: j.get(k) for k in ("id", "state", "status", "model")})
if len(sys.argv) > 2 and "id" in j:
    def finish(j):
        while True:
            j, pics = use("wait_for_job", id=j["id"], seconds=5)
            print("  ", j["state"], j.get("percent", ""), j.get("doing", ""), "previews", len(pics))
            if j["state"] not in ("queued", "running"): return j
    a = finish(j); b = finish(use("create", capability="image.cutout", source=a["asset"]["id"])[0]); print("made:", a["asset"]["path"], b["asset"]["how"])
p.stdin.close(); print("ended with", p.wait(15))
