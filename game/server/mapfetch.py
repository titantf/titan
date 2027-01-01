#!/usr/bin/env python3
"""titan map fetcher: puts a FastDL map on this game server only when it is needed.

The FastDL (https://zeus.titan.tf/tf/maps/) holds thousands of maps, far more than a game
server's disk, so a server keeps only the maps of its rotation plus the ones players asked for,
under a disk cap, and drops the least recently played ones when it needs room.

  mapfetch.py serve                 HTTP helper on 127.0.0.1 (titan-mapfetch.service), used by the
                                    titan-mapfetch SourceMod plugin:
                                      GET /ensure?map=NAME   fetch NAME if missing (blocks until done)
                                      GET /played?map=NAME   NAME just started (eviction order,
                                                             and its missing nav)
                                      GET /status            cap, usage, managed maps (JSON)
  mapfetch.py ensure NAME...        fetch maps now (exit 0 all present, 1 one failed)
  mapfetch.py rotation              fetch every missing map of the mapcycle (setup.sh runs this)
  mapfetch.py evict                 enforce the cap now
  mapfetch.py status                print the state

Rules (what is checked, the cap, the free-space floors, what is never deleted): game/server/README.md,
"Maps on demand". In short: only maps this tool downloaded are ever deleted, never a rotation or
campaign map (TITAN_MAP_KEEP), and a half or bad file never lands in maps/.

Config: /etc/titan/server.env (KEY=VALUE, written by setup.sh), environment overrides it.
Stdlib only (python3 on Ubuntu 22.04+).
"""
import bz2
import contextlib
import fnmatch
import hashlib
import http.server
import json
import os
import re
import shutil
import socketserver
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mapcheck import check_bsp, nav_bsp_size  # noqa: E402

ENV_FILE = "/etc/titan/server.env"


def load_env():
    cfg = {}
    try:
        with open(ENV_FILE, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                cfg[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    for k in list(os.environ):
        if k.startswith("TITAN_"):
            cfg[k] = os.environ[k]
    return cfg


CFG = load_env()
TF = CFG.get("TITAN_TF_DIR", "/srv/tf2/server/tf")
MAPS = os.path.join(TF, "maps")
FASTDL = CFG.get("TITAN_FASTDL_MAPS", "https://zeus.titan.tf/tf/maps/").rstrip("/") + "/"
MAPCYCLE = CFG.get("TITAN_MAPCYCLE_FILE", os.path.join(TF, "cfg", "mapcycle.txt"))
STATE = CFG.get("TITAN_MAPFETCH_STATE", "/srv/titan/state/maps.json")
CAP = int(float(CFG.get("TITAN_MAP_CAP_GB", "15")) * 1024**3)
MIN_FREE_PCT = float(CFG.get("TITAN_MIN_FREE_PCT", "20"))
ROTATION_MIN_FREE_PCT = min(MIN_FREE_PCT, float(CFG.get("TITAN_ROTATION_MIN_FREE_PCT", "10")))  # #1273
KEEP = CFG.get("TITAN_MAP_KEEP", "mvm_ma_*").split()  # name patterns never evicted: the Machine Attacks campaign
MAX_BZ2 = int(float(CFG.get("TITAN_MAP_MAX_MB", "600")) * 1024**2)  # one map, compressed
MAX_BSP = int(float(CFG.get("TITAN_MAP_MAX_BSP_MB", "2048")) * 1024**2)  # one map, decompressed
MAX_NAV = int(float(CFG.get("TITAN_NAV_MAX_MB", "128")) * 1024**2)  # one nav, compressed or not
NAV_RETRY = int(CFG.get("TITAN_NAV_RETRY_S", "86400"))  # ask again for a nav FastDL did not have
PORT = int(CFG.get("TITAN_MAPFETCH_PORT", "27080"))
# The zeus WAF lets game clients through by user agent; we fetch what a client would fetch.
UA = "Half-Life 2"
NAME_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.\-]{0,62}$")

LOCK = threading.Lock()  # one download / eviction at a time
STATE_LOCK = threading.Lock()


def log(msg):
    sys.stderr.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
    sys.stderr.flush()


def valid_name(name):
    return bool(NAME_RE.match(name)) and ".." not in name and not name.lower().endswith(".bsp")


# ---------------------------------------------------------------- state
def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            st = json.load(f)
    except (FileNotFoundError, ValueError):
        st = {}
    st.setdefault("maps", {})
    st.setdefault("navs", {})
    st.setdefault("current", "")
    st.setdefault("next", "")
    return st


def save_state(st):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(STATE), prefix=".maps.")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(st, f, indent=1, sort_keys=True)
    os.replace(tmp, STATE)


