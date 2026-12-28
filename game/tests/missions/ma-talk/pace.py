#!/usr/bin/env python3
"""Machine Attacks pacing, second pass (titantf/titan#715): shorter story text and less dead time.

  pace.py <dump.json> <map> <translation.cfg> <popfile> <outdir> [<live.cfg>]
  pace.py --table <outdir>             (markdown table of every report in <outdir>)

Writes <outdir>/<map>.cfg (titan-matalk edits, replacing the first pass) and <outdir>/<map>.json (report with
the timings of the map as made, with <live.cfg> applied, and with the new edits applied).

Rules:
- A scene is one output list (one entity, one output) that shows at least one story line (a Display of a
  game_text). Lists without a line keep their timing; their length still counts for the lists that call them.
- The list is cut into steps (its outputs at one time). The wait after a step shrinks to what that step needs:
  a line its reading time, a relay or counter it calls the (new) length of that relay's lists, a door 1 s, an
  env_fade its fade, music, sounds and effects nothing. After robots, a boss, damage, an objective, players,
  anything unknown, or a relay that leads to any of these, the wait stays: that is gameplay.
- Before damage or a boss the wait is never cut below 3 s (or its old length), so a warning still warns.
- A gameplay window (one target switched at two times in the list, such as a hurt trigger on and later off, or a
  door opened and closed) keeps every wait inside it. So does a playlist: music started, faded or stopped at two
  times in one list (titantf/titan#1345: tracks 4 and 7 minutes apart started within a second).
- A line stays up for its reading time: a later step or a called relay that shows text on the same channel waits
  for it, also with sounds in between (titantf/titan#3132).
- The wait before a scene's first line drops to 0.5 s. Waits only get shorter, every step at least 0.1 s after
  the one before it, so the order inside every list stays the same.
- Text: fade in and fade out 0.25 s, hold time the reading time (0.5 s + 1 s per 17 letters, at least 1.5 s),
  never longer than before. Counters (under 6 letters) and lasting HUD text (held over 30 s) keep theirs.
- GUARDS: outputs whose script call failed once the boss was gone get a check in front of it (titantf/titan#1579).
"""
import collections, json, os, sys

from matalk import COSMETIC, TALK, Map, kv_file, popfile, write_cfg

CPS, READ_BASE, READ_MIN, PAD, FADE, EPS = 17.0, 0.5, 1.5, 0.15, 0.25, 0.1
LEAD, DOOR, WARN, HOLD_MAX, SHORT = 0.5, 1.0, 3.0, 30.0, 6
CALLS = ("trigger", "fireuser1", "fireuser2", "fireuser3", "fireuser4", "add", "subtract", "setvalue",
         "setvaluenofire", "test", "invalue", "compare", "setvaluecompare", "pickrandom", "pickrandomshuffle")
SWITCH = ("enable", "disable", "toggle", "open", "close", "turnon", "turnoff", "start", "stop", "show", "hide",
          "enablecollision", "disablecollision", "lock", "unlock", "setanimation", "setdefaultanimation")
# map: (hammer id, script entity, call, condition) of a boss's OnHealthChanged. The game clears a broken entity's
# name before the queued call runs, so a script that looks the boss up by name found nothing on the last hit. The
# entity itself stays valid until the end of the frame, so its health is what counts (#3616).
GUARDS = {
    "mvm_ma_ep11_3_v5": (("10823", "scripthealth", "healthshow1()", "caller&&caller.IsValid()&&caller.GetHealth()>0"),
                         ("10831", "scripthealth", "healthshow2()", "caller&&caller.IsValid()&&caller.GetHealth()>0")),
    "mvm_ma_ep14_3_v5": (("2426264", "script", "healthShow1()", "caller&&caller.IsValid()&&caller.GetHealth()>0"),),
}
GAMEPLAY = ("robots", "bosses", "damage", "objectives", "players", "other")
STOP = ("robots", "bosses", "damage", "objectives", "players")


def read_time(chars):
    return max(READ_MIN, READ_BASE + chars / CPS)


