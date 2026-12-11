// Member Guild Level, contract slots, the together multiplier and seats
// (guilds-rules.ts, plan decisions 3, 4, 5 and 7).
import { describe, expect, test } from "bun:test";

import {
	canBuySeats,
	GL_MAX,
	GUILD_BASE_SEATS,
	GUILD_MAX_SEATS,
	GUILD_SEATS_PER_PURCHASE,
	glAfterDecay,
	glDecayDue,
	glForXp,
	glTotalXp,
	glXpForLevel,
	guildSeats,
	slotsForGl,
	togetherMultiplier,
	withTogether,
} from "./guilds-rules";

const DAY = 86_400_000;

describe("member guild level", () => {
	test("GL n to n + 1 needs 250 * n GL XP", () => {
		expect(glXpForLevel(1)).toBe(250);
		expect(glXpForLevel(9)).toBe(2250);
		expect(glForXp(0)).toEqual({ into: 0, level: 1, need: 250 });
		expect(glForXp(249).level).toBe(1);
		expect(glForXp(250)).toEqual({ into: 0, level: 2, need: 500 });
		expect(glForXp(749)).toEqual({ into: 499, level: 2, need: 500 });
		expect(glForXp(750)).toEqual({ into: 0, level: 3, need: 750 });
	});

	test("total XP to reach a level matches the curve", () => {
		expect(glTotalXp(1)).toBe(0);
		expect(glTotalXp(3)).toBe(750);
		expect(glTotalXp(10)).toBe(11_250);
		for (const level of [1, 2, 5, 10, 29, 30]) {
			expect(glForXp(glTotalXp(level)).level).toBe(level);
			if (level > 1) {
				expect(glForXp(glTotalXp(level) - 1).level).toBe(level - 1);
			}
		}
	});

	test("GL stops at 30 and bad input reads as 0", () => {
		expect(glForXp(glTotalXp(GL_MAX))).toEqual({ into: 0, level: 30, need: 0 });
		expect(glForXp(10_000_000).level).toBe(30);
		expect(glForXp(-50)).toEqual({ into: 0, level: 1, need: 250 });
		expect(glForXp(499.9).level).toBe(2);
	});

	test("decay starts after 7 days without a point", () => {
		const last = Date.UTC(2026, 11, 1);
		expect(glDecayDue(last, last + 7 * DAY - 1)).toBe(false);
		expect(glDecayDue(last, last + 7 * DAY)).toBe(true);
	});

	test("decay takes 3% a day, rounded down, never below 0", () => {
		expect(glAfterDecay(1000)).toBe(970);
		expect(glAfterDecay(33)).toBe(32);
		expect(glAfterDecay(1)).toBe(0);
		expect(glAfterDecay(0)).toBe(0);
		expect(glAfterDecay(-5)).toBe(0);
	});

	test("decay can lower the GL", () => {
		const xp = glTotalXp(3);
		expect(glForXp(glAfterDecay(xp)).level).toBe(2);
	});
});

describe("contract slots", () => {
	test("1 slot at GL 1, 2 at GL 3, 3 at GL 10", () => {
		expect(slotsForGl(1)).toBe(1);
		expect(slotsForGl(2)).toBe(1);
		expect(slotsForGl(3)).toBe(2);
		expect(slotsForGl(9)).toBe(2);
		expect(slotsForGl(10)).toBe(3);
		expect(slotsForGl(30)).toBe(3);
	});
});

describe("together multiplier", () => {
	test("the table: alone 1, then 1.1, 1.2, 1.35, 1.5 capped", () => {
		expect(togetherMultiplier(1)).toBe(1);
		expect(togetherMultiplier(2)).toBe(1.1);
		expect(togetherMultiplier(3)).toBe(1.2);
		expect(togetherMultiplier(4)).toBe(1.35);
		expect(togetherMultiplier(5)).toBe(1.5);
		expect(togetherMultiplier(24)).toBe(1.5);
	});

	test("nobody or nonsense counts as alone", () => {
		expect(togetherMultiplier(0)).toBe(1);
		expect(togetherMultiplier(-3)).toBe(1);
		expect(togetherMultiplier(Number.NaN)).toBe(1);
	});

	test("points are integer maths, rounded down", () => {
		expect(withTogether(100, 4)).toBe(135);
		expect(withTogether(7, 4)).toBe(9);
		expect(withTogether(7, 1)).toBe(7);
		expect(withTogether(-10, 5)).toBe(0);
	});
});

describe("seats", () => {
	test("base 25, +5 a purchase, up to 50", () => {
		expect(GUILD_BASE_SEATS).toBe(25);
		expect(GUILD_SEATS_PER_PURCHASE).toBe(5);
		expect(GUILD_MAX_SEATS).toBe(50);
	});

	test("stored seats are kept inside base and max", () => {
		expect(guildSeats(undefined)).toBe(25);
		expect(guildSeats(null)).toBe(25);
		expect(guildSeats(10)).toBe(25);
		expect(guildSeats(35)).toBe(35);
		expect(guildSeats(90)).toBe(50);
	});

	test("a purchase is possible until 50", () => {
		expect(canBuySeats(25)).toBe(true);
		expect(canBuySeats(45)).toBe(true);
		expect(canBuySeats(50)).toBe(false);
	});
});
