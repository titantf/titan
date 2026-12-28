// Who is in the round, per game mode (#1747): the plugins' rule
// (include/titan/law/round.inc) and the API's (services/game/core/round-codes.ts)
// use the same lists, every way to count goes through it, and every mode where
// one team plays the round says so in its file. `bun run game:test`.
import { describe, expect, test } from "bun:test";

import {
	NO_ROUND_CODES,
	OTHER_SIDE_CODES,
	ROUND_END_CODES,
} from "../../apps/server/src/services/game/core/round-codes";
import {
	GAME_MODE_OBJECTIVES,
	GAME_MODES,
} from "../../packages/contracts/src/game-modes";
import { codes, source } from "./sent-law-codes";

const QUOTED = /"([a-z0-9_*]+)"/gu;

/** The strings of `stock char <name>[][] = { ... };` in round.inc. */
function listOf(name: string): string[] {
	const text = source("include/titan/law/round.inc");
	const start = text.indexOf(`stock char ${name}[][] = {`);
	expect(start).toBeGreaterThan(-1);
	const list = text.slice(start, text.indexOf("};", start));
	return [...list.matchAll(QUOTED)].map(([, code]) => code ?? "");
}

describe("one rule for who is in the round", () => {
	test("the plugins and the API have the same lists", () => {
		expect(listOf("g_sLawNoRound")).toEqual([...NO_ROUND_CODES]);
		expect(listOf("g_sLawRoundEnd")).toEqual([...ROUND_END_CODES]);
		expect(listOf("g_sLawOtherSide")).toEqual([...OTHER_SIDE_CODES]);
	});

	test("every listed code is one the plugins know", () => {
		// titan-law's own codes, and the objectives in the game modes' ini files.
		const known = [...codes.values(), ...Object.keys(GAME_MODE_OBJECTIVES)];
		for (const code of [...ROUND_END_CODES, ...OTHER_SIDE_CODES]) {
			const start = code.replace("*", "");
			expect(known.some((c) => c?.startsWith(start))).toBe(true);
		}
	});

	test("the modes where RED plays against one side", () => {
		expect(GAME_MODES.filter((m) => m.redRound).map((m) => m.id)).toEqual([
			"attack-on-teufort",
			"deathrun",
			"freakfortress",
			"machine-attacks",
			"mvm",
			"official-vsh",
			"slender-fortress",
			"the-hidden",
		]);
	});

	test("titan-law asks before it sends, and the matcher asks for the team", () => {
		const fire = source("titan-law/dispatch.sp");
		const asked = fire.indexOf("Round_EventSide(client, code)");
		expect(asked).toBeGreaterThan(-1);
		expect(asked).toBeLessThan(fire.indexOf("Call_StartForward(g_fwdOnLaw)"));
		const match = source("include/titan/law/match.inc");
		expect(match).toContain("Law_SideCounts(Law_SideOf(client)");
		expect(match).toContain("Law_StillIn(Law_SideOf(i), Law_IsAlive(i))");
	});

	test("BLU plays the round where Attack on Teufort has the players (#3601)", () => {
		expect(source("titan-law/round.sp")).toContain(
			"QL_SingleTeam(), Titan_HumansOnBlu());"
		);
	});

	test("Slender Fortress has one round check, that of titan/slender.inc", () => {
		const round = source("titan-law/round.sp");
		expect(round).toContain("TitanSlender_InRound(client, dying)");
		expect(round).not.toContain("SF2_IsClientEliminated");
	});
});
