#!/usr/bin/env python3
"""health-check.sh (titantf/titan#1803) with stand-ins for systemctl, journalctl, players.py and sleep.

    python3 game/server/health_check_test.py
"""
import os, stat, subprocess, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "health-check.sh")

STUBS = {
    # `restart` and `start` are what the tests look for.
    "systemctl": """case "$*" in
  *SubState*) cat "$T/sub-$2" 2>/dev/null || echo dead ;;
  *Result*) cat "$T/result-$2" 2>/dev/null || echo success ;;
  *list-units*) echo "plugin-pull@mvm.service loaded inactive dead Pull SourceMod plugin updates" ;;
  *ActiveState*) cat "$T/state" ;;
  *ExecMainStart*) cat "$T/started" ;;
  *is-active*) grep -q '^active' "$T/state" ;;
  *) echo "systemctl $*" >> "$T/calls" ;;
esac""",
    # A Traceback is `trace_age` minutes old (0 without the file), and found when --since ($5) goes back that far.
    # -g = the map lines; anything else = the whole console. An echo typed into the pipe comes back when the game runs.
    "journalctl": """case "$*" in
  *Traceback*) now=$(date +%s); at=$((now - 60 * $(cat "$T/trace_age" 2>/dev/null || echo 0)))
     case "$5" in @*) since=${5#@} ;; *) back=${5#-}; since=$((now - 60 * ${back%min})) ;; esac
     [ $at -ge $since ] && cat "$T/trace-$3" 2>/dev/null ;;
  *"-n 8"*) echo "the end of the log of $3" ;;
  *" -g "*) cat "$T/map" ;;
  *) cat "$T/console"
     if [ -s "$T/typed" ]; then cat "$T/typed"; [ -e "$T/alive" ] && sed 's/^echo //; s/$/ /' "$T/typed"; fi ;;
esac
exit 0""",
    "df": 'echo "Use%"; echo " $(cat "$T/disk")%"',
    "curl": 'echo "$*" >> "$T/looks"; exit "$(cat "$T/site_exit")"',
    "python3": """case "$*" in
  *staff-alert.py*) echo "$*" >> "$T/told"; cat >> "$T/told_log"; exit "$(cat "$T/told_exit")" ;;
esac
echo q >> "$T/queries"
[ "$(wc -l < "$T/queries")" -ge "$(cat "$T/answers_from")" ] && { echo 4; exit 0; }
exit 1""",
    "logger": 'shift 2; echo "$*" >> "$T/log"',
    "sleep": 'echo "$1" >> "$T/slept"',
    "awk": "echo 9000000000",
    "pgrep": '[ -e "$T/setup" ]',
}


