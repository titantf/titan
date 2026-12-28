// AFK rules (#799): source pins that keep the plugins in step with `AFK_RULES`
// of @hype/game-contract. A kill or assist on an AFK human gives no XP (the
// server applies it). An AFK player loses nothing outside Mann vs. Machine;
// there, a wave or mission they were AFK in for more than half pays them no XP
// (`MVM_AFK`, #1985: titan-mvm counts, titan-economy asks it before it pays).
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { AFK_RULES, MVM_AFK } from "../../packages/game-contract/src";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

describe("AFK rules in the plugins", () => {
	test("the idle detector flags a player after AFK_RULES.idleSeconds without input", () => {
		expect(read("titan-server/cvars.sp")).toContain(
			`Cvars_SetInt("sm_idlesystem_allowed", ${AFK_RULES.idleSeconds});`
		);
	});

	test("an AFK earner keeps the full award: no earner modifier, no AFK cut in the hint", () => {
		const pure = read("titan-economy/pure.sp");
		const awards = read("titan-economy/awards.sp");
		expect(pure).toContain('afkVictim ? ":afkVictim" : ""');
		expect(pure).not.toContain('":afk"');
		expect(pure).not.toContain("AWARDS_AFK_KEEP_PCT");
		expect(awards).toContain(
			"Economy_XpCounterKey(reason, key, sizeof(key), afkVictim);"
		);
		// The one question who is AFK only counts for the map's log line (#72).
		expect(awards.split("Gamemode_IsIdle(")).toHaveLength(2);
		expect(awards).toContain(
			"if (Gamemode_IsIdle(client))\n\t{\n\t\tg_iAwardsAfkEarner++;\n\t}"
		);
		expect(awards).not.toContain("% AFK)");
	});

	test("a Mann vs. Machine wave and mission ask titan-mvm before they pay XP", () => {
		const progression = read("titan-economy/progression.sp");
		for (const reason of ["waveFinished", "missionCompleted"]) {
			expect(progression).toMatch(
				new RegExp(`Progression_PayMvm\\([^;]*"${reason}"`, "u")
			);
			expect(progression).not.toMatch(
				new RegExp(`Economy_AwardXP\\([^;]*"${reason}"`, "u")
			);
		}
	});

	test("who has no class in a wave gets no XP for it (#3179)", () => {
		const wave = read("titan-mvm/wave-afk.sp");
		expect(wave).toContain(
			"return WaveAway_TooLong(afk, alive) || WaveAway_NoClass(classes);"
		);
		// A reconnect in the wave keeps them: they are read before they are emptied.
		expect(read("titan-mvm/novus.sp")).toContain(
			"WaveAfk_Forget(client); // keeps g_Stats for a return in the wave\n\tWaveStats empty;"
		);
	});

	test("kills and assists on an AFK human give no XP but still count in the stats", () => {
		const progression = read("titan-economy/progression.sp");
		const start = progression.indexOf("public Action Event_ProgressionDeath");
		const end = progression.indexOf("public void Event_ProgressionRoundWin");
		const death = progression.slice(start, end);
		expect(start).toBeGreaterThan(-1);
		expect(death).toContain(
			"bool afkVictim = !botVictim && Gamemode_IsIdle(victim);"
		);
		for (const reason of ["kill", "assist", "zombieKill", "zombieAssist"]) {
			expect(death).toMatch(
				new RegExp(`"${reason}", "[^"]+", afkVictim\\);`, "u")
			);
		}
		expect(death).not.toContain("!afkVictim");
	});

	test("contracts, achievements and mode objectives do not skip AFK players", () => {
		expect(read("titan-law/combat.sp")).not.toContain("Law_IsIdle");
		expect(read("titan-law/playtime.sp")).not.toContain("Law_IsIdle");
		expect(read("titan-modes/report.sp")).not.toContain("IdleSys_IsClientIdle");
	});
});

describe("AFK rules in the player docs", () => {
	const levels = readFileSync(
		join(
			import.meta.dir,
			"..",
			"..",
			"apps/fumadocs/content/docs/getting-started/levels.mdx"
		),
		"utf8"
	).replaceAll("\r\n", "\n");

	test("the levels page quotes AFK_RULES", () => {
		expect(levels).toContain("## AFK players");
		expect(levels).toContain(
			`**AFK after ${AFK_RULES.idleSeconds} seconds without pressing a key or moving your mouse**`
		);
		expect(levels).toContain(
			"| You are AFK | Outside Mann vs. Machine **nothing is cut**."
		);
		expect(MVM_AFK.share).toBe(0.5);
		expect(levels).toContain(
			"| You are AFK for more than half of a Mann vs. Machine wave | **No XP for that wave**"
		);
		expect(levels).toContain(
			"| You are AFK for more than half of a Mann vs. Machine mission | **No XP for the mission**"
		);
		expect(AFK_RULES.victimKeepPct).toBe(0);
		expect(levels).toContain(
			"| You kill an AFK player, or assist on the kill | **0 XP**"
		);
		expect(levels).not.toContain("% AFK)");
	});
});
