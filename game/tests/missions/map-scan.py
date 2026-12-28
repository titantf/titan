#!/usr/bin/env python3
"""map-scan.py <out folder> <id>...: what a community MvM map brings, before anybody adds it (titantf/titan#703).

An id is ws:<Workshop id>, gb:<GameBanana mod id> or fd:<map>. Each one is downloaded and unpacked, and every map in it
is read: its navigation mesh and missions (next to the map or packed in it), the robot spawns the missions name, and
whether the rotation has the map in any version. A map is ready when robots can walk on it and at least one mission has waves
and names only spawns of the map. <out folder> gets scan.json, table.md and, in ready/, the files of the ready maps
that the rotation does not have, as they go to FastDL and the servers: names in lower case, the mesh and the missions
taken out of the map, missions named mvm_<map>_<nor|int|adv|exp>_<mission> (#1151; `nor` when the old name does not
say), and the materials, models and sounds that lie next to the map. map-try.sh then plays the missions.
logic/<map>/ holds the entities, their boxes and the scripts of every map, of any mode: what it does when a round or a boss ends.
fd: is a map we already have, as players get it from our FastDL: ready/ then gets the missions that its authors packed in
the map and that game/custom/mvm does not have (titantf/titan#2082).
Nothing of a download is run. Needs steamcmd's 32-bit libraries and unar.
"""
import bz2
import glob
import io
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "ma-talk"))
import bspio  # noqa: E402

ROTATION = os.path.join(HERE, "..", "..", "server", "rotations", "mvm.txt")
POPFILES = os.path.join(HERE, "..", "..", "custom", "mvm", "**")
FASTDL = os.environ.get("FASTDL", "https://zeus.titan.tf/tf")
STEAMCMD = "https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz"
VERSION = re.compile(r"(_(a|b|rc|v|beta|alpha|final|fix)?\d+[a-z]?\d*|_final|_fix\d*)+$")
LIMIT = 600 << 20  # bytes of one download
TIERS = {"easy": "nor", "norm": "nor", "normal": "nor", "nor": "nor", "int": "int", "intermediate": "int", "hard": "adv",
         "adv": "adv", "advanced": "adv", "exp": "exp", "expert": "exp"}
CONTENT = re.compile(r"(?:^|/)((?:materials|models|sound|particles)/.+)$")


def stem(name):
    """the map's name without its version"""
    return VERSION.sub("", name.lower())


def template(name, old):
    """a mission's name on the template of #1151, from its file name"""
    rest = re.sub(r"\.ugc\d+$", "", old.lower())[len(name):]
    words = re.findall(r"[a-z0-9-]+", rest)
    tier = next((TIERS[w.rstrip("0123456789")] for w in words if w.rstrip("0123456789") in TIERS), "nor")
    return f"{name.lower()}_{tier}_{'_'.join(words) or 'default'}"


def workshop(ids, root):
    """folder of each Workshop item, downloaded in one steamcmd session and once more for those that failed"""
    os.makedirs(f"{root}/steamcmd", exist_ok=True)
    subprocess.run(f"curl -fsSL {STEAMCMD} | tar -xz -C {root}/steamcmd", shell=True, check=True)
    at = f"{root}/ws/steamapps/workshop/content/440"
    for _ in range(3):
        left = [i for i in ids if not (os.path.isdir(f"{at}/{i}") and os.listdir(f"{at}/{i}"))]
        if not left:
            break
        cmd = [f"{root}/steamcmd/steamcmd.sh", "+force_install_dir", f"{root}/ws", "+login", "anonymous"]
        for i in left:
            cmd += ["+workshop_download_item", "440", i]
        subprocess.run([*cmd, "+quit"], timeout=3600, check=False)
    return {i: f"{at}/{i}" for i in ids}


def get(url, cap):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read(cap + 1)
    if len(data) > cap:
        raise ValueError("the download is too big")
    return data


def gamebanana(mod, root):
    """folder with every file of a GameBanana mod, archives unpacked"""
    to = f"{root}/gb/{mod}"
    os.makedirs(to)
    page = json.loads(get(f"https://gamebanana.com/apiv11/Mod/{mod}/DownloadPage", 4 << 20))
    for n, f in enumerate(page.get("_aFiles") or []):
        path = f"{to}/{n}-{re.sub(r'[^A-Za-z0-9_.-]', '_', f['_sFile'])}"
        with open(path, "wb") as out:
            out.write(get(f["_sDownloadUrl"], LIMIT))
        subprocess.run(["unar", "-q", "-f", "-o", f"{to}/{n}", path], stdin=subprocess.DEVNULL, timeout=600, check=False)
    return to


def fastdl(name, root):
    """folder with a map of our own rotation, as run.py gets it"""
    to = f"{root}/fd/{name}"
    os.makedirs(to)
    for ext in ("bsp", "nav"):
        req = urllib.request.Request(f"{FASTDL}/maps/{name}.{ext}.bz2", headers={"User-Agent": "Half-Life 2"})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                body = bz2.decompress(r.read())
        except OSError:
            if ext == "bsp":
                raise
            continue  # the mesh is packed in the map
        with open(f"{to}/{name}.{ext}", "wb") as f:
            f.write(body)
    return to


