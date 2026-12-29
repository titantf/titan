// Souls on Ghost Town (titantf/titan#4917). The config that ships with the sigsegv
// extension of the MvM servers stops every soul pack in MvM, so Soul Harvest stood at
// 0 for everybody. Source pins: there is no SourcePawn VM in CI. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { GHOST_TOWN } from "../../apps/server/src/services/challenges/season-pack";

const read = (name: string) =>
	readFileSync(
		join(
			import.meta.dir,
			"../../game/tf/addons/sourcemod/scripting",
			`${name}.sp`
		),
		"utf8"
	).replaceAll("\r\n", "\n");

/** The body of a function: from its first line to the closing brace. */
function body(name: string, signature: string): string {
	const source = read(name);
	const start = source.indexOf(`\n${signature}`);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("souls in MvM", () => {
	test("the extension may drop them where they count", () => {
		const rule = body(
			"titan-seasonal/halloween",
			"void Halloween_ApplySouls()"
		);
		expect(rule).toContain('FindConVar("sig_mvm_no_halloween_souls")');
		expect(rule).toContain(
			"= !g_bHalloweenKeepSouls && !Holiday_Active(Holiday_Halloween);"
		);
	});

	test("each map sets it, after its configs ran", () => {
		expect(
			body("titan-seasonal/calendar", "void Calendar_ApplyCvars()")
		).toContain("Halloween_ApplySouls();");
		expect(body("titan-seasonal", "public void OnConfigsExecuted()")).toContain(
			"Calendar_ApplyCvars();"
		);
	});

	test("the map of the goal is the map that keeps its souls", () => {
		const souls = GHOST_TOWN.challenges.find(
			({ module }) => module === "collect_soul"
		);
		expect(JSON.stringify(souls?.filter)).toContain(
			GHOST_TOWN.bannerMap ?? "?"
		);
		expect(
			body("titan-seasonal/halloween", "void Halloween_OnMapStart()")
		).toContain(`Seasonal_MapContains("${GHOST_TOWN.bannerMap}")`);
	});
});
