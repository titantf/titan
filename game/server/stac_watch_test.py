#!/usr/bin/env python3
"""stac-watch.py, with real log lines from the game servers (titantf/titan#995, #2911). The players are made up.

    python3 game/server/stac_watch_test.py
"""
import importlib.util, os, sys, tempfile, types, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("stac_watch", os.path.join(HERE, "stac-watch.py"))
sw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sw)

UNLOADED = "----> StAC version [6.4.0] unloaded"
LOADED = "----> StAC version [6.4.0] loaded"
RELOAD = "L 12/19/2026 - 10:13:42: [titan-lock.smx] StAC is not running: loading it again"
STILL = "L 12/19/2026 - 10:13:47: [titan-lock.smx] StAC still does not run: this server has no anti-cheat"


def run(lines, until):
    """lines: (time, text); ticks every second up to until. Returns [(time, alert)]."""
    w, out, it = sw.Watch("titan-test-1"), [], iter(sorted(lines, key=lambda x: x[0]))
    nxt = next(it, None)
    for t in range(until + 1):
        while nxt is not None and nxt[0] <= t:
            out += [(t, a) for a in w.feed(nxt[1], float(nxt[0]))]
            nxt = next(it, None)
        out += [(t, a) for a in w.tick(float(t))]
    return out


class StacWatch(unittest.TestCase):
    def test_reload_at_map_change_is_quiet(self):
        self.assertEqual(run([(0, UNLOADED), (1, LOADED)], 120), [])

    def test_server_restart_is_quiet(self):
        lines = [(0, "[StAC]"), (0, UNLOADED), (10, "Stopped titan TF2 server (game/server/setup.sh)."),
                 (10, "Starting titan TF2 server (game/server/setup.sh)..."), (40, LOADED)]
        self.assertEqual(run(lines, 200), [])

    def test_real_unload_alerts_once_then_back(self):
        lines = [(0, "L 12/19/2026 - 10:13:37: [SM] Exception reported: [StAC] sv_cheats set to 1! Aborting!"),
                 (0, UNLOADED), (300, LOADED)]
        out = run(lines, 500)
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0][0], 30)
        self.assertEqual([a.kind for _, a in out], ["stacOff", "stacBack"])
        self.assertIn("titan-test-1: StAC anti-cheat UNLOADED", out[0][1].text)
        self.assertIn("sv_cheats set to 1", " ".join(out[0][1].log))
        self.assertIn("loaded again", out[1][1].text)

    def test_titan_lock_reload_alerts(self):
        out = run([(0, UNLOADED), (5, RELOAD), (5, LOADED)], 200)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0][1].kind, "stacReloaded")
        self.assertIn("titan-lock loaded it again", out[0][1].text)

    def test_a_reload_that_does_not_work_alerts_that_it_is_off(self):
        self.assertEqual([(t, a.kind) for t, a in run([(0, RELOAD)], 200)], [(30, "stacOff")])

    def test_loaded_and_stopped_at_once_is_off_and_never_back(self):
        start = [(0, LOADED), (20, RELOAD), (20, LOADED), (25, STILL)]
        again = [(t + 1000, line) for t, line in start]
        restart = [(2000, "Stopping titan TF2 server (game/server/setup.sh)."), *((t + 2010, x) for t, x in start)]
        out = run([*start, *again, *restart, (4000, RELOAD), (4000, LOADED)], 5000)
        self.assertEqual([(t, a.kind) for t, a in out], [(25, "stacOff"), (4120, "stacBack")])
        self.assertIn("does not start", out[0][1].text)

    def test_staff_hear_once_a_day_that_it_is_still_off(self):
        w = sw.Watch("titan-test-1")
        told = []
        for now in range(0, int(sw.REMIND) + 1, 1800):
            w.feed(STILL, float(now))
            told += [now for _ in w.tick(float(now))]
        self.assertEqual(told, [0, int(sw.REMIND)])

    def test_alert_flood_is_capped(self):
        lines = []
        for k in range(5):
            lines += [(k * 60, UNLOADED), (k * 60 + 45, LOADED)]
        offs = [a for _, a in run(lines, 400) if a.kind == "stacOff"]
        self.assertEqual(len(offs), 1)

    def test_every_off_and_back_is_told(self):
        for lines, told in (
                ([(0, UNLOADED), (45, LOADED), (100, UNLOADED), (700, LOADED)], [(30, "stacOff"), (820, "stacBack")]),
                ([(0, UNLOADED), (45, LOADED), (600, UNLOADED), (640, LOADED)],
                 [(30, "stacOff"), (165, "stacBack"), (630, "stacOff"), (760, "stacBack")])):
            self.assertEqual([(t, a.kind) for t, a in run(lines, 900)], told)

    def test_an_alert_is_sent_again_until_staff_are_told(self):
        codes, sent, real = [1, 0, 0], [], sw.subprocess.run

        def fake(command, **kwargs):
            sent.append((*command[3:], kwargs["input"]))
            return types.SimpleNamespace(returncode=codes.pop(0))
        sw.subprocess.run = fake
        try:
            o = sw.Outbox(sw.send_alert)
            o.add(sw.Alert("stacOff", "off", ["a", "b"]), 0.0)
            o.add((*sw.Alert("stacBack", "back", []), 1700000000), 0.0)
            for now in (0.0, 5.0, sw.RETRY):
                o.run(now)
        finally:
            sw.subprocess.run = real
        self.assertEqual(sent, [("stacOff", "off", "a\nb"), ("stacOff", "off", "a\nb"), ("stacBack", "back", "1700000000", "")])

    def test_noise_is_not_context(self):
        lines = [(0, "L 12/21/2026 - 05:17:30: [umc-endvote.smx] DEBUG: Header was not found. Aborting."), (0, UNLOADED)]
        out = run(lines, 60)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0][1].log, [])


