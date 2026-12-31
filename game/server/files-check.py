#!/usr/bin/env python3
"""Tell staff when this server's files stay behind main (titantf/titan#3160).

    files-check.py [--dry-run]      --dry-run: print what differs now, tell nobody and save nothing

setup.sh and people put some files on a server that no updater carries: Attack on Teufort and a few plugins without a
release. A server left out of a round keeps the old ones, and nobody sees it. The missions and their upgrade lists follow
the live site (mission-pull.sh, #5310); this sees it when they do not.
titan-files-check.timer runs this once a day as root. It reads the public repository and this server's files, and
changes neither:

- missions, their map scripts, missions-pulled.txt, upgrade lists, soundscapes and the Memes vs Machines folder: main's git
  blob hashes (game/custom/mvm);
- Attack on Teufort, where it is loaded: the plugin and the missions in the release of plugins/aot/pin.env. A mission
  that both have is the release's (setup.sh installs it last), so either copy is right;
- the plugins in plugin-pins.txt, wherever they are installed.

A file has to differ for WAIT days before staff read it, so a change on main has time to reach the servers. They are
told again every AGAIN days while it stays. No answer from GitHub: nothing is compared, the next run tries again.
"""
import argparse, hashlib, io, json, os, re, subprocess, sys, time, urllib.request, zipfile

REPO = "titantf/titan"
API = "https://api.github.com/repos/" + REPO
RAW = "https://raw.githubusercontent.com/" + REPO + "/main/"
TF = "/srv/tf2/server/tf"
STATE = "/srv/titan/state/files-check.json"
ALERT = "/srv/titan/bin/staff-alert.py"
DAY = 86400
WAIT, AGAIN = 3 * DAY, 7 * DAY
MAX_JSON, MAX_ZIP = 8 * 1024 * 1024, 128 * 1024 * 1024
SM = "addons/sourcemod/"
MVM = "game/custom/mvm"
# a file of game/custom/mvm -> its folder in tf/. The order is setup.sh's: a later one goes over an earlier one.
PLACES = [
    (re.compile(r"^population/([^/]+\.pop)$"), "scripts/population/"),
    (re.compile(r"^population-community/([^/]+\.pop)$"), "scripts/population/"),
    (re.compile(r"^mission-vscripts/([^/]+\.nut)$"), "scripts/vscripts/"),
    (re.compile(r"^(missions-pulled\.txt)$"), SM + "configs/"),
    (re.compile(r"^scripts/(ma_pu/[^/]+\.txt)$"), "scripts/"),
    (re.compile(r"^scripts/(titan_upgrades/[^/]+\.txt)$"), "scripts/"),
    (re.compile(r"^scripts/(soundscapes_[^/]+\.txt)$"), "scripts/"),
    (re.compile(r"^potato-memes/(scripts/.+)$"), "custom/potato-memes/"),
]
SHA = re.compile(r"^[0-9a-f]{64}$")
PIN = re.compile(r"^([0-9a-f]{64}) ([A-Za-z0-9._-]+\.smx)$")
AOT_URL = re.compile(r"^https://github\.com/AttackonTeufort/AOT/releases/download/[A-Za-z0-9._/-]+\.zip$")


