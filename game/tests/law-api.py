#!/usr/bin/env python3
"""The website's answers for game/tests/law.sh: a local stand-in that keeps the books, not the API.

law-api.py <port> <dir>

An event with a known id is a `duplicate`, changes nothing and gets the same notices again, as in
apps/server/src/services/game/ingest. Points of a counter "quest:..." finish two daily contracts and reach two levels
at once, so that one event brings four notices.
A file <dir>/lose with "close" or "500" loses one answer: the next batch with such points is booked, and then the
connection closes or the game gets an error 500. The file goes away by itself.

  <dir>/events.log  <event id> <type> <SteamID64> <status> <answered or lost-...>
  <dir>/points.log  <event id> <last digit of the SteamID64> <counter> <points>   once for each booked counter

The players are Person 1 to 9, SteamID64 7656119800000000<n>. It listens on 127.0.0.1 only.
"""
import json
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIR = Path(sys.argv[2])
STEAM = "7656119800000000"
DELTA = "counters.delta"
known = {}  # event id: its notices
lock = threading.Lock()


def write(name, *fields):
    with open(DIR / name, "a", encoding="utf-8") as log:
        log.write(" ".join(str(field) for field in fields) + "\n")


def counters(event):
    return event["payload"]["counters"] if event.get("type") == DELTA else []


def finishes(event):
    return any(counter["key"].startswith("quest:") for counter in counters(event))


def book(event):
    """The result of one event and its notices."""
    if event["id"] in known:
        return {"id": event["id"], "status": "duplicate"}, known[event["id"]]
    steam = event.get("steamId")
    for counter in counters(event):
        write("points.log", event["id"], str(steam)[-1], counter["key"], counter["delta"])
    told = []
    if finishes(event):
        told = [("quests.completed", {"playerQuestId": quest, "name": f"Daily {quest}"}) for quest in ("one", "two")]
        told += [("economy.levelUp", {"level": level}) for level in (5, 6)]
    known[event["id"]] = [{"kind": kind, "steamId": steam, "eventId": event["id"], "data": data} for kind, data in told]
    return {"id": event["id"], "status": "applied"}, known[event["id"]]


def lost(events):
    """How the answer to this batch gets lost, None when it does not."""
    file = DIR / "lose"
    if not file.exists() or not any(finishes(event) for event in events):
        return None
    how = file.read_text(encoding="utf-8").strip()
    file.unlink()
    return how


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body, headers=()):
        write("requests.log", self.command, self.path.split("?")[0], status)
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
            self.answer(200, {"flat": {}, "sections": {}, "revs": {}}, headers=[("ETag", '"one"')])
        else:
            self.answer(404, {"error": "not in this test"})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path.split("?")[0] != "/events:batch":
            self.answer(404, {"error": "not in this test"})
            return
        events, results, notices = json.loads(body).get("events", []), [], []
        with lock:
            how = lost(events)
            for event in events:
                result, told = book(event)
                results.append(result)
                notices += told
                write("events.log", event["id"], event.get("type"), event.get("steamId") or "-", result["status"],
                      f"lost-{how}" if how else "answered")
        if how == "close":
            write("requests.log", "POST", "/events:batch", "closed")
            self.close_connection = True
            self.connection.shutdown(socket.SHUT_RDWR)
        elif how:
            self.answer(500, {"error": "lost on purpose"})
        else:
            self.answer(200, {
                "serverTime": int(time.time()), "notices": notices, "hot": {}, "revs": {}, "config": {}, "results": results,
            })

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
