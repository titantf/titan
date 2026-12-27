#!/usr/bin/env python3
"""The website's answers for game/tests/contract-pay.sh: a local stand-in that keeps the books, not the API.

contract-pay-api.py <port> <dir>

It treats team contracts as apps/server/src/services/game/quests-law does: an event with a known id is a `duplicate` and
changes nothing, an end for a run that has ended is `rejected`, and a win pays each contributor and tells them.
A file <dir>/lose with "close" or "500" loses one answer: the next batch with a win is booked, and then the connection
closes or the game gets an error 500. The file goes away by itself.

  <dir>/events.log  <time> <event id> <type> <run key> <entry> <outcome> <contributors> <status> <answered or lost>
  <dir>/paid.log    <run key> <entry> <SteamID64>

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
START = "teamcontracts.start"
COMPLETE = "teamcontracts.complete"
LEAST_SECONDS = 3
XP = 100
known = {}  # event id: its result and its notices
ended = set()  # run keys
lock = threading.Lock()


def write(name, *fields):
    with open(DIR / name, "a", encoding="utf-8") as log:
        log.write(" ".join(str(field) for field in fields) + "\n")


def complete(event):
    """Books one end: its result, and the notices for those it pays."""
    payload = event["payload"]
    run, entry = payload["runKey"], payload["entry"]
    if run in ended:
        return {"id": event["id"], "status": "rejected", "code": "DUPLICATE"}, []
    ended.add(run)
    rewards = []
    if payload["outcome"] == "won":
        if time.time() - payload["startedAt"] < LEAST_SECONDS - 1:
            return {"id": event["id"], "status": "rejected", "code": "TOO_SHORT"}, []
        for steam in payload["contributors"]:
            write("paid.log", run, entry, steam)
            rewards.append({"steamId": steam, "xp": XP, "itemId": None, "itemName": "", "itemQuality": ""})
    notices = [
        {"kind": "teamcontracts.rewarded", "steamId": row["steamId"], "eventId": event["id"], "data": {**row, "entry": entry}}
        for row in rewards
    ]
    return {"id": event["id"], "status": "applied", "result": {"runId": run, "rewards": rewards}}, notices


def book(event):
    if event["id"] in known:
        result, notices = known[event["id"]]
        return {**result, "status": "duplicate"} if result["status"] == "applied" else result, notices
    if event.get("type") == COMPLETE:
        result, notices = complete(event)
    else:
        result, notices = {"id": event["id"], "status": "applied"}, []
    known[event["id"]] = (result, notices)
    return result, notices


def lost(events):
    """How the answer to this batch gets lost, None when it does not."""
    file = DIR / "lose"
    won = any(e.get("type") == COMPLETE and e["payload"]["outcome"] == "won" for e in events)
    if not won or not file.exists():
        return None
    how = file.read_text(encoding="utf-8").strip()
    file.unlink()
    return how


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body, note="", headers=()):
        write("requests.log", self.command, self.path.split("?")[0], status, note)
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
                if event.get("type") in (START, COMPLETE):
                    payload = event["payload"]
                    write("events.log", int(time.time()), event["id"], event["type"], payload["runKey"], payload["entry"],
                          payload.get("outcome", "-"), ",".join(payload.get("contributors", [])) or "-", result["status"],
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
            }, " ".join(str(event.get("type")) for event in events))

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
