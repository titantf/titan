// tf2-update.sh, the 5-minute part (titantf/titan#940): an update restarts an empty server at once. With
// players on (or a count that cannot be read) it writes the pending file that titan-server warns from, and
// restarts itself only 2 min after that file's deadline. Console text never counts as an update: players can
// put any text there (chat lines and names are echoed to the console); the master server's real restart request
// reaches titan-server through SteamWorks.

import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "bun";

const SERVER = resolve(import.meta.dir, "../../game/server");
const SCRIPT = join(SERVER, "tf2-update.sh");
const text = readFileSync(SCRIPT, "utf8");

const JULY = Date.UTC(2026, 6, 1, 12) / 1000;

describe("tf2-update.sh, every 5 min", () => {
	let root: string;
	let script: string;
	const pending = () => join(root, "tf2-update.pending");
	const restarted = () => join(root, "tf2-update.restarted");

	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "tf2-update-"));
		const timer = text.slice(text.indexOf("\nnow=$(date +%s)"));
		expect(timer).toContain("systemctl restart titan-tf2");
		const vars = text.slice(text.indexOf("\nP="), text.indexOf("\nsay(){"));
		script = `set -u; R='${root}'; L="$R/log"; PORT=27015${vars.replaceAll("$R", root)}
say(){ echo "$*" >> "$L"; }; ver(){ echo 1; }
${timer}`;
		mkdirSync(join(root, "bin"));
		const stub = (name: string, body: string) => {
			const file = join(root, "bin", name);
			writeFileSync(file, `#!/bin/sh\n${body}\n`);
			chmodSync(file, 0o755);
		};
		stub(
			"systemctl",
			`case "$1" in is-active) exit "$ACTIVE";; show) echo "$INV";; *) echo "$*" >> '${root}/restarts';; esac`
		);
		stub("curl", 'echo "{}"');
		stub("jq", 'echo "$UP"');
		stub(
			"ps",
			`echo "3900000 other.service srcds_linux"; echo "$MEM titan-tf2.service srcds_linux"`
		);
		stub("pgrep", '[ -n "$SETUP" ]');
		stub("journalctl", 'printf "%s\\n" "$JOURNAL"');
		// The real plugin_pause.py, with the clock and the urgent file of the test
		mkdirSync(join(root, "pause"));
		writeFileSync(
			join(root, "pause/plugin_pause.py"),
			`${readFileSync(join(SERVER, "plugin_pause.py"), "utf8")}
URGENT = os.environ["URGENT"]
time.time = lambda: float(os.environ["AT"])
`
		);
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));
	beforeEach(() => {
		rmSync(pending(), { force: true });
		rmSync(restarted(), { force: true });
		rmSync(join(root, "log"), { force: true });
		rmSync(join(root, "server.env"), { force: true });
	});

	interface Round {
		active?: boolean;
		/** The time that the New Year pause sees, in unix seconds. */
		at?: number;
		journal?: string;
		/** What the game process holds, in MB. */
		mem?: number;
		/** The folder with plugin_pause.py. */
		pause?: string;
		players?: string;
		/** A setup run is going on. */
		setup?: boolean;
		up?: string;
		/** The file that lets an urgent update through a show. */
		urgent?: string;
	}
	/** One timer run. True = the server was restarted. */
	function round({
		players = "0",
		up = "false",
		active = true,
		journal = "",
		mem = 900,
		at = JULY,
		pause = "pause",
		setup = false,
		urgent = "none",
	}: Round): boolean {
		writeFileSync(
			join(root, "bin/players.py"),
			players ? `print(${players})` : "raise SystemExit(1)"
		);
		rmSync(join(root, "restarts"), { force: true });
		const result = spawnSync(["bash", "-c", script], {
			env: {
				ACTIVE: active ? "0" : "3",
				AT: String(at),
				INV: "abc123",
				JOURNAL: journal,
				MEM: String(mem * 1024),
				SETUP: setup ? "1" : "",
				TITAN_ENV: join(root, "server.env"),
				TITAN_PAUSE: join(root, pause),
				UP: up,
				URGENT: join(root, urgent),
				PATH: `${join(root, "bin")}:${process.env.PATH}`,
			},
		});
		expect(result.stderr.toString()).toBe("");
		expect(result.exitCode).toBe(0);
		return existsSync(join(root, "restarts"));
	}
	const now = () => Math.floor(Date.now() / 1000);
	const log = () => readFileSync(join(root, "log"), "utf8");

	test("current build: nothing happens, an old pending file goes", () => {
		writeFileSync(pending(), `${now() + 600}\n`);
		expect(round({ up: "true", players: "5" })).toBe(false);
		expect(existsSync(pending())).toBe(false);
		expect(log()).toContain("update cancelled");
	});

	test("a game over the memory limit restarts only when the server is known to be empty", () => {
		expect(round({ up: "true", mem: 1999 })).toBe(false);
		expect(round({ up: "true", mem: 2400, players: "1" })).toBe(false);
		expect(round({ up: "true", mem: 2400, players: "" })).toBe(false);
		expect(existsSync(pending())).toBe(false);
		expect(round({ up: "true", mem: 2400 })).toBe(true);
		expect(log()).toContain("the game uses 2400 MB (limit 2000), nobody on");
		// Steam being down does not keep a full server up
		expect(round({ up: "null", mem: 2400 })).toBe(true);
	});

	test("a failed Steam check does nothing", () => {
		expect(round({ up: "null" })).toBe(false);
		expect(existsSync(pending())).toBe(false);
		expect(log()).toContain("steam check failed");
	});

	test("new build and nobody on: restarts at once", () => {
		expect(round({ players: "0" })).toBe(true);
		expect(existsSync(pending())).toBe(false);
	});

	test("new build with players on: pending file 15 min out, readable by the game, no restart", () => {
		expect(round({ players: "3" })).toBe(false);
		const deadline = Number(readFileSync(pending(), "utf8").trim());
		expect(Math.abs(deadline - (now() + 900))).toBeLessThan(5);
		// the permission bits: the mode modulo 0o1000 drops the file type
		expect(statSync(pending()).mode % 0o1000).toBe(0o644);
		expect(log()).toContain("3 players on: players warned");
		// the next rounds keep the same deadline
		expect(round({ players: "3" })).toBe(false);
		expect(Number(readFileSync(pending(), "utf8").trim())).toBe(deadline);
	});

	test("restarts 2 min after the deadline even with players on", () => {
		writeFileSync(pending(), `${now() - 60}\n`);
		expect(round({ players: "4" })).toBe(false);
		writeFileSync(pending(), `${now() - 121}\n`);
		expect(round({ players: "4" })).toBe(true);
		expect(existsSync(pending())).toBe(false);
		expect(log()).toContain("update deadline passed");
	});

	test("an MvM server waits for the mission on every map (#6457)", () => {
		// the stand-in for players.py names no mvm_ map, like an Attack on Teufort mission on cp_metalworks
		writeFileSync(join(root, "server.env"), "TITAN_GAMEMODES=mvm\n");
		for (const players of ["4", ""]) {
			writeFileSync(pending(), `${now() - 14_500}\n`);
			expect(round({ players })).toBe(false);
			expect(log()).toContain("during an MvM run");
		}
		writeFileSync(pending(), `${now() - 14_581}\n`);
		expect(round({ players: "4" })).toBe(true);
		rmSync(restarted());
		writeFileSync(join(root, "server.env"), "TITAN_GAMEMODES=1\n");
		writeFileSync(pending(), `${now() - 121}\n`);
		expect(round({ players: "4" })).toBe(true);
	});

	test("leaves the game alone while setup.sh runs (#6459)", () => {
		expect(round({ active: false, setup: true })).toBe(false);
		expect(round({ mem: 2400, setup: true })).toBe(false);
		expect(round({ active: false })).toBe(true);
	});

	test("its own update restart starts the 45 min without a new warning (#6464)", () => {
		writeFileSync(pending(), `${now() - 121}\n`);
		expect(round({ players: "4" })).toBe(true);
		expect(round({ players: "4" })).toBe(false);
		expect(existsSync(pending())).toBe(false);
		expect(log()).toContain("after an update restart");
	});

	test("a New Year show (#2770) is not cut: the restart waits until 13 min after midnight somewhere", () => {
		const show = Date.UTC(2026, 11, 31, 16) / 1000;
		const late = (settings: Round) => {
			writeFileSync(pending(), `${now() - 121}\n`);
			rmSync(restarted(), { force: true });
			return round({ players: "4", ...settings });
		};
		for (const minute of [-10, -1, 0, 9, 12]) {
			expect(late({ at: show + minute * 60 })).toBe(false);
			expect(existsSync(pending())).toBe(true);
		}
		expect(log()).toContain("4 players on: the restart waits for the New Year");
		expect(late({ at: show - 11 * 60 })).toBe(true);
		expect(late({ at: show + 13 * 60 })).toBe(true);
		// nobody on: the show has nobody to see it
		expect(late({ at: show, players: "0" })).toBe(true);
		// root asked for updates now, or the server has no plugin_pause.py
		writeFileSync(join(root, "urgent"), "");
		utimesSync(join(root, "urgent"), show - 60, show - 60);
		expect(late({ at: show, urgent: "urgent" })).toBe(true);
		expect(late({ at: show, pause: "nowhere" })).toBe(true);
	});

	test("an unknown count gets the warned window; a stopped server restarts at once", () => {
		expect(round({ players: "" })).toBe(false);
		expect(existsSync(pending())).toBe(true);
		rmSync(pending());
		expect(round({ players: "", active: false })).toBe(true);
	});

	test("a server that staff hold down stays down, a held one that runs is updated", () => {
		const hold = join(root, "health-hold");
		writeFileSync(hold, "");
		expect(round({ active: false })).toBe(false);
		expect(round({ active: false, players: "" })).toBe(false);
		expect(round({ active: false, mem: 2400 })).toBe(false);
		expect(round({ active: true })).toBe(true);
		rmSync(hold);
		expect(round({ active: false })).toBe(true);
	});

	test("player text in the console never starts an update", () => {
		const phrase =
			"Your server needs to be restarted in order to receive the latest update.";
		const journal = [
			`L 12/19/2026 - 01:00:00: "Poot<5><[U:1:1]><Red>" say "${phrase}"`,
			`Poot :  ${phrase}`,
			'L 12/19/2026 - 01:00:01: "MasterRequestRestart<6><[U:1:2]><>" entered the game',
			"MasterRequestRestart connected",
			phrase,
		].join("\n");
		expect(round({ up: "true", players: "2", journal })).toBe(false);
		expect(existsSync(pending())).toBe(false);
		expect(round({ up: "true", players: "0", journal })).toBe(false);
		expect(text).not.toContain("journalctl");
	});

	test("an empty restarted file (disk full) is read as long ago", () => {
		writeFileSync(restarted(), "");
		expect(round({ players: "6" })).toBe(false);
		expect(existsSync(pending())).toBe(true);
	});

	test("still out of date soon after an update restart: no new window, waits for an empty server", () => {
		writeFileSync(restarted(), `${now() - 600}\n`);
		expect(round({ players: "6" })).toBe(false);
		expect(existsSync(pending())).toBe(false);
		expect(log()).toContain("after an update restart");
		expect(round({ players: "0" })).toBe(true);
		writeFileSync(restarted(), `${now() - 2701}\n`);
		expect(round({ players: "6" })).toBe(false);
		expect(existsSync(pending())).toBe(true);
	});
});