def packed_missions(name, pops):
    """{file: new name} of the missions packed in a map we have, without copies and those game/custom/mvm has"""
    have = {os.path.basename(p)[:-4].lower() for p in glob.glob(f"{POPFILES}/{glob.escape(name)}_*.pop", recursive=True)}
    new, seen = {}, set()
    # the Workshop's copy and the map's own mission often repeat one with a better name, so they come last
    for n in sorted(pops, key=lambda n: (".ugc" in n, n == f"{name}.pop", n)):
        text = re.sub(r"\s+", " ", re.sub(r"//.*", "", pops[n].decode("latin-1"))).strip()
        rest = re.sub(r"\.ugc\d+$", "", n[:-4]).removeprefix(name)
        words = re.findall(r"[a-z0-9-]+", rest)
        tier = next((TIERS[w] for w in words if w in TIERS), "")
        full = f"{name}_{tier}_{'_'.join(w for w in words if w not in TIERS)}" if tier else template(name, name + rest)
        if text not in seen and full not in have:
            new[n] = full
        seen.add(text)
    return new


def nav_areas(b):
    """number of areas of a navigation mesh"""
    magic, version = struct.unpack_from("<II", b)
    if magic != 0xFEEDFACE or version < 14:
        raise ValueError("not a TF2 navigation mesh")
    at = 8 + 4 + 4 + 1  # sub-version, map size, analyzed
    places = struct.unpack_from("<H", b, at)[0]
    at += 2
    for _ in range(places):
        at += 2 + struct.unpack_from("<H", b, at)[0]
    return struct.unpack_from("<I", b, at + 1)[0]


def mission(text, spawns):
    """(waves, spawns it names that the map lacks)"""
    code = re.sub(r"//.*", "", text)
    waves = len(re.findall(r"^\s*\"?Wave\"?\s*\{?\s*$", code, re.I | re.M))
    where = {m.lower() for m in re.findall(r"^\s*\"?Where\"?\s+\"?([^\s\"{}]+)", code, re.I | re.M)}
    own = {m.lower() for m in re.findall(r"ExtraSpawnPoint[^{]*\{[^}]*?\bName\"?\s+\"?([^\s\"]+)", code, re.I)}
    return waves, sorted(where - spawns - own - {"ahead", "behind", "anywhere"})


def read(bsp, folder, ours=False):
    """one map: its row, and the files that belong to it as {path under tf/: bytes}; `ours`: a map we already have"""
    name = os.path.basename(bsp)[:-4]
    with open(bsp, "rb") as f:
        data = f.read()
    files = {f"maps/{name.lower()}.bsp": data}
    beside, loose = {}, []
    for d, _, names in os.walk(folder):
        for n in names:
            if n.lower().endswith((".nav", ".pop")) and not os.path.islink(os.path.join(d, n)):
                beside[n] = os.path.join(d, n)
            extra = CONTENT.search(os.path.relpath(os.path.join(d, n), folder).replace(os.sep, "/").lower())
            if extra and not os.path.islink(os.path.join(d, n)):
                with open(os.path.join(d, n), "rb") as f:
                    files[extra[1]] = f.read()
                loose.append(extra[1])
    packed = {}
    pak = bspio.pak(data)
    for i in pak.infolist() if pak else []:
        low = i.filename.lower().replace("\\", "/")
        if low.endswith(".pop") or low == f"maps/{name.lower()}.nav" or low == "maps/embed.nav":
            if i.file_size < 64 << 20:
                packed[os.path.basename(low)] = pak.read(i)
    row = {"map": name, "mb": round(len(data) / 1e6, 1), "areas": 0, "nav": "none", "missions": {},
           "loose": len(loose), "parts": []}
    nav = next((p for n, p in beside.items() if n.lower() == f"{name.lower()}.nav"), "")
    if nav:
        with open(nav, "rb") as f:
            body = f.read()
        row.update(nav="file", areas=nav_areas(body))
    elif any(n.endswith(".nav") for n in packed):
        body = next(b for n, b in packed.items() if n.endswith(".nav"))
        row.update(nav="packed", areas=nav_areas(body))
    if row["areas"]:
        files[f"maps/{name.lower()}.nav"] = body
    spawns = set()
    for ent in bspio.entities(data):
        keys = {k.lower(): v for k, v in ent}
        if keys.get("classname", "").lower() == "info_player_teamspawn" and keys.get("targetname"):
            spawns.add(keys["targetname"].strip().lower())
    row["spawns"] = sorted(spawns)
    pops = {n.lower(): b for n, b in packed.items() if n.endswith(".pop")}
    for n, p in beside.items():
        if n.lower().endswith(".pop"):
            with open(p, "rb") as f:
                pops[n.lower()] = f.read()
    unused = packed_missions(name.lower(), pops) if ours else {}
    # the Workshop's own copy of a mission (<map>.ugc<id>.pop) comes last, so it wins over an older one of the same name
    for n, body in sorted(pops.items(), key=lambda x: (".ugc" in x[0], x[0])):
        waves, lacks = mission(body.decode("latin-1"), spawns)
        if waves:
            own = n in unused if ours else n.startswith(name.lower())
            new = "" if not own else unused[n] if ours else template(name, n[:-4])
            row["missions"][n[:-4]] = {"waves": waves, "lacks": lacks, "own": own, "packed": n in packed, "as": new}
            if own and not lacks:
                files[f"scripts/population/{new}.pop"] = body
        else:  # a robot list that missions include
            row["parts"].append(n)
            if not ours:  # the game reads the list packed in the map; loose, it would replace TF2's own on every map
                files[f"scripts/population/{n}"] = body
    good = [m for m in row["missions"].values() if m["own"] and not m["lacks"]]
    row["ready"] = row["areas"] > 0 and bool(good)
    return row, files