def get(url, limit):
    req = urllib.request.Request(url, headers={"User-Agent": "titan-files-check"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError("answer too large")
    return data


def read(path):
    try:
        with open(path, "rb") as f:
            return f.read()
    except (FileNotFoundError, IsADirectoryError, NotADirectoryError):
        return None


def blob(data):
    """The id git gives a file with this content."""
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def wanted_files(tree):
    """{path in tf/: git blob id} of main."""
    if tree.get("truncated") or not tree.get("tree"):
        raise ValueError("GitHub sent only a part of the file list")
    out = {}
    for pattern, folder in PLACES:
        for e in tree["tree"]:
            m = pattern.match(e["path"]) if e["type"] == "blob" else None
            if m:
                out[folder + m.group(1)] = e["sha"]
    if not any(p.endswith(".pop") for p in out):
        raise ValueError("no missions in GitHub's file list")
    return out


def pins(text):
    return {m.group(2): m.group(1) for m in map(PIN.match, text.splitlines()) if m}


def aot_release(env, state):
    """{file name: sha256} of the release's plugin and missions. Downloaded once per release, then kept in the state."""
    values = dict(line.split("=", 1) for line in env.split() if "=" in line)
    url, digest = values.get("AOT_URL", ""), values.get("AOT_SHA256", "")
    if not (AOT_URL.match(url) and SHA.match(digest)):
        raise ValueError("bad pin.env")
    kept = state.get("aot", {})
    if kept.get("zip") != digest:
        data = get(url, MAX_ZIP)
        if sha(data) != digest:
            raise ValueError("the Attack on Teufort release is not the pinned file")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            files = {os.path.basename(n): sha(z.read(n)) for n in z.namelist()
                     if n.endswith(".pop") or os.path.basename(n) == "aot.smx"}
        if "aot.smx" not in files:
            raise ValueError("no aot.smx in the Attack on Teufort release")
        kept = {"files": files, "zip": digest}
        state["aot"] = kept
    return kept["files"]


def plugin_copies(plugins):
    """Every installed plugin file, without the archive of retired ones."""
    for folder, dirs, names in os.walk(plugins):
        dirs[:] = [d for d in dirs if d != "archive"]
        for n in names:
            if n.endswith(".smx"):
                yield n, os.path.join(folder, n)


def compare(tf, files, pinned, aot):
    """{path in tf/: "missing" or "old"}"""
    out = {}
    for path, want in files.items():
        data = read(os.path.join(tf, path))
        if data is None:
            out[path] = "missing"
        elif blob(data) != want and aot.get(os.path.basename(path)) != sha(data):
            out[path] = "old"
    for name, path in plugin_copies(os.path.join(tf, SM, "plugins")):
        if name in pinned and sha(read(path) or b"") != pinned[name]:
            out[os.path.relpath(path, tf).replace(os.sep, "/")] = "old"
    if aot and sha(read(os.path.join(tf, SM, "plugins/aot.smx")) or b"") != aot["aot.smx"]:
        out[SM + "plugins/aot.smx"] = "old"
    return out


def remember(state, differs, now):
    """The files that differ for WAIT days or longer. A file that is right again is forgotten."""
    since = state.get("since", {})
    state["since"] = {p: since.get(p, now) for p in differs}
    return sorted(p for p, t in state["since"].items() if now - t >= WAIT)


def count(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")


def message(late, differs):
    old = sum(differs[p] == "old" for p in late)
    parts = [count(old, "older file")] * (old > 0) + [count(len(late) - old, "missing file")] * (old < len(late))
    return (f"This server has {' and '.join(parts)}, seen for {WAIT // DAY} days or longer. Players can get an old "
            "mission or an old plugin here. Install the current files while nobody plays: HEALTH-CHECK.md, \"Files behind main\".")


def tell(late, differs):
    # plugins first: the message holds 12 lines
    names = sorted(late, key=lambda p: (not p.endswith(".smx"), p))
    log = [f"{differs[p]}: {p}" for p in names[:11 if len(names) > 12 else 12]]
    if len(names) > 12:
        log.append(f"and {len(names) - 11} more")
    done = subprocess.run([sys.executable, "-I", ALERT, "files", message(late, differs)], input="\n".join(log),
                          text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
    return done.returncode == 0


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            state = json.load(f)
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def save(path, state):
    with open(path + ".new", "w", encoding="utf-8") as f:
        json.dump(state, f)
    os.replace(path + ".new", path)


def run(tf, state_path, now, dry=False, tell=tell):
    state = load(state_path)
    files = wanted_files(json.loads(get(f"{API}/git/trees/main:{MVM}?recursive=1", MAX_JSON)))
    pinned = pins(get(RAW + "game/server/plugin-pins.txt", MAX_JSON).decode())
    aot = {}
    if os.path.exists(os.path.join(tf, SM, "plugins/aot.smx")):
        aot = aot_release(get(RAW + "game/server/plugins/aot/pin.env", MAX_JSON).decode(), state)
    differs = compare(tf, files, pinned, aot)
    if dry:
        for p in sorted(differs):
            print(f"{differs[p]}: {p}")
        print(f"{len(differs)} of {len(files)} files and the pinned plugins differ from main")
        return
    late = remember(state, differs, now)
    if not late:
        state.pop("told", None)
    elif now - state.get("told", 0) >= AGAIN and tell(late, differs):
        state["told"] = now
    save(state_path, state)
    print(f"{len(differs)} files differ from main, {len(late)} of them for {WAIT // DAY} days or longer")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    try:
        run(TF, STATE, int(time.time()), args.dry_run)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as e:
        print(f"not compared: {type(e).__name__} {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