def apply_cfg(dump, path):
    """The map's entities with a titan-matalk file applied (as the plugin does: the first unedited old value)."""
    ents = [list(map(list, e)) for e in dump["entities"]]
    if not path or not os.path.exists(path):
        return ents
    import re
    by_id = collections.defaultdict(list)
    for e in ents:
        for k, v in e:
            if k == "hammerid":
                by_id[v].append(e)
    done = set()
    for line in open(path, encoding="utf-8"):
        f = dict(re.findall(r'"(\w+)" "([^"]*)"', line))
        if "key" not in f:
            continue
        for e in by_id.get(f["id"], []):
            for n, kv in enumerate(e):
                if (id(e), n) in done or kv[0] != f["key"] or kv[1].replace("\x1b", ",") != f["old"]:
                    continue
                if "delay" in f:
                    sep = "\x1b" if "\x1b" in kv[1] else ","
                    p = kv[1].split(sep); p[-2] = f["delay"]; kv[1] = sep.join(p)
                else:
                    kv[1] = f["new"]
                done.add((id(e), n)); break
            else:
                continue
            break
    return [[tuple(kv) for kv in e] for e in ents]


class Pace:
    def __init__(self, m, sounds):
        self.m, self.sounds = m, sounds
        self.lists = {}
        for i in range(len(m.ents)):
            for key, outs in m.outputs(i).items():
                self.lists[(i, key)] = outs
        self.by_ent = collections.defaultdict(list)
        for (i, key) in self.lists:
            self.by_ent[i].append(key)
        self.new, self.span_memo, self.busy, self.kept = {}, {}, set(), collections.Counter()
        self.play_memo = {}

    def cat(self, o, me):
        if self.is_talk(o, me):
            return "talk"
        if any(self.m.cls(t) == "env_explosion" for t in self.m.resolve(o["target"], me)):
            return "damage"
        return self.m.category(o, me)

    def plays(self, i):
        """Whether an entity's lists (or the relays they call) start robots, a boss, damage or an objective."""
        if i in self.play_memo:
            return self.play_memo[i]
        self.play_memo[i] = False          # a cycle adds nothing new
        hit = False
        for key in self.by_ent[i]:
            for o in self.lists[(i, key)]:
                c = self.cat(o, i)
                if c in STOP or (o["input"].lower() in CALLS and
                                 any(self.plays(t) for t in self.m.resolve(o["target"], i) if t != i)):
                    hit = True
        self.play_memo[i] = hit
        return hit

    def is_talk(self, o, me):
        tg = self.m.resolve(o["target"], me)
        return bool(tg) and all(self.m.cls(t) in TALK for t in tg)

    def is_line(self, o, me):
        return o["input"].lower() == "display" and self.is_talk(o, me)

    def need(self, ids):
        m = self.m
        chars = sum(len(m.text(x)) for x in ids)
        scan = max((float(m.ents[x].get("fadein") or 0) * len(m.text(x)) for x in ids
                    if m.ents[x].get("effect") == "2"), default=0.0)
        fin = max((min(float(m.ents[x].get("fadein") or 0), FADE) for x in ids if m.ents[x].get("effect") != "2"), default=0.0)
        return fin + scan + read_time(chars) + PAD

    def span(self, i):
        """How long an entity's lists run once called (after this pass, with the reading time of their last line),
        following the relays they call."""
        if i in self.span_memo:
            return self.span_memo[i]
        if i in self.busy:
            return float("inf")
        self.busy.add(i)
        end = 0.0
        for key in self.by_ent[i]:
            outs, new = self.lists[(i, key)], self.timeline(i, key)
            for o in outs:
                inp = o["input"].lower()
                after = self.call_hold(o, i) if inp in CALLS else self.need(self.m.resolve(o["target"], i)) \
                    if inp == "display" and self.is_talk(o, i) else 0.0
                end = max(end, new[id(o)] + after)
        self.busy.discard(i)
        self.span_memo[i] = end
        return end

    def channels(self, o, me, seen=()):
        """The text channels one output writes to, following the relays it calls."""
        m = self.m
        if self.is_line(o, me):
            return {m.ents[t].get("channel", "") for t in m.resolve(o["target"], me)}
        if o["input"].lower() not in CALLS:
            return set()
        return {c for t in m.resolve(o["target"], me) if t != me and t not in seen for key in self.by_ent[t]
                for x in self.lists[(t, key)] for c in self.channels(x, t, (*seen, me, t))}

    def lead(self, i, key):
        """The wait before a list's first line: longer when the step that calls the list shows a line itself."""
        lead = LEAD
        first = min(o["delay"] for o in self.lists[(i, key)])
        mine = set().union(*(self.channels(o, i) for o in self.lists[(i, key)] if o["delay"] == first))
        for (j, _), outs in self.lists.items():
            for c in outs:
                if j == i or c["input"].lower() not in CALLS or i not in self.m.resolve(c["target"], j):
                    continue
                lead = max([lead] + [self.need(self.m.resolve(o["target"], j)) for o in outs
                                     if o["delay"] == c["delay"] and self.is_line(o, j) and self.channels(o, j) & mine])
        return lead

    def call_hold(self, o, me):
        return max((self.span(t) for t in self.m.resolve(o["target"], me) if t != me), default=0.0)

    def hold(self, o, me, cat):
        """What one output needs before the next step of its list may start."""
        m, inp = self.m, o["input"].lower()
        if cat == "talk":
            return self.need(self.m.resolve(o["target"], me)) if inp == "display" else 0.0
        if cat in GAMEPLAY:
            return float("inf")
        if cat == "effects":
            tg = m.resolve(o["target"], me)
            return max((float(m.ents[t].get("duration") or 0) + float(m.ents[t].get("holdtime") or 0)
                        for t in tg if m.cls(t) == "env_fade"), default=0.0)
        if cat == "doors":
            return DOOR
        if cat == "logic":
            if inp not in CALLS:
                return 0.0
            if any(self.plays(t) for t in m.resolve(o["target"], me) if t != me):
                return float("inf")     # the relay starts gameplay: the wait after it is part of the fight
            return self.call_hold(o, me)
        return 0.0  # music, sound, a target that is not in the map

    def timeline(self, i, key):
        """New delay of every output of one list (by id of the output)."""
        if (i, key) in self.new:
            return self.new[(i, key)]
        outs, m = self.lists[(i, key)], self.m
        same = {id(o): o["delay"] for o in outs}
        self.new[(i, key)] = same          # a list that calls itself sees its own old timing
        if not any(self.is_line(o, i) for o in outs):
            return same
        cat = {id(o): self.cat(o, i) for o in outs}
        steps = collections.defaultdict(list)
        for o in outs:
            steps[o["delay"]].append(o)
        times = sorted(steps)
        switch = collections.defaultdict(set)
        for o in outs:
            if cat[id(o)] not in COSMETIC + ("talk", "missing") and o["input"].lower() not in CALLS:
                switch[o["target"].lower()].add(o["delay"])
        windows = [(min(t), max(t)) for t in switch.values() if len(t) > 1]
        # A playlist: music started, faded or stopped at two times in one list keeps its spacing (#1345).
        # The wave start and end jingles (music/mvm_*) are no tracks.
        tunes = {o["delay"] for o in outs if cat[id(o)] == "music" and not all(
            "mvm_" in self.m.ents[t].get("message", "").lower() for t in self.m.resolve(o["target"], i))}
        if len(tunes) > 1:
            windows.append((min(tunes), max(tunes)))
        # A sound started and later stopped in one list keeps its length: a siren, a gas leak (#4680).
        for a in outs:
            if cat[id(a)] == "sound" and a["input"].lower() == "playsound":
                stops = [o["delay"] for o in outs if o["target"].lower() == a["target"].lower()
                         and o["input"].lower() == "stopsound" and o["delay"] > a["delay"]]
                if stops:
                    windows.append((a["delay"], min(stops)))
        nt = {}
        first = times[0]
        if first > 0 and any(self.is_line(o, i) for o in steps[first]):
            nt[first] = min(first, self.lead(i, key))
        else:
            nt[first] = first
        read = {}                          # text channel: when its line has been read
        for a, b in zip(times, times[1:]):
            old = b - a
            for o in steps[a]:
                if self.is_line(o, i):
                    for c in self.channels(o, i):
                        read[c] = nt[a] + self.need(m.resolve(o["target"], i))
            if any(w0 <= a and b <= w1 for w0, w1 in windows):
                self.kept["window"] += 1; nt[b] = nt[a] + old; continue
            hold = max(self.hold(o, i, cat[id(o)]) for o in steps[a])
            if any(cat[id(o)] in ("damage", "bosses") for o in steps[b]):
                hold = max(hold, WARN)
            if hold == float("inf"):
                self.kept[next((cat[id(o)] for o in steps[a] if cat[id(o)] in GAMEPLAY), "relay")] += 1
            busy = max((read.get(c, 0.0) - nt[a] for o in steps[b] for c in self.channels(o, i)), default=0.0)
            nt[b] = nt[a] + min(old, max(hold, busy, EPS))
        out = {id(o): round(nt[o["delay"]], 2) for o in outs}
        self.new[(i, key)] = out
        return out

    def run(self):
        edits, scenes = [], []
        for (i, key), outs in self.lists.items():
            new = self.timeline(i, key)
            if not any(self.is_line(o, i) for o in outs):
                continue
            e = self.m.ents[i]
            old_end, new_end = max(o["delay"] for o in outs), max(new.values())
            scenes.append({"entity": e.get("targetname") or e.get("classname"), "id": e.get("hammerid", ""),
                           "output": key, "old": round(old_end, 2), "new": round(new_end, 2)})
            for o in outs:
                if abs(new[id(o)] - o["delay"]) >= 0.01:
                    edits.append({"id": e.get("hammerid", ""), "class": e.get("classname", ""),
                                  "name": e.get("targetname", ""), "key": key,
                                  "old": o["value"].replace("\x1b", ","), "delay": f"{new[id(o)]:g}"})
        edits += self.texts()
        return edits, scenes

    def texts(self):
        m, edits = self.m, []
        shown = {t for (i, key), outs in self.lists.items() for o in outs if self.is_line(o, i)
                 for t in m.resolve(o["target"], i)}
        for x in sorted(shown):
            e = m.ents[x]
            if "holdtime" not in e or len(m.text(x)) < SHORT:
                continue
            fi, ho, fo = (float(e.get(k) or 0) for k in ("fadein", "holdtime", "fadeout"))
            if ho > HOLD_MAX:
                continue
            scan = e.get("effect") == "2"
            nfi, nfo = (fi, fo) if scan else (min(fi, FADE), min(fo, FADE))
            nho = round(min(ho, read_time(len(m.text(x)))), 2)
            for k, old, nv in (("fadein", e.get("fadein"), nfi), ("fadeout", e.get("fadeout"), nfo), ("holdtime", e.get("holdtime"), nho)):
                if old is not None and abs(float(old) - nv) >= 0.01:
                    edits.append({"id": e.get("hammerid", ""), "class": e.get("classname", ""), "name": e.get("targetname", ""),
                                  "key": k, "old": old, "new": f"{nv:g}"})
        return edits


