"""What plugin-pull.py --say does after every pull run (root, titantf/titan#1170): staged plugin updates load at once on
a server with no human players, and a server with players gets at most one chat warning per map.

- The map running now and when it started come from SourceMod's own log: logs/L<date>.log has a line
  `-------- Mapchange to <map> --------` at every map start. A pull (a <backup-dir>/<UTC time>/ folder) made at or after
  that start is staged but not loaded: SourceMod loads changed plugin files at the next map change. The folder has the
  time the swap began: when a map started before its last file was in place ("swapped" in pull.json), or within
  UPLOAD_SETTLE of that, nobody knows which plugins that map got, so the pull still counts as staged.
- Staged and no human players (players.py, the public server query): `changelevel <the same map>` through the console
  pipe, once the map has run SETTLE seconds and at most once per GAP. When the next map start shows up in the log it says
  `titan-plugin-pull: loaded N staged plugin updates on an empty server (...)`.
- Staged with players on (or the server does not answer): one `sm_say` warning per map, naming the newest staged update.
  Nothing reloads while humans are on.
- Plugins admins upload in the portal (plugin_uploads.py, #1749) count the same: <sm>/plugin-uploads/<UTC time>/.
- No map start in the log: as before #1170, one warning per pull that staged something, no reload.
State (root's own): <state-dir>/say-<hash of the plugins folder>.json. Files the tf2 user writes are read without
following symlinks and only for a count, a time and a map name that has to match MAP_RE.
"""
import calendar, hashlib, json, os, re, time

WARNING = "Plugin update {version} is ready: it installs at the next map change."
STAMP_RE = re.compile(r"^\d{8}T\d{6}Z$")
LOG_RE = re.compile(r"^L\d{8}\.log$")
MAPCHANGE_RE = re.compile(rb"^L (\d\d/\d\d/\d{4} - \d\d:\d\d:\d\d): -------- Mapchange to (.*) --------\r?$")
MAP_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}(/[A-Za-z0-9_][A-Za-z0-9_.-]{0,95})?$")  # also workshop/<name>.ugc<id>
SETTLE = 60  # seconds: a map younger than this may still be loading, no reload yet
LABEL_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._+-]{0,47}")  # an uploaded plugin's name, for the chat
GAP = 300  # seconds: at most one reload per 5 minutes; a reload that changed no map is given up after this
UPLOAD_SETTLE = 10  # seconds: a version counts as loaded when the map started this long after its swap (plugin_uploads.py too)
TAIL = 1 << 20  # bytes read from the end of each log file


wait = time.sleep  # the test replaces it


def log(*a):
    print(*a, flush=True)


def read_small(path, limit=1 << 16):
    """The JSON object in a file, never through a symlink and at most `limit` bytes; {} for anything else."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        return {}
    with os.fdopen(fd, "rb") as f:
        raw = f.read(limit + 1)
    try:
        data = json.loads(raw) if len(raw) <= limit else {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def write_json(path, data):
    with open(path + ".part", "w") as f:
        json.dump(data, f, indent=1)
    os.replace(path + ".part", path)


def map_start(sm_dir):
    """(start as epoch, map or None when the name looks wrong) of the map running now, or None when the last two
    SourceMod logs have no map start. The log has the server's local time, as time.mktime reads it."""
    logs = os.path.join(sm_dir, "logs")
    try:
        names = sorted((n for n in os.listdir(logs) if LOG_RE.match(n)), reverse=True)[:2]
    except OSError:
        return None
    for name in names:
        try:
            fd = os.open(os.path.join(logs, name), os.O_RDONLY | os.O_NOFOLLOW)
        except OSError:
            continue
        with os.fdopen(fd, "rb") as f:
            f.seek(max(0, os.fstat(f.fileno()).st_size - TAIL))
            lines = f.read(TAIL).split(b"\n")
        for line in reversed(lines):
            m = MAPCHANGE_RE.match(line)
            if not m:
                continue
            try:
                start = time.mktime(time.strptime(m.group(1).decode(), "%m/%d/%Y - %H:%M:%S"))
            except ValueError:
                continue
            mapname = m.group(2).decode("ascii", "replace")
            return start, mapname if MAP_RE.match(mapname) and ".." not in mapname else None
    return None


def staged_since(backup_dir, since):
    """(plugin files, pulls) swapped in at or after `since` (epoch), or too short before it: they load at the next map change."""
    try:
        runs = [d for d in os.listdir(backup_dir) if STAMP_RE.match(d)]
    except OSError:
        return 0, 0
    files, pulls = set(), 0
    for run in runs:
        try:
            began = calendar.timegm(time.strptime(run, "%Y%m%dT%H%M%SZ"))
        except ValueError:
            continue
        info = read_small(os.path.join(backup_dir, run, "pull.json"))
        swapped = info.get("swapped")
        if began < since and not (type(swapped) is int and swapped + UPLOAD_SETTLE > since):
            continue
        pulls += 1
        staged = info.get("staged")
        if isinstance(staged, list):
            files.update(n for n in staged if isinstance(n, str))
    return len(files), pulls


