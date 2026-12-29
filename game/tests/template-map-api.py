#!/usr/bin/env python3
"""The website's answers for game/tests/template-map.sh: a server template with one map of its own, not the API.

template-map-api.py <port> <dir> <map>

The template has the plugin template-map-extra off for the whole server. On <map> it has that plugin on, the plugin
template-map-usual off, and a setting of each of template-map-extra and template-map-test. No other map has changes.

  <dir>/requests.log  <method> <path with query> <status>
  <dir>/reports.log   <number of the report> <plugin file> <status>   the plugins of this test, from each plugin report

While <dir>/down is there, the website has no answer about a map: an error 503.
It listens on 127.0.0.1 only.
"""
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

DIR = Path(sys.argv[2])
MAP = sys.argv[3]
TEMPLATE = {"id": "00000000000000000000000a", "name": "Template of the test", "revision": 3}
SETTINGS = [{"name": "tm_extra", "value": "9"}, {"name": "tm_server", "value": "3"}]
PLUGINS = [{"name": "template-map-extra", "on": True}, {"name": "template-map-usual", "on": False}]
lock = threading.Lock()
reports = 0


def write(name, *fields):
    with open(DIR / name, "a", encoding="utf-8") as log:
        log.write(" ".join(str(field) for field in fields) + "\n")


class Api(BaseHTTPRequestHandler):
    def answer(self, status, body):
        write("requests.log", self.command, self.path, status)
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlsplit(self.path)
        now = int(time.time())
        if url.path == "/ping":
            self.answer(200, {"serverTime": now})
        elif url.path == "/bootstrap":
            self.answer(200, {"api": {"events": {}, "tuning": {}}, "flat": {}, "sections": {}, "serverTime": now})
        elif url.path == "/configs/current" and (DIR / "down").exists():
            self.answer(503, {"error": "down on purpose"})
        elif url.path == "/configs/current":
            own = parse_qs(url.query).get("map") == [MAP]
            self.answer(200, {"template": TEMPLATE, "settings": SETTINGS if own else [], "plugins": PLUGINS if own else []})
        elif url.path == "/plugins/wanted":
            self.answer(200, {"template": TEMPLATE, "off": ["template-map-extra.smx"], "revision": 1})
        else:
            self.answer(404, {"error": "not in this test"})

    def do_POST(self):
        global reports
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path = urlsplit(self.path).path
        if path == "/events:batch":  # refused events count as a website that is down
            results = [{"id": event["id"], "status": "applied"} for event in json.loads(body).get("events", [])]
            now = int(time.time())
            self.answer(200, {"serverTime": now, "notices": [], "hot": {}, "revs": {}, "config": {}, "results": results})
            return
        if path != "/plugins/report":
            self.answer(404, {"error": "not in this test"})
            return
        with lock:
            reports += 1
            for plugin in json.loads(body)["plugins"]:
                if "template-map-" in plugin["file"]:
                    write("reports.log", reports, plugin["file"], plugin["status"])
        self.answer(200, {})

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Api).serve_forever()
