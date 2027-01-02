// An item the site keeps now and adds later (its `BUDGET_HELD`) is not lost, so
// the chat may not say so (#3690), and a jump back to wave 1 is no start over
// (#3689). Source pins: there is no SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HELD_CODE } from "../../apps/server/src/services/game/core/budget-text";
import {
	itemsWeaponKeep,
	KeptWeaponFrom,
} from "../../packages/game-contract/src/domains/items-weapons";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

test("the plugins know the site's code for later", () => {
	expect(read("include/titan/found-weapon-rules.inc")).toContain(
		`#define TITAN_FOUND_LATER_CODE "${HELD_CODE}"`
	);
});

test("a weapon and a robot head that come later say so", () => {
	for (const path of [
		"include/titan/found-weapon.inc",
		"titan-mvm/heads-keep.sp",
	]) {
		const source = read(path);
		expect(source).toContain("StrEqual(code, TITAN_FOUND_LATER_CODE)");
		expect(source).toContain("comes into your Titan inventory a bit later");
	}
});

test("a weapon of a robot without a name still says where it dropped", () => {
	const source = read("include/titan/found-weapon.inc");
	const from = source.slice(source.indexOf("JSONObject TitanFound_From("));
	expect(from).toContain("if (map[0] == '\\0')");
	expect(from).toContain(
		"if (weapon.robot.name[0] != '\\0')\n\t{\n\t\tfrom.SetString(\"carrier\", weapon.robot.name);"
	);
	const on = (place: object) => KeptWeaponFrom.safeParse(place).success;
	expect(on({ map: "mvm_decoy", wave: 6 })).toBe(true);
	expect(on({ carrier: "", map: "mvm_decoy" })).toBe(false);
});

test("a head that comes later counts as kept", () => {
	expect(read("titan-mvm/heads-keep.sp")).toContain(
		"Heads_AddKept(account, later ? 0 : -1);"
	);
});

test("nobody picks up more weapons in a minute than the site takes", () => {
	expect(itemsWeaponKeep.limits.perPlayerPerMinute).toBeGreaterThanOrEqual(30);
});

test("the reset of a jump keeps the marks of the next run", () => {
	const source = read("titan-mvm/times.sp");
	expect(source).toContain("bool jump = CashCarry_Jumping();");
	expect(source).toContain(
		"Times_CarryAfterReset(s_iTimesCheatCarry, jump, CHEAT_SKIPPED)"
	);
});