describe("tf2-update.sh staff alert", () => {
	const fn = text.slice(text.indexOf("\nalert(){"), text.indexOf("\nver(){"));
	const alert = (sender: string, kind = "gamedata") => {
		const root = mkdtempSync(join(tmpdir(), "tf2-alert-"));
		try {
			mkdirSync(join(root, "bin"));
			writeFileSync(join(root, "bin/staff-alert.py"), sender);
			const script = `R='${root}'; say(){ echo "$*" >> '${root}/log'; }${fn}\nalert ${kind} 'check "failed" $HOME' 'WRONG a.txt' || say "not sent"`;
			const result = spawnSync(["bash", "-c", script]);
			expect(result.exitCode).toBe(0);
			const read = (name: string) =>
				existsSync(join(root, name))
					? readFileSync(join(root, name), "utf8")
					: null;
			return { log: read("log"), sent: read("sent") };
		} finally {
			rmSync(root, { force: true, recursive: true });
		}
	};

	test("staff-alert.py gets the kind, the message as written and the details", () => {
		const sender = `import os, sys
with open(os.path.join(os.path.dirname(os.path.dirname(__file__)), "sent"), "w") as f:
    f.write("|".join(sys.argv[1:]) + "|" + sys.stdin.read())
`;
		expect(alert(sender)).toEqual({
			log: null,
			sent: 'gamedata|check "failed" $HOME|WRONG a.txt\n',
		});
	});

	test("a failed alert is logged and never stops the start", () => {
		const { log } = alert("import sys\nsys.exit(1)\n");
		expect(log).toBe("staff alert failed\nnot sent\n");
	});

	test("setup.sh installs the sender, and no script holds a webhook", () => {
		const setup = readFileSync(join(SERVER, "setup.sh"), "utf8");
		expect(setup).toContain('"$G/server/staff-alert.py"');
		expect(text).not.toContain("staff-webhook");
	});
});

