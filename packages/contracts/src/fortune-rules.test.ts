// Fort Fortune pure rules: the reel strip and its lines, the pay table and
// its stated bounds (exact odds and a seeded simulation), the spin tank,
// stage costs, and the raid pot with its crates and caps.
import { describe, expect, test } from "bun:test";

import { FARM_RULES } from "./farm-catalog";
import type { FortuneSymbol } from "./fortune-catalog";
import {
	FORTUNE_BETS,
	FORTUNE_LANDMARKS_PER_MAP,
	FORTUNE_MAPS,
	FORTUNE_REEL_STOPS,
	FORTUNE_REEL_WEIGHTS,
	FORTUNE_RULES,
	FORTUNE_SYMBOLS,
} from "./fortune-catalog";
import type { FortuneRaidLimits } from "./fortune-rules";
import {
	addBonusSpins,
	FORTUNE_BOUNDS,
	fortuneCoins,
	fortuneCostScale,
	fortuneLine,
	fortuneMapCost,
	fortuneMapCredits,
	fortuneMapXp,
	fortuneMaxTimerSpinsPerWeek,
	fortuneNextCost,
	fortuneOdds,
	fortunePaylines,
	fortunePayScale,
	fortuneRaidable,
	fortuneRaidCrates,
	fortuneRaidFloor,
	fortuneRaidPairDailyCap,
	fortuneRaidPot,
	fortuneRaidWeeklyCap,
	fortuneRepairCost,
	fortuneRollReels,
	fortuneStageCost,
	fortuneSymbolAt,
	fortuneTablesCoverMaps,
	fortuneTotalCredits,
	fortuneTotalXp,
	fortuneWeeklyRaidBound,
	nextSpinInSeconds,
	spendSpins,
	spinsAt,
	spinsFullInSeconds,
} from "./fortune-rules";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 9, 10, 0, 0);

/** A small seeded generator (Park and Miller's): the same spins on every run. */
function seeded(seed: number): () => number {
	const modulus = 2_147_483_647;
	let state = seed % modulus;
	return () => {
		state = (state * 48_271) % modulus;
		return (state - 1) / (modulus - 1);
	};
}

const inside = (value: number, [low, high]: readonly [number, number]) =>
	value >= low && value <= high;

describe("reels", () => {
	test("the strip holds every symbol as often as its weight says", () => {
		const seen = new Map<FortuneSymbol, number>();
		for (let stop = 0; stop < FORTUNE_REEL_STOPS; stop += 1) {
			const symbol = fortuneSymbolAt(stop);
			seen.set(symbol, (seen.get(symbol) ?? 0) + 1);
		}
		for (const symbol of FORTUNE_SYMBOLS) {
			expect(seen.get(symbol)).toBe(FORTUNE_REEL_WEIGHTS[symbol]);
		}
		expect(FORTUNE_REEL_STOPS).toBe(100);
	});

	test("a stop off the strip is refused", () => {
		for (const stop of [-1, FORTUNE_REEL_STOPS, 1.5, Number.NaN]) {
			expect(() => fortuneSymbolAt(stop)).toThrow(RangeError);
		}
	});

	test("the faces are the three stops drawn, in order, each drawn once", () => {
		const stops = [0, FORTUNE_REEL_STOPS - 1, 30];
		const asked: number[] = [];
		const reels = fortuneRollReels((count) => {
			asked.push(count);
			return stops[asked.length - 1] ?? 0;
		});
		expect(asked).toEqual([100, 100, 100]);
		expect(reels).toEqual([
			fortuneSymbolAt(0),
			fortuneSymbolAt(FORTUNE_REEL_STOPS - 1),
			fortuneSymbolAt(30),
		]);
	});
});

