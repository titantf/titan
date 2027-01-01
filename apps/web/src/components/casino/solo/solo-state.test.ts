/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { MinesRound, PlinkoRound, SlideRound } from "@hype/contracts/solo";
import { SOLO_GAMES, SOLO_TABLES } from "@hype/contracts/solo-rules";

import { shownBalance } from "@/lib/held-coins";
import {
	choiceText,
	coinsOf,
	fairResultText,
	type HeldRound,
	minesStep,
	paidCoins,
	percentText,
	plinkoBest,
	readCoins,
	readMines,
	resultText,
	roundMark,
	SOLO_CHIPS,
	slideOdds,
	withRound,
} from "./solo-state";

const BASE = {
	coins: 10,
	createdAt: "2026-12-29T12:00:00.000Z",
	hash: "",
	number: 7,
	payout: 0,
	publicSeed: "",
	settledAt: "2026-12-29T12:00:01.000Z",
	status: "settled",
	table: "scrap",
} as const;
const MINES: MinesRound = {
	...BASE,
	gems: [],
	hit: null,
	layout: [1, 2, 3],
	mines: 3,
	multiplier: 0,
};
const PLINKO: PlinkoRound = {
	...BASE,
	multiplier: 190,
	path: [],
	payout: 19,
	risk: "high",
	slot: 3,
};
const SLIDE: SlideRound = { ...BASE, result: 132, target: 200 };

describe("the bet", () => {
	test("every chip is a bet its table takes", () => {
		for (const game of SOLO_GAMES) {
			for (const table of SOLO_TABLES) {
				for (const chip of SOLO_CHIPS[game][table]) {
					expect(
						readCoins({ balance: null, game, table, text: String(chip) })
					).toEqual({ coins: chip, error: null });
				}
			}
		}
	});

	test("says why it cannot be placed", () => {
		const read = (text: string, balance: number | null = 1000) =>
			readCoins({ balance, game: "plinko", table: "scrap", text }).error;
		expect(read("")).toContain("Enter how many");
		expect(read("1.5")).toContain("Enter how many");
		expect(read("15")).toContain("multiple of 10");
		expect(read("5")).toContain("smallest bet");
		expect(read("999990")).toContain("most you can bet");
		expect(read("20", 10)).toContain("not have enough");
		expect(read(" 20 ", null)).toBeNull();
	});

	test("a preview of a half typed bet is 0", () => {
		expect(coinsOf("25")).toBe(25);
		expect(coinsOf("2x")).toBe(0);
	});

	test("1 to 24 mines", () => {
		expect(readMines(" 24 ")).toBe(24);
		expect(readMines("0")).toBeNull();
		expect(readMines("25")).toBeNull();
		expect(readMines("3.5")).toBeNull();
	});
});

describe("chances and pays", () => {
	test("a chance is short", () => {
		expect(percentText(0.8)).toBe("80%");
		expect(percentText(0.486_486)).toBe("48.6%");
		expect(percentText(0.009_73)).toBe("0.97%");
	});

	test("Mines: the bet comes back before the first gem", () => {
		const start = minesStep(100, 3, 0);
		expect(start.now).toEqual({ multiplier: 100, payout: 100 });
		expect(start.chance).toBeCloseTo(22 / 25);
		expect(start.next).toEqual({ multiplier: 110, payout: 110 });
		expect(minesStep(100, 3, 1).now).toEqual(start.next);
	});

	test("Plinko and Slide: the best slot and the win on top of the bet", () => {
		expect(plinkoBest(10, "low")).toBe(105);
		expect(slideOdds(10, 200)).toMatchObject({ profit: 10 });
		expect(slideOdds(10, 200).chance).toBeCloseTo(18 / 37);
	});
});

