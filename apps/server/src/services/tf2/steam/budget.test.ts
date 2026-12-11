// The site's budget of Steam Web API calls: a minute window and a day window,
// the minute counted first so a refused call does not use up the day.
import { describe, expect, test } from "bun:test";

import {
	createMemoryBudget,
	createSteamBudget,
	DEFAULT_DAILY_BUDGET,
	DEFAULT_MINUTE_BUDGET,
	STEAM_DAILY_CALL_LIMIT,
} from "./budget";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

function clock(start = 1_700_000_000_000) {
	let now = start;
	return {
		advance: (ms: number) => {
			now += ms;
		},
		now: () => now,
	};
}

describe("the Steam call budget", () => {
	test("the defaults stay well under Steam's own daily limit", () => {
		expect(DEFAULT_DAILY_BUDGET).toBeLessThanOrEqual(
			STEAM_DAILY_CALL_LIMIT / 2
		);
		expect(DEFAULT_MINUTE_BUDGET * 60 * 24).toBeGreaterThan(
			DEFAULT_DAILY_BUDGET
		);
	});

	test("allows perMinute calls, then says when the minute ends", async () => {
		const time = clock();
		const budget = createMemoryBudget({
			now: time.now,
			perDay: 100,
			perMinute: 2,
		});
		expect(await budget.take()).toBeNull();
		expect(await budget.take()).toBeNull();
		const wait = await budget.take();
		expect(wait).toBeInstanceOf(Date);
		expect(wait?.getTime()).toBe(time.now() + MINUTE_MS);
		time.advance(MINUTE_MS);
		expect(await budget.take()).toBeNull();
	});

	test("allows perDay calls a day, whatever the minutes", async () => {
		const time = clock();
		const start = time.now();
		const budget = createMemoryBudget({
			now: time.now,
			perDay: 3,
			perMinute: 2,
		});
		expect(await budget.take()).toBeNull();
		expect(await budget.take()).toBeNull();
		time.advance(MINUTE_MS);
		expect(await budget.take()).toBeNull();
		const wait = await budget.take();
		expect(wait?.getTime()).toBe(start + DAY_MS);
		time.advance(DAY_MS);
		expect(await budget.take()).toBeNull();
	});

	test("a call the minute refuses is not counted against the day", async () => {
		const time = clock();
		const budget = createMemoryBudget({
			now: time.now,
			perDay: 2,
			perMinute: 1,
		});
		expect(await budget.take()).toBeNull();
		// Refused by the minute, five times over.
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one call after another, like the reads
			expect(await budget.take()).not.toBeNull();
		}
		time.advance(MINUTE_MS);
		expect(await budget.take()).toBeNull();
	});

	test("counts the minute first and the day only when the minute has room", async () => {
		const hits: string[] = [];
		const counts = new Map<string, number>();
		const budget = createSteamBudget({
			hit: (key, windowMs) => {
				hits.push(key);
				const count = (counts.get(key) ?? 0) + 1;
				counts.set(key, count);
				return { count, resetAt: windowMs };
			},
			perDay: 10,
			perMinute: 1,
		});
		expect(await budget.take()).toBeNull();
		expect(await budget.take()).toEqual(new Date(MINUTE_MS));
		expect(hits).toEqual([
			"tf2.steam.budget.minute",
			"tf2.steam.budget.day",
			"tf2.steam.budget.minute",
		]);
	});

	test("waits for a shared (async) counter such as MongoDB's", async () => {
		let count = 0;
		const budget = createSteamBudget({
			hit: async () => {
				await Promise.resolve();
				count += 1;
				return { count, resetAt: 42 };
			},
			perDay: 100,
			perMinute: 1,
		});
		expect(await budget.take()).toBeNull();
		expect(await budget.take()).toEqual(new Date(42));
	});
});