describe("lines", () => {
	test("three of an action symbol start that action", () => {
		expect(fortuneLine(["rocket", "rocket", "rocket"])).toEqual({
			kind: "attack",
		});
		expect(fortuneLine(["knife", "knife", "knife"])).toEqual({ kind: "raid" });
		expect(fortuneLine(["uber", "uber", "uber"])).toEqual({ kind: "shield" });
		expect(fortuneLine(["sandvich", "sandvich", "sandvich"])).toEqual({
			kind: "spins",
		});
	});

	test("two of an action symbol are nothing: no near miss pays", () => {
		expect(fortuneLine(["rocket", "rocket", "knife"])).toEqual({
			kind: "none",
		});
		expect(fortuneLine(["knife", "uber", "knife"])).toEqual({ kind: "none" });
		expect(fortuneLine(["sandvich", "uber", "rocket"])).toEqual({
			kind: "none",
		});
	});

	test("coins and Australium pay by how many are on the line, anywhere", () => {
		const [, c1, c2, c3] = FORTUNE_RULES.coinLineCoins;
		const [, a1, a2, a3] = FORTUNE_RULES.australiumLineCoins;
		expect(fortuneLine(["rocket", "coin", "knife"])).toEqual({
			baseCoins: c1,
			kind: "coins",
		});
		expect(fortuneLine(["coin", "uber", "coin"])).toEqual({
			baseCoins: c2,
			kind: "coins",
		});
		expect(fortuneLine(["coin", "coin", "coin"])).toEqual({
			baseCoins: c3,
			kind: "coins",
		});
		expect(fortuneLine(["australium", "knife", "knife"])).toEqual({
			baseCoins: a1,
			kind: "coins",
		});
		expect(fortuneLine(["australium", "coin", "australium"])).toEqual({
			baseCoins: a2 + c1,
			kind: "coins",
		});
		expect(fortuneLine(["australium", "australium", "australium"])).toEqual({
			baseCoins: a3,
			kind: "coins",
		});
	});

	test("more of a symbol never pays less", () => {
		for (const table of [
			FORTUNE_RULES.coinLineCoins,
			FORTUNE_RULES.australiumLineCoins,
		]) {
			expect(table[0]).toBe(0);
			expect([...table]).toEqual([...table].sort((a, b) => a - b));
		}
	});

	test("paylines light the faces that paid, and none when nothing paid", () => {
		const lit = (reels: FortuneSymbol[]) =>
			fortunePaylines(reels, fortuneLine(reels));
		expect(lit(["rocket", "rocket", "rocket"])).toEqual([0, 1, 2]);
		expect(lit(["uber", "uber", "uber"])).toEqual([0, 1, 2]);
		expect(lit(["coin", "knife", "coin"])).toEqual([0, 2]);
		expect(lit(["rocket", "australium", "coin"])).toEqual([1, 2]);
		expect(lit(["rocket", "rocket", "knife"])).toEqual([]);
		for (const a of FORTUNE_SYMBOLS) {
			for (const b of FORTUNE_SYMBOLS) {
				for (const c of FORTUNE_SYMBOLS) {
					const reels = [a, b, c];
					expect(lit(reels).length === 0).toBe(
						fortuneLine(reels).kind === "none"
					);
				}
			}
		}
	});
});

