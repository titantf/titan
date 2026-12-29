#!/usr/bin/env python3
"""The Game API's answers for game/tests/plugin-cost.sh: a local stand-in, not the API.

api.py <port> <file> [<outfit file>]

It answers what our plugins ask without a player: they reach an API, their events are taken, nothing has changed. No
player has a profile, unless a file says what everybody wears (worn.py). Each request goes to <file>. It listens on
127.0.0.1 only.
"""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


# What the real API sends with every start and batch answer; titan-api reads each of these.
TUNING = {
    "counterFlushMs": 15000,
    "flushIntervalMs": 5000,
    "maxBatch": 100,
    "pressLane": True,
    "revPollMs": 20000,
}
PLAYERS = None
if len(sys.argv) > 3:
    import worn
    PLAYERS = worn.Players(sys.argv[3])


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body, note="", rev=None):
        with open(sys.argv[2], "a", encoding="utf-8") as log:
            log.write(f"{self.command} {self.path.split('?')[0]} {status}{note}\n")
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        if rev:
            self.send_header("ETag", f'"{rev}"')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, now = self.path.split("?")[0], int(time.time())
        if path == "/ping":
            self.answer(200, {"serverTime": now})
        elif path == "/bootstrap":
            self.answer(200, {"api": {"events": {}, "tuning": TUNING}, "flat": {}, "sections": {},
                "serverTime": now})
        elif path == "/legends":
            self.answer(200, {"legends": [], "roster": []})
        elif worn_now := PLAYERS and PLAYERS.snapshot(path):
            outfit, rev, profile = worn_now
            self.answer(200, profile, f" {outfit}", rev)
        else:
            self.answer(404, {"error": "not in this test"})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path, now = self.path.split("?")[0], int(time.time())
        if path == "/players:revs":
            changed = PLAYERS.revs(self.path, json.loads(body).get("steamIds", [])) if PLAYERS else {"revs": {}}
            self.answer(200, {"serverTime": int(time.time()), **changed})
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