def rotation():
    out = []
    with contextlib.suppress(FileNotFoundError), open(MAPCYCLE, encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.split("//", 1)[0].strip()
            if line and valid_name(line):
                out.append(line)
    return out


def bsp_path(name, ext=".bsp"):  # maps/<name><ext>; ValueError if it leaves maps/ (valid_name's 2nd layer)
    root, path = os.path.normpath(MAPS), os.path.normpath(os.path.join(MAPS, name + ext))
    if not path.startswith(root + os.sep):
        raise ValueError(f"{name + ext!r} is outside {root}")
    return path


def nav_path(name):
    return bsp_path(name, ".nav")


def map_files(st, name):
    """A managed map's files: its BSP plus the nav this tool downloaded for it (counted, deleted with it)."""
    own_nav = st["navs"].get(name, {}).get("status") == "fetched"
    return [bsp_path(name)] + ([nav_path(name)] if own_nav else [])


def map_bytes(st, name):
    return sum(os.path.getsize(p) for p in map_files(st, name) if os.path.exists(p))


def discard(*paths):
    for p in filter(None, paths):
        with contextlib.suppress(FileNotFoundError):
            os.remove(p)


def managed_bytes(st):
    total = 0
    for name in list(st["maps"]):
        if os.path.exists(bsp_path(name)):
            total += map_bytes(st, name)
        else:
            del st["maps"][name]  # gone (removed by hand): forget it
    return total


def disk_ok_after(extra, floor_pct=MIN_FREE_PCT):
    du = shutil.disk_usage(MAPS)
    return du.free - extra >= du.total * floor_pct / 100.0


# ---------------------------------------------------------------- eviction
def essential(name, cycle=None):
    """A map the server must have: in its mapcycle, or a campaign map (TITAN_MAP_KEEP)."""
    return name in (rotation() if cycle is None else cycle) or any(fnmatch.fnmatchcase(name, p) for p in KEEP)


def protected(st):
    keep = set(rotation())
    keep.update(m for m in st["maps"] if essential(m, keep))
    for k in ("current", "next"):
        if st.get(k):
            keep.add(st[k])
    return keep


def remove_map(st, name):
    """Delete a managed map and the nav this tool downloaded for it. Return the bytes freed."""
    size = map_bytes(st, name)
    discard(*map_files(st, name))
    st["maps"].pop(name, None)
    st["navs"].pop(name, None)
    return size


def make_room(st, need, written=0, low_pct=None):
    """Evict least recently played managed maps until `need` more bytes fit. True when it fits.
    `written` of them are on the disk already (cap only). With low_pct (a rotation map), when MIN_FREE_PCT
    cannot be kept even with every evictable map gone, they all go and low_pct % free is enough."""
    keep = protected(st)
    disk_need = need - written
    def fits(pct=MIN_FREE_PCT):
        return managed_bytes(st) + need <= CAP and disk_ok_after(disk_need, pct)
    if fits():
        return True
    order = sorted((m for m in st["maps"] if m not in keep), key=lambda m: st["maps"][m].get("played", 0))
    # Would it fit even with every evictable map gone? If not, delete nothing.
    freeable = sum(map_bytes(st, m) for m in order)
    pct = MIN_FREE_PCT if disk_ok_after(disk_need - freeable) else low_pct
    if pct is None or managed_bytes(st) - freeable + need > CAP or not disk_ok_after(disk_need - freeable, pct):
        return False
    for name in order:
        if fits():
            break
        size = remove_map(st, name)
        log(f"evicted {name} ({size} bytes, least recently played)")
    if not fits() and fits(pct):
        log(f"a rotation or campaign map: the disk goes under the {MIN_FREE_PCT:g}% free floor, keeping {pct:g}%")
    return fits(pct)


def evict():
    with LOCK, STATE_LOCK:
        st = load_state()
        ok = make_room(st, 0)
        save_state(st)
        return ok


# ---------------------------------------------------------------- fetch
def download(url, max_bz2, max_out, suffix):
    """GET a bzip2 file from FastDL, check it and decompress it into a temp file in maps/.
    Return (status, detail, path, size, sha256). "ok" leaves the file at path for the caller to check
    and rename; not_found | too_big | no_space | bad_file | error leave nothing behind."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    bz_tmp = out_tmp = None
    try:
        try:
            resp = urllib.request.urlopen(req, timeout=30)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return "not_found", "not on FastDL", None, 0, ""
            return "error", f"FastDL answered {e.code}", None, 0, ""
        with resp:
            length = int(resp.headers.get("Content-Length") or 0)
            etag = (resp.headers.get("ETag") or "").strip('"').replace('W/', '').strip('"')
            if length > max_bz2:
                return "too_big", f"{length} bytes compressed", None, 0, ""
            fd, bz_tmp = tempfile.mkstemp(dir=MAPS, prefix=".fetch-", suffix=".bz2")
            md5 = hashlib.md5()
            got = 0
            with os.fdopen(fd, "wb") as out:
                while True:
                    chunk = resp.read(1 << 20)
                    if not chunk:
                        break
                    got += len(chunk)
                    if got > max_bz2:
                        return "too_big", "more than the per-file limit", None, 0, ""
                    md5.update(chunk)
                    out.write(chunk)
        if length and got != length:
            return "bad_file", f"download cut short ({got} of {length} bytes)", None, 0, ""
        if re.fullmatch(r"[0-9a-f]{32}", etag) and md5.hexdigest() != etag:
            return "bad_file", "MD5 does not match the FastDL ETag", None, 0, ""
        # decompress: bz2 checks the CRC of every block and of the stream; a cut file raises.
        # At most 1 MB comes out per call and the output is capped, so a small file that
        # expands to many GB (a bzip2 bomb) is stopped before it fills memory or the disk.
        du = shutil.disk_usage(MAPS)
        floor = du.total * min(MIN_FREE_PCT / 2.0, ROTATION_MIN_FREE_PCT) / 100.0  # half the floor, at most
        fd, out_tmp = tempfile.mkstemp(dir=MAPS, prefix=".fetch-", suffix=suffix)
        sha = hashlib.sha256()
        size = 0
        checked = 0
        dec = bz2.BZ2Decompressor()
        with open(bz_tmp, "rb") as src, os.fdopen(fd, "wb") as out:
            while not dec.eof:
                if dec.needs_input:
                    chunk = src.read(1 << 20)
                    if not chunk:
                        break
                else:
                    chunk = b""
                data = dec.decompress(chunk, max_length=1 << 20)
                size += len(data)
                if size > max_out:
                    return "too_big", f"more than {max_out} bytes decompressed", None, 0, ""
                if size - checked >= 64 << 20:
                    checked = size
                    if shutil.disk_usage(MAPS).free < floor:
                        return "no_space", "the disk would fill while decompressing", None, 0, ""
                sha.update(data)
                out.write(data)
        if not dec.eof:
            return "bad_file", "bzip2 stream ended early", None, 0, ""
        path, out_tmp = out_tmp, None
        return "ok", "", path, size, sha.hexdigest()
    except (EOFError, ValueError) as e:  # corrupt bzip2 data
        return "bad_file", str(e)[:200], None, 0, ""
    except (OSError, urllib.error.URLError) as e:
        return "error", str(e)[:200], None, 0, ""
    finally:
        discard(bz_tmp, out_tmp)


def ensure_nav(name):
    """Put <name>.nav next to a map that has none. Return present | fetched | skipped | a failure.

    Called with LOCK held. A failure never blocks the map itself: the map still loads, only
    bots and MvM robots need the mesh."""
    if os.path.exists(nav_path(name)):
        return "present"
    with STATE_LOCK:
        rec = load_state()["navs"].get(name, {})
    if rec.get("status") not in (None, "fetched") and time.time() - rec.get("at", 0) < NAV_RETRY:
        return "skipped"  # FastDL had none (or it was bad) a short while ago
    status, detail, tmp, size, _sha = download(FASTDL + urllib.parse.quote(name) + ".nav.bz2", MAX_NAV, MAX_NAV, ".nav")
    try:
        if status == "ok":
            bad, built_for = nav_bsp_size(tmp)
            if bad:
                status, detail = "bad_file", bad
            elif not disk_ok_after(0, ROTATION_MIN_FREE_PCT if essential(name) else MIN_FREE_PCT):  # tmp is on disk already
                status, detail = "no_space", f"{size} bytes would take the disk under the floor"
        with STATE_LOCK:
            st = load_state()
            if status == "ok":
                os.chmod(tmp, 0o644)
                os.replace(tmp, nav_path(name))
                tmp = None
                status = "fetched"
                bsp = os.path.getsize(bsp_path(name)) if os.path.exists(bsp_path(name)) else 0
                if built_for and bsp and built_for != bsp:  # the engine warns and loads it anyway
                    detail = f"built for a {built_for} byte BSP, this one has {bsp}"
            st["navs"][name] = {"status": status, "at": int(time.time()), "bytes": size if status == "fetched" else 0}
            save_state(st)
    finally:
        discard(tmp)
    log(f"nav {name}: {status} {detail}".rstrip())
    return status


def fetch(name):
    """Return (status, detail). status: present | fetched | not_found | bad_name | too_big |
    no_space | bad_file | error. A map on disk or just fetched also gets its nav (ensure_nav)."""
    if not valid_name(name):
        return "bad_name", "map names are letters, digits, _ . -"
    with LOCK:
        if os.path.exists(bsp_path(name)):
            ensure_nav(name)
            return "present", ""
        url, cap = FASTDL + urllib.parse.quote(name) + ".bsp.bz2", min(MAX_BSP, CAP)
        status, detail, bsp_tmp, size, sha = download(url, MAX_BZ2, cap, ".bsp")
        if status != "ok":
            return status, detail
        try:
            bad = check_bsp(bsp_tmp)
            if bad:
                return "bad_file", bad
            with STATE_LOCK:
                st = load_state()
                low = ROTATION_MIN_FREE_PCT if essential(name) else None  # bsp_tmp is on the disk already
                if not make_room(st, size, written=size, low_pct=low):
                    save_state(st)
                    return "no_space", f"{size} bytes do not fit under the cap or the {MIN_FREE_PCT if low is None else low:g}% free floor"
                os.chmod(bsp_tmp, 0o644)
                os.replace(bsp_tmp, bsp_path(name))
                bsp_tmp = None
                now = int(time.time())
                st["maps"][name] = {"bytes": size, "sha256": sha, "fetched": now, "played": now}
                st["navs"].pop(name, None)  # a new map: ask for its nav again
                save_state(st)
            log(f"fetched {name}: {size} bytes, sha256 {sha[:16]}")
        finally:
            discard(bsp_tmp)
        ensure_nav(name)
        return "fetched", str(size)


def played(name, nxt=""):
    if not valid_name(name):
        return
    with STATE_LOCK:
        st = load_state()
        st["current"] = name
        if nxt and valid_name(nxt):
            st["next"] = nxt
        if name in st["maps"]:
            st["maps"][name]["played"] = int(time.time())
        save_state(st)


def fetch_navs(*names):
    """Get the navigation mesh of maps that are on the disk already: nobody asks fetch() for those, so a map that
    came before its mesh was on FastDL kept its bots standing still (titantf/titan#2366)."""
    for name in names:
        if valid_name(name):
            with LOCK:
                if os.path.exists(bsp_path(name)):
                    ensure_nav(name)


def status():
    with STATE_LOCK:
        st = load_state()
        used = managed_bytes(st)
    du = shutil.disk_usage(MAPS)
    return {
        "cap_bytes": CAP, "managed_bytes": used, "min_free_pct": MIN_FREE_PCT,
        "rotation_min_free_pct": ROTATION_MIN_FREE_PCT, "keep": KEEP,
        "disk_free_pct": round(du.free * 100.0 / du.total, 1),
        "current": st["current"], "next": st["next"], "rotation": rotation(),
        "managed": {k: {"bytes": v["bytes"], "played": v.get("played", 0)} for k, v in sorted(st["maps"].items())},
        "navs": {k: v.get("status", "") for k, v in sorted(st["navs"].items())},
    }


# ---------------------------------------------------------------- server
class Handler(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        name = (q.get("map") or [""])[0]
        if u.path == "/ensure":
            st, detail = fetch(name)
            ok = st in ("present", "fetched")
            log(f"ensure {name!r}: {st} {detail}")
            self._send(200, {"ok": ok, "map": name, "status": st, "detail": detail})
        elif u.path == "/played":
            nxt = (q.get("next") or [""])[0]
            played(name, nxt)
            threading.Thread(target=fetch_navs, args=(nxt, name), daemon=True).start()  # the game does not wait for it
            self._send(200, {"ok": True})
        elif u.path == "/status":
            self._send(200, status())
        else:
            self._send(404, {"ok": False})

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def leave_root():
    """Started by hand as root: go on as the owner of maps/, or the game's own helper can't write our files (#2941)."""
    if not hasattr(os, "geteuid") or os.geteuid() != 0 or not os.path.isdir(MAPS):
        return
    owner = os.stat(MAPS)
    if owner.st_uid:
        os.setgroups([])
        os.setgid(owner.st_gid)
        os.setuid(owner.st_uid)


def main(argv):
    leave_root()
    cmd = argv[1] if len(argv) > 1 else "status"
    if cmd in ("serve", "evict"):  # what a download left that a stop cut off: no live one is an hour old
        with contextlib.suppress(OSError):
            for left in fnmatch.filter(os.listdir(MAPS), ".fetch-*"):
                if time.time() - os.path.getmtime(os.path.join(MAPS, left)) > 3600:
                    os.remove(os.path.join(MAPS, left))
    if cmd == "serve":
        os.makedirs(MAPS, exist_ok=True)
        log(f"serving on 127.0.0.1:{PORT}, maps {MAPS}, cap {CAP} bytes, keep {MIN_FREE_PCT}% free")
        Server(("127.0.0.1", PORT), Handler).serve_forever()
    elif cmd in ("ensure", "rotation"):
        rc = 0
        for name in argv[2:] if cmd == "ensure" else rotation():
            st, detail = fetch(name)
            print(f"{name}: {st} {detail}".rstrip())
            rc |= st not in ("present", "fetched")
        return rc
    elif cmd == "evict":
        return 0 if evict() else 1
    elif cmd == "status":
        print(json.dumps(status(), indent=1))
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
