#!/usr/bin/env python3
"""staff-alert.py: our API first, the staff webhook only when that fails (titantf/titan#1339). Sends nothing.

    python3 game/server/staff_alert_test.py
"""
import importlib.util, json, os, sys, tempfile, unittest, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("staff_alert", os.path.join(HERE, "staff-alert.py"))
sa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sa)

API = "https://titan.example/api/game/v1/server/staff-alert"
HOOK = "https://discord.example/api/webhooks/1/SECRET"


class StaffAlert(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.calls, self.said, self.down = [], [], set()
        sa.PAUSE = 0
        sa.ENV = self.put("env", 'TITAN_PORT=27015\nTITAN_API_URL="https://titan.example/api/game/v1"\n')
        sa.TOKEN = self.put("token", "gs_abc-DEF_1\n")
        sa.WEBHOOK = self.put("hook", HOOK + "\n")
        sa.say = self.said.append

        def post(url, body, headers):
            self.calls.append((url, body, headers))
            if url in self.down:
                raise OSError("down " + url)
        sa.post = post

    def put(self, name, text):
        path = os.path.join(self.dir.name, name)
        with open(path, "w") as f:
            f.write(text)
        return path

    def test_api_with_the_servers_key(self):
        self.assertEqual(sa.send("stacOff", "off", ["a", " ", "b"]), "bot")
        (url, body, headers), = self.calls
        self.assertEqual(url, API)
        self.assertEqual(headers, {"Authorization": "Bearer gs_abc-DEF_1"})
        self.assertEqual((body["kind"], body["message"], body["log"]), ("stacOff", "off", ["a", "b"]))

    def test_api_down_same_alert_again_then_the_webhook(self):
        self.down = {API}
        self.assertEqual(sa.send("stacOff", "off", ["```@everyone"]), "webhook")
        self.assertEqual([c[0] for c in self.calls], [API, API, HOOK])
        self.assertEqual(self.calls[0][1], self.calls[1][1])
        _, body, headers = self.calls[2]
        self.assertEqual(headers, {})
        self.assertEqual(body["allowed_mentions"], {"parse": []})
        self.assertEqual(body["content"].count("```"), 2)
        self.assertNotIn("SECRET", " ".join(self.said))
        self.assertNotIn("gs_abc", " ".join(self.said))

    def test_a_late_alert_says_when_it_happened(self):
        sa.send("stacOff", "off", at=1700000000)
        self.assertEqual(self.calls[0][1]["at"], 1700000000)
        self.assertEqual(self.calls[0][1]["message"], "off")
        self.down, self.calls = {API}, []
        sa.send("stacOff", "off", at=1700000000)
        self.assertEqual(self.calls[2][1]["content"], "off (at 14 Nov 22:13 UTC)")

    def test_the_website_is_not_asked_to_say_that_it_is_down(self):
        self.assertEqual(sa.send("site", "titan.tf does not answer"), "webhook")
        self.assertEqual([c[0] for c in self.calls], [HOOK])

    def test_nothing_set_or_nothing_works(self):
        self.down = {API, HOOK}
        self.assertIsNone(sa.send("gamedata", "x"))
        sa.ENV = sa.TOKEN = sa.WEBHOOK = os.path.join(self.dir.name, "none")
        self.calls = []
        self.assertIsNone(sa.send("gamedata", "x"))
        self.assertEqual(self.calls, [])

    def test_plain_http_is_never_used(self):
        sa.ENV = self.put("env", "TITAN_API_URL=http://titan.example/api/game/v1\n")
        sa.WEBHOOK = self.put("hook", "http://discord.example/x\n")
        self.assertIsNone(sa.send("gamedata", "x"))
        self.assertEqual(self.calls, [])

    def test_limits(self):
        sa.send("gamedata", "m" * 900, [str(i) + "x" * 500 for i in range(40)])
        body = self.calls[0][1]
        self.assertEqual(len(body["message"]), 500)
        self.assertEqual(len(body["log"]), 12)
        self.assertTrue(all(len(line) == 300 for line in body["log"]))

    def test_log_lines_are_cleaned_like_the_message(self):
        self.down = {API}
        long = "x" * 292 + " 192.0.2.10:27005"
        self.assertEqual(sa.send("stacOff", "off 192.0.2.10", ["from 192.0.2.10:27005", long]), "webhook")
        for _, body, _ in self.calls:
            self.assertNotIn("192.0", json.dumps(body))
        self.assertIn("from [address]:27005", self.calls[2][1]["content"])

    def test_detections_go_to_the_api_only(self):
        report = {"at": 1, "kinds": [{"count": 1, "kind": "bhop", "lagging": 0}], "name": "x", "steamId": "7"}
        self.assertEqual(sa.detections(report), 0)
        where = API.replace("staff-alert", "anticheat-detections")
        self.assertEqual(self.calls, [(where, report, {"Authorization": "Bearer gs_abc-DEF_1"})])
        self.down, self.calls = {where}, []
        self.assertEqual(sa.detections(report), 1)
        self.assertEqual([c[0] for c in self.calls], [where])

    def test_detections_the_api_refuses_are_not_tried_again(self):
        for code, exit_code in ((400, 2), (403, 2), (401, 1), (429, 1), (503, 1)):
            def post(url, body, headers, code=code):
                raise urllib.error.HTTPError(url, code, "", {}, None)
            sa.post = post
            self.assertEqual(sa.detections({}), exit_code, code)

    def test_the_key_does_not_follow_a_redirect(self):
        self.assertIsNone(sa.NoRedirect().redirect_request(None, None, 302, "", {}, "https://elsewhere.example"))


if __name__ == "__main__":
    unittest.main()
