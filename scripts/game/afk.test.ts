// AFK XP rules (owner request seq 2079): source pins that keep the plugins in
// step with `AFK_RULES` of @hype/game-contract. The server applies the shares;
// the plugins only report the idle detector's state, set its threshold and
// show a display estimate. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { AFK_RULES } from "../../packages/game-contract/src";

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

	test("the award hint shows the server's AFK share", () => {
		const awards = read("titan-economy/awards.sp");
		expect(read("titan-economy/pure.sp")).toContain(
			`#define AWARDS_AFK_KEEP_PCT ${AFK_RULES.keepPct}`
		);
		// The old legacy share (10 %, "-90% AFK") is gone.
		expect(awards).not.toContain("estimate /= 10");
		expect(awards).not.toContain("-90");
	});

	test("awards report the earner's AFK state and the victim's, victim first", () => {
		expect(read("titan-economy/pure.sp")).toContain(
			'afkVictim ? ":afkVictim" : (idle ? ":afk" : "")'
		);
		expect(read("titan-economy/awards.sp")).toContain(
			"Economy_XpCounterKey(reason, idle, key, sizeof(key), afkVictim);"
		);
	});

	test("kills and assists on an AFK human are reported, not dropped, and count no stats", () => {
		const progression = read("titan-economy/progression.sp");
		const start = progression.indexOf("public Action Event_ProgressionDeath");
		const end = progression.indexOf("public void Event_ProgressionRoundWin");
		const death = progression.slice(start, end);
		expect(start).toBeGreaterThan(-1);
		expect(death).toContain(
			"bool afkVictim = !botVictim && Gamemode_IsIdle(victim);"
		);
		// The early return no longer swallows AFK victims.
		expect(death).not.toContain("Gamemode_IsIdle(victim))\n");
		for (const reason of ["kill", "assist", "zombieKill", "zombieAssist"]) {
			expect(death).toMatch(
				new RegExp(`"${reason}", "[^"]+", afkVictim\\);`, "u")
			);
		}
		expect(death).toContain("if (!botVictim && !afkVictim)");
		expect(death).toContain(
			'if (!afkVictim)\n\t\t{\n\t\t\tProgression_Stat(attacker, "kills");'
		);
		expect(death).toContain(
			'if (!afkVictim)\n\t\t\t{\n\t\t\t\tProgression_Stat(assister, "assists");'
		);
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
			`| You are AFK | You keep **${AFK_RULES.keepPct}%** of the XP you earn (**-${100 - AFK_RULES.keepPct}%**)`
		);
		expect(AFK_RULES.victimKeepPct).toBe(0);
		expect(levels).toContain(
			"| You kill an AFK player, or assist on the kill | **0 XP**"
		);
		expect(levels).toContain(`**(-${100 - AFK_RULES.keepPct}% AFK)**`);
	});
});
