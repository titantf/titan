#!/usr/bin/env python3
"""StAC watch: tells staff when the anti-cheat is really off (titantf/titan#995) or detects a player (#2911).

    stac-watch.py            follow the titan-tf2 journal and StAC's own log (the titan-stac-watch service, as root)

StAC prints "StAC version [x] unloaded" whenever it stops: at a server shutdown, when SourceMod reloads it
at a map change, and when it really goes away (sv_cheats on, sm plugins unload, a crash in the plugin).
Only the last one leaves a server without anti-cheat, so this alerts when
  - StAC unloaded and was not loaded again within GRACE seconds while the server kept running, or
  - titan-lock logged "StAC is not running: loading it again" (StAC was off until titan-lock loaded it), or
  - titan-lock logged "StAC still does not run" after that (titantf/titan#6449),
and once more when StAC is back after an "off" alert. StAC says "loaded" before it looks for its gamedata, which
can still stop it, so "back" and "loaded again" wait SETTLE seconds for titan-lock to say otherwise.
A shutdown or restart of titan-tf2 inside the grace time is not an alert. Each alert carries the few log lines before
the unload, which name the cause.
staff-alert.py next to this file sends them, as for tf2-update.sh (titantf/titan#1339), again every RETRY while
nobody can be told. Alerts also go to the journal (titan-stac-watch).

StAC writes what it detects to logs/stac/stac_*.log and does nothing else (cfg/stac.cfg). What one player did is
put together and sent with staff-alert.py too: DELAY after their first detection, then every REPEAT while there
is more. The API groups it and keeps it for staff. The journal names no player.
What could not be sent yet waits in KEPT for the next start, written every SAVE and when this service stops.
"""
import json, os, re, signal, socket, stat, subprocess, sys, time
from collections import deque, namedtuple

GRACE = 30.0          # a reload at map change loads StAC again within about 1 s; a restart stops the unit within 15 s
SETTLE = 120.0        # titan-lock looks 10 s after a map's configs, and again 5 s after it loaded StAC
REMIND = 86400.0      # StAC stays off: the next alert about it
QUIET = 600.0         # at most one alert of a kind per 10 min, so a loop cannot flood the staff channel
SENDER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "staff-alert.py")
UNLOAD = re.compile(r"StAC version \[[^\]]*\] unloaded")
LOAD = re.compile(r"StAC version \[[^\]]*\] loaded")
RELOADED = "StAC is not running: loading it again"
STILL_OFF = "StAC still does not run"
STOP = re.compile(r"^(Stopping|Stopped) titan TF2|titan-tf2\.service: (Main process exited|Deactivated|Failed)")
NOISE = re.compile(r"umc-|DEBUG|^CPU |^map +:|SoundEmitter|breakpad|interfacemap\.cpp|^\s*$")

KEPT = "/var/lib/titan-stac-watch/waiting.json"    # the unit's StateDirectory, for root only: a report names a player
LOGS = "/srv/tf2/server/tf/addons/sourcemod/logs/stac"
LOOK = 5.0            # seconds between two looks at StAC's log
SAVE = 60.0           # seconds between two copies of what waits, for a stop without a warning
DELAY, REPEAT = 60.0, 1800.0
RETRY, KEEP, WAITING = 300.0, 86400.0, 200    # what could not be sent: again after, dropped after, at most
READ_MAX = 1 << 20
COUNT_MAX = 100000    # the kinds and limits: packages/game-contract server-anticheat-detections.ts
HEADS = [(re.compile(p), kind) for p, kind in (
    (r"Cmdnum SPIKE of -?\d+ on ", "cmdnumSpike"),
    (r"SilentAim detection of ", "silentAim"),
    (r"Aimsnap detection of ", "aimSnap"),
    (r"Possible triggerbot detection on ", "triggerbot"),
    (r"Player .* bhopped!$", "bhop"),
    (r"Player .* has invalid eye angles!$", "fakeAngles"),
    (r"Player .* sent an invalid usercmd!$", "invalidCommand"),
    (r"Player .* sent the playerperf command ", "playerperf"),
    (r"Player .* is cheating - OOB cvar/netvar value ", "cvar"),
    (r"Player .* is cheating - detected known cheat var/concommand ", "cheatCommand"),
    (r"Blocked newline print from player ", "newlinePrint"),
    (r"Player .* has illegal chars in their name!$", "badName"),
    (r"User .* earned BOGUS achievement ID ", "fakeAchievement"))]
