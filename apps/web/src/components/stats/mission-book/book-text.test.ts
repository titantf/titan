/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { BookMine } from "@hype/contracts/mission-book";

import {
	bestLine,
	CHESTS_ABOUT,
	chestNotes,
	mapChestLine,
	nextLine,
} from "./book-text";

const PLAIN = { extended: false, x1000: false };

test("which stars pay which chest", () => {
	expect(CHESTS_ABOUT).toBe(
		"The first 2 stars on a mission pay a Common Chest, 3 an Uncommon, 4 a Rare and 5 an Epic."
	);
});

describe("times", () => {
	test("the best time says how it was played", () => {
		expect(bestLine({})).toBeNull();
		expect(bestLine({ best: { ...PLAIN, seconds: 252 } })).toBe("4:12");
		expect(
			bestLine({
				best: { exact: true, extended: false, seconds: 252.345, x1000: true },
			})
		).toBe("4:12.345 (x1000)");
	});

	test("what the next star asks for", () => {
		const best = { ...PLAIN, seconds: 700 };
		const at = { ...PLAIN, seconds: 600, teamSize: 2 };
		expect(nextLine({ best, stars: 5 })).toBeNull();
		expect(nextLine({ next: { stars: 1 }, stars: 0 })).toBe(
			"Finish a ranked run to get stars."
		);
		expect(nextLine({ best, next: { stars: 3 }, stars: 2 })).toBe(
			"This mission has no star times yet."
		);
		expect(
			nextLine({ best, next: { at: { ...at, gap: 99.2 }, stars: 3 }, stars: 2 })
		).toBe("3 stars: 10:00 or faster (2 players), 1:40 to go.");
		expect(
			nextLine({ best, next: { at: { ...at, gap: 0 }, stars: 3 }, stars: 2 })
		).toEndWith("fast enough now, so finish it once more.");
	});

	test("stars without a time still say what the next one asks for", () => {
		const at = { ...PLAIN, gap: 0, seconds: 600, teamSize: 2 };
		expect(nextLine({ next: { at, stars: 3 }, stars: 2 })).toBe(
			"3 stars: 10:00 or faster (2 players)."
		);
	});
});

describe("stars without the chest", () => {
	const mine = (over: Partial<BookMine>): BookMine => ({
		finished: true,
		paid: [],
		payable: 0,
		stars: 0,
		...over,
	});

	test("nothing to say when every chest for the stars is there", () => {
		expect(chestNotes(mine({ paid: [2, 3], payable: 3, stars: 3 }))).toEqual(
			[]
		);
	});

	test("a chest on the way, and one that asks for more waves", () => {
		expect(chestNotes(mine({ paid: [2], payable: 3, stars: 5 }))).toEqual([
			"Uncommon chest is on the way. Chests are paid every hour.",
			"Rare and Epic chests: play at least half of the waves in a run with 5 stars.",
		]);
	});

	test("the chest of a map", () => {
		expect(mapChestLine({ earned: true, left: 2 })).toBe("Earned");
		expect(mapChestLine({ earned: false, left: 1 })).toBe(
			"5 stars on 1 more mission"
		);
		expect(mapChestLine({ earned: false, left: 0 })).toStartWith("On the way.");
	});
});
