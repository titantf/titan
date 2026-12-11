import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	CLASS_TIERS,
	highestRank,
	noClears,
	priorName,
	RANK_DEFAULTS,
	RANK_LIMITS,
	RANK_NAMES,
	rankLockReason,
	rankPrior,
	rankRequirement,
	rankTimeLimitSeconds,
} from "./contract-ranks";

const FROM_RE = /from\s+"(?<spec>[^"]+)"/gu;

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
		).toBe("Finish 1 job contract first. You have 0.");
	});

	test("null when both are met", () => {
		expect(
			rankLockReason("ss", rule, { clears: { ...noClears(), s: 3 }, level: 35 })
		).toBeNull();
	});
});

test("rankRequirement says what any player needs, without a count", () => {
	expect(rankRequirement("s", RANK_DEFAULTS.s)).toBe(
		"Level 25 and 10 finished job contracts"
	);
	expect(rankRequirement("sss", RANK_DEFAULTS.sss)).toBe(
		"Level 50 and 3 finished SS Class contracts"
	);
	// The contract's own level gate wins when it is higher.
	expect(rankRequirement("year100", RANK_DEFAULTS.year100, 120)).toBe(
		"Level 120 and 1 finished 10 Year Quest contract"
	);
	expect(
		rankRequirement("ss", { clears: 0, minLevel: 0, timeLimitDays: 1 })
	).toBe("Open to everyone");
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
				? `${rule.clears} job contracts`
				: `${rule.clears} ${priorName(prior)}`;
		expect(docs).toContain(
			`| ${RANK_NAMES[tier].name} | ${rule.minLevel} | ${first} | ${rule.timeLimitDays} days |`
		);
	}
});
