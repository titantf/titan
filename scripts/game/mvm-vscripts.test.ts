// MvM map script guards (titantf/titan#905): a map config runs a titan_*.nut that
// setup-mvm-vscripts.sh installs into tf/scripts/vscripts. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const lines = (rel: string) =>
	read(rel)
		.split("\n")
		.map((line) => line.split("//")[0].trim())
		.filter(Boolean);
const SCRIPT_EXECUTE = /^script_execute (?<name>\S+)$/u;
const TITAN_NUT = /^titan_[a-z0-9_]+\.nut$/u;

/** A map script that a mission starts, by either way the game has. */
const MISSION_SCRIPT =
	/(?:IncludeScript\(\s*|RunScriptFile[`"]?[\s,]+(?:"?Param"?\s+)?)[`"]?(?<name>[\w/]+)/giu;
/** Scripts packed in the map of the mission that starts them. */
const IN_THE_MAP = new Set(["scallops_exp_pyro_spawner", "caberhand"]);

describe("MvM map script guards (#905)", () => {
	test("setup.sh sources the installer on the MvM server only", () => {
		expect(read("server/setup.sh")).toContain(
			'[[ $TITAN_GAMEMODES == mvm ]] && { mc=$G/custom/mvm/map-cfg; tf2_install "$G"/custom/mvm/cfg/*.cfg "$TF/cfg/sourcemod/"; . "$G/server/setup-mvm-vscripts.sh"; }'
		);
		const install = read("server/setup-mvm-vscripts.sh");
		expect(install).toContain('"$G"/custom/mvm/vscripts/titan_*.nut');
		expect(install).toContain('tf2_install "$f" "$TF/scripts/vscripts/"');
	});

	test("every script a map config runs is a titan_ file in the repo", () => {
		const shipped = readdirSync(join(GAME, "custom/mvm/vscripts"));
		for (const name of shipped) {
			expect(name).toMatch(TITAN_NUT);
		}
		const run = readdirSync(join(GAME, "custom/mvm/map-cfg"))
			.filter((name) => name.endsWith(".cfg"))
			.flatMap((name) => lines(`custom/mvm/map-cfg/${name}`))
			.map((line) => line.match(SCRIPT_EXECUTE)?.groups?.name)
			.filter((name): name is string => Boolean(name));
		expect(new Set(run)).toEqual(
			new Set(["titan_tsl_counter_guard", "titan_bomb_routes"])
		);
		for (const name of run) {
			expect(shipped).toContain(`${name}.nut`);
		}
	});

	test("koth_trainsawlaser runs the kill counter guard", () => {
		expect(lines("custom/mvm/map-cfg/koth_trainsawlaser.cfg")).toEqual([
			"script_execute titan_tsl_counter_guard",
		]);
		const guard = read("custom/mvm/vscripts/titan_tsl_counter_guard.nut");
		// Wraps the game's own registration once per map and keeps calling it.
		expect(guard).toContain('if (!("TitanTslGuard" in getroottable()))');
		expect(guard).toContain("collect = ::__CollectGameEventCallbacks");
		expect(guard).toContain("::TitanTslGuard.collect(scope)");
		// Only the map's counter: both handlers, compiled from tsl_counter.nut.
		expect(guard).toContain('src.find("tsl_counter") != null');
		expect(guard).toContain(
			'"OnGameEvent_scorestats_accumulated_update" in scope'
		);
	});

	// titantf/titan#3474: the bomb follows the arrows on these two maps.
	test("the bomb route maps run the script that knows them", () => {
		const routes = read("custom/mvm/vscripts/titan_bomb_routes.nut");
		for (const map of ["mvm_decoyinvasion", "mvm_open_v2"]) {
			expect(lines(`custom/mvm/map-cfg/${map}.cfg`)).toEqual([
				"script_execute titan_bomb_routes",
			]);
			expect(routes).toContain(`\t\t\t${map} =\n`);
		}
		// Attack on Teufort spawns the zones again at every restart.
		expect(routes).toContain("OnGameEvent_teamplay_round_start");
		// titantf/titan#4634: a zone without a network slot is left alone before the write that crashed.
		const guard = routes.indexOf("zone.entindex() == 0");
		expect(guard).toBeGreaterThan(-1);
		expect(guard).toBeLessThan(routes.indexOf("NetProps.SetPropInt("));
	});
});

// titantf/titan#3991: the rest of a block never runs when its script is missing, bomb path included.
const MISSION_FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];
const SCRIPT_FOLDERS = ["mission-vscripts", "potato-memes/scripts/vscripts"];
const isShipped = (name: string) =>
	SCRIPT_FOLDERS.some((folder) =>
		existsSync(join(GAME, "custom/mvm", folder, `${name}.nut`))
	);
const code = (line: string) => line.split("//")[0] ?? "";
const scriptNames = (text: string) =>
	text
		.split("\n")
		.flatMap((line) => [...code(line).matchAll(MISSION_SCRIPT)])
		.map(({ groups }) => groups?.name ?? "");

describe("map scripts that missions start (#3991)", () => {
	test("finds both ways to start one", () => {
		const text = [
			"IncludeScript(`lib/fog`)",
			"// IncludeScript(`off`)",
			"EntFire(`gamerules`, `RunScriptFile`, `caberhand.nut`, 1)",
			'"RunScriptFile" "spawner"',
		].join("\n");
		expect(scriptNames(text)).toEqual(["lib/fog", "caberhand", "spawner"]);
	});

	test("every one is in the repo or in the map", () => {
		const started = MISSION_FOLDERS.flatMap((folder) =>
			readdirSync(join(GAME, "custom/mvm", folder))
				.filter((file) => file.toLowerCase().endsWith(".pop"))
				.flatMap((file) => scriptNames(read(`custom/mvm/${folder}/${file}`)))
		);
		expect(new Set(started).size).toBeGreaterThan(8);
		const missing = [...new Set(started)].filter(
			(name) => !(IN_THE_MAP.has(name) || isShipped(name))
		);
		expect(missing).toEqual([]);
	});

	test("setup.sh installs them beside the missions", () => {
		expect(read("server/setup.sh")).toContain(
			'tf2_install "$G"/custom/mvm/mission-vscripts/*.nut "$TF/scripts/vscripts/"'
		);
	});
});