RARE = {"fakeAngles", "invalidCommand"}    # StAC logs only some of these, each with the player's total
TOTAL = re.compile(r"Detections so far: (\d{1,9})$")
HEAD = re.compile(r"\[StAC\] +(?:\[Detection\] +)?(.*)")
PLAYER = re.compile(r" ?Player: (.*)<\d+><([^<>]*)><[^<>]*>$")
CACHED = re.compile(r" ?StAC cached SteamID: (\S+)$")

Alert = namedtuple("Alert", "kind text log")    # kind: STAFF_ALERT_KINDS in packages/game-contract; plain text


class Watch:
    """Pure state machine: feed() each log line, tick() each second; both return alerts."""

    def __init__(self, host):
        self.host = host
        self.recent = deque(maxlen=8)    # log lines before the unload: the cause
        self.unload_at = None            # time of an unload that may still turn out to be harmless
        self.unload_ctx = []
        self.failed = False              # StAC was loaded again and stopped at once
        self.off = False                 # an "off" alert went out and StAC is not back yet
        self.loaded_at = None            # time of a "loaded" that staff hear about after SETTLE
        self.reload_log = None           # titan-lock loads StAC again: the log lines before that
        self.last = {}

    def _send(self, kind, text, log, now):
        if now - self.last.get(kind, -QUIET) < QUIET:
            return []
        self.last[kind] = now
        return [Alert(kind, f"{self.host}: {text}", log[-6:])]

    def feed(self, line, now):
        line = line.rstrip("\n")
        if UNLOAD.search(line):
            self.unload_at, self.unload_ctx, self.failed = now, list(self.recent), False
            self.loaded_at = None
        elif LOAD.search(line):
            self.unload_at = None
            self.loaded_at = now if self.off or self.reload_log is not None else None
        elif STOP.search(line):
            self.unload_at = self.loaded_at = self.reload_log = None    # StAC loads with the next start
        elif RELOADED in line:
            # Still off after GRACE when loading it again did not work.
            self.unload_at, self.unload_ctx, self.failed = now, list(self.recent), False
            self.loaded_at, self.reload_log = None, list(self.recent)
        elif STILL_OFF in line:
            self.unload_at, self.unload_ctx, self.failed = now - GRACE, list(self.recent), True
            self.loaded_at = self.reload_log = None
        if not NOISE.search(line):
            self.recent.append(line[-300:])
        return []

    def tick(self, now):
        if self.loaded_at is not None and now - self.loaded_at >= SETTLE:
            return self.running(now)
        if self.unload_at is None or now - self.unload_at < GRACE:
            return []
        self.reload_log = None
        if self.off and now - self.last["stacOff"] < REMIND:
            self.unload_at = None    # staff know
            return []
        out = self._send("stacOff", ("StAC anti-cheat does not start: it was loaded again and stopped at once. "
                         "SourceMod's error log names the cause. " if self.failed else
                         f"StAC anti-cheat UNLOADED and not back after {int(GRACE)} s. ") + "The server is running "
                         "WITHOUT anti-cheat. Load it: sm plugins load stac", self.unload_ctx, now)
        if out:    # else the alert waits for the end of QUIET
            self.unload_at, self.off = None, True
        return out

    def running(self, now):
        """StAC was loaded and nothing says that it stopped again."""
        log, self.loaded_at, self.reload_log = self.reload_log, None, None
        if self.off:
            self.off = False         # one "back" for each "off" alert, so QUIET holds for both
            return [Alert("stacBack", f"{self.host}: StAC anti-cheat is loaded again.", [])]
        return self._send("stacReloaded", "StAC anti-cheat was OFF while the server ran; titan-lock loaded it "
                          "again. Find out who or what stopped it.", log or [], now)


def steam64(text):
    m = re.fullmatch(r"STEAM_\d:([01]):(\d{1,10})", text)
    account = int(m[2]) * 2 + int(m[1]) if m else 0
    m = re.fullmatch(r"\[U:1:(\d{1,10})\]", text)
    account = int(m[1]) if m else account
    return str(76561197960265728 + account) if 0 < account < 1 << 32 else None


