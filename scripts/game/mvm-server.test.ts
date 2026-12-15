// MvM server (titantf/titan#546): the ready rotation, the Machine Attacks
// popfiles setup.sh installs, and the defender count from server.env to
// TF2's own MvM limits. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const BASE_LINE = /^#base\s+(?<base>\S+)/gmu;
const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");

const STOCK_MVM = [
	"mvm_decoy",
	"mvm_coaltown",
	"mvm_mannworks",
	"mvm_bigrock",
	"mvm_mannhattan",
	"mvm_rottenburg",
	"mvm_ghost_town",
];
const rotation = read("server/rotations/mvm.txt")
	.split("\n")
	.map((line) => line.split("//")[0].trim())
	.filter(Boolean);
const popfiles = readdirSync(join(GAME, "custom/mvm/population"))
	.filter((name) => name.endsWith(".pop"))
	.map((name) => name.slice(0, -".pop".length));
const machineAttacks = rotation.filter((map) => map.startsWith("mvm_ma_"));

describe("MvM rotation (game/server/rotations/mvm.txt)", () => {
	test("the stock MvM maps, then the 21 Machine Attacks maps, each once", () => {
		expect(rotation.slice(0, STOCK_MVM.length)).toEqual(STOCK_MVM);
		expect(machineAttacks).toHaveLength(21);
		expect(new Set(rotation).size).toBe(rotation.length);
	});

	test("every Machine Attacks map has its popfile, every popfile a map", () => {
		for (const map of machineAttacks) {
			expect(popfiles).toContain(map);
		}
		for (const pop of popfiles) {
			expect(machineAttacks.some((map) => pop.startsWith(map))).toBe(true);
		}
		expect(popfiles).toHaveLength(23);
	});

	test("the popfiles need only stock bases (no custom upgrades file)", () => {
		for (const pop of popfiles) {
			const text = read(`custom/mvm/population/${pop}.pop`);
			for (const match of text.matchAll(BASE_LINE)) {
				expect(["robot_standard.pop", "robot_giant.pop"]).toContain(
					match.groups?.base
				);
			}
			expect(text.toLowerCase()).not.toContain("customupgradesfile");
		}
	});
});

describe("setup.sh and titan-mvm", () => {
	const setup = read("server/setup.sh");

	test("server.env TITAN_MVM_DEFENDERS (6 to 10) sets TF2's MvM limits", () => {
		expect(setup).toContain("\nTITAN_MVM_DEFENDERS=6\n");
		expect(setup).toContain("[[ $TITAN_MVM_DEFENDERS =~ ^([6-9]|10)$ ]]");
		expect(setup).toContain('tf2_write "$TF/cfg/titan-mvm.cfg" 644 <<CFG\n');
		expect(setup).toContain(
			"\nsm_cvar tf_mvm_defenders_team_size $TITAN_MVM_DEFENDERS\n"
		);
		expect(setup).toContain("\nsm_cvar tf_mvm_max_connected_players 10\n");
		expect(setup).toContain("\nexec titan-mvm.cfg ");
	});

	test("setup.sh installs the popfiles where titan-mvm reads them", () => {
		expect(setup).toContain(
			'tf2_install "$G"/custom/mvm/population/*.pop "$TF/scripts/population/"'
		);
		expect(
			read("tf/addons/sourcemod/scripting/titan-mvm/mission.sp")
		).toContain('#define POPULATION_PATH "scripts/population/"');
	});
});

