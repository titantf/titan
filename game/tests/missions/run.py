#!/usr/bin/env python3
"""Plays a list of MvM missions, one fresh offline server each (titantf/titan#708). Runs as root on a throwaway VM.

  run.py <root> <missions.json> <servers> <hours> [user]

<root> holds base/ (the server's files without maps and secrets), maps/tf/maps/ (maps and navs) and plugins/
(mission-test.smx, story-test.smx, titan-matalk.smx). missions.json is a list of {"map", "mission"}; "talk": true plays a
Machine Attacks map with titan-matalk and its file from <root>/ma-talk/ (#715). A mission that fails at high
speed is played once more on a fresh server at normal speed, and only that second result counts.
A job with "kind": "load" only loads its map with the server's own plugins and bots for LOAD_SECONDS, then reads
status and the plugin list (#708 map sweep, #724). A map missing from maps/ comes from FastDL (FASTDL in the
environment) first, the way players get it; "exec" names configs to run, as the live server.cfg does. "workshop": "<id>"
loads a Workshop map: steamcmd downloads it here first (anonymous), as the game does on the live server (#719).
Results go to <root>/results and, with RESULTS_URL + RESULTS_SAS in the environment, to the results store.
"""
import bz2
import gzip
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request

ROOT, USER = sys.argv[1], (sys.argv[5] if len(sys.argv) > 5 else "tester")
END = time.time() + float(sys.argv[4]) * 3600
BASE, MAPS, OUT = f"{ROOT}/base", f"{ROOT}/maps", f"{ROOT}/results"
FAST, STUCK_FAST, STUCK_SLOW = 4, 240, 600  # times real speed; game seconds without any progress
WALL = {1: 45 * 60, 2: 150 * 60}  # real seconds for one mission, first and second try; a job's "wall" sets its minutes
QUIET = 420  # real seconds without a line from the server: it hangs
LOAD_SECONDS, LOAD_WALL = 90, 300  # a "load" job: seconds of play after the map started; real seconds to start it
FASTDL = os.environ.get("FASTDL", "https://zeus.titan.tf/tf")
MISSING = re.compile(r"missing map material|unable to load model|model .* not found|error loading model|failed to load model|"
                     r"couldn't (find|load) (model|material|sound)|material .* not found|cannot find (model|material)", re.I)
BROKEN = re.compile(r"host_error|segmentation fault|fatal error|<failed>|failed to load plugin|plugin .* failed|\[SM\] exception reported", re.I)
ERROR = re.compile(
    r"exception reported|lua.*error|error.*lua|script error|parse error|can't open|cannot find|can't find|couldn't find|"
    r"could not find|unknown (item|attribute|key)|invalid (template|item|attribute)|missing template|no free edict|"
    r"overflow|not precached|failed to (load|create)|out of memory|assert|no nav mesh|\[SM\].*(error|blaming|unable)|"
    r"bad spawn|no legal bomb|unable to", re.I)
IP = re.compile(r"\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b")
CFG = """hostname "mission test"
sv_lan 1
sv_password "offline-test"
rcon_password ""
sv_allow_point_servercommand "disallow"
sv_cheats 0
sv_pausable 0
tv_enable 0
mp_timelimit 0
mp_autoteambalance 1
exec titan-mvm.cfg
log on
sv_logecho 1
sv_logfile 0
"""


def put(name, data):
    url, sas = os.environ.get("RESULTS_URL"), os.environ.get("RESULTS_SAS")
    if not url:
        return
    headers = {"x-ms-blob-type": "BlockBlob", "x-ms-version": "2021-12-02"}
    for wait in (2, 10, 30, 60, 0):
        try:
            req = urllib.request.Request(f"{url}/{urllib.parse.quote(name)}?{sas}", data=data, method="PUT", headers=headers)
            urllib.request.urlopen(req, timeout=60).read()
            return
        except Exception as e:  # the result also stays on this machine; the run goes on
            print("upload", name, type(e).__name__, getattr(e, "code", ""), flush=True)
            time.sleep(wait)


