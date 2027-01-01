#!/usr/bin/env python3
"""Pull SourceMod plugin updates (.smx) from the plugin update host, or from GitHub, into a server's plugins folder.

    plugin-pull.py --target <name> --plugins-dir <tf/addons/sourcemod/plugins> [--dry-run]
    plugin-pull.py --target <name> --plugins-dir <dir> --rollback       put back the files from before the last release
    plugin-pull.py --target <name> --plugins-dir <dir> --status         what the last pull did, loaded or still staged
    plugin-pull.py --target github --sources <file> --plugins-dir <dir> GitHub Releases of the titantf plugin repos

It reads <base>/plugins/<target>/manifest.json (written by game/scripts/plugin-upload.py), downloads every .smx
whose sha256 differs from the file on disk, checks size and sha256, and only when every changed file checked out
swaps them in (rename in the same folder, so SourceMod never sees half a file). SourceMod reloads a plugin whose
file changed at the next map change. The pull itself never changes the map, reloads or restarts the server; --say
(root, after each run) does `changelevel <same map>` when staged files wait and no human is on (plugin_load.py, #1170).
The replaced files are kept in <backup-dir>/<UTC time>/ (newest --keep runs). Files that are not in the manifest
are never touched or deleted. Run it as the owner of the plugins folder (the tf2 user), never as root.
With --target github (plugin_github.py) each repo is one source: a source that fails is left out, the others go on.
A version that was rolled back is not taken again: its manifest sha256 is in <backup-dir>/held.json.
A github line that follows `stable` never goes back to an older release by itself (GitHub serves old copies of a file
that was just replaced): the release of each source is in <backup-dir>/installed.json. --rollback and a line with a
release tag still go back.
A titan release that sends an event the live site does not know yet waits until it does (plugin_events.py, #2033).
A swap or a rollback that was cut off (reboot, kill, full disk) is undone by the next run, from the previous files (#5031).
Nothing is pulled or reloaded in the minutes of a New Year show; --rollback always works (plugin_pause.py, #2770).
Exit: 0 ok (changed or not), 1 failed (nothing of that source swapped), 2 bad use or nothing published, 75 another pull runs.
"""
import argparse, datetime, fcntl, glob, hashlib, json, os, re, shutil, subprocess, sys, time, urllib.error, urllib.request

import plugin_events as events
import plugin_github as github
import plugin_load as load
import plugin_pause as pause

BASE = "https://plugins.titan.tf"
UA = "titan-plugin-pull/1"
TARGET_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
NAME_RE = re.compile(r"^[A-Za-z0-9._+-]{1,96}\.smx$")
# Where a plugin may go: plugins/<name>.smx, or the copy in plugins/disabled/ that map configs load by hand (#1144)
DEST_RE = re.compile(r"^(disabled/((slender|randomizer|mannvsmann|jump|deathrun|freakfortress)/)?)?[A-Za-z0-9._+-]{1,96}\.smx$")
# next to plugins/ (github): gamedata, translations, the language folders of titan's phrase files (#2055) and the goal
# files of the MvM challenges (#1551), and the lists titan's plugins read (#2590)
EXTRA_RE = re.compile(r"^((gamedata(/custom)?|translations)/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.txt"
                      r"|translations/[a-z]{2,3}(_[a-z])?/titan-[a-z0-9-]{1,60}\.phrases\.txt"
                      r"|configs/mvm-challenges/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.cfg"
                      r"|configs/(pets|sb_weapons)\.cfg|configs/(x10\.(default|vshff2)|x1000\.(mvm|pvp))\.txt"
                      r"|configs/titan/(precache\.default|content-defaults)\.txt"
                      r"|configs/titan/bootstrap\.default\.json|configs/titan/modes/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.ini)$")
