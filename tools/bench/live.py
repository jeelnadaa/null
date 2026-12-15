"""The null that is running now: the one whose note answers. Skips notes left by cores that have stopped."""
import glob, json, os, urllib.error, urllib.request

def find():
    # NULL_PORT chooses between several running cores, for example a test core beside the real app
    want = os.environ.get("NULL_PORT")
    for f in sorted(glob.glob(os.path.expanduser("~/.null/running-*.json")), key=os.path.getmtime, reverse=True):
        r = json.load(open(f))
        if want and str(r["port"]) != want:
            continue
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{r['port']}/v1/system", timeout=2)
        except urllib.error.HTTPError as e:
            if e.code == 401:
                return f"http://127.0.0.1:{r['port']}", r["key"]
        except OSError:
            continue
    raise SystemExit("null is not running")