def guards(m, mapname):
    """The GUARDS edits of this map, for the bosses it has."""
    by_id = {e.get("hammerid", ""): e for e in m.ents}
    return [{"id": i, "class": by_id[i].get("classname", ""), "name": by_id[i].get("targetname", ""),
             "key": "OnHealthChanged", "old": f"{script},RunScriptCode,{call},0,-1",
             "new": f"{script},RunScriptCode,if({check}){call},0,-1"}
            for i, script, call, check in GUARDS.get(mapname, ()) if i in by_id]


def first_fight(m, waves):
    """Seconds from wave 1's start until the map first sends robots or a boss (following relays), or None."""
    if not waves:
        return None
    best, seen = [float("inf")], set()
    lists = collections.defaultdict(list)
    for i in range(len(m.ents)):
        for key, outs in m.outputs(i).items():
            lists[i].extend(outs)

    def walk(name, t, me, depth):
        if depth > 12 or t >= best[0]:
            return
        for x in m.resolve(name, me):
            if (x, round(t, 1)) in seen:
                continue
            seen.add((x, round(t, 1)))
            for o in lists[x]:
                c = m.category(o, x)
                if c in ("robots", "bosses") and o["input"].lower() not in ("disable", "kill", "stop", "turnoff"):
                    best[0] = min(best[0], t + o["delay"])
                elif o["input"].lower() in CALLS:
                    walk(o["target"], t + o["delay"], x, depth + 1)
    for name in waves[0]["start"] + waves[0]["init"]:
        walk(name, 0.0, -1, 0)
    return None if best[0] == float("inf") else round(best[0], 1)


