// The chosen map is the map that loads (titantf/titan#714). The server unit's start line and
// boot-map.sh run for real in a temporary folder with a fake server; titan-mapfetch's rules are checked in its source (the offline server run is
// in the issue). `bun run game:test`.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "bun";

const GAME = resolve(import.meta.dir, "../../game/server");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const fn = (src: string, head: string) => {
	const at = src.indexOf(head);
	expect(at).toBeGreaterThan(-1);
	return src.slice(at, src.indexOf("\n}\n", at));
};

const dir = mkdtempSync(join(tmpdir(), "titan-boot-map-"));
const tf = join(dir, "tf");
const bin = join(dir, "bin");
const data = join(tf, "addons/sourcemod/data");
const BOOT_MAP = join(bin, "boot-map.sh");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
	for (const d of [data, bin]) {
		rmSync(d, { recursive: true, force: true });
		mkdirSync(d, { recursive: true });
	}
	for (const script of ["boot-map.sh", "mapfetch.py", "mapcheck.py"]) {
		writeFileSync(join(bin, script), read(script));
		chmodSync(join(bin, script), 0o755);
	}
	writeFileSync(join(dir, "srcds"), '#!/bin/bash\necho "srcds $*"\n');
	chmodSync(join(dir, "srcds"), 0o755);
	mkdirSync(join(tf, "maps"), { recursive: true });
	for (const map of ["mvm_decoy", "mvm_coaltown", "mvm_bigrock"]) {
		writeFileSync(join(tf, "maps", `${map}.bsp`), "VBSP");
	}
});

const chosen = (map: string, next: string, why = "map vote") =>
	writeFileSync(
		join(data, "titan-map.txt"),
		`map=${map}\nnext=${next}\nwhy=${why}\n`
	);

// The unit's own ExecStart line: setup-systemd.sh's here-document fills it in, systemd turns $$ into $.
const UNIT_LINE = read("setup-systemd.sh")
	.split("\n")
	.find((line) => line.startsWith("ExecStart=/bin/bash"))
	?.replace("ExecStart=", "");
function boot() {
	const env = {
		...process.env,
		R: dir,
		TF: tf,
		SRV: dir,
		BIN: "srcds",
		TITAN_MAP: "mvm_decoy",
		TITAN_PORT: "27015",
		TITAN_MAXPLAYERS: "32",
		TITAN_FASTDL_MAPS: "http://127.0.0.1:9/",
		TITAN_TF_DIR: tf,
		TITAN_MAPFETCH_STATE: join(dir, "state.json"),
	};
	const line = spawnSync(["bash", "-c", `cat <<UNIT\n${UNIT_LINE}\nUNIT\n`], {
		env,
	})
		.stdout.toString()
		.replaceAll("$$", "$");
	const p = spawnSync(["bash", "-c", line], { env });
	expect(p.exitCode).toBe(0);
	const started = p.stdout.toString().trim();
	expect(started).toStartWith(
		"srcds -game tf -console -norestart -port 27015 "
	);
	const log = p.stderr.toString().trim().split("\n");
	return { map: started.split(" +map ")[1], log: log.at(-1), all: log };
}