describe("the balance while a ball falls", () => {
	const held = (over: Partial<HeldRound<PlinkoRound>>) => [
		{ answeredAt: 200, landed: false, round: PLINKO, ...over },
	];

	test("the bet is off at once, also before its answer", () => {
		expect(
			shownBalance({ balance: 100, held: [], readAt: 100, waiting: 10 })
		).toBe(90);
		expect(
			shownBalance({ balance: 100, held: held({}), readAt: 100, waiting: 0 })
		).toBe(90);
	});

	test("the win comes in with the landing, read again or not", () => {
		const landed = held({ landed: true });
		expect(
			shownBalance({ balance: 100, held: landed, readAt: 100, waiting: 0 })
		).toBe(109);
		expect(
			shownBalance({ balance: 109, held: landed, readAt: 300, waiting: 0 })
		).toBe(109);
	});

	test("a balance read during the fall does not tell the win", () => {
		expect(
			shownBalance({ balance: 109, held: held({}), readAt: 300, waiting: 0 })
		).toBe(90);
	});

	// A double press sends one bet, but both presses get its answer.
	test("a round that is told twice is one bet", () => {
		const once = withRound([], PLINKO, 200);
		const twice = withRound(once, PLINKO, 201);
		expect(twice).toEqual(held({}));
		expect(
			shownBalance({ balance: 100, held: twice, readAt: 100, waiting: 0 })
		).toBe(90);
		expect(withRound(twice, { ...PLINKO, number: 8 }, 202)).toHaveLength(2);
	});
});

describe("the result in words", () => {
	test("Mines", () => {
		expect(resultText({ ...MINES, hit: 1 })).toBe(
			"You hit a mine with your first tile. Your bet of 10 lucky coins is gone."
		);
		expect(resultText({ ...MINES, gems: [4], hit: 1 })).toContain(
			"after 1 gem."
		);
		expect(
			resultText({ ...MINES, gems: [4, 5], multiplier: 126, payout: 12 })
		).toBe("2 gems at 1.26x. You got 12 lucky coins.");
		expect(resultText({ ...MINES, multiplier: 100, payout: 10 })).toBe(
			"You took back your bet of 10 lucky coins."
		);
		expect(resultText({ ...MINES, status: "refunded" })).toBe(
			"Your bet was given back."
		);
	});

	test("Plinko and Slide", () => {
		expect(resultText(PLINKO)).toBe(
			"The ball paid 1.90x. You got 19 lucky coins."
		);
		expect(resultText(SLIDE)).toBe(
			"It stopped at 1.32x, below your target of 2.00x."
		);
		expect(resultText({ ...SLIDE, payout: 20, result: 200 })).toBe(
			"It stopped at 2.00x and reached your target of 2.00x. You got 20 lucky coins."
		);
	});

	test("a loss and a bet given back pay no coins to tell", () => {
		expect(paidCoins(PLINKO)).toBe(19);
		expect(paidCoins(SLIDE)).toBeNull();
		expect(paidCoins({ ...PLINKO, status: "refunded" })).toBeNull();
		expect(paidCoins({ ...MINES, payout: 10 })).toBeNull();
	});

	test("a mark stands out when the round won", () => {
		expect(roundMark(PLINKO)).toEqual({ multiplier: 190, won: true });
		expect(roundMark(SLIDE)).toEqual({ multiplier: 132, won: false });
		expect(roundMark({ ...PLINKO, multiplier: 100, payout: 10 }).won).toBe(
			false
		);
	});

	test("what the player chose", () => {
		expect(choiceText({ ...MINES, gems: [1], mines: 1 })).toBe(
			"1 mine, 1 gem found"
		);
		expect(choiceText(PLINKO)).toBe("High risk");
		expect(choiceText(SLIDE)).toBe("Target 2.00x");
	});
});

describe("the result of a checked round in words", () => {
	test("Mines reads the first tiles of the order", () => {
		const result =
			"7,24,3,0,1,2,4,5,6,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23";
		expect(fairResultText({ game: "mines", mines: 3, result })).toBe(
			"Mines on the tiles 3, 7, 24"
		);
		expect(fairResultText({ game: "mines", mines: 1, result })).toBe(
			"Mine on tile 7"
		);
	});

	test("Plinko counts the steps to the right, Slide reads hundredths", () => {
		expect(
			fairResultText({
				game: "plinko",
				mines: null,
				result: "0,1,1,0,0,0,0,0,0,0,0,0",
			})
		).toBe("Slot 3 of 13 from the left");
		expect(fairResultText({ game: "slide", mines: null, result: "231" })).toBe(
			"Stopped at 2.31x"
		);
	});
});
