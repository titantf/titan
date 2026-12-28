// Three rules of titan-consumables: a field whose flag a round restart removed
// gives everyone their gravity and size back, the !c menu lets a dead
// player press the items that work while dead, and the Queue Cutter Disc uses
// the real command of the boss plugin. Source pins: there is no SourcePawn VM
// in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-consumables"
);
const read = (file: string) =>
	readFileSync(join(DIR, file), "utf8").replaceAll("\r\n", "\n");

/** A function of a plugin file, from its signature to the closing brace. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
}

describe("a field whose flag is gone", () => {
	const aoe = read("aoe.sp");

	test("is undone like one that ended", () => {
		const tick = body(aoe, "public Action Timer_AoeTick(");
		const gone = tick.slice(
			tick.indexOf("if (flag == INVALID_ENT_REFERENCE)"),
			tick.indexOf("return Plugin_Stop;")
		);
		// The running timer is forgotten first: Aoe_Remove would close it.
		const forget = gone.indexOf("s_hTimer[owner][i] = null;");
		expect(forget).toBeGreaterThan(-1);
		expect(gone.indexOf("Aoe_Remove(owner, i);")).toBeGreaterThan(forget);
	});

	test("the end of a field gives size and gravity back", () => {
		const remove = body(aoe, "static void Aoe_Remove(");
		expect(remove).toContain("Aoe_GiantOffAll(owner);");
		expect(remove).toContain("Aoe_Gravity(target, i);");
	});
});

describe("the !c menu while dead", () => {
	const works = body(read("slots_rules.sp"), "bool Slots_WorksDead(");

	test("asks the list of items that work while dead", () => {
		expect(body(read("slots_menu.sp"), "void SlotsMenu_Show(")).toContain(
			"alive || Slots_WorksDead(g_sSlotFunction[client][i])"
		);
	});

	test("the list has the cash packs and the items the website gives", () => {
		for (const item of [
			'"Item_Reanimate"',
			"Slender_WorksDead(fn)",
			"CashPack_Size(fn) != -1",
			"Results_IsServerSide(fn)",
		]) {
			expect(works).toContain(item);
		}
		expect(body(read("results.sp"), "bool Results_IsServerSide(")).toContain(
			"TOURTICKET_FUNCTION"
		);
	});

	test("spells need a living player and are not in it", () => {
		expect(works).not.toContain("TitanSpell_Index");
	});
});

describe("the Queue Cutter Disc", () => {
	test("uses the commands the boss plugins register", () => {
		const command = body(read("bridge.sp"), "bool Bridge_Command(");
		expect(command).toContain('"ff2_addpoints"');
		// "hale_addpoints" does not exist, so the disc never worked on Deathrun.
		expect(command).toContain('"sm_hale_addpoints"');
		expect(command).not.toContain('"hale_addpoints"');
	});
});
