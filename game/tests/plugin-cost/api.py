#!/usr/bin/env python3
"""The Game API's answers for game/tests/plugin-cost.sh: a local stand-in, not the API.

api.py <port> <file>

It answers what our plugins ask without a player: they reach an API, their events are taken, nothing has changed. No
player has a profile. Each request goes to <file>. It listens on 127.0.0.1 only.
"""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body):
        with open(sys.argv[2], "a", encoding="utf-8") as log:
            log.write(f"{self.command} {self.path.split('?')[0]} {status}\n")
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, now = self.path.split("?")[0], int(time.time())
        if path == "/ping":
            self.answer(200, {"serverTime": now})
        elif path == "/bootstrap":
            self.answer(200, {"api": {"events": {}}, "flat": {}, "sections": {}, "serverTime": now})
        elif path == "/legends":
            self.answer(200, {"legends": [], "roster": []})
        else:
            self.answer(404, {"error": "not in this test"})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if self.path.split("?")[0] != "/events:batch":
            self.answer(404, {"error": "not in this test"})
            return
        events = json.loads(body).get("events", [])
        self.answer(200, {"serverTime": int(time.time()), "notices": [], "hot": {},
            "results": [{"id": event.get("id"), "status": "applied"} for event in events]})

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
