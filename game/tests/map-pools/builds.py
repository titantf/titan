#!/usr/bin/env python3
"""Puts public builds of mode plugins on the test server of map-pools.sh: builds.py <builds.tsv> <sourcemod folder> <work folder> <spcomp> <include folder>

The live Multi-Mod server has mode plugins that are not in this repository. Where the author has published the plugin, the
test server takes that file, so the mode runs at all. It can be another version than the live one: a fault seen only with
such a file has to be checked against the live server's log. A plugin that setup.sh has installed stays.

builds.tsv: plugin (path under plugins/disabled), smx or sp, address, sha256 of that file, more files. An address with
#path is a file in a zip. More files: addresses at a fixed commit, or zip:path in the same zip; each goes where its path
says (configs, data, gamedata, translations, scripting).
"""
import hashlib, io, os, re, subprocess, sys, tarfile, urllib.request, zipfile

TABLE, SM, WORK, SPCOMP, INCLUDE = sys.argv[1:6]
FOLDERS = re.compile(r"(?:^|/)((?:configs|data|gamedata|translations|scripting)/.+)$")
# Old sources need the compiler of their time; what it makes also runs on a newer SourceMod.
OLDER = [
    ("https://sm.alliedmods.net/smdrop/1.11/sourcemod-1.11.0-git6968-linux.tar.gz", "7d5a3057b12c825a076fe5101ce29e05a4797bbde3f354db99f18efaf5336a9c"),
    ("https://sm.alliedmods.net/smdrop/1.10/sourcemod-1.10.0-git6545-linux.tar.gz", "49b0fdc9a8a74bbc0cbbfbe6851363c802810698c075d56878039f359aae82b0"),
]
# What every compiler here refuses in these sources, and the same thing in words it takes.
WORDS = [
    (rb"(?m)^public OnMapEnd\(\) \{(?=[^}]*return false)", rb"stock bool:SaveAtMapEnd() {"), # returns a value, which OnMapEnd cannot
]
kept = {}


def get(url):
    if url not in kept:
        for attempt in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-pools"}), timeout=120) as answer:
                    kept[url] = answer.read()
                break
            except OSError as error:
                if attempt == 2:
                    raise RuntimeError(f"{url}: {error}")
    return kept[url]


def put(path, data, over=False):
    target = os.path.normpath(os.path.join(SM, path))
    if path.endswith(".sp"):
        for old, new in WORDS:
            data = re.sub(old, new, data)
    if not target.startswith(os.path.normpath(SM) + os.sep):
        raise RuntimeError(f"{path} is outside the server")
    if over or not os.path.exists(target):
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as file:
            file.write(data)


def older(number):
    url, sha = OLDER[number]
    folder = os.path.join(WORK, f"compiler-{number}")
    scripting = os.path.join(folder, "addons", "sourcemod", "scripting")
    if not os.path.exists(scripting):
        data = get(url)
        if hashlib.sha256(data).hexdigest() != sha:
            raise RuntimeError(f"{url} is another file")
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            archive.extractall(folder, [item for item in archive if item.name.startswith("addons/sourcemod/scripting/")], filter="data")
    return os.path.join(scripting, "spcomp64")


def install(plugin, kind, address, sha, more):
    url, _, inside = address.partition("#")
    data = get(url)
    archive = zipfile.ZipFile(io.BytesIO(data)) if inside else None
    data = archive.read(inside) if archive else data
    if hashlib.sha256(data).hexdigest() != sha:
        raise RuntimeError("another file than the one in builds.tsv")
    for item in more.split():
        source = item[4:] if item.startswith("zip:") else item
        name, place = source.rsplit("/", 1)[-1], FOLDERS.search(source)
        if name.endswith(".inc") and "/scripting/" not in source:
            place = f"scripting/include/{name}"
        elif place:
            place = place.group(1)
        else:
            place = f"gamedata/{name}" # an author's loose file next to the plugin
        content = archive.read(source) if item.startswith("zip:") else get(source)
        put(place, content)
        if name.endswith(".inc"):
            put(place[: -len(name)] + name.lower(), content) # written on Windows, where <steamworks> finds SteamWorks.inc
    if kind == "sp":
        name = os.path.basename(address).split("#")[0]
        path = os.path.join(SM, "scripting", name)
        put(os.path.join("scripting", name), data, over=True)
        out = os.path.join(WORK, plugin.replace("/", "-") + ".smx")
        faults = []
        for number in range(1 + len(OLDER)):
            compiler = SPCOMP if number == 0 else older(number - 1)
            includes = [os.path.join(SM, "scripting", "include"), INCLUDE, os.path.join(os.path.dirname(compiler), "include")]
            if number:
                includes.insert(0, includes.pop()) # its own SourceMod files, not the newer ones
            done = subprocess.run([compiler, path, *("-i" + folder for folder in includes), "-v0", "-o" + out], capture_output=True, text=True, cwd=os.path.join(SM, "scripting"))
            if os.path.exists(out):
                break
            faults.append(" / ".join(line for line in done.stdout.splitlines() if "error" in line)[:300])
        else:
            raise RuntimeError("does not compile: " + " // ".join(faults))
        with open(out, "rb") as file:
            data = file.read()
    put(f"plugins/disabled/{plugin}.smx", data)


with open(TABLE, encoding="utf-8") as file:
    for line in file:
        if line.startswith("#") or not line.strip():
            continue
        plugin, kind, address, sha, more = (line.rstrip("\n").split("\t") + [""] * 5)[:5]
        if os.path.exists(f"{SM}/plugins/disabled/{plugin}.smx"):
            print(f"{plugin}: setup.sh has it")
            continue
        try:
            install(plugin, kind, address, sha, more)
            print(f"{plugin}: public build")
        except (RuntimeError, OSError, KeyError, zipfile.BadZipFile) as error:
            print(f"{plugin}: NOT installed, {error}")