describe("tf2-update.sh, an update that does not install (#3188)", () => {
	const from = text.indexOf("\nfailed(){");
	const fn = text.slice(from, text.indexOf("\n}\n", from) + 2);
	let root: string;
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "tf2-failed-"));
	});
	afterEach(() => rmSync(root, { force: true, recursive: true }));

	/** One start. `up` is what Steam says about the installed build. */
	const start = (up: string, sent = true) => {
		const script = `set -u; X='${root}/failed'; L='${root}/log'; FAILED_AFTER=1800
say(){ echo "$*" >> "$L"; }; ver(){ echo 1.2; }; current(){ echo '${up}'; }
alert(){ echo "$1|$2" >> '${root}/alerts'; return ${sent ? 0 : 1}; }
${fn}
failed "titan.tf test"`;
		const result = spawnSync(["bash", "-c", script]);
		expect(result.stderr.toString()).toBe("");
		expect(result.exitCode).toBe(0);
	};
	const alerts = () =>
		existsSync(join(root, "alerts"))
			? readFileSync(join(root, "alerts"), "utf8").trim().split("\n")
			: [];
	const failingFor = (minutes: number) =>
		writeFileSync(
			join(root, "failed"),
			`${Math.floor(Date.now() / 1000) - minutes * 60}\n`
		);

	test("staff are told once a day, from 30 min after the first failed try", () => {
		start("false");
		expect(existsSync(join(root, "failed"))).toBe(true);
		failingFor(29);
		start("false");
		expect(alerts()).toEqual([]);
		failingFor(31);
		start("false");
		start("false");
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0]).toStartWith(
			"updateFailed|titan.tf test: the TF2 update does not install. The server still runs 1.2,"
		);
		const dayAgo = Date.now() / 1000 - 86_460;
		utimesSync(join(root, "failed.told"), dayAgo, dayAgo);
		start("false");
		expect(alerts()).toHaveLength(2);
	});

	test("an alert that was not sent is tried again at the next start", () => {
		failingFor(31);
		start("false", false);
		start("false", false);
		expect(alerts()).toHaveLength(2);
	});

	test("a current build ends it, and no answer from Steam says nothing", () => {
		failingFor(31);
		start("");
		start("null");
		expect(alerts()).toEqual([]);
		expect(existsSync(join(root, "failed"))).toBe(true);
		start("true");
		expect(existsSync(join(root, "failed"))).toBe(false);
		start("false");
		expect(alerts()).toEqual([]);
	});

	test("every start asks, after its update", () => {
		const boot = text.slice(text.indexOf('= "--boot"'));
		expect(boot.indexOf("if upd;")).toBeGreaterThan(0);
		expect(boot.indexOf("\n  failed ")).toBeGreaterThan(
			boot.indexOf("if upd;")
		);
	});
});

describe("tf2-update.sh --boot and the timer", () => {
	test("--boot clears the pending file and notes the update restart before updating", () => {
		const boot = text.slice(text.indexOf('= "--boot"'));
		const head = boot.slice(0, boot.indexOf("\n  b=$(ver)"));
		expect(head).toContain('[ -e "$P" ] && date +%s > "$F"; rm -f "$P"');
	});

	test("the timer runs every 5 minutes", () => {
		const units = readFileSync(join(SERVER, "setup-systemd.sh"), "utf8");
		const timer = units.slice(units.indexOf("unit titan-tf2-update.timer"));
		expect(timer).toContain("OnUnitActiveSec=5min");
		expect(timer).toContain("AccuracySec=30s");
	});
});
