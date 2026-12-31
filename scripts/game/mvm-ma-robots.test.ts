// Machine Attacks robots with a "SET BONUS" setting (titantf/titan#5436): TF2 leaves these settings of a
// mission out, so titan-mvm/ma-robots.sp gives them. Its rows are what the missions say.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const MISSIONS = join(ROOT, "game/custom/mvm/population");
const PLUGIN = "game/tf/addons/sourcemod/scripting/titan-mvm";
const read = (path: string) =>
	readFileSync(path, "utf8").replaceAll("\r\n", "\n");

const ROW =
	/\{ "(mvm_ma_ep\w+_)", "([^"]+)", "(SET BONUS: [^"]+)", "([^"]+)" \}/g;
const MISSION = /^(mvm_ma_ep\d+b?\d?_).*\.pop$/;
const SETTING = /"(SET BONUS: [^"]+)"\s+"?([\d.]+)"?/gi;
const NAME = /^\s*Name\s+"([^"]+)"/gim;

/** Every "SET BONUS" setting in the Machine Attacks missions, with the robot it is on. */
function missionRows() {
	const rows = new Set<string>();
	for (const file of readdirSync(MISSIONS)) {
		const map = MISSION.exec(file)?.[1];
		if (!map) {
			continue;
		}
		const text = read(join(MISSIONS, file));
		for (const found of text.matchAll(SETTING)) {
			const robot = [...text.slice(0, found.index).matchAll(NAME)].at(-1)?.[1];
			rows.add([map, robot, found[1], Number(found[2])].join("|"));
		}
	}
	return [...rows].sort();
}

describe("Machine Attacks robots with a set bonus (#5436)", () => {
	const plugin = read(join(ROOT, PLUGIN, "ma-robots.sp"));

	test("the plugin gives each robot what its mission says", () => {
		const rows = [...plugin.matchAll(ROW)].map((row) =>
			[row[1], row[2], row[3], Number(row[4])].join("|")
		);
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.sort()).toEqual(missionRows());
	});

	test("one robot a map, as the plugin looks up one row", () => {
		const maps = [...plugin.matchAll(ROW)].map((row) => row[1]);
		expect(new Set(maps).size).toBe(maps.length);
	});

	test("the plugin starts it", () => {
		const start = read(join(ROOT, PLUGIN, "ma-vanilla.sp"));
		expect(start).toContain('#include "titan-mvm/ma-robots.sp"');
		expect(start).toContain("\tMaRobots_Init();\n");
	});
});

describe("Machine Attacks robots that start in the wall of their pen (#5730)", () => {
	const pens = read(join(ROOT, PLUGIN, "ma-pens.sp"));

	test("the plugin looks for them, on these maps only", () => {
		const start = read(join(ROOT, PLUGIN, "ma-vanilla.sp"));
		expect(start).toContain('#include "titan-mvm/ma-pens.sp"');
		expect(start).toContain("\tMaPens_Init();\n");
		expect(pens).toContain(
			'if (!Mvm_MapContains("mvm_ma_") || !Walls_Running())'
		);
	});

	test("a robot only goes to a spot that is free of walls", () => {
		const move = pens.indexOf("TeleportEntity(");
		expect(move).toBeGreaterThan(pens.indexOf("MaPens_InWall(client, spot"));
		expect(move).toBeGreaterThan(pens.indexOf("!Stuck_HullClear(spot"));
	});
});