# The boss files of Slender Fortress (#2726) and Freak Fortress (#5070). Slender Fortress loads every file of its
# folders, so a rollback takes a new one away again; titan-tf2loadout does so with its custom weapons (#886)
BOSS_RE = re.compile(r"^(configs/sf2/([A-Za-z0-9][A-Za-z0-9._-]{0,63}/){0,5}[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.cfg"
                     r"|configs/freak_fortress_2/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.cfg"
                     r"|data/freak_fortress_2/(characters|loadout|modifiers)\.cfg"
                     r"|configs/titan/custom-weapons/[a-z]{3,8}/[a-z0-9][a-z0-9-]{0,29}\.txt)$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
MAX_FILE = 32 * 1024 * 1024
MAX_MANIFEST = 1024 * 1024


def log(*a):
    print(*a, flush=True)


def get(url, limit, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"{url}: larger than {limit} bytes")
    return data


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_manifest(base, target, timeout):
    raw = get(f"{base}/plugins/{target}/manifest.json", MAX_MANIFEST, timeout)
    m = json.loads(raw)
    if m.get("schema") != 1 or m.get("target") != target or not isinstance(m.get("files"), list):
        raise ValueError("manifest: wrong schema or target")
    seen = set()
    for f in m["files"]:
        n, s, z = f.get("name"), f.get("sha256"), f.get("size")
        if not (isinstance(n, str) and NAME_RE.match(n) and isinstance(s, str) and SHA_RE.match(s)
                and isinstance(z, int) and 0 < z <= MAX_FILE) or n in seen:
            raise ValueError(f"manifest: bad entry {str(n)[:100]!r}")
        f["url"] = f"{base}/plugins/{target}/files/{s}/{n}"
        seen.add(n)
    return {"key": target, "version": m.get("version", "?"), "sha": hashlib.sha256(raw).hexdigest(), "files": m["files"]}


def read_json(path):
    try:
        with open(path) as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return {}


def write_json(path, data):
    with open(path + ".part", "w") as f:
        json.dump(data, f, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(path + ".part", path)


def put(data, dest, now=True):
    """now: on the disk before this returns. A download leaves that to on_disk(), once for all its files."""
    with open(dest, "wb") as out:
        out.write(data)
        if now:
            out.flush()
            os.fsync(out.fileno())
    os.chmod(dest, 0o644)


def on_disk(*folders):
    """Everything written so far, in one go. A wait per file (70 to 100 in a release) kept the disk's journal busy for up
    to a minute, and the game waits for that journal when it saves to its own database (#2834)."""
    subprocess.run(["sync", "-f", *folders], check=True)


def runs(backup_dir):
    """The folder of every pull that still has one, oldest first."""
    names = os.listdir(backup_dir) if os.path.isdir(backup_dir) else []
    return [os.path.join(backup_dir, d) for d in sorted(names) if re.match(r"^\d{8}T\d{6}Z$", d)]


def prune(backup_dir, keep):
    for run in runs(backup_dir)[:-keep] if keep > 0 else runs(backup_dir):
        try:
            drop(run)
        except OSError as e:
            log(f"{run} stays for now: {e}")


def drop(run):
    """Deletes the kept files of a pull, its record first: with it but without the files, a rollback turns plugins off."""
    if os.path.isfile(os.path.join(run, "pull.json")):
        os.unlink(os.path.join(run, "pull.json"))
    shutil.rmtree(run)


def dest_of(a, name):
    """plugins/<name>.smx, plugins/disabled/<name>.smx, or a file of EXTRA_RE or BOSS_RE next to plugins/."""
    if EXTRA_RE.match(name) or BOSS_RE.match(name):
        return os.path.join(os.path.dirname(a.plugins_dir), name)
    if not DEST_RE.match(name):
        raise ValueError(f"bad file name {name[:100]!r}")
    return os.path.join(a.plugins_dir, name)


def part_of(a, name):
    dest = dest_of(a, name)
    return os.path.join(os.path.dirname(dest), f".plugin-pull.{os.path.basename(dest)}.part")


def changed(a, m):
    todo = []
    for f in m["files"]:
        dest = dest_of(a, f["name"])
        if not (os.path.isfile(dest) and os.path.getsize(dest) == f["size"] and sha256_file(dest) == f["sha256"]):
            todo.append(f)
    log(f"{m['key']} {m['version']}: {len(todo)} changed, {len(m['files']) - len(todo)} unchanged")
    return todo


def download(a, todo, fetch):
    """Every file of one source next to its target, checked. Nothing stays behind when one fails."""
    parts = []
    try:
        for f in todo:
            part = part_of(a, f["name"])
            t1 = time.monotonic()
            data = f["get"]() if "get" in f else fetch(f["url"], MAX_FILE, a.timeout)
            if len(data) != f["size"] or hashlib.sha256(data).hexdigest() != f["sha256"]:
                raise ValueError(f"{f['name']}: size or sha256 does not match the manifest")
            parts.append((f, part))
            os.makedirs(os.path.dirname(part), exist_ok=True)  # the folder of a new language or boss pack
            put(data, part, now=False)
            log(f"  fetched {f['name']} {f['size']} bytes in {time.monotonic() - t1:.3f}s, sha256 ok")
    except Exception:
        for _, p in parts:
            if os.path.exists(p):
                os.unlink(p)
        raise
    return parts


def swap(a, parts, manifests, installed):
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    run = os.path.join(a.backup_dir, stamp)
    os.makedirs(run, mode=0o755, exist_ok=True)
    replaced = [f["name"] for f, _ in parts if os.path.isfile(dest_of(a, f["name"]))]
    for name in replaced:  # keep every previous file and the record first, so a cut-off swap can be rolled back
        os.makedirs(os.path.dirname(os.path.join(run, name)), exist_ok=True)
        shutil.copy2(dest_of(a, name), os.path.join(run, name))
    on_disk(run, a.plugins_dir)  # the new files too: after a power cut undo() needs all of it
    info = {
        "target": a.target, "version": ", ".join(f"{m['key']} {m['version']}" for m in manifests), "time": stamp,
        "manifests": {m["key"]: m["sha"] for m in manifests}, "staged": [f["name"] for f, _ in parts], "replaced": replaced,
        "previous": {m["key"]: installed.get(m["key"]) for m in manifests if "follows" in m}}  # for put_back()
    write_json(os.path.join(run, "pull.json"), {**info, "unfinished": True})
    record(a, installed, {m["key"]: m["version"] for m in manifests if "follows" in m})
    # gamedata, translations, goal and boss files first: a plugin that loads at the map change finds them in place
    for f, part in sorted(parts, key=lambda p: p[0]["name"].endswith(".smx")):
        os.replace(part, dest_of(a, f["name"]))
        log(f"  staged {f['name']} for the next map change")
    # when the last file was in place: a map that started before this can have the old plugins (plugin_load.py)
    write_json(os.path.join(run, "pull.json"), {**info, "swapped": int(time.time())})
    prune(a.backup_dir, a.keep)
    # for --say (root, after this run): the chat warning of this run
    write_json(os.path.join(a.backup_dir, "announce.json"), {"run": stamp, "version": ", ".join(m["version"] for m in manifests)})
    log(f"{len(parts)} staged, previous files in {run}")


def record(a, installed, new):
    """Writes the release tag per GitHub source into installed.json (None: forget it), only when something changes."""
    after = {k: v for k, v in {**installed, **new}.items() if v}
    if after != installed:
        write_json(os.path.join(a.backup_dir, "installed.json"), after)
        installed.clear()
        installed.update(after)


def read_installed(a):
    """{source: release tag}. No file, or one that cannot be read: no record, so the next release is taken as it is."""
    data = read_json(os.path.join(a.backup_dir, "installed.json"))
    return {k: v for k, v in data.items() if isinstance(v, str) and v} if isinstance(data, dict) else {}


def stage(a, sources, fetch, delay=0):
    """sources: (name, function that returns its manifest). Downloads and checks all of them, then swaps once."""
    held, seen_path = read_json(os.path.join(a.backup_dir, "held.json")), os.path.join(a.backup_dir, "seen.json")
    seen, parts, manifests, code, installed = read_json(seen_path), [], [], 0, read_installed(a)
    for name, load in sources:
        try:
            m = load()
            if m["sha"] in held.get(m["key"], []):
                log(f"{m['key']} {m['version']}: rolled back here before, not taken again (held.json)")
                continue
            had = installed.get(m["key"])
            if had and m.get("follows") and github.older(m["version"], had):
                log(f"{m['key']} {m['version']}: older than {had} installed here, not taken")
                continue
            todo = changed(a, m)
            if "verify" in m and (todo or had != m["version"]):  # before it is swapped in or recorded
                m["verify"]()
                log("  attestation ok" if not m["pinned"] else "  pinned sha256 ok")
            left = github.wait(seen, m["key"], m["sha"], delay) if todo and delay and not m["pinned"] else 0
            early = events.unknown(m, os.path.dirname(a.plugins_dir), a.timeout) if todo and not left and not m.get("pinned") else []
            if left:
                log(f"  new here, waits another {left // 60 + 1} min")
            elif early:
                log(f"  waits: the live site does not know {', '.join(early[:10])} yet")
            elif a.dry_run:
                for f in todo:
                    log(f"  would stage {f['name']} ({f['size']} bytes)")
            elif todo:
                parts += download(a, todo, fetch)
                manifests.append(m)
                if m.get("notes"):
                    log(f"  not updated by this, setup.sh does: {', '.join(m['notes'][:10])}")
            elif "follows" in m:  # every file is there already
                record(a, installed, {m["key"]: m["version"]})
        except urllib.error.HTTPError as e:
            log(f"{name}: HTTP {e.code}" + (" (nothing published)" if e.code == 404 else "") + ", nothing swapped")
            code = code or (2 if e.code == 404 else 1)
        except Exception as e:  # noqa: BLE001
            log(f"FAILED {name}, nothing swapped: {type(e).__name__}: {e}")
            code = 1
    if delay and not a.dry_run:
        write_json(seen_path, seen)
    if parts:
        swap(a, parts, manifests, installed)
    return code


def pull(a):
    sm = os.path.dirname(a.plugins_dir)
    for d in (a.plugins_dir, os.path.join(a.plugins_dir, "disabled"),
              *(os.path.join(a.plugins_dir, "disabled", mode) for mode in github.MODES), os.path.join(sm, "gamedata"), os.path.join(sm, "gamedata", "custom"),
              os.path.join(sm, "translations"), *glob.glob(os.path.join(sm, "translations", "*", "")),
              os.path.join(sm, github.GOALS), *(d for top in (*github.BOSSES, github.CUSTOM) for d, _, _ in os.walk(os.path.join(sm, top)))):  # left by a killed run
        for name in os.listdir(d) if os.path.isdir(d) else []:
            if name.startswith(".plugin-pull.") and name.endswith(".part"):
                os.unlink(os.path.join(d, name))
    if not a.dry_run:
        undo(a)
    if a.target != "github":
        return stage(a, [(f"manifest for {a.target}", lambda: load_manifest(a.base_url, a.target, a.timeout))], get)
    try:
        on, delay, sources = github.read_sources(a.sources)
    except (OSError, ValueError) as e:
        log(f"bad --sources: {e}")
        return 2
    if not on:
        log(f"GitHub updates are off ({a.sources})")
        return 0
    return stage(a, [(f"github/{s[0]}", lambda s=s: github.load(s, sources, a.plugins_dir, a.timeout)) for s in sources],
                 github.get, delay)


def recorded(backup_dir):
    """Every pull that can be undone, the newest first."""
    return [run for run in reversed(runs(backup_dir)) if os.path.isfile(os.path.join(run, "pull.json"))]


def last_run(backup_dir):
    return next(iter(recorded(backup_dir)), None)


def undo(a):
    """After a run that was cut off: a folder without its record swapped nothing and goes away, an unfinished swap or
    rollback goes back to the previous files. The release is then taken again as a whole, or stays away when it has to
    wait or was rolled back: never old and new plugins together, and one pull to roll back (#5031)."""
    for run in runs(a.backup_dir):
        if not os.path.isfile(os.path.join(run, "pull.json")):
            shutil.rmtree(run)
            log(f"removed {run}: that pull was cut off before it swapped a file")
    for run in recorded(a.backup_dir):  # more than one after a rollback of a release that came in parts
        info = read_json(os.path.join(run, "pull.json"))
        if not info.get("unfinished"):
            break
        log(f"the pull or rollback of {info.get('time')} ({info.get('version')}) was cut off, undone:")
        put_back(a, run, info)


def last_release(backup_dir):
    """The last pull, and the ones right before it that took a part of the same release, the newest first. A release comes
    in parts when a file of it was changed here later, or when a new version of this script takes more of its files."""
    todo = []
    for run in recorded(backup_dir):
        with open(os.path.join(run, "pull.json")) as f:
            info = json.load(f)
        if todo and not info.get("manifests", {}).items() & todo[-1][1].get("manifests", {}).items():
            break
        todo.append((run, info))
    return todo


def rollback(a):
    todo = last_release(a.backup_dir)
    if not todo:
        log("no pull to roll back")
        return 1
    held_path = os.path.join(a.backup_dir, "held.json")
    held = read_json(held_path)
    for _, info in todo:
        for key, sha in info.get("manifests", {}).items():
            held[key] = [s for s in held.get(key, []) if s != sha][-19:] + [sha]
    write_json(held_path, held)  # first, or the timer would pull the same version again
    for run, info in reversed(todo):  # the newest last: undo() starts there, so it does all of them or none
        write_json(os.path.join(run, "pull.json"), {**info, "unfinished": True})
    for run, info in todo:
        put_back(a, run, info)
        log(f"rolled back the pull of {info.get('time')} ({info.get('version')})")
    return 0


def put_back(a, run, info):
    """The files and the record from before that pull. Can run again when it was cut off itself."""
    # what was installed before that pull; a pull made before this record existed: forget it, the next release is taken
    record(a, read_installed(a), info.get("previous") or dict.fromkeys(info.get("manifests", {})))
    for name in info.get("staged", []):
        if not (DEST_RE.match(name) or EXTRA_RE.match(name) or BOSS_RE.match(name)):
            continue
        dest, old = dest_of(a, name), os.path.join(run, name)
        if os.path.isfile(old):
            tmp = part_of(a, name)
            with open(old, "rb") as f:
                put(f.read(), tmp)  # a new file time: SourceMod reloads only a file that is newer than the loaded one
            os.replace(tmp, dest)
            log(f"  put back {name} (takes effect at the next map change)")
        elif BOSS_RE.match(name):
            if os.path.isfile(dest):
                os.unlink(dest)
            log(f"  {name} was new in that pull: removed")
        elif EXTRA_RE.match(name):
            log(f"  {name} was new in that pull: left in place (no plugin of the old version reads it)")
        elif os.path.isfile(dest) and NAME_RE.match(name):
            os.makedirs(os.path.join(a.plugins_dir, "disabled"), exist_ok=True)
            os.replace(dest, os.path.join(a.plugins_dir, "disabled", name))
            log(f"  {name} was new in that pull: moved to plugins/disabled")
    drop(run)


def announced(a):
    """Version text of the pull that staged files in this run (announce.json, which the tf2 user writes), once, or None.
    Only that text is read, and no other character than A-Z a-z 0-9 space . , _ - is let through."""
    path = os.path.join(a.backup_dir, "announce.json")
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        return None
    try:
        with os.fdopen(fd) as f:
            info = json.loads(f.read(4096))
    except ValueError:
        info = {}
    os.unlink(path)
    run = last_run(a.backup_dir)
    if not run or not isinstance(info, dict) or info.get("run") != os.path.basename(run):
        log("announce.json does not belong to the last pull: no warning")
        return None
    return re.sub(r"[^A-Za-z0-9 .,_-]", "", str(info.get("version", "")))[:80] or "new"


def say(a):
    """--say <console pipe>, as root (the pipe is root's) after every pull run: staged updates load at once on an empty
    server, else one chat warning per map (plugin_load.py, #1170)."""
    try:
        return load.after_pull(a, announced(a), lambda: load.humans(a.game_port))
    except OSError as e:
        log(f"--say: {type(e).__name__}: {e}")
        return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--target", required=True)
    p.add_argument("--plugins-dir", required=True)
    p.add_argument("--backup-dir", help="default: <plugins-dir>/../plugin-pull-backup")
    p.add_argument("--base-url", default=os.environ.get("PLUGIN_PULL_BASE", BASE))
    p.add_argument("--sources", default=os.environ.get("PLUGIN_SOURCES"), help="sources file for --target github")
    p.add_argument("--keep", type=int, default=5)
    p.add_argument("--timeout", type=int, default=30)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--rollback", action="store_true")
    g.add_argument("--status", action="store_true")
    g.add_argument("--say", metavar="PIPE", help="as root, after a pull: load staged updates on an empty server, else warn "
                   "in chat once per map, through the srcds console pipe")
    p.add_argument("--state-dir", default="/var/lib/plugin-pull", help="root's state for --say")
    p.add_argument("--game-port", type=int, default=int(os.environ.get("PLUGIN_GAME_PORT") or 27015),
                   help="game port for the player count of --say (default PLUGIN_GAME_PORT or 27015)")
    a = p.parse_args()
    a.base_url = a.base_url.rstrip("/")
    if not TARGET_RE.match(a.target) or not a.base_url.startswith("https://"):
        log("bad --target or --base-url (https only)")
        return 2
    if a.target == "github" and not a.sources:
        log("--target github needs --sources <file>")
        return 2
    a.plugins_dir = os.path.realpath(a.plugins_dir)
    if not os.path.isdir(a.plugins_dir):
        log(f"no such folder: {a.plugins_dir}")
        return 2
    a.backup_dir = os.path.realpath(a.backup_dir or os.path.join(a.plugins_dir, "..", "plugin-pull-backup"))
    wait = None if a.rollback or a.status or a.dry_run else pause.held()
    if a.say:
        if wait:  # announce.json stays for the first run after the show
            log(wait)
            return 0
        return say(a) if a.say.startswith("/") else 2
    if os.geteuid() == 0:
        log("refusing to run as root: run it as the owner of the plugins folder (sudo -u tf2 ...)")
        return 2
    if a.backup_dir == a.plugins_dir or a.backup_dir.startswith(a.plugins_dir + os.sep):
        log("--backup-dir must be outside the plugins folder (SourceMod would load the backups)")
        return 2
    os.makedirs(a.backup_dir, mode=0o755, exist_ok=True)
    if a.status:
        run = last_run(a.backup_dir)
        log(open(os.path.join(run, "pull.json")).read() if run else "no pull yet")
        log(load.status(a))
        return 0
    if wait:
        log(wait)
        return 0
    lock = open(os.path.join(a.backup_dir, ".lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        log("another pull runs")
        return 75
    return rollback(a) if a.rollback else pull(a)


if __name__ == "__main__":
    sys.exit(main())