class HealthCheck(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.t = self.dir.name
        os.mkdir(self.path("path"))
        os.makedirs(self.path("root/bin"))
        for name, body in STUBS.items():
            self.program("path/" + name, body)
        self.program("root/bin/crash-capture.sh", 'echo "capture $SERVICE_RESULT" >> "$T/calls"')
        # A running server that never answers, with a silent console and no map load.
        self.put(state="active\n", started="1000000\n", map="", console="", answers_from="99\n", disk="50\n",
                 told_exit="0\n", site_exit="0\n")

    def path(self, name):
        return os.path.join(self.t, name)

    def program(self, name, body):
        with open(self.path(name), "w", newline="\n") as f:
            f.write("#!/bin/bash\n" + body + "\n")
        os.chmod(self.path(name), stat.S_IRWXU)

    def put(self, **files):
        for name, text in files.items():
            with open(self.path(name), "w", newline="\n") as f:
                f.write(text)

    def read(self, name):
        try:
            with open(self.path(name)) as f:
                return f.read()
        except FileNotFoundError:
            return ""

    def run_check(self, bridge=False):
        env = dict(os.environ, T=self.t, TITAN_ROOT=self.path("root"), TITAN_ENV=self.path("none"), TITAN_RUN=self.t,
                   TITAN_CONSOLE_FIFO=self.path("fifo"), PATH=self.path("path") + os.pathsep + os.environ["PATH"])
        reader = None
        if bridge:
            os.mkfifo(self.path("fifo"))
            reader = subprocess.Popen(["bash", "-c", 'cat "$1" > "$2"', "_", self.path("fifo"), self.path("typed")])
        try:
            subprocess.run(["bash", SCRIPT], env=env, check=True, timeout=30)
        finally:
            if reader:
                reader.kill()
                reader.wait()
        return self.read("calls"), self.read("log")

    def assertLeftAlone(self, calls):
        self.assertNotIn("restart", calls)
        self.assertNotIn("start titan-tf2", calls)

    def test_answers(self):
        self.put(answers_from="1\n")
        calls, log = self.run_check()
        self.assertLeftAlone(calls)
        self.assertEqual(log, "ok players=4\n")
        self.assertEqual(self.read("slept"), "")

    def test_a_full_disk_is_told_once_a_day(self):
        self.put(answers_from="1\n", disk="91\n")
        self.run_check()
        self.assertEqual(self.read("told"), "")
        self.put(disk="94\n")
        self.run_check()
        calls, log = self.run_check()
        self.assertLeftAlone(calls)
        self.assertEqual(self.read("told").count("diskFull The disk of this server is 94% full."), 1)
        self.assertIn("ok players=4", log)      # the health check itself goes on
        old = os.path.getmtime(self.path("titan-disk-full")) - 86460
        os.utime(self.path("titan-disk-full"), (old, old))
        self.run_check()
        self.assertEqual(self.read("told").count("diskFull"), 2)

    def test_a_disk_that_was_fine_again_is_news(self):
        self.put(answers_from="1\n")
        for used in ("95\n", "60\n", "95\n"):
            self.put(disk=used)
            self.run_check()
        self.assertEqual(self.read("told").count("diskFull"), 2)

    def test_a_disk_alert_nobody_got_is_sent_again(self):
        self.put(answers_from="1\n", disk="95\n", told_exit="1\n")
        self.run_check()
        self.run_check()
        self.assertEqual(self.read("told").count("diskFull"), 2)

    def test_a_website_that_is_down_is_told_once_and_once_when_it_is_back(self):
        self.put(answers_from="1\n", site_exit="22\n")
        self.put(**{"root/site-watch": ""})
        self.run_check()
        self.run_check()
        self.assertEqual(self.read("told"), "")     # 5 minutes: a release, or a short fault
        for _ in range(3):
            calls, log = self.run_check()
        self.assertLeftAlone(calls)
        self.assertIn("ok players=4", log)
        self.assertEqual(self.read("told").count(" site titan.tf has not answered for 10 minutes"), 1)
        self.put(site_exit="0\n")
        self.run_check()
        self.run_check()
        self.assertEqual(self.read("told").count(" site titan.tf works again."), 1)
        self.assertEqual(self.read("told").count(" site "), 2)

    def test_short_faults_of_the_website_do_not_add_up(self):
        self.put(answers_from="1\n")
        self.put(**{"root/site-watch": ""})
        for code in ("22\n", "22\n", "0\n", "22\n", "22\n", "0\n"):
            self.put(site_exit=code)
            self.run_check()
        self.assertEqual(self.read("told"), "")

    def test_only_the_chosen_server_looks_at_the_website(self):
        self.put(answers_from="1\n", site_exit="22\n")
        for _ in range(4):
            self.run_check()
        self.assertEqual(self.read("looks") + self.read("told"), "")

    def test_a_helper_that_keeps_failing_is_told_once_a_day(self):
        unit = "plugin-pull@mvm.service"
        self.put(answers_from="1\n", **{"result-" + unit: "exit-code\n", "sub-" + unit: "failed\n"})
        self.run_check()
        self.run_check()
        self.assertEqual(self.read("told"), "")     # 5 minutes: one failed download
        for _ in range(3):
            calls, log = self.run_check()
        self.assertLeftAlone(calls)
        self.assertEqual(calls, "")
        self.assertIn("ok players=4", log)
        self.assertEqual(self.read("told").count(" helperFailed "), 1)
        self.assertIn("plugin updates (plugin-pull@mvm.service)", self.read("told"))
        self.assertEqual(self.read("told_log"), "the end of the log of plugin-pull@mvm.service\n")
        old = os.path.getmtime(self.path("titan-helper-told-" + unit)) - 86460
        os.utime(self.path("titan-helper-told-" + unit), (old, old))
        self.run_check()
        self.assertEqual(self.read("told").count(" helperFailed "), 2)

    def test_short_faults_of_a_helper_do_not_add_up(self):
        unit = "plugin-pull@mvm.service"
        self.put(answers_from="1\n")
        for result in ("exit-code", "exit-code", "success", "exit-code", "exit-code", "success"):
            self.put(**{"result-" + unit: result + "\n"})
            self.run_check()
        self.assertEqual(self.read("told"), "")

    def test_a_helper_at_work_is_neither_good_nor_bad(self):
        unit = "plugin-pull@mvm.service"
        self.put(answers_from="1\n", **{"result-" + unit: "exit-code\n"})
        for sub in ("failed", "failed", "start", "failed"):
            self.put(**{"sub-" + unit: sub + "\n"})
            self.run_check()
        self.assertEqual(self.read("told").count(" helperFailed "), 1)

    def test_a_helper_that_runs_on_with_errors_is_told(self):
        self.put(answers_from="1\n", **{"sub-titan-mapfetch.service": "running\n",
                                        "trace-titan-mapfetch.service": "Traceback (most recent call last):\n"})
        for _ in range(4):
            self.run_check()
        self.assertEqual(self.read("told").count(" helperFailed "), 1)
        self.assertIn("map downloads and map changes (titan-mapfetch.service)", self.read("told"))

    def test_one_error_of_a_helper_that_works_again_is_not_told(self):
        self.put(answers_from="1\n", **{"sub-titan-mapfetch.service": "running\n",
                                        "trace-titan-mapfetch.service": "Traceback (most recent call last):\n"})
        for age in ("4\n", "9\n", "14\n", "19\n"):
            self.put(trace_age=age)
            self.run_check()
        self.assertEqual(self.read("told"), "")

    def test_a_second_error_of_a_helper_that_runs_on_is_told(self):
        self.put(answers_from="1\n", **{"sub-titan-mapfetch.service": "running\n",
                                        "trace-titan-mapfetch.service": "Traceback (most recent call last):\n"})
        for age in ("4\n", "9\n", "0\n"):
            self.put(trace_age=age)
            self.run_check()
        self.assertEqual(self.read("told").count(" helperFailed "), 1)

    def test_a_helper_alert_nobody_got_is_sent_again(self):
        unit = "weapon-config-pull.service"
        self.put(answers_from="1\n", told_exit="1\n", **{"result-" + unit: "exit-code\n"})
        for _ in range(4):
            self.run_check()
        self.assertEqual(self.read("told").count(" helperFailed "), 2)

    def test_answers_after_five_misses(self):
        self.put(answers_from="6\n")
        calls, log = self.run_check()
        self.assertLeftAlone(calls)
        self.assertIn("ok players=4 after 5 missed answers", log)

    def test_hang_is_restarted_after_two_minutes(self):
        calls, log = self.run_check()
        self.assertEqual(calls, "capture hang\nsystemctl restart titan-tf2\n")
        self.assertIn("HANG", log)
        self.assertEqual(sum(int(s) for s in self.read("slept").split()), 120)

    def test_hang_while_commands_are_typed(self):
        self.put(console="status\nstats\nsm plugins info titan-mvm\nstatus\n")
        calls, _ = self.run_check(bridge=True)
        self.assertIn("systemctl restart titan-tf2", calls)

    def test_busy_console(self):
        self.put(console="L 12/23/2026 - 07:41:05: world triggered something\n" * 200)
        calls, log = self.run_check()
        self.assertLeftAlone(calls)
        self.assertIn("wrote 200 lines", log)

    def test_silent_but_the_console_answers(self):
        self.put(alive="")
        calls, log = self.run_check(bridge=True)
        self.assertLeftAlone(calls)
        self.assertIn("the console answers", log)

    def test_map_load(self):
        for line in ("---- Host_Changelevel ----", 'L 1: Loading map "cp_a"', 'L 1: Started map "cp_a" (CRC "1")'):
            self.put(map='L 0: [titan-mapfetch.smx] map started: cp_b, next map: cp_a\n' + line + "\n")
            calls, log = self.run_check()
            self.assertLeftAlone(calls)
            self.assertIn("a map is loading", log)

    def test_hang_after_the_load_ended(self):
        self.put(map='L 1: Loading map "cp_a"\nL 2: [titan-mapfetch.smx] map started: cp_a, next map: cp_b\n')
        calls, _ = self.run_check()
        self.assertIn("systemctl restart titan-tf2", calls)

    def test_down_is_started(self):
        for state in ("inactive", "failed"):
            self.put(state=state + "\n", calls="")
            calls, _ = self.run_check()
            self.assertIn("systemctl start titan-tf2", calls)

    def test_a_server_that_setup_works_on_is_not_started(self):
        self.put(state="inactive\n", setup="")
        self.assertLeftAlone(self.run_check()[0])
        os.unlink(self.path("setup"))
        self.assertIn("systemctl start titan-tf2", self.run_check()[0])

    def test_setup_leaves_a_held_server_stopped(self):
        with open(os.path.join(HERE, "setup.sh"), encoding="utf-8") as f:
            step = f.read().split(" 8. (re)start the game\n")[1].split("\nsay \"done")[0]
        script = 'set -euo pipefail; R=$1; RESTART=$2; say() { echo "$*"; }; humans() { echo 0; }\n' + step
        env = dict(os.environ, T=self.t, PATH=self.path("path") + os.pathsep + os.environ["PATH"])

        def setup(restart):
            self.put(calls="")
            subprocess.run(["bash", "-c", script, "_", self.path("root"), restart], env=env, check=True, timeout=30)
            return self.read("calls")
        self.put(state="inactive\n")
        self.assertIn("systemctl start titan-tf2", setup("no"))
        self.put(**{"root/health-hold": ""})
        for restart in ("no", "auto", "yes"):
            self.assertEqual(setup(restart), "")
        self.put(state="active\n")
        self.assertIn("systemctl restart titan-tf2", setup("yes"))

    def test_left_alone(self):
        self.put(state="activating\n")
        self.assertLeftAlone(self.run_check()[0])
        self.put(state="active\n", started="8900000000\n")   # up for 100 seconds
        self.assertLeftAlone(self.run_check()[0])
        self.put(state="inactive\n")
        with open(self.path("root/health-hold"), "w"):
            pass
        self.assertLeftAlone(self.run_check()[0])


if __name__ == "__main__":
    unittest.main()
