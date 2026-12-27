#!/usr/bin/env python3
"""The website's answers for game/tests/x1000-scramble.sh: a local stand-in, not the API.

x1000-scramble-api.py <port> <dir>

The players are Person 1 to 4, SteamID64 7656119800000000<n>. Each wears the Join Team Message "{name} joined {team}" and
owns nothing else. Every event is taken. Each request is a line in <dir>/requests.log. It listens on 127.0.0.1 only.
"""
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LOG = Path(sys.argv[2]) / "requests.log"
STEAM = "7656119800000000"
MESSAGE = "#FFFFFF|{name} joined {team}"
lock = threading.Lock()


def snapshot():
    slot = {"itemRef": "Test_JoinTeamMessage", "name": "Join Team Message", "quality": "Common", "function": MESSAGE}
    flat = {f"loadout.slots.jointeammessage.{key}": text for key, text in slot.items()}
    return {"flat": {"loadout": flat}, "sections": {"loadout": {"slots": {"jointeammessage": slot}}}, "revs": {"loadout": "r1"}}


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body, text="", headers=()):
        with lock, open(LOG, "a", encoding="utf-8") as log:
            log.write(f"{int(time.time())} {self.command} {self.path.split('?')[0]} {status} {text}\n")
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
        events = json.loads(body).get("events", [])
        results = [{"id": event.get("id"), "status": "applied"} for event in events]
        self.answer(200, {"serverTime": int(time.time()), "notices": [], "hot": {}, "revs": {}, "config": {}, "results": results},
                    " ".join(str(event.get("type")) for event in events))

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
