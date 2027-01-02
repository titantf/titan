// The travel log of an expedition (#6995): more happens on a longer trip,
// nothing twice, and only the last line tells how it went.
//
// Run: bun test packages/contracts/src/pets/expedition-log.test.ts
import { describe, expect, test } from "bun:test";

import { eventsSoFar, expeditionLog } from "./expedition-log";

/** The same numbers every time, from `seed` on. */
function numbers(seed: number) {
	let state = seed;
	return () => {
		state = (state * 16_807) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

const STATS = { attack: 50, defence: 50, health: 50 };

const logOf = (seed: number, hours: number, success = true) =>
	expeditionLog(
		{
			hours,
			pets: [{ ...STATS, name: "Rex" }],
			place: "2Fort",
			success,
			wild: { ...STATS, species: 1 },
		},
		numbers(seed)
	);

const SEEDS = Array.from({ length: 50 }, (_, at) => at + 1);

describe("the travel log", () => {
	test("has more to tell after a longer trip, and nothing twice", () => {
		for (const seed of SEEDS) {
			expect(logOf(seed, 1).length).toBeWithin(4, 6);
			expect(logOf(seed, 12).length).toBeWithin(7, 9);
			expect(new Set(logOf(seed, 12)).size).toBe(logOf(seed, 12).length);
		}
	});

	test("says how it went in its last line only", () => {
		for (const seed of SEEDS) {
			const [good, bad] = [logOf(seed, 8), logOf(seed, 8, false)];
			expect(good.slice(0, -1)).toEqual(bad.slice(0, -1));
			expect(good.at(-1)).not.toBe(bad.at(-1));
		}
	});
});

test("each line has its time between leaving and coming back", () => {
	const leftAt = new Date("2026-12-28T12:00:00Z");
	const returnsAt = new Date("2026-12-28T15:00:00Z");
	const log = ["a", "b", "c", "d"];
	const at = (time: string) =>
		eventsSoFar(log, { leftAt, returnsAt }, new Date(`2026-12-28T${time}Z`));
	expect(at("12:00:00")).toEqual([
		{ at: "2026-12-28T12:00:00.000Z", text: "a" },
	]);
	expect(at("14:59:59").map(({ text }) => text)).toEqual(["a", "b", "c"]);
	expect(at("15:00:00").at(-1)).toEqual({
		at: "2026-12-28T15:00:00.000Z",
		text: "d",
	});
});