def last_swap(backup_dir):
    """When the files of the newest pull were all in place (epoch), 0 when its record does not say."""
    try:
        newest = max(d for d in os.listdir(backup_dir) if STAMP_RE.match(d))
    except (OSError, ValueError):
        return 0
    swapped = read_small(os.path.join(backup_dir, newest, "pull.json")).get("swapped")
    return swapped if type(swapped) is int else 0


def uploads_since(plugins_dir, since):
    """The same for plugins admins uploaded in the portal (plugin_uploads.py): (files, runs, name and epoch of the
    newest)."""
    folder = os.path.join(os.path.dirname(plugins_dir), "plugin-uploads")
    files, runs = staged_since(folder, since)
    if not runs:
        return 0, 0, None, 0
    newest = max(d for d in os.listdir(folder) if STAMP_RE.match(d))
    name = read_small(os.path.join(folder, newest, "pull.json")).get("version")
    name = name if isinstance(name, str) and LABEL_RE.fullmatch(name) else "new"
    return files, runs, name, calendar.timegm(time.strptime(newest, "%Y%m%dT%H%M%SZ"))


def humans(port):
    """Human players on this server (players.py next to this file), None when unknown."""
    try:
        import players
    except ImportError:
        return None
    return players.humans(None, port)


def console(pipe, line, what):
    """One line into the srcds console pipe. False when nobody reads it (server not running)."""
    try:
        fd = os.open(pipe, os.O_WRONLY | os.O_NONBLOCK)
        try:
            os.write(fd, (line + "\n").encode())
        finally:
            os.close(fd)
    except OSError as e:
        log(f"no {what} (server not running?): {e}")
        return False
    return True


def warn(a, version):
    line = "sm_say " + WARNING.format(version=version)
    if console(a.say, line, "chat warning"):
        log("chat: " + line)
        return True
    return False


def status(a):
    """For plugin-pull.py --status: staged but not loaded yet, or all loaded."""
    cur = map_start(os.path.dirname(a.plugins_dir))
    if not cur:
        return "loaded or not: unknown (no map start in the SourceMod logs)"
    files, pulls = staged_since(a.backup_dir, cur[0])
    more, runs, _, _ = uploads_since(a.plugins_dir, cur[0])
    files, pulls = files + more, pulls + runs
    since = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(cur[0]))
    if pulls:
        return f"staged, not loaded yet: {files} plugin files from {pulls} pulls since the map {cur[1]} started at {since}"
    return f"loaded: no pull since the map {cur[1]} started at {since}"


def after_pull(a, fresh, count_humans):
    """a: plugins_dir, backup_dir, state_dir, say (console pipe). fresh: version text of a pull that staged files in this
    run, or None. count_humans: function -> human players, or None when unknown."""
    os.makedirs(a.state_dir, mode=0o700, exist_ok=True)
    path = os.path.join(a.state_dir, "say-" + hashlib.sha256(a.plugins_dir.encode()).hexdigest()[:12] + ".json")
    st = read_small(path)
    if fresh:
        st["version"] = fresh
    version, now = st.get("version") or "new", time.time()
    cur = map_start(os.path.dirname(a.plugins_dir))
    reload = st.get("reload") if isinstance(st.get("reload"), dict) else None
    if reload and cur and cur[0] >= int(reload.get("time", now)):  # the log has whole seconds, a small map starts in one
        log(f"titan-plugin-pull: loaded {reload.get('files')} staged plugin updates on an empty server "
            f"({reload.get('version')}, map {cur[1]})")
        reload = None
    elif reload and now - reload.get("time", 0) > GAP:
        log(f"titan-plugin-pull: the reload of {reload.get('map')} changed no map in {GAP // 60} min, given up")
        reload = None
    if cur is None:
        if fresh:
            warn(a, version)
    elif reload:
        log(f"waiting for the reload of {reload.get('map')} to start")
    else:
        files, pulls = staged_since(a.backup_dir, cur[0])
        more, runs, name, newest = uploads_since(a.plugins_dir, cur[0])
        if runs and not pulls:
            version = name
        files, pulls = files + more, pulls + runs
        n = count_humans() if pulls else None
        rest = max(newest, last_swap(a.backup_dir)) + UPLOAD_SETTLE - now
        if n == 0 and 0 < rest <= UPLOAD_SETTLE:  # a map start right after the swap would not count as loaded
            wait(rest)
            n, now = count_humans(), time.time()
        if not pulls:
            pass
        elif n == 0:
            if now - cur[0] < SETTLE:
                log(f"no human players, the map started {int(now - cur[0])}s ago: reload at a later run")
            elif now - st.get("reloaded", 0) < GAP:
                log(f"no human players, reloaded less than {GAP // 60} min ago: {files} staged files wait")
            elif not cur[1]:
                log("no human players, but the map name in the SourceMod log looks wrong: no reload")
            elif console(a.say, f"changelevel {cur[1]}", "reload"):
                reload = {"time": now, "files": files, "version": version, "map": cur[1]}
                st["reloaded"] = now
                log(f"titan-plugin-pull: no human players, changelevel {cur[1]} to load {files} staged plugin updates "
                    f"({version})")
        elif st.get("warned") == cur[0]:
            if fresh:
                log(f"chat warning already given on this map: {version} installs at the next map change")
        elif warn(a, version):
            st["warned"] = cur[0]
    st["reload"] = reload
    write_json(path, st)
    return 0