class Parser:
    """One StAC log: feed() each line, returns (kind, SteamID64, name, lagging, total) for each detection.

    A detection is a "----------" line, the headline, the player and, for most kinds, the state of the
    connection. For a fake achievement the player comes first. total: of a RARE kind, as StAC counts, else 0.
    """

    def __init__(self):
        self.head = False      # the next text is a headline
        self.kind = None       # a headline without its player yet
        self.total = 0
        self.name = ""
        self.player = None     # the last player named
        self.open = None       # a detection that may still get its connection line

    def feed(self, line):
        line = re.sub(r"^<\d\d:\d\d:\d\d> ?", "", line.rstrip("\r\n"))
        if not line.strip():
            return []
        if line.strip() == "----------":
            self.head, self.kind, self.total = True, None, 0
            return self.close()
        if self.head:
            self.head = False
            m = HEAD.match(line)
            if m:
                self.kind = next((kind for p, kind in HEADS if p.match(m[1])), "other")
                if self.kind == "fakeAchievement":
                    return self.found(self.player)
            return []
        m = TOTAL.match(line)
        if m and self.kind in RARE:
            self.total = int(m[1])
            return []
        m = PLAYER.match(line)
        if m:
            self.name = m[1]
            return self.found((steam64(m[2]), m[1]))
        m = CACHED.match(line)
        if m:
            return self.found((steam64(m[1]), self.name))
        if self.open and line.strip() == "Failing lag check? yes":
            self.open = (*self.open[:3], True, self.open[4])
            return self.close()
        return []

    def found(self, player):
        if not (player and player[0]):
            return []
        self.player = player
        if not self.kind:
            return []
        out, self.open, self.kind = self.close(), (self.kind, *player, False, self.total), None
        return out

    def close(self):
        out, self.open = [self.open] if self.open else [], None
        return out


