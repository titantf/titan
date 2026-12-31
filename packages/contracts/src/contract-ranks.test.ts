import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	aPriorContract,
	CLASS_TIERS,
	highestRank,
	needText,
	noClears,
	priorName,
	RANK_DEFAULTS,
	RANK_LIMITS,
	RANK_NAMES,
	rankLockReason,
	rankNeeds,
	rankPrior,
	rankRequirement,
	rankTimeLimitSeconds,
} from "./contract-ranks";

const FROM_RE = /from\s+"([^"]+)"/g;

describe("rank ladder", () => {
	test("every rank has a name and a default inside the admin limits", () => {
		for (const tier of CLASS_TIERS) {
			expect(RANK_NAMES[tier].name.length).toBeGreaterThan(0);
			const rule = RANK_DEFAULTS[tier];
			for (const key of ["clears", "minLevel", "timeLimitDays"] as const) {
				expect(rule[key]).toBeGreaterThanOrEqual(RANK_LIMITS[key].min);
				expect(rule[key]).toBeLessThanOrEqual(RANK_LIMITS[key].max);
			}
		}
	});

	test("defaults get harder up the ladder", () => {
		const rules = CLASS_TIERS.map((t) => RANK_DEFAULTS[t]);
		for (let i = 1; i < rules.length; i += 1) {
			expect(rules[i]?.minLevel).toBeGreaterThan(rules[i - 1]?.minLevel ?? 0);
			expect(rules[i]?.timeLimitDays).toBeGreaterThan(
				rules[i - 1]?.timeLimitDays ?? 0
			);
		}
	});

	test("each rank needs the one below it; S Class needs job contracts", () => {
		expect(rankPrior("s")).toBe("job");
		expect(rankPrior("ss")).toBe("s");
		expect(rankPrior("grand")).toBe("sss");
		expect(rankPrior("year10")).toBe("grand");
		expect(rankPrior("year100")).toBe("year10");
	});

	test("time limits are in seconds", () => {
		expect(
			rankTimeLimitSeconds({ clears: 0, minLevel: 0, timeLimitDays: 7 })
		).toBe(604_800);
	});
});

describe("rankLockReason", () => {
	const rule = { clears: 3, minLevel: 35, timeLimitDays: 10 };

	test("level comes first, with the player's level", () => {
		expect(rankLockReason("ss", rule, { clears: noClears(), level: 20 })).toBe(
			"Needs level 35. You are level 20."
		);
	});

	test("a contract's own level gate can raise the rank's", () => {
		expect(
			rankLockReason("ss", rule, {
				clears: { ...noClears(), s: 3 },
				contractMinLevel: 40,
				level: 36,
			})
		).toBe("Needs level 40. You are level 36.");
	});

	test("then the clears of the rank below, with the player's count", () => {
		expect(
			rankLockReason("ss", rule, { clears: { ...noClears(), s: 1 }, level: 50 })
		).toBe("Finish 3 S Class contracts first. You have 1.");
		expect(
			rankLockReason(
				"s",
				{ clears: 1, minLevel: 0, timeLimitDays: 7 },
				{ clears: noClears(), level: 1 }
			)
		).toBe("Finish 1 market contract first. You have 0.");
	});

	test("null when both are met", () => {
		expect(
			rankLockReason("ss", rule, { clears: { ...noClears(), s: 3 }, level: 35 })
		).toBeNull();
	});
});

describe("rankNeeds", () => {
	const rule = { clears: 3, minLevel: 35, timeLimitDays: 10 };

	test("lists what is met next to what is missing, level first", () => {
		const needs = rankNeeds("ss", rule, {
			clears: { ...noClears(), s: 1 },
			contractMinLevel: 40,
			level: 50,
		});
		expect(needs).toEqual([
			{ by: "level", have: 50, need: 40 },
			{ by: "s", have: 1, need: 3 },
		]);
		expect(needs.map(needText)).toEqual([
			"Reach level 40",
			"Finish 3 S Class contracts",
		]);
	});

	test("leaves out what a rank does not ask for", () => {
		expect(
			rankNeeds(
				"year10",
				{ clears: 1, minLevel: 0, timeLimitDays: 60 },
				{ clears: noClears(), level: 1 }
			).map(needText)
		).toEqual(["Finish 1 Grand Contract"]);
	});

	test("something is missing exactly when there is a lock reason", () => {
		for (const level of [1, 34, 35, 80]) {
			for (const s of [0, 2, 3, 9]) {
				const input = { clears: { ...noClears(), s }, level };
				expect(rankNeeds("ss", rule, input).some((n) => n.have < n.need)).toBe(
					rankLockReason("ss", rule, input) !== null
				);
			}
		}
	});
});

test("rankRequirement says what any player needs, without a count", () => {
	expect(rankRequirement("s", RANK_DEFAULTS.s)).toBe(
		"Level 25 and 10 finished market contracts"
	);
	expect(rankRequirement("sss", RANK_DEFAULTS.sss)).toBe(
		"Level 50 and 3 finished SS Class contracts"
	);
	// The contract's own level gate wins when it is higher.
	expect(rankRequirement("year100", RANK_DEFAULTS.year100, 120)).toBe(
		"Level 120 and 1 finished 10 Year Contract"
	);
	expect(
		rankRequirement("ss", { clears: 0, minLevel: 0, timeLimitDays: 1 })
	).toBe("Open to everyone");
});

test("aPriorContract picks a or an by how the rank is said", () => {
	expect((["job", ...CLASS_TIERS] as const).map(aPriorContract)).toEqual([
		"a market contract",
		"an S Class contract",
		"an SS Class contract",
		"an SSS Class contract",
		"a Grand Contract",
		"a 10 Year Contract",
		"a 100 Year Contract",
	]);
});

test("highestRank is the top rank finished at least once", () => {
	expect(highestRank(noClears())).toBeNull();
	expect(highestRank({ ...noClears(), job: 50, s: 4, sss: 1 })).toBe("sss");
});

test("contract-ranks.ts imports only the zod-free contract-time", () => {
	const source = readFileSync(
		new URL("contract-ranks.ts", import.meta.url),
		"utf8"
	);
	const froms = [...source.matchAll(FROM_RE)].map((m) => m[1]);
	expect([...new Set(froms)]).toEqual(["./contract-time"]);
});

test("the player docs quote the default ladder", () => {
	const docs = readFileSync(
		new URL(
			"../../../apps/fumadocs/content/docs/progression/quests.mdx",
			import.meta.url
		),
		"utf8"
	);
	for (const tier of CLASS_TIERS) {
		const rule = RANK_DEFAULTS[tier];
		const prior = rankPrior(tier);
		const first =
			prior === "job"
				? `${rule.clears} market contracts`
				: `${rule.clears} ${priorName(prior)}`;
		expect(docs).toContain(
			`| ${RANK_NAMES[tier].name} | ${rule.minLevel} | ${first} | ${rule.timeLimitDays} days |`
		);
	}
});