def story_time(m):
    """Total length of all scenes (lists with a story line), seconds."""
    total = 0.0
    for i in range(len(m.ents)):
        for key, outs in m.outputs(i).items():
            if any(o["input"].lower() == "display" and (tg := m.resolve(o["target"], i)) and
                   all(m.cls(t) in TALK for t in tg) for o in outs):
                total += max(o["delay"] for o in outs)
    return round(total, 1)


def timings(ents, tr, waves):
    m = Map({"entities": ents}, tr)
    return {"first_fight": first_fight(m, waves), "story": story_time(m)}


def table(outdir):
    def f(v):
        return "-" if v is None else f"{v:g}"
    rows = ["| Map | Edits | First fight: made / live / new (s) | Story: made / live / new (s) | Kept waits |",
            "|---|---|---|---|---|"]
    for name in sorted(os.listdir(outdir)):
        if not name.endswith(".json"):
            continue
        r = json.load(open(os.path.join(outdir, name)))
        o, lv, n = r["original"], r["live"] or {}, r["new"]
        kept = ", ".join(f"{k} {v}" for k, v in sorted(r["kept"].items())) or "-"
        rows.append(f'| {r["map"]} | {r["edits"]} | {f(o["first_fight"])} / {f(lv.get("first_fight"))} / '
                    f'{f(n["first_fight"])} | {f(o["story"])} / {f(lv.get("story"))} / {f(n["story"])} | {kept} |')
    print("\n".join(rows))