ANN, BOB = "76561197960265729", "76561197960265732"


def spike(name="Ann", steam="[U:1:1]", lagging="yes"):
    return f"""
<10:00:00>

----------

[StAC] Cmdnum SPIKE of -12 on {name}.
<10:00:00>
 Player: {name}<12><{steam}><>
 StAC cached SteamID: STEAM_0:1:0
<10:00:00>
Network:
 80.00 ms ping
<10:00:00>
More network:
 Failing lag check? {lagging}
 SequentialCmdnum? yes
"""


def parse(text):
    p = sw.Parser()
    return [d for line in text.split("\n") for d in p.feed(line)] + p.close()


class Log(unittest.TestCase):
    def test_who_what_and_how_the_connection_was(self):
        self.assertEqual(parse(spike() + spike("Bob", "STEAM_0:0:2", "no")),
                         [("cmdnumSpike", ANN, "Ann", True, 0), ("cmdnumSpike", BOB, "Bob", False, 0)])

    def test_every_kind(self):
        for head, kind in (
                ("[StAC] SilentAim detection of 1.20\N{DEGREE SIGN} on Ann.", "silentAim"),
                ("[StAC] Aimsnap detection of 20.00\N{DEGREE SIGN} on Ann.", "aimSnap"),
                ("[StAC] Possible triggerbot detection on Ann.", "triggerbot"),
                ("[StAC] Player Ann bhopped!\nConsecutive detections so far: 10", "bhop"),
                ("[StAC] Player Ann has invalid eye angles!", "fakeAngles"),
                ("[StAC] Player Ann sent an invalid usercmd!", "invalidCommand"),
                ("[StAC] Player Ann sent the playerperf command (used by seed-prediction / crit hacks).", "playerperf"),
                ("[StAC] [Detection] Player Ann is cheating - OOB cvar/netvar value 9 on var cl_cmdrate!", "cvar"),
                ("[StAC] [Detection] Player Ann is cheating - detected known cheat var/concommand x!", "cheatCommand"),
                ("[StAC] [Detection] Blocked newline print from player Ann", "newlinePrint"),
                ("[StAC] [Detection] Player Ann has illegal chars in their name!", "badName"),
                ("[StAC] Client Ann attempted to use rcon, blocked access.", "other")):
            self.assertEqual(parse(f"----------\n\n{head}\n Player: Ann<1><[U:1:1]><>\n"), [(kind, ANN, "Ann", False, 0)])

    def test_the_total_of_a_kind_that_stac_logs_now_and_then(self):
        for head, kind in (("has invalid eye angles!\nCurrent angles: 90.00 1.00 0.00.", "fakeAngles"),
                           ("sent an invalid usercmd!\nCmdnum -1 and/or tickcount 5 was > 0!.", "invalidCommand")):
            text = f"----------\n\n[StAC] Player Ann {head}\nDetections so far: 500\n Player: Ann<1><[U:1:1]><>\n"
            self.assertEqual(parse(text), [(kind, ANN, "Ann", False, 500)])

    def test_the_player_of_a_fake_achievement_comes_first(self):
        text = (" Player: Bob<2><[U:1:4]><>\n\n----------\n\n"
                "[StAC] [Detection] User Bob earned BOGUS achievement ID 1 (hex 1)\n")
        self.assertEqual(parse(text), [("fakeAchievement", BOB, "Bob", False, 0)])

    def test_a_name_cannot_blame_another_player(self):
        name = "x<1><[U:1:4]><>"
        self.assertEqual(parse(spike(name)), [("cmdnumSpike", ANN, name, True, 0)])

    def test_the_cached_id_when_the_game_has_none(self):
        self.assertEqual(parse(spike(steam="STEAM_ID_PENDING")), [("cmdnumSpike", ANN, "Ann", True, 0)])

    def test_other_lines_are_no_detection(self):
        self.assertEqual(parse("----------\n\n[StAC] Server framerate stuttered. Expected: ~66.6, got 20.\n"
                               "Disabling OnPlayerRunCmd checks for 5.00 seconds.\n----> StAC version [6.4.0] loaded\n"),
                         [])
        self.assertEqual(parse(" Player: Ann<1><[U:1:1]><>\n Failing lag check? yes\n"), [])

    def test_only_what_is_new_and_complete(self):
        with tempfile.TemporaryDirectory() as folder:
            def write(name, text):
                with open(os.path.join(folder, name), "ab") as f:
                    f.write(text.encode())
            write("stac_1.log", spike())
            logs = sw.StacLogs(folder)
            self.assertEqual(logs.read(), [])
            text = spike("Bob", "[U:1:4]", "no")
            write("stac_1.log", text[:90])
            self.assertEqual(logs.read(), [])
            write("stac_1.log", text[90:])
            write("stac_2.log", spike())
            write("other.log", spike())
            self.assertEqual(logs.read(), [("cmdnumSpike", ANN, "Ann", True, 0)])
            self.assertEqual(logs.read(), [("cmdnumSpike", BOB, "Bob", False, 0)])
            self.assertEqual(logs.read(), [])

    def test_no_folder_yet(self):
        with tempfile.TemporaryDirectory() as folder:
            logs = sw.StacLogs(os.path.join(folder, "stac"))
            self.assertEqual(logs.read(), [])
            os.mkdir(logs.folder)
            with open(os.path.join(logs.folder, "stac_1.log"), "w") as f:
                f.write(spike())
            self.assertEqual(len(logs.read()), 1)


