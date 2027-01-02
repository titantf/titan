/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type {
	BattlepassLevel,
	RewardItem,
} from "@/components/progression/types";
import {
	cardName,
	cardState,
	countRewards,
	hasStarted,
	headline,
	isBigTier,
	openingTier,
	passWhen,
	qualityRank,
	rewardWords,
	tierState,
	tierWords,
	topRewards,
	xpOnWay,
} from "./campaign-look";

const item = (key: string, quality: string, name = key): RewardItem => ({
	description: "",
	id: key,
	image: `/assets/images/items/${key}.png`,
	key,
	name,
	quality,
});

const levels: BattlepassLevel[] = [
	{ items: [item("badge", "Titanium", "Killing Camp Battle Pass")], level: 1 },
	{
		items: [item("a", "Rare"), item("b", "Epic"), item("c", "Epic")],
		level: 2,
	},
	{ items: [item("d", "Rare"), item("e", "Legendary")], level: 3 },
	{ items: [item("f", "Rare")], level: 4 },
];

describe("qualityRank and headline", () => {
	test("ranks rarities, unknown as Common", () => {
		expect(qualityRank("Rare")).toBeLessThan(qualityRank("Epic"));
		expect(qualityRank("mythic")).toBe(qualityRank("Mythic"));
		expect(qualityRank("Strange")).toBe(0);
	});

	test("a tier leads with its rarest reward, the first on a tie", () => {
		expect(headline(levels[1]?.items ?? [])?.key).toBe("b");
		expect(headline([])).toBeNull();
	});
});

describe("isBigTier", () => {
	test("Legendary or rarer at the head, or the last tier", () => {
		const [one, two, three, four] = levels;
		expect(one && isBigTier(one, 4)).toBe(true);
		expect(two && isBigTier(two, 4)).toBe(false);
		expect(three && isBigTier(three, 4)).toBe(true);
		expect(four && isBigTier(four, 4)).toBe(true);
	});
});

describe("tierState", () => {
	test("signed out is open", () => {
		expect(tierState(3, null)).toBe("open");
	});

	test("earned up to the tier reached, then next, then ahead", () => {
		expect(tierState(2, 2)).toBe("earned");
		expect(tierState(3, 2)).toBe("next");
		expect(tierState(4, 2)).toBe("ahead");
		expect(tierState(1, 0)).toBe("next");
	});

	test("an ended pass has no next tier: the rest is missed", () => {
		expect(tierState(2, 2, true)).toBe("earned");
		expect(tierState(3, 2, true)).toBe("missed");
		expect(tierState(4, 2, true)).toBe("missed");
		expect(tierState(3, null, true)).toBe("open");
	});

	test("before the start every tier waits, none is next", () => {
		expect(tierState(1, 0, false, false)).toBe("waiting");
		expect(tierState(4, 0, false, false)).toBe("waiting");
		expect(tierState(1, null, false, false)).toBe("open");
	});
});

describe("cardState", () => {
	test("earned, next, locked and missed cards never look the same", () => {
		const states = [
			cardState(tierState(2, 2)),
			cardState(tierState(3, 2)),
			cardState(tierState(4, 2)),
			cardState(tierState(4, 2, true)),
		];
		expect(states).toEqual(["claimed", "next", "upcoming", "missed"]);
	});

	test("a pass yet to start is locked, a visitor's cards are plain", () => {
		expect(cardState("waiting")).toBe("upcoming");
		expect(cardState("open")).toBeUndefined();
	});
});

describe("rewardWords", () => {
	const hat = { name: "Party Hat", quality: "Epic" };

	test("names the reward and the word its card shows", () => {
		expect(rewardWords(5, hat, "earned")).toBe(
			"Tier 5: Epic Party Hat, earned"
		);
		expect(rewardWords(5, hat, "next")).toBe("Tier 5: Epic Party Hat, next");
		expect(rewardWords(5, hat, "ahead")).toBe("Tier 5: Epic Party Hat, locked");
		expect(rewardWords(5, hat, "missed")).toBe(
			"Tier 5: Epic Party Hat, missed"
		);
	});

	test("signed out there is no state to say", () => {
		expect(rewardWords(5, hat, "open")).toBe("Tier 5: Epic Party Hat");
	});
});

describe("openingTier", () => {
	test("opens on the next tier to reach", () => {
		expect(openingTier(levels, 2, 4)).toBe(3);
	});

	test("signed out or finished, opens on the last tier", () => {
		expect(openingTier(levels, null, 4)).toBe(4);
		expect(openingTier(levels, 4, 4)).toBe(4);
	});

	test("an ended pass opens on the tier the player finished on", () => {
		expect(openingTier(levels, 2, 4, true)).toBe(2);
		expect(openingTier(levels, 4, 4, true)).toBe(4);
		expect(openingTier(levels, 0, 4, true)).toBe(4);
		expect(openingTier(levels, null, 4, true)).toBe(4);
	});

	test("falls back to the nearest tier shown", () => {
		const shown = levels.filter((l) => l.level !== 3);
		expect(openingTier(shown, 2, 4)).toBe(2);
		expect(openingTier([], 2, 4)).toBeNull();
	});
});