// titantf/titan#590: Machine Attacks maps without x1000, and the old cash regen.
describe("TITAN_GAMEMODES=mvm (game/custom/mvm)", () => {
	const setup = read("server/setup.sh");
	const mapCfg = readdirSync(join(GAME, "custom/mvm/map-cfg")).filter((name) =>
		name.endsWith(".cfg")
	);
	const prefixes = mapCfg
		.filter((name) => !name.includes("load_"))
		.map((name) => name.slice(0, -".cfg".length));
	const lines = (rel: string) =>
		read(rel)
			.split("\n")
			.map((line) => line.split("//")[0].trim())
			.filter(Boolean);

	test("every map loads x1000 first, Machine Attacks maps then unload it", () => {
		expect(lines("custom/mvm/map-cfg/unload_gamemodes.cfg")).toEqual([
			"sm plugins load tf2x1000",
			"tf2x1000_enabled 1",
		]);
		for (const prefix of prefixes) {
			expect(lines(`custom/mvm/map-cfg/${prefix}.cfg`)).toEqual([
				"tf2x1000_enabled 0",
				"sm plugins unload tf2x1000",
			]);
		}
	});

	test("each Machine Attacks map matches a config, no stock map does", () => {
		const matches = (map: string) =>
			prefixes.some((prefix) => map.startsWith(prefix));
		for (const map of machineAttacks) {
			expect(matches(map)).toBe(true);
		}
		for (const map of STOCK_MVM) {
			expect(matches(map)).toBe(false);
		}
	});

	test("comcycle.cfg gives every human 500 cash", () => {
		expect(lines("custom/mvm/cfg/comcycle.cfg")).toEqual([
			"sm_addcash @humans 500",
		]);
	});

	test("setup.sh builds the loader and installs the mvm configs", () => {
		expect(setup).toContain("$TITAN_GAMEMODES == mvm ]] ||");
		expect(setup).toContain(
			"[[ $TITAN_GAMEMODES != 0 ]] && own+=(titan-mapconfigs)"
		);
		expect(setup).toContain(
			'mc=$G/custom/mvm/map-cfg; tf2_install "$G"/custom/mvm/cfg/*.cfg "$TF/cfg/sourcemod/"'
		);
	});

	// titantf/titan#603: the old MvM votes and the NativeVotes they need.
	test("setup.sh builds the MvM votes and loads the pinned nativevotes", () => {
		expect(setup).toContain(
			"[[ $TITAN_GAMEMODES == mvm ]] && own+=(mvm_restart_wave mvm_jumptowave mvm_speedmode)"
		);
		expect(setup).toContain('-i"$G/server/plugins/include"');
		expect(setup).toContain(
			'[[ $TITAN_GAMEMODES == mvm && $hub != *" nativevotes "* ]] && hub+="nativevotes "'
		);
		expect(setup).toContain(
			'select(.path == "nativevotes.smx") | .sha256\' "$G/vendor/plugins.json"'
		);
		expect(setup).toContain('[[ $want == *" $p.smx "* ]] && {');
		const vendored = JSON.parse(read("vendor/plugins.json")).plugins.find(
			(plugin: { path: string }) => plugin.path === "nativevotes.smx"
		);
		expect(vendored?.enabled).toBe(true);
		expect(vendored?.libraries).toContain("nativevotes");
	});

	test("!rtd stays on with TITAN_GAMEMODES=mvm (no map config loads it there)", () => {
		expect(read("server/setup-addons.sh")).toContain(
			'if [[ $TITAN_GAMEMODES != 1 ]]; then tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/"'
		);
	});

	test("the MvM votes register the old commands", () => {
		const commands = {
			mvm_jumptowave: ["sm_wave"],
			mvm_restart_wave: ["sm_voterestart"],
			mvm_speedmode: [
				"sm_ready",
				"sm_votespeed",
				"sm_voteskip",
				"sm_voteready",
			],
		};
		for (const [plugin, names] of Object.entries(commands)) {
			const source = read(`server/plugins/${plugin}.sp`);
			expect(source).toContain("#include <nativevotes>");
			for (const name of names) {
				expect(source).toContain(`RegConsoleCmd("${name}",`);
			}
		}
	});

	test("titan-chat tells players about /wave and /voterestart when a wave is lost", () => {
		expect(
			read("tf/addons/sourcemod/scripting/titan-chat/report.sp")
		).toContain(
			'HookEvent("mvm_wave_failed", Event_ReportAnnounce, EventHookMode_PostNoCopy);'
		);
	});

	test("tf2x1000 leaves MvM cash pickups alone while it is off", () => {
		const x1000 = read("server/plugins/tf2x1000.sp");
		const hook = x1000.slice(
			x1000.indexOf("public Action OnPickupMVMCurrency")
		);
		expect(hook.slice(0, hook.indexOf("GetEventInt"))).toContain(
			"if(!cvarEnabled.BoolValue)"
		);
	});
});
