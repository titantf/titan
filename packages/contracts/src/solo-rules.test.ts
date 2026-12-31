/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	MINES_MAX,
	MINES_MIN,
	MINES_TILES,
	minesDone,
	minesMostGems,
	minesMultiplier,
	minesNextChance,
	minesOrder,
} from "./mines-rules";
import {
	PLINKO_PAYS,
	PLINKO_RISKS,
	PLINKO_ROWS,
	plinkoPath,
	plinkoPays,
	plinkoSlot,
} from "./plinko-rules";
import {
	SLIDE_TARGETS,
	slideChance,
	slideResult,
	slideWon,
} from "./slide-rules";
import {
	SOLO_GAMES,
	SOLO_TABLES,
	SOLO_TOP,
	soloLimitError,
	soloLimits,
	soloPayout,
} from "./solo-rules";

/** What comes back of a bet when the table keeps 1/37. */
const SHARE = 36 / 37;
const ALL_MINES = Array.from({ length: MINES_MAX }, (_, i) => i + MINES_MIN);

describe("the limits of a bet", () => {
	test("each table takes its least and most, and nothing outside", () => {
		for (const game of SOLO_GAMES) {
			for (const table of SOLO_TABLES) {
				const { max, min } = soloLimits(game, table);
				expect(soloLimitError(game, table, min)).toBeNull();
				expect(soloLimitError(game, table, max)).toBeNull();
				expect(soloLimitError(game, table, min - 1)).not.toBeNull();
				expect(soloLimitError(game, table, max + 1)).not.toBeNull();
			}
		}
	});

	test("a Plinko bet is a multiple of ten, so no payout is rounded", () => {
		expect(soloLimitError("plinko", "scrap", 15)).toBe(
			"Bet a multiple of 10 Lucky Coins."
		);
		expect(soloLimitError("mines", "scrap", 15)).toBeNull();
		for (const risk of PLINKO_RISKS) {
			for (const pays of PLINKO_PAYS[risk]) {
				expect((10 * pays) % 100).toBe(0);
			}
		}
	});
});

describe("Mines", () => {
	test("the table keeps 1/37 at every step, whatever the player does", () => {
		for (const mines of ALL_MINES) {
			let chance = 1;
			for (let gems = 1; gems <= minesMostGems(mines); gems += 1) {
				chance *= minesNextChance(mines, gems - 1);
				const back = (chance * minesMultiplier(mines, gems)) / 100;
				expect(back).toBeLessThanOrEqual(SHARE + 1e-9);
				// Less than one hundredth is lost to rounding down.
				expect(back).toBeGreaterThan(SHARE - chance / 100 - 1e-9);
			}
		}
	});

	test("no round pays over 100x, and every round can pay", () => {
		for (const mines of ALL_MINES) {
			const most = minesMostGems(mines);
			expect(minesDone(mines, most)).toBe(true);
			expect(most).toBeLessThanOrEqual(MINES_TILES - mines);
			expect(minesMultiplier(mines, most)).toBeLessThanOrEqual(SOLO_TOP);
			expect(minesMultiplier(mines, 1)).toBeGreaterThan(100);
		}
	});

	test("the known first steps with three mines", () => {
		expect(minesMultiplier(3, 0)).toBe(100);
		// 36/37 * 25/22, then * 24/21.
		expect(minesMultiplier(3, 1)).toBe(110);
		expect(minesMultiplier(3, 2)).toBe(126);
		expect(minesMultiplier(24, 1)).toBe(2432);
	});

	test("the order holds every tile once, for the lowest and highest draws", () => {
		const all = Array.from({ length: MINES_TILES }, (_, i) => i);
		for (const draw of [() => 0, () => 0.5, () => 1 - 2 ** -52]) {
			expect(minesOrder(draw).sort((a, b) => a - b)).toEqual(all);
		}
	});
});

describe("Plinko", () => {
	test("the table keeps 1/37 at every risk", () => {
		for (const risk of PLINKO_RISKS) {
			let back = 0;
			let ways = 1;
			for (let slot = 0; slot <= PLINKO_ROWS; slot += 1) {
				back += (ways / 2 ** PLINKO_ROWS) * (plinkoPays(risk, slot) / 100);
				ways = (ways * (PLINKO_ROWS - slot)) / (slot + 1);
			}
			expect(back).toBeLessThanOrEqual(SHARE);
			expect(back).toBeGreaterThan(SHARE - 0.0002);
		}
	});

	test("there is a pay for every slot, the same on both sides", () => {
		for (const risk of PLINKO_RISKS) {
			const pays = PLINKO_PAYS[risk];
			expect(pays).toHaveLength(PLINKO_ROWS + 1);
			expect([...pays].reverse()).toEqual([...pays]);
		}
	});

	test("the ball lands where its steps lead", () => {
		expect(plinkoSlot(plinkoPath(() => 0))).toBe(0);
		expect(plinkoSlot(plinkoPath(() => 0.5))).toBe(PLINKO_ROWS);
		expect(plinkoSlot(plinkoPath((row) => (row % 2 ? 0.9 : 0.1)))).toBe(6);
	});
});

describe("Slide", () => {
	test("the table keeps 1/37 at every target", () => {
		const draws = 100_000;
		const results = Array.from({ length: draws }, (_, i) =>
			slideResult((i + 0.5) / draws)
		);
		for (const target of SLIDE_TARGETS) {
			expect((slideChance(target) * target) / 100).toBeCloseTo(SHARE, 10);
			const won = results.filter((result) => slideWon(result, target)).length;
			expect(won / draws).toBeCloseTo(slideChance(target), 3);
		}
	});

	test("a bet pays its target, not where the reel stopped", () => {
		expect(slideWon(200, 200)).toBe(true);
		expect(slideWon(199, 200)).toBe(false);
		expect(soloPayout(50, 150)).toBe(75);
	});
});