def logic(bsp, to):
    """writes the entities and the scripts of a map, to read how it works without the map (titantf/titan#1977)"""
    with open(bsp, "rb") as f:
        data = f.read()
    os.makedirs(to, exist_ok=True)
    with open(f"{to}/entities.txt", "wb") as f:
        f.write(bspio.lump_bytes(data, 0).rstrip(b"\0"))
    # the box of every brush model, "*<n>" in the entities: where a trigger is and how big (titantf/titan#4164)
    models = bspio.lump_bytes(data, 14)
    with open(f"{to}/models.json", "w", encoding="utf-8") as f:
        json.dump([struct.unpack_from("<6f", models, at) for at in range(0, len(models), 48)], f)
    pak = bspio.pak(data)
    for i in pak.infolist() if pak else []:
        if i.filename.lower().endswith((".nut", ".cfg")) and i.file_size < 4 << 20:
            with open(f"{to}/{re.sub(r'[^A-Za-z0-9_.-]', '_', i.filename)}", "wb") as f:
                f.write(pak.read(i))


def main(out, *ids):
    bad = [i for i in ids if not re.fullmatch(r"(ws|gb):\d+|fd:(mvm|dr|vsh_dr)_[a-z0-9_-]+", i)]
    if bad or not ids:
        sys.exit(f"want ws:<id>, gb:<id> or fd:<map>, not {bad}")
    with open(ROTATION, encoding="utf-8") as f:
        pool = {x.split("//")[0].strip().lower() for x in f} - {""}
    have = {}
    for m in pool:
        have.setdefault(stem(m), []).append(m)
    root = os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "map-scan")
    folders = {f"ws:{i}": d for i, d in workshop([x[3:] for x in ids if x.startswith("ws:")], root).items()}
    rows = []
    for i in ids:
        try:
            folder = folders.get(i) or (fastdl if i.startswith("fd:") else gamebanana)(i[3:], root)
            bsps = [os.path.join(d, n) for d, _, names in os.walk(folder) for n in names if n.lower().endswith(".bsp")]
            if not bsps:
                raise ValueError("no map in the download")
        except (OSError, ValueError, subprocess.SubprocessError) as e:
            rows.append({"id": i, "error": str(e)})
            continue
        for bsp in sorted(bsps):
            try:
                logic(bsp, os.path.join(out, "logic", os.path.basename(bsp)[:-4].lower()))
                row, files = read(bsp, folder, i.startswith("fd:"))
            except Exception as e:  # noqa: BLE001 - a broken map is a result, not a crash
                rows.append({"id": i, "map": os.path.basename(bsp)[:-4], "error": f"{type(e).__name__}: {e}"})
                continue
            row.update(id=i, rotation=[] if i.startswith("fd:") else sorted(have.get(stem(row["map"]), [])))
            rows.append(row)
            print(json.dumps(row), flush=True)
            if row["ready"] and not row["rotation"]:
                for path, body in files.items():
                    to = os.path.join(out, "ready", path)
                    os.makedirs(os.path.dirname(to), exist_ok=True)
                    with open(to, "wb") as f:
                        f.write(body)
        shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(out, exist_ok=True)
    with open(f"{out}/scan.json", "w", encoding="utf-8") as f:
        json.dump(rows, f, indent=1)
    t = io.StringIO()
    t.write("| Download | Map | MB | Mesh areas | Missions (waves) | In the rotation | Ready |\n|---|---|---|---|---|---|---|\n")
    for r in rows:
        if "error" in r:
            t.write(f"| {r['id']} | {r.get('map', '')} | | | {r['error'][:120]} | | no |\n")
            continue
        named = [f"`{n}` ({m['waves']}{', no spawn ' + ' '.join(m['lacks']) if m['lacks'] else ''})" for n, m in r["missions"].items()]
        t.write(f"| {r['id']} | `{r['map']}` | {r['mb']} | {r['areas']} | {', '.join(named) or 'none'} | "
                f"{' '.join(r['rotation'])} | {'yes' if r['ready'] else 'no'} |\n")
    with open(f"{out}/table.md", "w", encoding="utf-8") as f:
        f.write(t.getvalue())
    print(f"{len(rows)} maps, {sum(bool(r.get('ready')) for r in rows)} ready, "
          f"{sum(bool(r.get('ready')) and not r['rotation'] for r in rows)} of them new")


if __name__ == "__main__":
    main(*sys.argv[1:])