describe("the map the server starts on", () => {
	test("a first start goes to TITAN_MAP", () => {
		expect(boot()).toMatchObject({
			map: "mvm_decoy",
			log: "boot map: mvm_decoy (first start, TITAN_MAP)",
		});
	});

	test("a restart goes to the chosen next map, else to the map that ran", () => {
		chosen("mvm_coaltown", "mvm_bigrock");
		expect(boot()).toMatchObject({
			map: "mvm_bigrock",
			log: "boot map: mvm_bigrock (chosen next map: map vote)",
		});
		chosen("mvm_coaltown", "", "rotation");
		expect(boot().map).toBe("mvm_coaltown");
	});

	test("a server that stopped during a map change starts on the map it went to", () => {
		// The lines a change at the end of a game adds (titantf/titan#1862) are not for boot-map.sh.
		writeFileSync(
			join(data, "titan-map.txt"),
			"map=mvm_bigrock\nnext=mvm_bigrock\nwhy=map vote\nleft=mvm_bigrock\nasked=mvm_coaltown\nraw=mvm_decoy\n"
		);
		expect(boot()).toMatchObject({
			map: "mvm_bigrock",
			log: "boot map: mvm_bigrock (chosen next map: map vote)",
		});
	});

	test("a missing map, a workshop map or a bad name is never started", () => {
		for (const next of [
			"mvm_gone",
			"workshop/3413262999",
			"../x",
			"a b;reboot",
			"$(id)",
		]) {
			chosen("mvm_coaltown", next);
			expect(boot().map).toBe("mvm_coaltown");
			rmSync(join(data, "titan-map-starts.txt"));
		}
		chosen("mvm_gone", "");
		expect(boot().map).toBe("mvm_decoy");
	});

	test("a map that keeps crashing the server gives way after 3 starts", () => {
		chosen("mvm_coaltown", "mvm_bigrock");
		for (let i = 0; i < 3; i += 1) {
			expect(boot().map).toBe("mvm_bigrock");
		}
		const last = boot();
		expect(last.map).toBe("mvm_coaltown");
		expect(last.all.join("\n")).toContain("mvm_bigrock was started 3 times");
	});

	test("a missing or broken boot-map.sh never stops the start", () => {
		chosen("mvm_coaltown", "mvm_bigrock");
		for (const broken of [
			"exit 1\n",
			"if then fi (\n",
			"kill -9 $$\n",
			"echo not a map\n",
			"echo mvm_gone\n",
			"",
		]) {
			writeFileSync(BOOT_MAP, `#!/bin/bash\n${broken}`);
			expect(boot().map).toBe("mvm_decoy");
		}
		chmodSync(BOOT_MAP, 0o644);
		expect(boot().map).toBe("mvm_decoy");
		rmSync(BOOT_MAP);
		expect(boot().map).toBe("mvm_decoy");
	});

	test("a broken state file never stops the start", () => {
		const state = join(data, "titan-map.txt");
		for (const broken of [
			"",
			"\n\n",
			"map\nnext\n",
			"next=\0\x01\xff\nmap=\x7f\n",
			`next=${"x".repeat(100_000)}\n`,
		]) {
			writeFileSync(state, broken, "latin1");
			expect(boot().map).toBe("mvm_decoy");
			rmSync(join(data, "titan-map-starts.txt"), { force: true });
		}
		rmSync(state);
		mkdirSync(state);
		expect(boot().map).toBe("mvm_decoy");
		rmSync(data, { recursive: true });
		writeFileSync(data, "a file where the folder should be");
		expect(boot().map).toBe("mvm_decoy");
		rmSync(data);
	});

	test("setup.sh installs boot-map.sh", () => {
		expect(read("setup.sh")).toContain('"$G/server/boot-map.sh"');
	});
});