class StacLogs:
    """Follows every StAC log. What is there at the start is old news; a later file is read from its start."""

    def __init__(self, folder):
        self.folder, self.files = folder, None

    def read(self):
        """Lines are only taken when they are complete. Returns the detections since the last call."""
        sizes = {}
        try:
            with os.scandir(self.folder) as entries:
                for e in entries:
                    if e.name.startswith("stac_") and e.name.endswith(".log"):
                        st = e.stat(follow_symlinks=False)
                        if stat.S_ISREG(st.st_mode):
                            sizes[e.name] = st.st_size
        except OSError:
            if self.files is None:
                self.files = {}
            return []
        first, old = self.files is None, self.files or {}
        self.files = {n: old.get(n) or [size if first else 0, b"", Parser()] for n, size in sizes.items()}
        out = []
        for name in sorted(sizes):
            f = self.files[name]
            if sizes[name] < f[0]:
                f[:] = [0, b"", Parser()]
            if sizes[name] == f[0]:
                out += f[2].close()    # quiet since the last look: no connection line comes any more
                continue
            data = self.part(name, f[0])
            f[0] += len(data)
            *lines, f[1] = (f[1] + data).split(b"\n")
            f[1] = f[1][-4096:]
            for line in lines:
                out += f[2].feed(line.decode("utf-8", "replace"))
        return out

    def part(self, name, start):
        try:
            # The game server's account owns the folder: never follow a link or wait on a pipe there.
            fd = os.open(os.path.join(self.folder, name),
                         os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
        except OSError:
            return b""
        with os.fdopen(fd, "rb") as f:
            f.seek(start)
            return f.read(READ_MAX)


class Detections:
    """Puts one player's detections together: add() each, due() returns the reports to send now."""

    def __init__(self):
        self.players, self.totals = {}, {}

    def add(self, found, now, clock):
        kind, steam_id, name, lagging, total = found
        last = self.totals.get((steam_id, kind), 0)
        new = total - last if total > last else total or 1    # StAC starts again at 1 for a new map or a rejoin
        if total:
            self.totals[steam_id, kind] = total
        p = self.players.setdefault(steam_id, {"due": now + DELAY, "kinds": {}})
        count = p["kinds"].setdefault(kind, [0, 0])
        new = min(new, COUNT_MAX - count[0])
        count[0] += new
        count[1] += new if lagging else 0
        p["name"], p["at"] = name, int(clock)

    def due(self, now):
        out = []
        for steam_id, p in list(self.players.items()):
            if now < p["due"]:
                continue
            if not p["kinds"]:
                del self.players[steam_id]    # quiet for REPEAT: the next one is sent after DELAY again
                continue
            out.append(self.report(steam_id, p))
            p["due"], p["kinds"] = now + REPEAT, {}
        return out

    def report(self, steam_id, p):
        return {"at": p["at"], "kinds": [{"count": n, "kind": k, "lagging": lag}
                                         for k, (n, lag) in sorted(p["kinds"].items())],
                "name": p["name"][:64], "steamId": steam_id}

    def open(self):
        """The reports that are not due yet. The API does not count one twice when it is sent after all."""
        return [self.report(steam_id, p) for steam_id, p in self.players.items() if p["kinds"]]


class Outbox:
    """Reports or alerts in order. send() returns True (sent), False (never will be) or None (try again later)."""

    def __init__(self, send):
        self.send, self.waiting, self.next = send, deque(maxlen=WAITING), 0.0

    def add(self, report, now):
        self.waiting.append((now, report))

    def dump(self, now):
        """What still waits, with its age: the clock can start again before load()."""
        return [[now - since, report] for since, report in self.waiting]

    def load(self, kept, now):
        self.waiting.extend([(now - age, report) for age, report in kept])

    def run(self, now):
        while self.waiting and now >= self.next:
            since, report = self.waiting[0]
            if now - since < KEEP and self.send(report) is None:
                self.next = now + RETRY
                return
            self.waiting.popleft()


def send_report(report):
    what = ", ".join(f"{k['kind']} {k['count']}" for k in report["kinds"])
    try:
        code = subprocess.run([sys.executable, "-I", SENDER, "detections"], input=json.dumps(report), text=True,
                              timeout=60).returncode
    except (OSError, subprocess.SubprocessError) as e:
        print(f"detections not sent: {type(e).__name__}", flush=True)
        return None
    print(f"DETECTIONS of one player: {what}: " + {0: "sent", 2: "refused"}.get(code, "not sent, again later"),
          flush=True)
    return {0: True, 2: False}.get(code)


def send_alert(a):
    kind, text, log, *at = a    # an Alert and when it happened, or the list that JSON makes of it
    try:
        code = subprocess.run([sys.executable, "-I", SENDER, kind, text, *map(str, at)], input="\n".join(log),
                              text=True, timeout=60).returncode
    except (OSError, subprocess.SubprocessError) as e:
        print(f"staff alert failed: {type(e).__name__}", flush=True)
        return None
    return None if code else True


def save_waiting(path, alerts, reports, now, more=()):
    kept = {"alerts": alerts.dump(now), "reports": reports.dump(now) + [[0.0, report] for report in more]}
    try:
        if not (kept["alerts"] or kept["reports"]):
            if os.path.exists(path):
                os.unlink(path)
            return
        with open(os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
            json.dump(kept, f)
        os.replace(path + ".new", path)
    except OSError as e:
        print(f"what waits is not kept: {type(e).__name__}", flush=True)


def load_waiting(path, alerts, reports, now):
    try:
        with open(path) as f:
            kept = json.load(f)
        os.unlink(path)    # so it is not sent again after a later start
        alerts.load(kept["alerts"], now)
        reports.load(kept["reports"], now)
    except FileNotFoundError:
        pass
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"what waited is not read: {type(e).__name__}", flush=True)


def stop(*_):
    raise SystemExit(0)


def main():
    import selectors
    w, logs, found, outbox = Watch(socket.gethostname()), StacLogs(LOGS), Detections(), Outbox(send_report)
    alerts = Outbox(send_alert)
    load_waiting(KEPT, alerts, outbox, time.monotonic())
    signal.signal(signal.SIGTERM, stop)
    p = subprocess.Popen(["journalctl", "-u", "titan-tf2", "-f", "-n", "0", "-o", "cat"], stdout=subprocess.PIPE)
    sel = selectors.DefaultSelector()
    sel.register(p.stdout, selectors.EVENT_READ)
    rest, look, save = b"", 0.0, 0.0

    def reports(now):
        for d in logs.read():
            found.add(d, now, time.time())
        for report in found.due(now):
            outbox.add(report, now)

    def alert(a, now):
        print("ALERT: " + " | ".join([a.text, *a.log]), flush=True)
        alerts.add((*a, int(time.time())), now)
        alerts.run(now)

    try:
        while True:
            for _ in sel.select(timeout=1.0):
                data = os.read(p.stdout.fileno(), 65536)    # not readline(): it keeps lines that select() cannot see
                if not data:
                    sys.exit("journalctl ended")   # systemd restarts the service
                *lines, rest = (rest + data).split(b"\n")
                rest = rest[-65536:]
                for line in lines:
                    for t in w.feed(line.decode("utf-8", "replace"), time.monotonic()):
                        alert(t, time.monotonic())
            now = time.monotonic()
            for t in w.tick(now):
                alert(t, now)
            if now >= look:
                look = now + LOOK
                alerts.run(now)
                reports(now)
                outbox.run(now)
            if now >= save:
                save = now + SAVE
                save_waiting(KEPT, alerts, outbox, now, found.open())
    finally:
        # The service stops (a setup run): what is not sent yet goes now, or waits in KEPT for the next start.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        p.terminate()
        for d in logs.read() + logs.read():    # the second look ends a detection that waits for its connection line
            found.add(d, 0.0, time.time())
        for report in found.due(float("inf")):
            outbox.add(report, time.monotonic())
        outbox.run(time.monotonic())
        save_waiting(KEPT, alerts, outbox, time.monotonic())


if __name__ == "__main__":
    main()
