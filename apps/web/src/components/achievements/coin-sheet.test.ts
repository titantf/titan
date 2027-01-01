import { describe, expect, test } from "bun:test";

import { ACHIEVEMENTS } from "./catalog";
import { coinRequest } from "./coin-sheet";

const sheetOf = (id: string, value: number, kept?: number) =>
	coinRequest(id, value, "You", kept)?.sheet();

describe("an achievement in the badge window (#1430)", () => {
	test("the four metals, the current one and the way on", () => {
		// The Whole Pot: 1, 5, 25 and 100 jackpots.
		const sheet = sheetOf("the-whole-pot", 15);
		expect(sheet?.steps.map((s) => s.earned)).toEqual([
			true,
			true,
			false,
			false,
		]);
		expect(sheet?.current).toBe(1);
		expect(sheet?.next).toBe("10 more for Gold.");
		expect(sheet?.percent).toBe(50);
		expect(sheet?.standing).toBe("15 jackpots");
	});

	test("one of something, and nothing left to strike", () => {
		expect(sheetOf("winning-ticket", 1)?.standing).toBe("1 lottery");
		const top = sheetOf("the-whole-pot", 100);
		expect(top?.next).toBe("The top coin.");
		expect(top?.percent).toBeNull();
	});

	test("a coin the player keeps, with a number below its goal (#6324)", () => {
		// Contractor: 5, 25, 100 and 500 contracts.
		const sheet = sheetOf("contractor", 3, 1);
		expect(sheet?.current).toBe(1);
		expect(sheet?.next).toBe("97 more for Gold.");
		expect(sheet?.percent).toBe(0);
	});

	test("every achievement has one, an unknown id none", () => {
		for (const { id } of ACHIEVEMENTS) {
			expect(sheetOf(id, 0)?.steps).toHaveLength(4);
		}
		expect(coinRequest("nope", 1, "You")).toBeNull();
	});
});
