#!/usr/bin/env python3
"""The website's answers for game/tests/consumables.sh: a local stand-in, not the API.

consumables-api.py <port> <dir>

The players are Person 1 to 9, SteamID64 7656119800000000<n>. Everyone has 50 of every consumable; an item's reference is
its function, and the Inflatable Torso has a chance to fail. A use is taken and answered as the website does it: an event
that comes a second time is a `duplicate` with the first answer, and a use is given back once.

<dir>/rules is read for every batch and says what else happens with the uses of one item:
  reject <item> <code>    refused
  fizzle <item>           taken, and the chance to fail took it
  slow <item> <seconds>   taken, and the answer comes late
  drop <item>             taken, and the first answer is lost: the connection closes without one
  none

<dir>/events gets "consume <person> <item>" for a use that was taken and "undelivered <person> <item>" for one given back,
<dir>/requests.log every request. It listens on 127.0.0.1 only.
"""
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIR = Path(sys.argv[2])
STEAM = "7656119800000000"
SLOT_ITEM = "Item_InflatableHead"
CHANCY = "Item_InflatableTorso"
ITEMS = """
AbyssBreak AirDive Anomaly Armageddon BasketOfEggs BeHorsemann BeLegend1 BeLegend2 BeLegend3 BeLegend4 BeLegend5 BeLegend6
BeLegend7 BeMerasmus BeSaxtonHale BeastSoul BlackHole BotSpawner BountyBalloon BuddyBond CallOfSentry CashMagnet
ChainLightning ChangeClass ChaosRTD ChatMegaphone CongaLine ContractBooster CrumpkinPatch Deflator DrTrager DuckRain
DudNuke EmoteEnlarger EmoteSpray EncoreTicket EntryTicket EscapeTicket EternalMidnight FireworksFinale FireworksShow
GiantYourself Giftapult GlowingDust GoldenKey GrandFinale GraveSurprise HauntTicket HorsemannEgg HotPotato InflatableHands
InflatableHead InflatableTorso JuggernautDisc KickYourself KillFeedGlow Launchpad LegendEgg1 LegendEgg2 LegendEgg3
LegendEgg4 LegendEgg5 LegendEgg6 LegendEgg7 LootRadar LuckyRTD MagicCircle MapBallot MedalShower MegaHulk MerasmusEgg
MeteorShower MiniMonoculus Mirror MonoculusEgg MoonBoots MvMCashPack MvMCashPackHuge MvMCashPackJackpot MvMCashPackLarge
MvMTourTicket NecroSmashAll Nuke PandorasCamp PartyPack PartyPopper Pinata PocketRTD QuestAlter QueueCutter RandomTeleport
Reanimate RiseFromTheDead RoyalDelivery RoyalTitan RoyaleEmote RoyaleEmoteMythic SSfSS SameRTD SaxtonHaleEgg Saxxy Shield
Showdown SimonSays SkeletonHordeEgg Slender_SpecialRound SpaceWarp SpellCaller SpinTheWheel StackOfChests StruckByLightning
TeamCriticals ThanosSnap TheDesigner TimeController TriviaBlitz WeatherMachine ZombieHordeEgg
""".split()
SERVER_SIDE = {f"Item_{name}" for name in ("StackOfChests", "BasketOfEggs", "QuestAlter", "GoldenKey", "PartyPack", "ContractBooster", "Giftapult", "MvMTourTicket")}
answers = {}  # event id: the answer it got
taken = {}  # event id of a use: (person, item), until it is given back
lock = threading.Lock()


def rule_for(item):
    try:
        words = (DIR / "rules").read_text(encoding="utf-8").split()
    except FileNotFoundError:
        return "none", ""
    return (words[0], words[2] if len(words) > 2 else "") if len(words) > 1 and words[1] == item else ("none", "")


def note(name, line):
    with open(DIR / name, "a", encoding="utf-8") as log:
        log.write(line + "\n")