describe("the pay table", () => {
	test("the tables cover every map", () => {
		expect(fortuneTablesCoverMaps()).toBe(true);
		expect(FORTUNE_MAPS).toHaveLength(10);
	});

	test("the exact odds sit inside the stated bounds and add up to 1", () => {
		const odds = fortuneOdds();
		for (const key of Object.keys(
			FORTUNE_BOUNDS
		) as (keyof typeof FORTUNE_BOUNDS)[]) {
			expect([key, inside(odds[key], FORTUNE_BOUNDS[key])]).toEqual([
				key,
				true,
			]);
		}
		let coinLines = 0;
		for (const a of FORTUNE_SYMBOLS) {
			for (const b of FORTUNE_SYMBOLS) {
				for (const c of FORTUNE_SYMBOLS) {
					if (fortuneLine([a, b, c]).kind === "coins") {
						coinLines +=
							(FORTUNE_REEL_WEIGHTS[a] *
								FORTUNE_REEL_WEIGHTS[b] *
								FORTUNE_REEL_WEIGHTS[c]) /
							FORTUNE_REEL_STOPS ** 3;
					}
				}
			}
		}
		expect(
			odds.attack + odds.raid + odds.shield + odds.spins + odds.none + coinLines
		).toBeCloseTo(1, 10);
	});

	test("spins can never feed themselves", () => {
		// Fewer than one bonus spin comes back per 20 spins spent.
		expect(fortuneOdds().spinsBack).toBeLessThan(0.05);
		expect(FORTUNE_BOUNDS.spinsBack[1]).toBeLessThanOrEqual(0.05);
	});

	test("200,000 seeded spins stay inside the bounds and near the exact odds", () => {
		const random = seeded(20_261_209);
		const draw = (stops: number) => Math.floor(random() * stops);
		const spins = 200_000;
		const seen = { attack: 0, none: 0, raid: 0, shield: 0, spins: 0 };
		const perBet = new Map<number, { coins: number; spent: number }>();
		let baseCoins = 0;
		let spinsWon = 0;
		let spent = 0;
		for (let i = 0; i < spins; i += 1) {
			const bet = FORTUNE_BETS[draw(FORTUNE_BETS.length)] ?? 1;
			const line = fortuneLine(fortuneRollReels(draw));
			const tally = perBet.get(bet) ?? { coins: 0, spent: 0 };
			tally.spent += bet;
			spent += bet;
			if (line.kind === "coins") {
				baseCoins += line.baseCoins;
				tally.coins += fortuneCoins(line.baseCoins, 0, bet);
			} else {
				seen[line.kind] += 1;
				if (line.kind === "spins") {
					spinsWon += FORTUNE_RULES.sandvichSpins * bet;
				}
			}
			perBet.set(bet, tally);
		}
		const odds = fortuneOdds();
		const rates = {
			attack: seen.attack / spins,
			lineCoins: baseCoins / spins,
			raid: seen.raid / spins,
			shield: seen.shield / spins,
			spins: seen.spins / spins,
			spinsBack: spinsWon / spent,
		};
		for (const key of Object.keys(
			FORTUNE_BOUNDS
		) as (keyof typeof FORTUNE_BOUNDS)[]) {
			expect([key, inside(rates[key], FORTUNE_BOUNDS[key])]).toEqual([
				key,
				true,
			]);
		}
		// What was rolled is what the strip promises (within sampling noise).
		expect(Math.abs(rates.attack - odds.attack)).toBeLessThan(0.002);
		expect(Math.abs(rates.raid - odds.raid)).toBeLessThan(0.001);
		expect(Math.abs(rates.shield - odds.shield)).toBeLessThan(0.001);
		expect(Math.abs(rates.spins - odds.spins)).toBeLessThan(0.0005);
		expect(Math.abs(seen.none / spins - odds.none)).toBeLessThan(0.01);
		expect(Math.abs(rates.lineCoins - odds.lineCoins)).toBeLessThan(5);
		// A bigger bet buys the same return per spin spent, never a better one.
		for (const { coins, spent: betSpent } of perBet.values()) {
			expect(inside(coins / betSpent, FORTUNE_BOUNDS.lineCoins)).toBe(true);
		}
	});

	test("coins scale with the map and the bet, in whole coins", () => {
		expect(fortuneCoins(25, 0, 1)).toBe(25);
		expect(fortuneCoins(25, 0, 5)).toBe(125);
		expect(fortuneCoins(25, 1, 1)).toBe(32);
		expect(fortuneCoins(25, 1, 5)).toBe(160);
		expect(fortuneCoins(800, 99, 1)).toBe(fortuneCoins(800, 9, 1));
		expect(fortuneCoins(800, -3, 1)).toBe(800);
		expect(fortuneCoins(100, 0, 0)).toBe(0);
	});

	test("pay and cost scales rise with every map, costs faster than pay", () => {
		for (let m = 1; m < FORTUNE_MAPS.length; m += 1) {
			expect(fortunePayScale(m)).toBeGreaterThan(fortunePayScale(m - 1));
			expect(fortuneCostScale(m)).toBeGreaterThan(fortuneCostScale(m - 1));
			expect(fortuneCostScale(m)).toBeGreaterThanOrEqual(fortunePayScale(m));
		}
	});

	test("XP and map credits are all that leave, bounded for good", () => {
		expect(fortuneTotalXp()).toBe(6800);
		expect(fortuneMapXp(0)).toBe(300);
		expect(fortuneMapXp(FORTUNE_MAPS.length)).toBe(0);
		expect(fortuneMapXp(-1)).toBe(0);
		expect(fortuneTotalCredits()).toBe(11_600);
		expect(fortuneMapCredits(0)).toBe(500);
		expect(fortuneMapCredits(FORTUNE_MAPS.length)).toBe(0);
		expect(fortuneMapCredits(-1)).toBe(0);
		for (let m = 1; m < FORTUNE_MAPS.length; m += 1) {
			expect(fortuneMapCredits(m)).toBeGreaterThan(fortuneMapCredits(m - 1));
		}
		// One map never fills the weekly cap it shares with Titan Farm alone.
		expect(fortuneMapCredits(FORTUNE_MAPS.length - 1)).toBeLessThan(
			FARM_RULES.weeklyCapCents
		);
	});
});

