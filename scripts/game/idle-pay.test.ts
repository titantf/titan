// Idle servers pay nothing for play (#1728): source pins that keep every plugin
// on the one rule of include/titan/nopay.inc, in step with the API's
// (services/game/core/idle-server.ts). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { IDLE_LAW_CODES } from "../../apps/server/src/services/game/core/idle-server";
import { PET_TASK_CODES } from "../../packages/contracts/src/pets/tasks";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** The body of a function: from its first line to the closing brace. */
function body(rel: string, signature: string): string {
	const source = read(rel);
	const start = source.indexOf(`\n${signature}`);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

const EXACT_CODE = /StrEqual\(code, "([a-z_]+)"\)/gu;
const PREFIX_CODE = /strncmp\(code, "([a-z_]+)", (\d+)\) == 0/gu;

describe("idle servers pay nothing for play", () => {
	test("every plugin asks the one rule", () => {
		for (const [rel, signature] of [
			["titan-cosmetics/globals.sp", "bool Cosmetics_FarmMode()"],
			["titan-economy/gamemode.sp", "bool Gamemode_IsFarm()"],
			["titan-quests-law/shared.sp", "stock bool QL_IsFarm()"],
			["titan-seasonal/globals.sp", "bool Seasonal_IsFarmMode()"],
			["titan-supply/util.sp", "bool Util_IsFarmMode()"],
		] as const) {
			expect(body(rel, signature)).toContain("return TitanNoPay_Is();");
			expect(read(rel)).not.toContain('Contains("Idle")');
		}
	});

	test("XP is refused where every award passes, before it is counted", () => {
		const award = body("titan-economy/awards.sp", "int Economy_AwardXP(");
		expect(award).toContain("if (Gamemode_IsFarm())");
		expect(award.indexOf("Gamemode_IsFarm()")).toBeLessThan(
			award.indexOf("Economy_XpCounterKey(")
		);
	});

	test("law progress, bounties, couples and legends ask it too", () => {
		expect(read("titan-law/dispatch.sp")).toContain(
			"if (!internal && QL_IsFarm() && !TitanNoPay_CodeCounts(code))"
		);
		for (const rel of [
			"titan-bounty/claim.sp",
			"titan-chat/couples.sp",
			"titan-legends/fight.sp",
		]) {
			expect(read(rel)).toContain("TitanNoPay_Is()");
		}
	});

	test("the API counts the plugins' law codes, and the pet tasks no plugin sends", () => {
		const rule = body(
			"include/titan/nopay.inc",
			"stock bool TitanNoPay_CodeCounts("
		);
		const codes = [...rule.matchAll(EXACT_CODE)].map(([, code]) => code ?? "");
		for (const [, code = "", length] of rule.matchAll(PREFIX_CODE)) {
			expect(Number(length)).toBe(code.length);
			codes.push(`${code}*`);
		}
		expect([...codes, ...PET_TASK_CODES].sort()).toEqual(
			[...IDLE_LAW_CODES].sort()
		);
	});

	test("a goal that can't go up there is not shown as one that can (#5948)", () => {
		const fits = body(
			"include/titan/law/map.inc",
			"stock bool Law_CodeFitsMap("
		);
		expect(fits).toContain(
			"if (TitanNoPay_Is() && !TitanNoPay_GoalCounts(code))"
		);
		const goals = body(
			"include/titan/nopay.inc",
			"stock bool TitanNoPay_GoalCounts("
		);
		expect(goals).toContain("TitanNoPay_CodeCounts(code)");
		const prefixes = [...goals.matchAll(PREFIX_CODE)].map(
			([, prefix = ""]) => prefix
		);
		for (const code of PET_TASK_CODES) {
			expect(prefixes.some((prefix) => code.startsWith(prefix))).toBe(true);
		}
	});
});