describe("counts and progress", () => {
	test("counts every reward", () => {
		expect(countRewards(levels)).toBe(7);
	});

	test("XP counts only while the pass runs and has a tier left", () => {
		const pass = { ended: false, startsAt: "2026-12-01T00:00:00Z" };
		const mine = { level: 2, maxSwords: 0, swords: 0, xp: 40, xpPerLevel: 100 };
		const now = Date.parse("2026-12-09T00:00:00Z");
		expect(xpOnWay(pass, mine, 4, now)).toEqual({ have: 40, need: 100 });
		expect(xpOnWay(pass, mine, 2, now)).toBeNull();
		expect(xpOnWay(pass, null, 4, now)).toBeNull();
		expect(xpOnWay({ ...pass, ended: true }, mine, 4, now)).toBeNull();
		expect(xpOnWay(pass, mine, 4, 0)).toBeNull();
	});

	test("top rewards: rarest first, one per name (its first tier)", () => {
		const dup = [
			...levels,
			{ items: [item("g", "Titanium", "Killing Camp Battle Pass")], level: 5 },
		];
		expect(topRewards(dup, 3).map((i) => i.key)).toEqual(["badge", "e", "b"]);
	});

	test("top rewards: chests of one name, the best three qualities", () => {
		const chests = [
			"Common",
			"Uncommon",
			"Rare",
			"Common",
			"Epic",
			"Legendary",
		];
		const pass = chests.map((quality, i) => ({
			items: [item(`c${i}`, quality, "Chest")],
			level: i + 1,
		}));
		expect(topRewards(pass, 3).map((i) => i.quality)).toEqual([
			"Legendary",
			"Epic",
			"Rare",
		]);
	});
});

describe("passWhen", () => {
	const now = Date.parse("2026-12-09T00:00:00Z");

	test("an ended pass names its last day", () => {
		expect(
			passWhen(
				{ endsAt: "2018-10-30T00:00:00Z", startsAt: "2018-06-30T00:00:00Z" },
				now
			)
		).toBe("Ended 30 Oct 2018");
	});

	test("a running pass counts down", () => {
		expect(
			passWhen(
				{ endsAt: "2026-12-11T04:00:00Z", startsAt: "2026-12-01T00:00:00Z" },
				now
			)
		).toBe("Ends in 2d 4h");
	});

	test("a pass yet to start names its first day", () => {
		expect(
			passWhen(
				{ endsAt: "2027-02-01T00:00:00Z", startsAt: "2027-01-01T00:00:00Z" },
				now
			)
		).toBe("Starts 1 Jan 2027");
	});

	test("hasStarted: from the first moment on, or with no date", () => {
		expect(hasStarted({ startsAt: "2027-01-01T00:00:00Z" }, now)).toBe(false);
		expect(hasStarted({ startsAt: "2026-12-09T00:00:00Z" }, now)).toBe(true);
		expect(hasStarted({ startsAt: "" }, now)).toBe(true);
	});
});

describe("tierWords", () => {
	test("tier, state and the reward it leads with", () => {
		const [, two] = levels;
		expect(two && tierWords(two, "earned", 4, true)).toBe(
			"Tier 2 of 4, done, you are here, 3 rewards, led by Epic b"
		);
		expect(two && tierWords(two, "missed", 4)).toBe(
			"Tier 2 of 4, not reached, the pass has ended, 3 rewards, led by Epic b"
		);
		expect(two && tierWords(two, "open", 4)).toBe(
			"Tier 2 of 4, 3 rewards, led by Epic b"
		);
		expect(two && tierWords(two, "waiting", 4)).toBe(
			"Tier 2 of 4, the pass has not started, 3 rewards, led by Epic b"
		);
	});
});

describe("cardName", () => {
	test("leaves out the kind the picture shows", () => {
		expect(cardName("Name Tag: Vicious")).toBe("Vicious");
		expect(cardName("Dispenser Music: Kingdom Hearts - Dearly")).toBe(
			"Kingdom Hearts - Dearly"
		);
		expect(cardName("REM: Zedd - Stay")).toBe("Zedd - Stay");
	});

	test("keeps every other name whole", () => {
		for (const name of ["Limited Name Tag: Titanite", "Name Tag: ", "Loli"]) {
			expect(cardName(name)).toBe(name);
		}
	});
});