if __name__ == "__main__" and sys.argv[1:2] == ["--table"]:
    table(sys.argv[2])
elif __name__ == "__main__":
    dump_path, mapname, trpath, poppath, outdir = sys.argv[1:6]
    live = sys.argv[6] if len(sys.argv) > 6 else None
    dump, tr, waves = json.load(open(dump_path)), kv_file(trpath), popfile(poppath)
    p = Pace(Map(dump, tr), dump.get("sounds", {}))
    edits, scenes = p.run()
    edits += guards(p.m, mapname)
    edits = [e for e in edits if '"' not in e["old"] and "\\" not in e["old"]]
    os.makedirs(outdir, exist_ok=True)
    cfg = os.path.join(outdir, mapname + ".cfg")
    write_cfg(cfg, mapname, edits, "shorter story text and waits", "pace.py")
    report = {"map": mapname, "edits": len(edits), "kept": dict(p.kept), "scenes": scenes,
              "first_spawn_wait": min(waves[0]["waits"]) if waves and waves[0]["waits"] else None,
              "original": timings(dump["entities"], tr, waves),
              "live": timings(apply_cfg(dump, live), tr, waves) if live else None,
              "new": timings(apply_cfg(dump, cfg), tr, waves)}
    json.dump(report, open(os.path.join(outdir, mapname + ".json"), "w"), indent=1)
    print(json.dumps({k: report[k] for k in ("map", "edits", "kept", "original", "live", "new")}))