class Reports(unittest.TestCase):
    def test_one_report_for_a_player(self):
        d = sw.Detections()
        d.add(("cmdnumSpike", ANN, "Ann", True, 0), 0.0, 1000.9)
        d.add(("bhop", ANN, "Ann", False, 0), 10.0, 1010.0)
        d.add(("cmdnumSpike", ANN, "Ann 2", False, 0), 20.0, 1020.0)
        self.assertEqual(d.due(59.0), [])
        self.assertEqual(d.due(60.0), [{"at": 1020, "kinds": [{"count": 1, "kind": "bhop", "lagging": 0},
                                                             {"count": 2, "kind": "cmdnumSpike", "lagging": 1}],
                                        "name": "Ann 2", "steamId": ANN}])
        d.add(("bhop", ANN, "Ann", False, 0), 70.0, 1070.0)
        self.assertEqual(d.due(1859.0), [])
        self.assertEqual(d.due(1860.0)[0]["kinds"], [{"count": 1, "kind": "bhop", "lagging": 0}])
        self.assertEqual(d.due(9999.0), [])
        self.assertEqual(d.players, {})

    def test_a_total_counts_only_what_is_new(self):
        d = sw.Detections()
        for total, lagging in ((1, False), (5, False), (10, True), (100, False), (1, False), (5, False)):
            d.add(("fakeAngles", ANN, "Ann", lagging, total), 0.0, 1000.0)    # 100, then a new map: 5
        d.add(("fakeAngles", BOB, "Bob", False, sw.COUNT_MAX * 2), 0.0, 1000.0)
        self.assertEqual([r["kinds"][0] for r in d.due(60.0)], [
            {"count": 105, "kind": "fakeAngles", "lagging": 5},
            {"count": sw.COUNT_MAX, "kind": "fakeAngles", "lagging": 0}])
        d.add(("fakeAngles", ANN, "Ann", False, 10), 70.0, 1070.0)
        self.assertEqual(d.due(1860.0)[0]["kinds"][0]["count"], 5)

    def test_a_stop_sends_what_waits(self):
        d = sw.Detections()
        d.add(("bhop", ANN, "Ann", False, 0), 0.0, 1000.0)
        self.assertEqual(len(d.due(float("inf"))), 1)

    def test_the_outbox_keeps_the_order_and_tries_again(self):
        answers, sent = [True, None, None, False, True], []

        def send(report):
            sent.append(report)
            return answers.pop(0)
        o = sw.Outbox(send)
        for report in "abc":
            o.add(report, 0.0)
        for now in (0.0, 1.0, 299.0, 300.0, 599.0, 600.0):
            o.run(now)
        self.assertEqual("".join(sent), "abbbc")
        o.add("d", 700.0)
        o.run(700.0 + sw.KEEP)
        self.assertEqual("".join(sent), "abbbc")

    def test_a_stop_without_a_warning_keeps_what_is_not_due_yet(self):
        with tempfile.TemporaryDirectory() as folder:
            path, d = os.path.join(folder, "waiting.json"), sw.Detections()
            d.add(("bhop", ANN, "Ann", False, 0), 0.0, 1000.0)
            sw.save_waiting(path, sw.Outbox(None), sw.Outbox(None), 10.0, d.open())
            self.assertEqual(len(d.due(60.0)), 1)
            reports = sw.Outbox(None)
            sw.load_waiting(path, sw.Outbox(None), reports, 7.0)
            self.assertEqual([r["steamId"] for _, r in reports.waiting], [ANN])
            sw.save_waiting(path, sw.Outbox(None), reports, 7.0)
            sw.save_waiting(path, sw.Outbox(None), sw.Outbox(None), 8.0, d.open())
            self.assertEqual(os.listdir(folder), [])

    def test_what_waits_is_sent_after_a_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            path, sent = os.path.join(folder, "waiting.json"), []

            def boxes():
                return [sw.Outbox(lambda item: sent.append(item) or True) for _ in range(2)]
            alerts, reports = boxes()
            alerts.add(sw.Alert("stacOff", "off", ["a"]), 5000.0)
            reports.add({"steamId": ANN}, 5000.0)
            sw.save_waiting(path, alerts, reports, 5100.0)
            alerts, reports = boxes()
            sw.load_waiting(path, alerts, reports, 7.0)    # the host started again: another clock
            self.assertEqual([alerts.waiting[0][0], reports.waiting[0][0]], [-93.0, -93.0])
            alerts.run(7.0)
            reports.run(7.0)
            self.assertEqual(sent, [["stacOff", "off", ["a"]], {"steamId": ANN}])
            sw.load_waiting(path, alerts, reports, 8.0)
            self.assertEqual(len(alerts.waiting) + len(reports.waiting), 0)


if __name__ == "__main__":
    unittest.main()