describe("the spin tank", () => {
	test("one spin every 10 minutes up to the cap", () => {
		const empty = { at: T0, count: 0 };
		expect(spinsAt(empty, T0 + 10 * MIN - 1).count).toBe(0);
		expect(spinsAt(empty, T0 + 10 * MIN).count).toBe(1);
		expect(spinsAt(empty, T0 + 30 * 24 * 60 * MIN).count).toBe(
			FORTUNE_RULES.regenCap
		);
		expect(nextSpinInSeconds(empty, T0 + 4 * MIN)).toBe(360);
		expect(spinsFullInSeconds(empty, T0)).toBe(FORTUNE_RULES.regenCap * 600);
	});

	test("bonus spins stack above the cap, up to the bonus cap", () => {
		const full = { at: T0, count: FORTUNE_RULES.regenCap };
		expect(addBonusSpins(full, 25, T0).count).toBe(65);
		expect(addBonusSpins(full, 5000, T0).count).toBe(FORTUNE_RULES.bonusCap);
		expect(spendSpins(full, 5, T0).count).toBe(35);
		expect(nextSpinInSeconds(full, T0)).toBeNull();
	});

	test("the most the timer gives in a week is a stated number", () => {
		expect(fortuneMaxTimerSpinsPerWeek()).toBe(1008 + 120 + 105);
	});
});

describe("stage costs", () => {
	test("the first map costs what the tables say", () => {
		expect(fortuneStageCost(0, 0, 1)).toBe(200);
		expect(fortuneStageCost(0, 0, 3)).toBe(900);
		expect(fortuneStageCost(0, 4, 1)).toBe(320);
		expect(fortuneNextCost(0, 0, 0)).toBe(200);
		expect(fortuneNextCost(0, 0, 3)).toBeNull();
		expect(fortuneRepairCost(0, 0, 3)).toBe(360);
	});

	test("every cost is a positive multiple of 10 and rises with stage, landmark and map", () => {
		for (let m = 0; m < FORTUNE_MAPS.length; m += 1) {
			for (let l = 0; l < FORTUNE_LANDMARKS_PER_MAP; l += 1) {
				for (let stage = 1; stage <= FORTUNE_RULES.maxStage; stage += 1) {
					const cost = fortuneStageCost(m, l, stage);
					expect(cost).toBeGreaterThan(0);
					expect(cost % 10).toBe(0);
					if (stage > 1) {
						expect(cost).toBeGreaterThan(fortuneStageCost(m, l, stage - 1));
					}
					if (l > 0) {
						expect(cost).toBeGreaterThan(fortuneStageCost(m, l - 1, stage));
					}
					if (m > 0) {
						expect(cost).toBeGreaterThan(fortuneStageCost(m - 1, l, stage));
					}
					const repair = fortuneRepairCost(m, l, stage);
					expect(repair).toBeGreaterThan(0);
					expect(repair).toBeLessThan(cost);
				}
			}
		}
	});

	test("a stage or landmark off the tables is refused", () => {
		expect(() => fortuneStageCost(0, 0, 0)).toThrow(RangeError);
		expect(() => fortuneStageCost(0, 0, 4)).toThrow(RangeError);
		expect(() => fortuneStageCost(0, 5, 1)).toThrow(RangeError);
		expect(() => fortuneStageCost(0, -1, 1)).toThrow(RangeError);
	});

	test("a map costs the sum of its stages", () => {
		expect(fortuneMapCost(0)).toBe(
			[0, 1, 2, 3, 4].reduce(
				(sum, l) =>
					sum +
					fortuneStageCost(0, l, 1) +
					fortuneStageCost(0, l, 2) +
					fortuneStageCost(0, l, 3),
				0
			)
		);
		expect(fortuneMapCost(9)).toBeGreaterThan(fortuneMapCost(8));
	});
});

