#!/usr/bin/env python3
"""stac-watch.py, with real log lines from the game servers (titantf/titan#995, #2911). The players are made up.

    python3 game/server/stac_watch_test.py
"""
import importlib.util, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("stac_watch", os.path.join(HERE, "stac-watch.py"))
sw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sw)

UNLOADED = "----> StAC version [6.4.0] unloaded"
LOADED = "----> StAC version [6.4.0] loaded"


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
        out = run(lines, 400)
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0][0], 30)
        self.assertEqual([a.kind for _, a in out], ["stacOff", "stacBack"])
        self.assertIn("titan-test-1: StAC anti-cheat UNLOADED", out[0][1].text)
        self.assertIn("sv_cheats set to 1", " ".join(out[0][1].log))
        self.assertIn("loaded again", out[1][1].text)

    def test_titan_lock_reload_alerts(self):
        lines = [(0, UNLOADED), (5, "L 12/19/2026 - 10:13:42: [titan-lock.smx] StAC is not running: loading it again"),
                 (5, LOADED)]
        out = run(lines, 100)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0][1].kind, "stacReloaded")
        self.assertIn("titan-lock loaded it again", out[0][1].text)

    def test_a_reload_that_does_not_work_alerts_that_it_is_off(self):
        out = run([(0, "L 12/19/2026 - 10:13:42: [titan-lock.smx] StAC is not running: loading it again")], 100)
        self.assertEqual([(t, a.kind) for t, a in out], [(0, "stacReloaded"), (30, "stacOff")])

    def test_alert_flood_is_capped(self):
        lines = []
        for k in range(5):
            lines += [(k * 60, UNLOADED), (k * 60 + 45, LOADED)]
        offs = [a for _, a in run(lines, 400) if a.kind == "stacOff"]
        self.assertEqual(len(offs), 1)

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
                         [("cmdnumSpike", ANN, "Ann", True), ("cmdnumSpike", BOB, "Bob", False)])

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
            self.assertEqual(parse(f"----------\n\n{head}\n Player: Ann<1><[U:1:1]><>\n"), [(kind, ANN, "Ann", False)])

    def test_the_player_of_a_fake_achievement_comes_first(self):
        text = (" Player: Bob<2><[U:1:4]><>\n\n----------\n\n"
                "[StAC] [Detection] User Bob earned BOGUS achievement ID 1 (hex 1)\n")
        self.assertEqual(parse(text), [("fakeAchievement", BOB, "Bob", False)])

    def test_a_name_cannot_blame_another_player(self):
        name = "x<1><[U:1:4]><>"
        self.assertEqual(parse(spike(name)), [("cmdnumSpike", ANN, name, True)])

    def test_the_cached_id_when_the_game_has_none(self):
        self.assertEqual(parse(spike(steam="STEAM_ID_PENDING")), [("cmdnumSpike", ANN, "Ann", True)])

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
            self.assertEqual(logs.read(), [("cmdnumSpike", ANN, "Ann", True)])
            self.assertEqual(logs.read(), [("cmdnumSpike", BOB, "Bob", False)])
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
        d.add(("cmdnumSpike", ANN, "Ann", True), 0.0, 1000.9)
        d.add(("bhop", ANN, "Ann", False), 10.0, 1010.0)
        d.add(("cmdnumSpike", ANN, "Ann 2", False), 20.0, 1020.0)
        self.assertEqual(d.due(59.0), [])
        self.assertEqual(d.due(60.0), [{"at": 1020, "kinds": [{"count": 1, "kind": "bhop", "lagging": 0},
                                                             {"count": 2, "kind": "cmdnumSpike", "lagging": 1}],
                                        "name": "Ann 2", "steamId": ANN}])
        d.add(("bhop", ANN, "Ann", False), 70.0, 1070.0)
        self.assertEqual(d.due(1859.0), [])
        self.assertEqual(d.due(1860.0)[0]["kinds"], [{"count": 1, "kind": "bhop", "lagging": 0}])
        self.assertEqual(d.due(9999.0), [])
        self.assertEqual(d.players, {})

    def test_a_stop_sends_what_waits(self):
        d = sw.Detections()
        d.add(("bhop", ANN, "Ann", False), 0.0, 1000.0)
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


if __name__ == "__main__":
    unittest.main()
