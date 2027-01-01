#!/usr/bin/env python3
"""titan map guard (titantf/titan#724): keeps maps players cannot download out of the map lists.

A map that players cannot download from FastDL, or whose FastDL copy differs from the server's, drops
every player who does not have it ("Map is missing" / "Map differs from server's").

  mapguard.py [--apply] [--quick]
      Checks every map of cfg/mapcycle.txt and umc_mapcycle.txt (the vote and nominate menus read
      them): FastDL has <map>.bsp.bz2 and (not --quick) its unpacked copy is the server's map,
      compared once per change of either file (cache next to the state file).
      Stock maps (items_game.txt master_maps_list) and Workshop entries (#719) pass.
      --apply takes failing maps out of both lists: never the running or next map, never the last map
      of a list, never when FastDL does not answer. A map that is out comes back once it passes: the
      text of a list before the cut is kept next to the state file, until something else writes the list.
      Report: rotation-guard.json next to the state file. Prints the report; exit 1 when a map fails.

Config and FastDL access as mapfetch.py (same folder). Stdlib only.
"""
import bz2
import contextlib
import hashlib
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mapfetch import (  # noqa: E402
    CFG, FASTDL, MAPCYCLE, MAX_BSP, STATE, STATE_LOCK, TF, UA, bsp_path, load_state, log, valid_name,
)

UMC_FILE = CFG.get("TITAN_UMC_FILE", os.path.join(TF, "umc_mapcycle.txt"))
GUARD_REPORT = CFG.get("TITAN_GUARD_REPORT", os.path.join(os.path.dirname(STATE), "rotation-guard.json"))
GUARD_CACHE = CFG.get("TITAN_GUARD_CACHE", os.path.join(os.path.dirname(STATE), "rotation-guard-cache.json"))
GUARD_FULL = CFG.get("TITAN_GUARD_FULL", os.path.join(os.path.dirname(STATE), "rotation-guard-full.json"))


def stock_maps():
    """Valve's own maps: "master_maps_list" of scripts/items/items_game.txt. TF2 ships them as loose
    maps/*.bsp files that every player has, so FastDL needs no copy. Empty when unreadable."""
    try:
        with open(os.path.join(TF, "scripts", "items", "items_game.txt"), encoding="utf-8", errors="replace") as f:
            text = f.read()
    except OSError:
        return set()
    at = text.find('"master_maps_list"')
    out, depth, prev = set(), 0, ""
    if at < 0:
        return out
    for kind, val, _, _ in umc_tokens(text[at + len('"master_maps_list"'):]):
        if kind == "{":
            depth += 1
        elif kind == "}":
            depth -= 1
            if depth <= 0:
                break
        elif depth == 2 and prev == "name":
            out.add(val.lower())
        prev = val.lower() if kind == "s" and prev != "name" else ""
    return out


def umc_tokens(text):
    """KeyValues tokens of umc_mapcycle.txt: (kind, value, start, end), comments skipped."""
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c.isspace():
            i += 1
        elif text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
        elif c in "{}":
            yield c, c, i, i + 1
            i += 1
        elif c == '"':
            j = i + 1
            while j < n and text[j] != '"':
                j += 2 if text[j] == "\\" else 1
            yield "s", text[i + 1:j], i, min(j + 1, n)
            i = j + 1
        else:
            j = i
            while j < n and not text[j].isspace() and text[j] not in '{}"':
                j += 1
            yield "s", text[i:j], i, j
            i = j


def umc_maps(text):
    """Map entries of a UMC map cycle: [(group, map, start, end)], end after the map's closing brace."""
    toks = list(umc_tokens(text))
    out, depth, group, k = [], 0, "", 0
    while k < len(toks):
        kind, val, start, _ = toks[k]
        if kind == "{":
            depth += 1
        elif kind == "}":
            depth -= 1
        elif kind == "s" and k + 1 < len(toks) and toks[k + 1][0] == "{":
            if depth == 1:
                group = val
            elif depth == 2:  # "map" { ... }: find its closing brace
                d, m = 0, k + 1
                while m < len(toks):
                    d += {"{": 1, "}": -1}.get(toks[m][0], 0)
                    if d == 0:
                        break
                    m += 1
                out.append((group, val, start, toks[min(m, len(toks) - 1)][3]))
                k = m
        elif kind == "s" and k + 1 < len(toks) and toks[k + 1][0] == "s":
            k += 1  # "key" "value"
        k += 1
    return out