describe("raids", () => {
	const limits = (
		over: Partial<FortuneRaidLimits> = {}
	): FortuneRaidLimits => ({
		attackerMapIndex: 0,
		bet: 1,
		pairLeft: fortuneRaidPairDailyCap(0),
		stash: 10_400,
		targetMapIndex: 0,
		weekLeft: fortuneRaidWeeklyCap(0),
		...over,
	});

	test("the floor is never taken: a stash at or under it gives an empty pot", () => {
		expect(fortuneRaidFloor(0)).toBe(400);
		expect(fortuneRaidFloor(1)).toBe(640);
		expect(fortuneRaidable(400, 0)).toBe(0);
		expect(fortuneRaidable(399, 0)).toBe(0);
		expect(fortuneRaidable(-50, 0)).toBe(0);
		expect(fortuneRaidable(1400, 0)).toBe(1000);
		expect(fortuneRaidPot(limits({ stash: 400 }))).toBe(0);
		expect(fortuneRaidPot(limits({ stash: 0 }))).toBe(0);
	});

	test("the pot is a share of what lies above the floor, bigger with the bet", () => {
		expect(fortuneRaidPot(limits())).toBe(1200);
		expect(fortuneRaidPot(limits({ bet: 2 }))).toBe(2400);
		expect(
			fortuneRaidPot(limits({ bet: 5, pairLeft: 1e9, weekLeft: 1e9 }))
		).toBe(6000);
	});

	test("no pot passes its cap, the pair cap or the weekly cap", () => {
		const rich = { stash: 10_000_000 };
		expect(fortuneRaidPot(limits(rich))).toBe(3000);
		expect(fortuneRaidPot(limits({ ...rich, bet: 5 }))).toBe(
			fortuneRaidPairDailyCap(0)
		);
		expect(fortuneRaidPot(limits({ ...rich, pairLeft: 70 }))).toBe(70);
		expect(fortuneRaidPot(limits({ ...rich, weekLeft: 15 }))).toBe(15);
		expect(fortuneRaidPot(limits({ ...rich, weekLeft: 0 }))).toBe(0);
		expect(fortuneRaidPot(limits({ ...rich, pairLeft: -10 }))).toBe(0);
	});

	test("a pot never takes the target below their floor, at any bet", () => {
		for (const bet of FORTUNE_BETS) {
			for (const stash of [0, 399, 400, 401, 1000, 99_999]) {
				for (let m = 0; m < FORTUNE_MAPS.length; m += 1) {
					const pot = fortuneRaidPot(
						limits({
							bet,
							pairLeft: 1e12,
							stash,
							targetMapIndex: m,
							weekLeft: 1e12,
						})
					);
					expect(pot).toBeGreaterThanOrEqual(0);
					expect(stash - pot).toBeGreaterThanOrEqual(
						Math.min(stash, fortuneRaidFloor(m))
					);
				}
			}
		}
	});

	test("the crates add up to the pot exactly, one of them empty", () => {
		for (const pot of [0, 1, 2, 3, 7, 99, 100, 1201, 3000, 25_199]) {
			const crates = fortuneRaidCrates(pot);
			expect(crates).toHaveLength(4);
			expect(crates.reduce((a, b) => a + b, 0)).toBe(pot);
			expect(crates.every((c) => Number.isInteger(c) && c >= 0)).toBe(true);
			expect(crates[3]).toBe(0);
		}
		expect(fortuneRaidCrates(1000)).toEqual([500, 300, 200, 0]);
	});

	test("the weekly raid bound is a stated number", () => {
		expect(fortuneRaidWeeklyCap(0)).toBe(60_000);
		expect(fortuneRaidPairDailyCap(0)).toBe(6000);
		expect(fortuneWeeklyRaidBound()).toBe(504_000);
		expect(fortuneWeeklyRaidBound()).toBe(fortuneRaidWeeklyCap(9));
	});
});