def peak(pid):
    try:
        with open(f"/proc/{pid}/status") as f:
            return next((int(x.split()[1]) // 1024 for x in f if x.startswith("VmHWM")), 0)
    except OSError:
        return 0


def errors(text):
    seen = {}
    for line in text.splitlines():
        if ERROR.search(line) and not line.startswith("TM "):
            key = re.sub(r"^L \S+ - \S+ ", "", line).strip()[:160]
            seen[key] = seen.get(key, 0) + 1
    return dict(sorted(seen.items(), key=lambda x: -x[1])[:40])


def fetch(m, into):
    """The map from FastDL into the job's own layer, as a player gets it, unless the server has it. Returns "" or why not."""
    if any(os.path.exists(f"{x}/tf/maps/{m}.bsp") for x in (MAPS, BASE)):
        return ""
    for ext, need in (("bsp", True), ("nav", False)):
        try:
            url = f"{FASTDL}/maps/{urllib.parse.quote(m)}.{ext}.bz2"  # the game's own client name: FastDL serves game clients only
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Half-Life 2"}), timeout=300) as r:
                data = bz2.decompress(r.read())
        except Exception as e:
            if need:
                return f"not on FastDL ({type(e).__name__} {getattr(e, 'code', '')})".strip()
            continue
        with open(f"{into}/{m}.{ext}", "wb") as f:
            f.write(data)
    return ""


GOT_LOCK = threading.Lock()


def got(m, into):
    """fetch() once per machine: a map's missions share one download. Returns "" or why not."""
    keep = f"{ROOT}/fastdl"
    with GOT_LOCK:
        if not os.path.exists(f"{keep}/{m}.bsp") and not os.path.exists(f"{keep}/{m}.why"):
            os.makedirs(keep, exist_ok=True)
            why = fetch(m, keep)
            if why or not os.path.exists(f"{keep}/{m}.bsp"):
                with open(f"{keep}/{m}.why", "w") as f:
                    f.write(why)
        if os.path.exists(f"{keep}/{m}.why"):
            with open(f"{keep}/{m}.why") as f:
                return f.read()
    for ext in ("bsp", "nav"):
        if os.path.exists(f"{keep}/{m}.{ext}"):
            shutil.copy(f"{keep}/{m}.{ext}", into)
    return ""


WS_LOCK = threading.Lock()


def workshop(wid):
    """A Workshop map's file, downloaded with steamcmd (anonymous). Returns (path, "") or ("", why not)."""
    sc, ws = f"{ROOT}/steamcmd", f"{ROOT}/ws"
    with WS_LOCK:
        if not os.path.exists(f"{sc}/steamcmd.sh"):
            os.makedirs(sc, exist_ok=True)
            subprocess.run(f"curl -fsSL https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | tar -xz -C {sc}", shell=True, check=False)
        got = f"{ws}/steamapps/workshop/content/440/{wid}"
        for _ in range(3):
            if os.path.isdir(got) and any(x.endswith(".bsp") for x in os.listdir(got)):
                break
            subprocess.run([f"{sc}/steamcmd.sh", "+force_install_dir", ws, "+login", "anonymous", "+workshop_download_item", "440", wid, "+quit"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=1800, check=False)
        bsp = sorted(x for x in os.listdir(got) if x.endswith(".bsp")) if os.path.isdir(got) else []
    return (f"{got}/{bsp[0]}", "") if bsp else ("", "steamcmd could not download it from the Workshop")


def load(slot, job, attempt):
    """One server, one map: loads it with the server's plugins and bots, then reads status and the plugin list."""
    d, t0 = f"{ROOT}/w/{slot}", time.time()
    shutil.rmtree(d, ignore_errors=True)
    for x in ("up/tf/maps", "up/tf/cfg", "up/tf/addons/sourcemod/logs", "up/tf/addons/sourcemod/data/sqlite", "work", "m", "home"):
        os.makedirs(f"{d}/{x}")
    if job.get("workshop"):
        bsp, why = workshop(job["workshop"])
        if bsp:
            job = dict(job, map=os.path.basename(bsp)[:-4])
            shutil.copy(bsp, f"{d}/up/tf/maps/")
    else:
        why = fetch(job["map"], f"{d}/up/tf/maps")
    if why:
        shutil.rmtree(d, ignore_errors=True)
        return dict(job, status="FAIL", why=why, attempt=attempt, map_loads=False, peak_mb=0, minutes=0, errors={}), ""
    with open(f"{d}/up/tf/cfg/server.cfg", "w") as f:
        f.write(CFG.replace("mission test", "map test").replace("exec titan-mvm.cfg\n", "".join(f"exec {x}\n" for x in job.get("exec", [])))
                + "sv_hibernate_when_empty 0\ntf_bot_quota 6\ntf_bot_quota_mode fill\n")
    subprocess.run(["chown", "-R", USER, d], check=True)
    script = (
        f"mount -t overlay overlay -o lowerdir={MAPS}:{BASE},upperdir={d}/up,workdir={d}/work {d}/m && ip link set lo up && cd {d}/m && "
        f"export HOME={d}/home LD_LIBRARY_PATH=.:bin && exec setpriv --reuid={USER} --regid={USER} --init-groups nice -n 5 "
        f"./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 "
        f"+ip 127.0.0.1 +sv_lan 1 +maxplayers 32 +map {job['map']} +servercfgfile server.cfg +mapcyclefile mapcycle.txt")
    log, mem, started, asked, why = f"{d}/console.log", 0, 0.0, 0.0, ""
    with open(log, "wb") as out:
        p = subprocess.Popen(["unshare", "-m", "-n", "--propagation", "private", "bash", "-c", script], stdin=subprocess.PIPE, stdout=out, stderr=out)
        while p.poll() is None:
            time.sleep(2)
            mem, now = max(mem, peak(p.pid)), time.time()
            if not started:
                with open(log, "rb") as f:
                    seen = f.read().lower()  # server.cfg runs once the map is up; its "log on" writes the second line
                    if f'started map "{job["map"]}"'.lower().encode() in seen or b"log file started" in seen:
                        started = now
            if started and not asked and now - started > job.get("secs", LOAD_SECONDS):
                try:
                    p.stdin.write(b"status\nsm plugins list\nquit\n")
                    p.stdin.flush()
                except OSError:
                    pass
                asked = now
            why = "hang" if not started and now - t0 > LOAD_WALL else "quit" if asked and now - asked > 60 else "end of run" if now > END else ""
            if why:
                break
        if p.poll() is None:
            p.kill()
        p.wait()
    with open(log, "rb") as f:
        text = IP.sub("[ip]", f.read().decode("utf-8", "replace"))
    shutil.rmtree(d, ignore_errors=True)
    return dict(job, **judge_load(text, started, asked, why, p.returncode), attempt=attempt, peak_mb=mem, minutes=round((time.time() - t0) / 60, 1), errors=errors(text)), text


def judge_load(text, started, asked, why, code):
    """PASS: the map started, ran with bots and quit when asked. WARN: it ran, with missing content or plugin errors."""
    lines = text.splitlines()
    missing = sorted({re.sub(r"^L \S+ - \S+ ", "", x).strip()[:120] for x in lines if MISSING.search(x)})
    broken = sorted({re.sub(r"^L \S+ - \S+ ", "", x).strip()[:160] for x in lines if BROKEN.search(x)})
    edicts = next((int(m.group(1)) for m in (re.search(r"edicts\s*:\s*(\d+) used", x) for x in lines) if m), 0)
    bots = len([x for x in lines if re.match(r"#\s*\d+ .*BOT", x)])
    r = {"map_loads": bool(started), "edicts": edicts, "bots": bots, "missing": missing[:30], "broken": broken[:30]}
    if not started:
        r.update(status="FAIL", why="the server crashed while loading" if why != "hang" else "the map did not start in time")
    elif not asked:
        r.update(status="FAIL", why=f"the server crashed after the map started (exit {code})" if why == "" else "the run ended first")
    elif "Unknown command" in text and "sm plugins list" in text and not re.search(r"\d+ plugins?|\[SM\] Listing", text):
        r.update(status="WARN", why="SourceMod did not answer")
    elif broken or missing:
        r.update(status="WARN", why="; ".join(x for x in (f"{len(broken)} plugin or engine errors" if broken else "", f"{len(missing)} missing models or materials" if missing else "") if x))
    else:
        r.update(status="PASS", why="")
    return r


def play(slot, job, attempt):
    """One server, one mission. Returns the result record and the server's console text."""
    d, story = f"{ROOT}/w/{slot}", job["map"].startswith("mvm_ma_")
    speed, stuck = (FAST, STUCK_FAST) if attempt == 1 else (1, STUCK_SLOW)
    shutil.rmtree(d, ignore_errors=True)
    for x in ("up/tf/maps", "up/tf/addons/sourcemod/plugins", "up/tf/cfg", "up/tf/addons/sourcemod/logs", "up/tf/addons/sourcemod/data/sqlite", "work", "m", "home"):
        os.makedirs(f"{d}/{x}")
    why = got(job["map"], f"{d}/up/tf/maps")  # a rotation map newer than the copied maps comes from FastDL, as on the server
    if why:
        shutil.rmtree(d, ignore_errors=True)
        return dict(job, status="FAIL", why=why, attempt=attempt, map_loads=False, peak_mb=0, minutes=0, errors={}), ""
    plugin = "story-test.smx" if story else "mission-test.smx"
    shutil.copy(f"{ROOT}/plugins/{plugin}", f"{d}/up/tf/addons/sourcemod/plugins/")
    if os.path.exists(f"{ROOT}/plugins/titan-mvm.smx"):  # the live plugin loads the missions' models; an older one does not (#708)
        shutil.copy(f"{ROOT}/plugins/titan-mvm.smx", f"{d}/up/tf/addons/sourcemod/plugins/")
    if job.get("talk"):  # #715: the map with its shorter talk timing (titan-matalk and its file)
        os.makedirs(f"{d}/up/tf/addons/sourcemod/configs/ma-talk")
        shutil.copy(f"{ROOT}/plugins/titan-matalk.smx", f"{d}/up/tf/addons/sourcemod/plugins/")
        shutil.copy(f"{ROOT}/ma-talk/{job['map']}.cfg", f"{d}/up/tf/addons/sourcemod/configs/ma-talk/")
    with open(f"{d}/up/tf/cfg/server.cfg", "w") as f:
        f.write(CFG)
    subprocess.run(["chown", "-R", USER, d], check=True)
    # story-test.sp plays only when -tmmission is the map's name: since the #1151 renames a story mission is named
    # mvm_ma_<map>_<difficulty>_default, and the map loads it by itself (titan-mvm)
    target = job["map"] if story else job["mission"]
    script = (
        f"mount -t overlay overlay -o lowerdir={MAPS}:{BASE},upperdir={d}/up,workdir={d}/work {d}/m && ip link set lo up && cd {d}/m && "
        f"export HOME={d}/home LD_LIBRARY_PATH=.:bin && exec setpriv --reuid={USER} --regid={USER} --init-groups nice -n 5 "
        f"./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 -tmmission {target} -tmspeed {speed} -tmstuck {stuck} "
        f"+ip 127.0.0.1 +sv_lan 1 +maxplayers 32 +map {job['map']} +servercfgfile server.cfg +mapcyclefile mapcycle.txt")
    log, t0, mem, seen, why = f"{d}/console.log", time.time(), 0, (0, time.time()), ""
    with open(log, "wb") as out:
        p = subprocess.Popen(["unshare", "-m", "-n", "--propagation", "private", "bash", "-c", script], stdin=subprocess.DEVNULL, stdout=out, stderr=out)
        while p.poll() is None:
            time.sleep(2)
            mem, size, now = max(mem, peak(p.pid)), os.path.getsize(log), time.time()
            if size != seen[0]:
                seen = (size, now)
            with open(log, "rb") as f:
                f.seek(max(0, size - 3000))
                tail = f.read()
            if b"TM RESULT" in tail or b"FULL643 RESULT" in tail:
                time.sleep(2)
                break
            why = "hang" if now - seen[1] > QUIET else "time" if now - t0 > job.get("wall", WALL[attempt] / 60) * 60 else "end of run" if now > END else ""
            if why:
                break
        if p.poll() is None:
            p.kill()
        p.wait()
    with open(log, "rb") as f:
        text = IP.sub("[ip]", f.read().decode("utf-8", "replace"))
    talk = ""
    if job.get("talk"):  # titan-matalk writes its line to SourceMod's log, not the console
        logs = f"{d}/up/tf/addons/sourcemod/logs"
        for name in sorted(x for x in os.listdir(logs) if os.path.isfile(f"{logs}/{x}")):  # skip folders such as stac/
            with open(f"{logs}/{name}", "rb") as f:
                talk += "".join(x for x in f.read().decode("utf-8", "replace").splitlines(True) if "titan-matalk" in x)
        text += "\n" + talk
    r = judge_story(text) if story else judge(text)
    if job.get("talk"):
        r["talk"] = talk.strip()[-300:]
        if "applied" not in talk:
            r.update(status="FAIL", why="titan-matalk did not apply the map's file")
    if not r.pop("ended"):
        r["status"] = "FAIL"
        r["why"] = {"hang": "the server hung", "time": "not finished in time", "end of run": "not finished before the run ended"}.get(why, f"the server crashed (exit {p.returncode})")
        r["why"] += f" in wave {r['wave']}" if r["wave"] else " while loading"
    shutil.rmtree(d, ignore_errors=True)
    return dict(job, **r, attempt=attempt, speed=5 if story else speed, peak_mb=mem, minutes=round((time.time() - t0) / 60, 1), errors=errors(text)), text


def judge(text):
    lines = [x[3:] for x in text.splitlines() if x.startswith("TM ")]
    waves, wave, total, why = [], 0, 0, ""
    for x in lines:
        a = x.split()
        kv = dict(y.split("=", 1) for y in a if "=" in y)
        try:
            if a[0] == "BEGIN":
                wave, total = int(a[1].split("/")[0]), int(a[1].split("/")[1])
            elif a[0] == "WAVE":
                waves.append({"wave": int(a[1]), "state": a[2], **{k: int(v) for k, v in kv.items() if v.isdigit()}})
            elif a[0] == "MISSION":
                total = int(kv["waves"]) if kv["waves"].isdigit() else 0
            elif a[0] == "RESULT":
                why = x.split("why=", 1)[1]
        except (IndexError, KeyError, ValueError):  # a line the console cut short, or another one written into it (#708)
            continue
    won = {w["wave"] for w in waves if w["state"] == "OK"}
    first = next((w for w in waves if w["wave"] == 1), {})
    ended = any(x.startswith("RESULT") for x in lines)
    walked = first.get("walked", 0) + first.get("tankswalked", 0) > 0 or (first.get("state") == "OK" and first.get("spawned", 0) + first.get("tanks", 0) == 0)
    # A first wave of one joke robot that dies where it stands says nothing about the map: the later waves do (#708: welcometomymine).
    walked = walked or (first.get("state") == "OK" and first.get("spawned", 0) <= 3 and any(w["state"] == "OK" and w.get("walked", 0) > 0 for w in waves))
    bad = [f"wave {w['wave']} {w['state'].lower()}" for w in waves if w["state"] != "OK" and w["wave"] not in won]
    reasons = ([why] if why and not bad else []) + bad
    if first and not walked:
        reasons.append("robots did not leave their spawn in wave 1")
    loaded = any(x.startswith("MISSION OK") for x in lines)
    complete = any(x.startswith("COMPLETE") for x in lines)
    if ended and not reasons and not (complete and total and len(won) == total):
        reasons.append("not every wave was played")
    return {"ended": ended, "status": "FAIL" if reasons else "PASS", "why": "; ".join(reasons), "map_loads": any(x.startswith("MVM 1") for x in lines),
            "mission_loads": loaded, "wave1": any(x.startswith("BEGIN 1/") for x in lines), "walks": walked, "won": len(won), "total": total, "end": complete,
            "wave": wave, "waves": waves, "left": [x for x in lines if x.startswith(("LEFT", "ALIVE", "CAME"))][:80]}


def judge_story(text):
    """Machine Attacks: story maps with one long wave, played to the map's own end by story-test.sp."""
    lines = [x[8:] for x in text.splitlines() if x.startswith("FULL643 ")]
    res = next((x for x in lines if x.startswith("RESULT")), "")
    kv = dict(y.split("=", 1) for y in res.split() if "=" in y)
    n = {k: int(v) for k, v in kv.items() if v.isdigit()}
    ok, begun = " ENDED " in res, n.get("waveat", 0) > 0 or any("mvm_begin_wave" in x for x in lines)
    return {"ended": bool(res), "status": "PASS" if ok else "FAIL", "why": "" if ok else "the story did not reach its end", "map_loads": any(x.startswith("START") for x in lines),
            "mission_loads": begun, "wave1": begun, "walks": n.get("walked", 0) > 0, "won": int(ok), "total": 1, "end": ok, "wave": int(begun),
            "waves": [{"wave": 1, "state": "OK" if ok else "STUCK", "spawned": n.get("spawned", 0), "walked": n.get("walked", 0)}], "left": [x for x in lines if x.startswith(("AT", "STORY"))][-12:]}


def worker(slot, jobs, tries):
    while time.time() < END - 120:
        try:
            job, attempt = jobs.get(timeout=5)
        except queue.Empty:
            if tries["open"] == 0:
                return
            continue
        try:
            r, text = (load if job.get("kind") == "load" else play)(slot, job, attempt)
        except Exception as e:  # a fault of the test itself must not look like a passed mission
            r, text = dict(job, status="FAIL", why=f"test fault: {type(e).__name__}: {e}"[:200], attempt=attempt), ""
            try:  # keep the server's console for the fault, if it is still there
                with open(f"{ROOT}/w/{slot}/console.log", "rb") as f:
                    text = IP.sub("[ip]", f.read().decode("utf-8", "replace"))
            except OSError:
                pass
        name = f"{job['mission']}{'.talk' if job.get('talk') else ''}.{attempt}"
        with open(f"{OUT}/{name}.json", "w") as f:
            json.dump(r, f)
        log = gzip.compress(text.encode())
        with open(f"{OUT}/{name}.log.gz", "wb") as f:
            f.write(log)
        put(f"{name}.log.gz", log)
        put(f"{name}.json", json.dumps(r).encode())
        print(time.strftime("%H:%M:%S"), name, r["status"], r["why"], f"{r.get('won')}/{r.get('total')} {r.get('peak_mb')}MB {r.get('minutes')}min", flush=True)
        if r["status"] == "FAIL" and attempt == 1 or r["status"] == "WARN" and attempt == 1 and job.get("kind") != "load":
            jobs.put((job, 2))
        else:
            with tries["lock"]:
                tries["open"] -= 1


def main():
    os.makedirs(OUT, exist_ok=True)
    with open(sys.argv[2]) as f:
        todo = json.load(f)
    jobs, tries = queue.Queue(), {"open": len(todo), "lock": threading.Lock()}
    for j in todo:
        jobs.put((j, 1))
    threads = [threading.Thread(target=worker, args=(i, jobs, tries)) for i in range(int(sys.argv[3]))]
    for t in threads:
        t.start()
        time.sleep(0.5)
    for t in threads:
        t.join()
    print("finished, missions without a result:", tries["open"], flush=True)


if __name__ == "__main__":
    main()
