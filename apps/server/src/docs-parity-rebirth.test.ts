// The rebirth docs page quotes the rebirth rules: each number on it is
// compared with the constants the server enforces (docs/CONVENTIONS.md
// "Runtime testing"). Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	PRESTIGE_STEP_LEVELS,
	PRESTIGE_TITLES,
	REBIRTH_TITLES,
} from "@hype/contracts/career-titles";
import {
	REBIRTH_BADGES,
	REBIRTH_CHEST_TIER,
	REBIRTH_RULES,
	rebirthMark,
} from "@hype/contracts/rebirth";
import {
	REBIRTH_CHEST_LUCK_PCT,
	REBIRTH_CREDIT_PCT,
	REBIRTH_MILESTONES,
	REBIRTH_PERK_FROM,
	rebirthMilestoneText,
} from "@hype/contracts/rebirth-perks";

import { xpForLevel } from "./services/core/level";
import { planRebirth } from "./services/rebirth/plan";

const doc = (path: string) =>
	readFileSync(
		join(import.meta.dir, "../../fumadocs/content/docs", path),
		"utf8"
	).replaceAll("\r\n", "\n");

describe("the rebirth docs quote the rules", () => {
	const page = doc("progression/rebirth.mdx");

	test("level and boost of every rebirth", () => {
		for (const [i, rule] of REBIRTH_RULES.entries()) {
			const name = `R${i + 1}${i + 1 === REBIRTH_RULES.length ? " and up" : ""}`;
			expect(page).toContain(
				`| ${name} | ${rule.level} | **${rule.boost}x** |`
			);
		}
		const top = Math.max(...REBIRTH_RULES.map((r) => r.boost));
		expect(page).toContain(`**${top}x** is the highest boost`);
		expect(page).toContain(`At level **${REBIRTH_RULES[0]?.level}** you can`);
	});

	test("the badges and the chest", () => {
		const last = REBIRTH_BADGES.at(-1);
		const list = `${REBIRTH_BADGES.slice(0, -1).join(", ")} and ${last}`;
		expect(page).toContain(`**${list}** rebirths`);
		expect(REBIRTH_CHEST_TIER).toBe("legendary");
		expect(page).toContain("A **Legendary chest**");
	});

	test("the perks (#756)", () => {
		const capAt =
			REBIRTH_PERK_FROM - 1 + REBIRTH_CREDIT_PCT.max / REBIRTH_CREDIT_PCT.step;
		expect(page).toContain(`From **R${REBIRTH_PERK_FROM}**, every rebirth`);
		expect(page).toContain(
			`**+${REBIRTH_CREDIT_PCT.step}% credits** from level-ups and Campaign contracts, up to **+${REBIRTH_CREDIT_PCT.max}%** (at R${capAt})`
		);
		expect(page).toContain(
			`**+${REBIRTH_CHEST_LUCK_PCT.step}% chest luck**: the chance a level-up chest comes one rarity higher, up to **${REBIRTH_CHEST_LUCK_PCT.max}%** (at R${capAt})`
		);
		for (const m of REBIRTH_MILESTONES) {
			expect(page).toContain(`| R${m.at} | ${rebirthMilestoneText(m)} |`);
		}
	});

	test("the titles and prestige", () => {
		for (const t of REBIRTH_TITLES) {
			expect(page).toContain(`| R${t.from} | **${t.name}** |`);
		}
		for (const t of PRESTIGE_TITLES) {
			expect(page).toContain(
				`| ${t.from.toLocaleString("en-US")} | ${t.metal} | **${t.name}** |`
			);
		}
		expect(page).toContain(`every **${PRESTIGE_STEP_LEVELS} levels**`);
	});

	test("the !rebirth panel mirrors the milestones", () => {
		const plugin = readFileSync(
			join(
				import.meta.dir,
				"../../../game/tf/addons/sourcemod/scripting/titan-economy/rebirth.sp"
			),
			"utf8"
		);
		const at = REBIRTH_MILESTONES.map((m) => m.at).join(", ");
		expect(plugin).toContain(`g_iRebirthMilestoneAt[7] = { ${at} };`);
		for (const m of REBIRTH_MILESTONES) {
			expect(plugin).toContain(`"${rebirthMilestoneText(m)}"`);
		}
	});

	test("the !rebirth panel mirrors the badges", () => {
		const plugin = readFileSync(
			join(
				import.meta.dir,
				"../../../game/tf/addons/sourcemod/scripting/titan-economy/pure.sp"
			),
			"utf8"
		);
		expect(plugin).toContain(
			`TITAN_REBIRTH_BADGES[${REBIRTH_BADGES.length}] = { ${REBIRTH_BADGES.join(", ")} };`
		);
	});

	test("the worked examples", () => {
		for (const level of [150, 1200]) {
			const plan = planRebirth(0, xpForLevel(level));
			expect(page).toContain(
				`| ${level.toLocaleString("en-US")} | ${rebirthMark(plan?.to)}, level ${plan?.levelAfter} |`
			);
		}
	});

	test("the other pages name the same first level and boosts", () => {
		expect(doc("progression/index.mdx")).toContain(
			`From level ${REBIRTH_RULES[0]?.level}`
		);
		const levels = doc("getting-started/levels.mdx");
		expect(levels).toContain(`From level ${REBIRTH_RULES[0]?.level} you can`);
		expect(levels).toContain("multiplied by 1.5 to\n3, for good");
	});
});
