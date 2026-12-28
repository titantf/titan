/** Pet stadiums (#3613): pay, food, and the battle of two teams. */
import { describe, expect, test } from "bun:test";

import type { PetBattleStats } from "./battle-bases";
import type { RandomSource } from "./genes";
import {
	STADIUM,
	STADIUM_HOUR_MS,
	STADIUM_PAY,
	stadiumBattle,
	stadiumFood,
	stadiumHomeAt,
	stadiumLimits,
	stadiumPay,
	stadiumStats,
	stadiumStrengthPct,
} from "./stadiums";

/** The same numbers on every run (a small linear generator). */
function seeded(seed: number): RandomSource {
	let state = seed;
	return () => {
		state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
		return state / 4_294_967_296;
	};
}

const START = new Date("2026-12-28T12:00:00Z");
const after = (hours: number) =>
	new Date(START.getTime() + hours * STADIUM_HOUR_MS);
const same = (stat: number): PetBattleStats => ({
	attack: stat,
	defence: stat,
	health: stat,
});

describe("pay", () => {
	test("grows each hour up to the most", () => {
		expect(stadiumPay(0, 0)).toBe(0);
		expect(stadiumPay(0, 1)).toBe(STADIUM_PAY.first);
		expect(stadiumPay(1, 2)).toBe(STADIUM_PAY.first + STADIUM_PAY.more);
		expect(stadiumPay(40, 41)).toBe(STADIUM_PAY.most);
	});

	test("is the same in one go or hour by hour", () => {
		let cents = 0;
		for (let hour = 0; hour < 30; hour += 1) {
			cents += stadiumPay(hour, hour + 1);
		}
		expect(stadiumPay(0, 30)).toBe(cents);
	});
});

describe("food", () => {
	test("goes down by one in a quarter of an hour, and never below none", () => {
		expect(stadiumFood(80, START, after(0.2))).toBe(80);
		expect(stadiumFood(80, START, after(1))).toBe(76);
		expect(stadiumFood(80, START, after(100))).toBe(0);
		expect(stadiumFood(80, after(1), START)).toBe(80);
	});

	test("sends the pet home when it runs out, or after the longest stay", () => {
		const pet = { food: 80, foodAt: START, placedAt: START };
		expect(stadiumHomeAt(pet)).toEqual(after(20));
		expect(stadiumFood(80, START, stadiumHomeAt(pet))).toBe(0);
		expect(stadiumHomeAt({ ...pet, foodAt: after(60) })).toEqual(
			after(STADIUM.maxDays * 24)
		);
	});

	test("makes a pet up to half as strong", () => {
		expect(stadiumStrengthPct(100)).toBe(100);
		expect(stadiumStrengthPct(0)).toBe(50);
		expect(stadiumStats(same(100), 50)).toEqual(same(75));
	});
});

test("a guild has room for more than a player alone", () => {
	expect(stadiumLimits("guild")).toEqual({
		pets: STADIUM.guildPets,
		stadiums: STADIUM.guildStadiums,
	});
	expect(stadiumLimits("user").pets).toBe(1);
});

describe("a battle", () => {
	test("ends when one side has no pet left", () => {
		const random = seeded(3613);
		for (let run = 0; run < 200; run += 1) {
			const [mine, theirs] = [
				[same(60), same(80), same(70)],
				[same(75), same(65), same(80), same(60), same(70)],
			];
			const { rounds, won } = stadiumBattle(mine, theirs, random);
			const lost = rounds.filter((round) => !round.won).length;
			expect(won ? rounds.length - lost : lost).toBe(
				won ? theirs.length : mine.length
			);
			expect(won ? lost : rounds.length - lost).toBeLessThan(
				won ? mine.length : theirs.length
			);
			for (const { healthLeft } of rounds) {
				expect(healthLeft).toBeGreaterThanOrEqual(1);
				expect(healthLeft).toBeLessThanOrEqual(80);
			}
		}
	});

	test("is the same again from the same numbers", () => {
		const teams = [[same(70), same(60)], [same(70)]] as const;
		expect(stadiumBattle(...teams, seeded(5))).toEqual(
			stadiumBattle(...teams, seeded(5))
		);
	});

	test("goes on with the Health the winner has left", () => {
		const { rounds } = stadiumBattle(
			[same(200)],
			[same(60), same(60), same(60)],
			seeded(9)
		);
		const left = rounds.map(({ healthLeft }) => healthLeft);
		expect(left).toEqual(left.toSorted((a, b) => b - a));
	});

	test("without defenders is won without a round", () => {
		expect(stadiumBattle([same(50)], [], seeded(1))).toEqual({
			rounds: [],
			won: true,
		});
	});
});