def snapshot():
    sections = {
        "inventory": {"consumables": {f"Item_{name}": 50 for name in ITEMS}, "failChances": {CHANCY: 50}},
        "loadout": {"slots": {"consumable1": {"itemRef": SLOT_ITEM, "name": "Inflatable Head", "quality": "Common", "function": SLOT_ITEM}}},
    }
    return {"flat": {name: flat(section, name, {}) for name, section in sections.items()}, "sections": sections, "revs": {"inventory": "r1", "loadout": "r1"}}


def flat(value, path, out):
    if isinstance(value, dict):
        for key, inner in value.items():
            flat(inner, f"{path}.{key}", out)
    else:
        out[path] = str(value)
    return out


def refused(code):
    return {"status": "rejected", "code": code, "message": code}


def consume(event, person):
    payload = event["payload"]
    item = payload["itemRef"]
    kind, word = rule_for(item)
    if kind == "reject":
        return refused(word), 0, False
    taken[event["id"]] = (person, item)
    note("events", f"consume {person} {item}")
    result = {
        "serverSide": item in SERVER_SIDE, "slot": payload.get("slot", 1), "grants": [],
        "questAltered": item == "Item_QuestAlter", "remaining": 49, "unequipped": False,
        "item": {"itemRef": item, "function": item, "name": item[5:], "quality": "Common"},
    }
    if item == "Item_Giftapult":  # its gift goes to somebody on the server
        result["grants"] = [{"steamId": f"{STEAM}1", "name": "Inflatable Head", "quality": "Common"}]
    if kind == "fizzle":
        result["fizzled"] = True
    return {"status": "applied", "result": result}, float(word) if kind == "slow" else 0, kind == "drop"


def undelivered(event):
    use = taken.pop(event["payload"]["consumeEventId"], None)
    if use is None:
        return refused("CONSUME_NOT_FOUND")
    note("events", f"undelivered {use[0]} {use[1]}")
    return {"status": "applied", "result": {}}


def answer_to(event):
    """The answer to one event, the seconds it takes, and whether it is lost on the way."""
    key, kind, steam = event.get("id"), event.get("type"), str(event.get("steamId") or "")
    with lock:
        if key in answers:
            first = answers[key]
            return {**first, "id": key, "status": "duplicate", "original": first["status"]}, 0, False
        wait, lost = 0, False
        if kind == "store.consume" and steam.startswith(STEAM):
            answer, wait, lost = consume(event, int(steam[len(STEAM):]))
        elif kind == "store.consume.undelivered":
            answer = undelivered(event)
        else:
            answer = {"status": "applied"}
        answers[key] = answer
        return {**answer, "id": key}, wait, lost


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body, text="", headers=()):
        note("requests.log", f"{int(time.time())} {self.command} {self.path.split('?')[0]} {status} {text}")
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        parts = path.strip("/").split("/")
        if path == "/ping":
            self.answer(200, {"serverTime": int(time.time())})
        elif path == "/bootstrap":
            self.answer(200, {"api": {"events": {}, "tuning": {}}, "flat": {}, "sections": {}, "serverTime": int(time.time())})
        elif len(parts) == 3 and parts[0] == "players" and parts[1].startswith(STEAM) and parts[2] == "snapshot":
            self.answer(200, snapshot(), headers=[("ETag", '"r1"')])
        else:
            self.answer(404, {"error": "not in this test"})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path.split("?")[0] != "/events:batch":
            self.answer(404, {"error": "not in this test"})
            return
        results, wait, lost, text = [], 0, False, []
        for event in json.loads(body).get("events", []):
            result, seconds, gone = answer_to(event)
            results.append(result)
            wait, lost = max(wait, seconds), lost or gone
            text.append(f"{event.get('type')}={result['status']}")
        time.sleep(wait)
        if lost:
            note("requests.log", f"{int(time.time())} POST /events:batch lost {' '.join(text)}")
            self.close_connection = True
            return
        self.answer(200, {"serverTime": int(time.time()), "notices": [], "hot": {}, "revs": {}, "config": {}, "results": results}, " ".join(text))

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
