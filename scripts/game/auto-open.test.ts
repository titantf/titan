// Chests and Pet Eggs that open by themselves (#2281), the game's side: no
// question about a chest that opens itself, and a row in the result menu that
// turns the setting on. Source pins: there is no SourcePawn VM in CI. The
// openings are tested in apps/server/src/services/bulk-jobs/auto.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (path: string) =>
	readFileSync(join(SCRIPTING, path), "utf8").replaceAll("\r\n", "\n");

/** From the first line with `start` to the closing brace in column 0. */
function fn(source: string, start: string): string {
	const from = source.indexOf(start);
	expect(from).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}", from));
}

describe("chests that open by themselves", () => {
	const offer = read("titan-items/chestoffer.sp");
	const open = read("titan-items/chestopen.sp");
	const level = read("titan-economy/levelreward.sp");

	test("the game does not ask about them", () => {
		expect(fn(offer, "void ChestOffer_Show(")).toContain(
			"if (ChestOffer_OpensItself(client, name))"
		);
		const itself = fn(offer, "static bool ChestOffer_OpensItself(");
		expect(itself).toContain('"autoOpenChests"');
		expect(itself).toContain("!ChestOpen_IsFragment(name)");
	});

	test("the level-up panel says so and has no button for it", () => {
		const panel = fn(level, "void LevelUp_OnReward(");
		const says = panel.indexOf("Your chest opens by itself.");
		expect(says).toBeGreaterThan(-1);
		expect(panel.indexOf("bool offer =")).toBeGreaterThan(says);
	});

	test("the result menu offers to turn it on, only while it is off", () => {
		const menu = fn(open, "static void ChestOpen_ResultMenu(");
		expect(menu).toContain("on == 0");
		expect(menu).toContain('menu.AddItem("auto"');
		expect(fn(open, "public int ChestOpen_ResultHandler(")).toContain(
			'TitanAPI_SetSetting(client, "autoOpenChests", 1);'
		);
	});
});

test("a found egg says that it hatches by itself", () => {
	const found = fn(read("titan-players/eggs.sp"), "void Eggs_OnFound(");
	expect(found).toContain('Setting_Get(client, "autoHatchEggs", 0)');
	expect(found).toContain("It hatches by itself.");
});