describe("titan-mapfetch keeps the chosen map", () => {
	const picks = read("plugins/titan-mapfetch/nextmap.sp");
	const change = read("plugins/titan-mapfetch/change.sp");
	const state = read("plugins/titan-mapfetch/state.sp");

	test("sm_nextmap goes back when SourceMod empties it, but not while a change is held", () => {
		const hook = fn(picks, "public void OnNextmapChanged(");
		expect(hook).toContain("if (!g_bHeld && g_sNext[0] != '\\0')");
		expect(hook).toContain("SetNextMap(g_sNext);");
	});

	test("a held change waits whole seconds for a vote and never ends on the game's own pick", () => {
		const waiting = fn(change, "static bool Waiting(bool second)");
		expect(waiting).toContain("if (second)");
		expect(fn(change, "public Action Timer_Waiting(")).toContain(
			"Waiting(true)"
		);
		const stop = fn(change, "bool StopChange(const char[] map)");
		expect(stop).toContain("Waiting(false)");
		// The game's own pick is learned again for every held change: it is not always mvm_decoy.
		expect(fn(change, "static bool HoldChange()")).toContain(
			"g_sRaw[0] = '\\0';"
		);
		expect(stop.slice(stop.lastIndexOf("SameMap(map, g_sNext)"))).toContain(
			"ReleaseChange();"
		);
	});

	test("an admin's change is decided before anything can stop a change", () => {
		const stop = fn(change, "bool StopChange(const char[] map)");
		const admin = stop.indexOf(
			"if (DirectComing() && SameMap(map, g_sDirect))"
		);
		expect(admin).toBeGreaterThan(-1);
		expect(admin).toBeLessThan(stop.indexOf("return true;"));
		expect(admin).toBeLessThan(stop.indexOf("HoldChange()"));
	});

	test("rock the vote after a map vote asks for a winner that still downloads (#4036)", () => {
		expect(picks).toContain(
			'CreateNative("TitanMapfetch_Downloading", Native_Downloading);'
		);
		const rtv = read("plugins/umc/umc-rockthevote.sp");
		expect(rtv).toContain('MarkNativeAsOptional("TitanMapfetch_Downloading");');
		const start = fn(rtv, "public StartRTV()");
		const asks = start.indexOf("TitanMapfetch_Downloading(temp");
		expect(asks).toBeGreaterThan(-1);
		expect(asks).toBeLessThan(start.indexOf("GetNextMap(temp"));
		// The change to it is held until the download is done, also in the middle of a map.
		expect(fn(change, "bool StopChange(const char[] map)")).toContain(
			"return g_sVoted[0] != '\\0' && StrEqual(map, g_sVoted, false) && HoldChange();"
		);
	});

	test("rock the vote after an extended map is a vote again (#4795)", () => {
		const rtv = read("plugins/umc/umc-rockthevote.sp");
		expect(fn(rtv, "public UMC_OnMapExtended()")).toContain(
			"vote_completed = false;"
		);
	});

	test("a passed !ve tells the map votes that the map goes on (#6377)", () => {
		const extend = read("plugins/extendmap.sp");
		// The event of umc-core.sp for its own extensions: the map votes know it already.
		expect(read("plugins/umc/umc-core.sp")).toContain(
			'CreateGlobalForward("UMC_OnMapExtended", ET_Ignore);'
		);
		expect(extend).toContain(
			'new GlobalForward("UMC_OnMapExtended", ET_Ignore);'
		);
		const passed = fn(extend, "void ExtendCurrentMap()");
		const told = passed.indexOf("Call_StartForward(g_hExtended);");
		// The vote at the end of the map reads the new time.
		expect(told).toBeGreaterThan(passed.indexOf("ExtendMapTimeLimit("));
		expect(passed.indexOf("ExtendMapTimeLimit(")).toBeGreaterThan(-1);
	});

	test("SourceMod's own log lines say who picked a map", () => {
		const log = fn(picks, "public Action OnLogAction(");
		for (const line of [
			"Voting for next map has started",
			"Voting for next map has finished",
			"Changing map to ",
			'\\" changed map to \\"',
			'\\" changed nextmap to \\"',
		]) {
			expect(log).toContain(line);
		}
	});

	test("nominations come after a vote and a set next map", () => {
		expect(fn(picks, "bool Nominated(")).toContain("g_NextWhy != Why_Rotation");
	});

	// A won vote loaded its map twice when the map change also loaded a new titan-mapfetch
	// (titantf/titan#1862): it did not know that the old map's asks may still come.
	test("a titan-mapfetch that the map change loaded still drops the old map's asks", () => {
		const leave = fn(change, "void Leave(const char[] map");
		const saved = leave.indexOf("WriteState(map, map, text, g_bLeftEnd);");
		for (const known of [
			"strcopy(g_sAsked, sizeof(g_sAsked), asks);",
			"g_bLeftEnd = GameOver();",
			"strcopy(g_sGone, sizeof(g_sGone), map);",
		]) {
			expect(leave).toContain(known);
			expect(leave.indexOf(known)).toBeLessThan(saved);
		}
		// Everything the check for a leftover ask compares with is written and read back.
		const write = fn(state, "void WriteState(");
		const restore = fn(state, "void RestoreLeave()");
		for (const [key, name] of [
			["left", "g_sGone"],
			["asked", "g_sAsked"],
			["raw", "g_sRaw"],
		]) {
			expect(write.slice(write.indexOf("if (leftEnd)"))).toContain(
				`WriteName(f, "${key}", ${name});`
			);
			expect(restore).toContain(
				`if (strncmp(line, "${key}=", ${key.length + 1}) == 0)`
			);
			expect(restore).toContain(
				`strcopy(${name}, sizeof(${name}), line[${key.length + 1}]);`
			);
		}
		expect(restore).toContain("g_bLeaving = g_sGone[0] != '\\0';");
		expect(restore).toContain("g_bLeftEnd = g_bLeaving;");
		expect(
			fn(read("plugins/titan-mapfetch.sp"), "public void OnPluginStart()")
		).toContain("RestoreLeave();");
		expect(fn(change, "void NextmapMapStart()")).toContain(
			"g_bLeftovers = g_bLeaving && g_bLeftEnd;"
		);
	});

	test("only a change at the end of a game leaves asks behind, and only for the first seconds", () => {
		// On a running map the state has no such lines: a plugin loaded there stops no change.
		const save = fn(change, "void SaveState()");
		expect(save).toContain("WriteState(");
		expect(save).not.toContain("g_bLeftEnd");
		const stop = fn(change, "bool StopChange(const char[] map)");
		const guard = stop.indexOf(
			"if (g_bLeftovers && GetGameTime() < LEFTOVER_SECONDS && (asked || SameMap(map, g_sGone)))"
		);
		expect(guard).toBeGreaterThan(
			stop.indexOf("if (DirectComing() && SameMap(map, g_sDirect))")
		);
	});

	// Staff changed the map while a rock-the-vote vote was open: mapchooser's own change came 2 s
	// later on the new map and loaded it again, which threw out everybody who was joining.
	test("a vote's winner is not loaded again after somebody changed the map (#4577)", () => {
		const won = fn(picks, "static void VoteWon(const char[] map)");
		const noted = won.indexOf("strcopy(g_sWon, sizeof(g_sWon), map);");
		expect(noted).toBeGreaterThan(-1);
		expect(noted).toBeLessThan(won.indexOf("return;"));
		const start = fn(change, "void NextmapMapStart()");
		expect(start).toContain("GetEngineTime() - g_fWon > VOTE_SECONDS");
		// The vote's announcement would let the change through before the check below.
		expect(start).toContain("if (SameMap(g_sWon, g_sDirect))");
		const stop = fn(change, "bool StopChange(const char[] map)");
		const guard = stop.indexOf(
			"if (GetGameTime() < LEFTOVER_SECONDS && SameMap(map, g_sWon))"
		);
		// Not on the old map (the change is still under way there), and after an admin's change.
		expect(guard).toBeGreaterThan(stop.indexOf("if (g_bLeaving)"));
		expect(guard).toBeGreaterThan(
			stop.indexOf("if (DirectComing() && SameMap(map, g_sDirect))")
		);
		expect(guard).toBeLessThan(stop.indexOf("if (!GameOver())"));
	});

	// boot-map.sh and titan-episodes start the names in data/titan-map.txt.
	test("data/titan-map.txt gets only map names, and the reason on one line", () => {
		const write = fn(state, "void WriteState(");
		expect(write).toContain("if (ValidName(map))");
		expect(write).toContain("if (ValidName(next))");
		for (const line of [
			'f.WriteLine("map=%s", here);',
			'f.WriteLine("next=%s", after);',
			'f.WriteLine("why=%s", line);',
			'ReplaceString(line, sizeof(line), "\\n", " ");',
			'ReplaceString(line, sizeof(line), "\\r", " ");',
		]) {
			expect(write).toContain(line);
		}
		expect(write).not.toContain('"map=%s", map');
	});
});