def cut_lines(text, spans):
    """Remove spans (start, end), with their line when nothing else is on it."""
    for start, end in sorted(spans, reverse=True):
        a = start
        while a > 0 and text[a - 1] in " \t":
            a -= 1
        b = end
        while b < len(text) and text[b] in " \t":
            b += 1
        if (a == 0 or text[a - 1] == "\n") and (b == len(text) or text[b] in "\r\n"):
            start, end = a, b + (2 if text.startswith("\r\n", b) else 1 if b < len(text) else 0)
        text = text[:start] + text[end:]
    return text


def maps_of(path, text):
    """The maps of a list's text, in file order."""
    if path == UMC_FILE:
        return [m for _, m, _, _ in umc_maps(text)]
    lines = (ln.split("//", 1)[0].strip() for ln in text.splitlines())
    return [m for m in lines if m and valid_name(m)]


def without(path, text, gone):
    """The text of a list without these maps."""
    if path == UMC_FILE:
        return cut_lines(text, [(a, b) for _, m, a, b in umc_maps(text) if m in gone])
    return "".join(ln for ln in text.splitlines(True) if ln.split("//", 1)[0].strip() not in gone)


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return {}


def remote_head(url):
    """(code, etag, length) of a FastDL file; code 0 when FastDL could not be asked."""
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            etag = (r.headers.get("ETag") or "").replace("W/", "").strip('"')
            return r.status, etag, int(r.headers.get("Content-Length") or 0)
    except urllib.error.HTTPError as e:
        return e.code, "", 0
    except (OSError, ValueError):
        return 0, "", 0


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def remote_bsp_sha256(url):
    """sha256 of the unpacked FastDL .bsp.bz2, streamed (nothing written to disk); "" on any failure."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    h, dec, total = hashlib.sha256(), bz2.BZ2Decompressor(), 0
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            for chunk in iter(lambda: r.read(1 << 20), b""):
                if dec.eof:
                    break
                out = dec.decompress(chunk, 1 << 24)
                while True:
                    total += len(out)
                    if total > MAX_BSP:
                        return ""
                    h.update(out)
                    if dec.eof or dec.needs_input:
                        break
                    out = dec.decompress(b"", 1 << 24)
        return h.hexdigest() if dec.eof else ""
    except (OSError, ValueError, EOFError):
        return ""


def check_map(name, stock, cache, deep):
    """"ok" | "workshop" | "stock" | "unknown" (FastDL did not answer) | "no_download" | "differs"."""
    if name.lower().startswith("workshop"):
        return "workshop", ""
    if name.lower() in stock:
        return "stock", ""
    local = bsp_path(name)
    has_local = os.path.isfile(local)
    url = FASTDL + name + ".bsp.bz2"
    code, etag, length = remote_head(url)
    if code == 404:
        if not stock:
            return "unknown", "stock map list unreadable, cannot tell a stock map"
        return "no_download", "FastDL has no " + name + ".bsp.bz2"
    if code != 200:
        return "unknown", f"FastDL answered {code or 'nothing'}"
    if not deep or not has_local:
        return "ok", ""
    stt = os.stat(local)
    key = f"{stt.st_size}:{int(stt.st_mtime)}:{etag}:{length}"
    hit = cache.get(name)
    if hit and hit.get("key") == key:
        return hit["result"], hit.get("detail", "")
    remote = remote_bsp_sha256(url)
    if not remote:
        return "unknown", "FastDL copy could not be read"
    result, detail = ("ok", "") if remote == sha256_file(local) else (
        "differs", "unpacked FastDL file is not the server's map")
    cache[name] = {"key": key, "result": result, "detail": detail, "checked": int(time.time())}
    return result, detail


def guard(apply=False, deep=True):
    """Check every map of the live map lists; with apply, take the failing ones out. Return the report."""
    stock = stock_maps()
    with STATE_LOCK:
        st = load_state()
    keep = {st.get("current", ""), st.get("next", "")} - {""}
    cache, uncut = load_json(GUARD_CACHE), load_json(GUARD_FULL)
    texts, full = {}, {}  # a list as it is, and as it was before this tool cut it
    for path in (MAPCYCLE, UMC_FILE):
        with contextlib.suppress(FileNotFoundError):
            with open(path, encoding="utf-8", errors="replace") as f:
                texts[path] = full[path] = f.read()
            was = uncut.get(path)
            if was and was["left"] == sha256_text(texts[path]):
                full[path] = was["full"]
    out = {p: set(maps_of(p, full[p])) - set(maps_of(p, texts[p])) for p in texts}
    gone = set().union(*out.values())
    results = {}
    for name in dict.fromkeys(m for p in texts for m in maps_of(p, full[p])):
        if not valid_name(name):
            continue
        try:  # a map comes back only after the whole check
            results[name] = check_map(name, stock, cache, deep or name in gone)
        except ValueError:
            continue
    bad = {m: r for m, r in results.items() if r[0] in ("no_download", "differs")}
    passed = {m for m, r in results.items() if m not in bad and r[0] != "unknown"}
    base = {p: without(p, full[p], out[p] - passed) for p in texts}
    kept = {m: "running or next map" for m in bad if m in keep}
    # never empty a UMC group or the mapcycle
    groups = {}
    for g, m, _, _ in umc_maps(base.get(UMC_FILE, "")):
        groups.setdefault(g, []).append(m)
    for g, ms in groups.items():
        left = [m for m in ms if m not in bad or m in kept]
        if not left:
            for m in ms:
                kept.setdefault(m, f"last map of UMC group {g!r}")
    cycle = maps_of(MAPCYCLE, base.get(MAPCYCLE, ""))
    if cycle and not [m for m in cycle if m not in bad or m in kept]:
        for m in cycle:
            kept.setdefault(m, "last map of the mapcycle")
    listed = {m for p in base for m in maps_of(p, base[p])}
    kept = {m: why for m, why in kept.items() if m in listed}
    drop = {m for m in bad if m in listed and m not in kept}
    dropped = {m: results[m][0] for m in sorted(drop | (gone - listed)) if m in results}
    if apply:
        for path, text in texts.items():
            new = without(path, base[path], drop)
            if new != full[path]:
                uncut[path] = {"full": full[path], "left": sha256_text(new)}
            else:
                uncut.pop(path, None)
            if new != text:
                write_atomic(path, new)
        write_atomic(GUARD_FULL, json.dumps(uncut, indent=1, sort_keys=True))
        for m in sorted(drop):
            log(f"guard: {m} taken out of rotation: {bad[m][0]} ({bad[m][1]})")
        for m in sorted(gone & listed - drop):
            log(f"guard: {m} is back in rotation: players can download it again")
    for m, why in sorted(kept.items()):
        if m in bad:
            log(f"guard: {m} fails ({bad[m][0]}) but stays: {why}")
    report = {
        "time": int(time.time()), "checked": len(results), "stock_maps": len(stock), "applied": apply,
        "dropped": dropped if apply else {}, "would_drop": {} if apply else dropped,
        "kept_failing": {m: why for m, why in sorted(kept.items()) if m in bad},
        "unknown": {m: d for m, (r, d) in sorted(results.items()) if r == "unknown"},
        "counts": {r: sum(1 for x, _ in results.values() if x == r) for r in sorted({x for x, _ in results.values()})},
    }
    os.makedirs(os.path.dirname(GUARD_REPORT), exist_ok=True)
    write_atomic(GUARD_CACHE, json.dumps(cache, indent=1, sort_keys=True))
    write_atomic(GUARD_REPORT, json.dumps(report, indent=1, sort_keys=True))
    return report


def write_atomic(path, text):
    d = os.path.dirname(path) or "."
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".guard.")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    with contextlib.suppress(FileNotFoundError):
        shutil.copymode(path, tmp)
    os.replace(tmp, path)


def main(argv):
    if any(a not in ("--apply", "--quick") for a in argv[1:]):
        print(__doc__)
        return 2
    rep = guard(apply="--apply" in argv[1:], deep="--quick" not in argv[1:])
    print(json.dumps(rep, indent=1, sort_keys=True))
    return 1 if rep["dropped"] or rep["would_drop"] or rep["kept_failing"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
