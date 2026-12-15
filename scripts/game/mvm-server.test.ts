// MvM server (titantf/titan#546): the ready rotation, the Machine Attacks
// popfiles setup.sh installs, and the defender count from server.env to
// titan-mvm. Source pins. `bun run game:test`.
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

	test("server.env TITAN_MVM_DEFENDERS (6 to 10) reaches server.cfg", () => {
		expect(setup).toContain("\nTITAN_MVM_DEFENDERS=6\n");
		expect(setup).toContain("[[ $TITAN_MVM_DEFENDERS =~ ^([6-9]|10)$ ]]");
		expect(setup).toContain("\ntitan_mvm_defenders $TITAN_MVM_DEFENDERS\n");
	});

	test("setup.sh installs the popfiles where titan-mvm reads them", () => {
		expect(setup).toContain(
			'tf2_install "$G"/custom/mvm/population/*.pop "$TF/scripts/population/"'
		);
		expect(
			read("tf/addons/sourcemod/scripting/titan-mvm/mission.sp")
		).toContain('#define POPULATION_PATH "scripts/population/"');
	});

	test("titan_mvm_defenders defaults to 6 and stops at 10", () => {
		expect(
			read("tf/addons/sourcemod/scripting/titan-mvm/defenders.sp")
		).toContain('CreateConVar("titan_mvm_defenders", "6", ');
		expect(
			read("tf/addons/sourcemod/scripting/titan-mvm/defenders.sp")
		).toContain("_, true, 6.0, true, 10.0);");
	});
});
