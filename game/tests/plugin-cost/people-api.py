#!/usr/bin/env python3
"""The Game API's answers for the case x1000-people-scenes of game/tests/plugin-cost.sh: a local stand-in, not the API.

people-api.py <port> <file>

As api.py, and Person 01 to 99 (SteamID64 765611980000000<nn>) have a profile: a level, a name tag and a dye, every second
one a title and Titan+, every fourth a rainbow name, and three campaign contracts and two daily ones on the side panel.
Their events are taken and change nothing. Each request goes to <file>. It listens on 127.0.0.1 only.
"""
import json
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SNAPSHOT = re.compile(r"/players/765611980000000(\d\d)/snapshot")
# What the real API sends with every start and batch answer; titan-api reads each of these.
TUNING = {
    "counterFlushMs": 15000,
    "flushIntervalMs": 5000,
    "maxBatch": 100,
    "pressLane": True,
    "revPollMs": 20000,
}


def sections(person):
    plus, contracts, daily = person % 2 == 0, [], []
    for at in range(3):
        contracts.append({"id": f"{person:08x}{at:016x}", "module": "kill", "name": f"Campaign contract {at + 1}",
            "setId": f"{1:024x}", "setName": "Campaign", "categoryId": f"{2:024x}", "goal": 100000, "progress": 1200 * at,
            "pinned": True, "filter": {"v": 1}})
    for at in range(2):
        daily.append({"id": f"{person:08x}{at + 16:016x}", "questId": f"{at + 3:024x}", "code": "kill",
            "description": f"Defeat 100000 players in any way you like ({at + 1})", "goal": 100000, "progress": 40 * at,
            "rarity": "Common", "reward": {"xp": 100}, "expiresAt": int(time.time()) + 86400, "filter": {"v": 1}})
    tracked = [{"kind": "challenge", "id": row["id"]} for row in contracts] + [{"kind": "quest", "id": row["id"]} for row in daily]
    profile = {"name": f"Person {person:02d}", "username": f"person{person:02d}", "level": person * 7, "score": person * 90000,
        "country": "DE", "description": "Plays every evening", "plus": {"active": plus}}
    if plus:
        profile["title"] = {"name": "Bridge Keeper", "color": "FFD700"}
    return {
        "profile": profile,
        "settings": {"levelHud": 1 + person % 3, "levelHudPercent": 1, "levelHudTitle": 1, "targetHud": 1, "targetHudSpawn": 1,
            "sidePanel": person % 2, "spectators": 1, "panelMode": person // 2 % 2, "levelTiers": 1, "chatBubbles": 1,
            "botChat": 1, "tips": 1, "saySounds": 1, "saySoundsChat": 1},
        "plus": {"targetHudColor": "33CCFFFF", "chatRainbowTag": person % 4 == 0, "chatRainbowName": person % 4 == 0,
            "chatRainbowMessage": person % 8 == 0},
        "loadout": {"slots": {
            "nametag": {"name": "Name Tag: Frosty", "function": "7FD4FF", "itemRef": f"{person:024x}"},
            "namedye": {"name": "Name Dye", "function": "FF8080,8080FF"},
            "badge": {"name": "Badge: Winner", "quality": "Unique"},
        }},
        "tracking": {"max": 10, "items": tracked},
        "challenges": {"items": contracts},
        "quests": {"max": 5, "completed": 12, "items": daily},
        "wallet": {"credits": 123456, "gems": 40},
    }


def flat(value, path, out):
    """As the website flattens a section: text values, and the length of a list. A rule stays in the live section."""
    if isinstance(value, dict):
        for key, inner in value.items():
            if key != "filter":
                flat(inner, f"{path}.{key}", out)
    elif isinstance(value, list):
        out[f"{path}.length"] = str(len(value))
        for at, inner in enumerate(value):
            flat(inner, f"{path}.{at}", out)
    else:
        out[path] = str(int(value)) if isinstance(value, bool) else str(value)
    return out


def snapshot(person):
    parts = sections(person)
    return {"flat": {name: flat(part, name, {}) for name, part in parts.items()}, "sections": parts,
        "revs": {name: "r1" for name in parts}}


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body, headers=()):
        with open(sys.argv[2], "a", encoding="utf-8") as log:
            log.write(f"{self.command} {self.path.split('?')[0]} {status}\n")
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, now = self.path.split("?")[0], int(time.time())
        person = SNAPSHOT.fullmatch(path)
        if path == "/ping":
            self.answer(200, {"serverTime": now})
        elif path == "/bootstrap":
            self.answer(200, {"api": {"events": {}, "tuning": TUNING}, "flat": {}, "sections": {},
                "serverTime": now})
        elif path == "/legends":
            self.answer(200, {"legends": [], "roster": []})
        elif person:
            self.answer(200, snapshot(int(person[1])), [("ETag", '"r1"')])
        else:
            self.answer(404, {"error": "not in this test"})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path, now = self.path.split("?")[0], int(time.time())
        if path == "/players:revs":
            self.answer(200, {"serverTime": now, "revs": {}})
            return
        if path != "/events:batch":
            self.answer(404, {"error": "not in this test"})
            return
        events = json.loads(body).get("events", [])
        self.answer(200, {"serverTime": now, "notices": [], "hot": {}, "revs": {}, "config": TUNING,
            "results": [{"id": event.get("id"), "status": "applied"} for event in events]})

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
