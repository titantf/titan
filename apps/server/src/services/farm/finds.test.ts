// Found seeds from play time: one roll per 30 minutes of active play, at most
// 3 found seeds per UTC day, nothing banked past the day's last find.
import { describe, expect, test } from "bun:test";
import { FARM_RULES } from "@hype/contracts/farm-catalog";
import type { mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { setupTestDb } from "../commerce/test-helpers";
import { addPlaySeconds } from "./finds";
import type { FarmRng } from "./rolls";
import { at, DAY_MS, LUCKY, player, plotOf, T0, UNLUCKY } from "./test-helpers";

setupTestDb("farm-finds");

const ROLL = FARM_RULES.playRollSeconds;

const play = (
	userId: mongoose.Types.ObjectId,
	seconds: number,
	now = T0,
	rng: FarmRng = LUCKY
) =>
	withTransaction((session) =>
		addPlaySeconds({ now, rng, session, source: "game" }, userId, seconds)
	);

describe("found seeds from play time", () => {
	test("each 30 minutes of active play is one roll", async () => {
		const p = await player();
		expect(await play(p.userId, ROLL - 1)).toEqual([]);
		expect((await plotOf(p.userId))?.playSeconds).toBe(ROLL - 1);
		expect(await play(p.userId, 1)).toEqual(["squash"]);
		const plot = await plotOf(p.userId);
		expect(plot?.playSeconds).toBe(0);
		expect(plot?.seeds).toMatchObject({ squash: 2 });
		expect(plot?.findCount).toBe(1);
	});

	test("a miss uses the roll and finds nothing", async () => {
		const p = await player();
		expect(await play(p.userId, ROLL, T0, UNLUCKY)).toEqual([]);
		const plot = await plotOf(p.userId);
		expect(plot?.playSeconds).toBe(0);
		expect(plot?.findCount).toBe(0);
	});

	test("at most 3 found seeds a UTC day, nothing banked after, new day resets", async () => {
		const p = await player();
		const found = await play(p.userId, 10 * ROLL);
		expect(found).toHaveLength(FARM_RULES.playFindsPerDay);
		expect((await plotOf(p.userId))?.playSeconds).toBe(0);
		expect(await play(p.userId, 5 * ROLL, at(60_000))).toEqual([]);
		const plot = await plotOf(p.userId);
		expect(plot?.findCount).toBe(3);
		expect(plot?.playSeconds).toBe(0);
		expect(plot?.seeds).toMatchObject({ squash: 1 + 3 });
		expect(await play(p.userId, ROLL, at(DAY_MS))).toHaveLength(1);
	});

	test("zero, negative or broken seconds change nothing", async () => {
		const p = await player();
		for (const s of [0, -100, Number.NaN]) {
			// biome-ignore lint/performance/noAwaitInLoops: each call sees the counter the last one left
			expect(await play(p.userId, s)).toEqual([]);
		}
		expect(await plotOf(p.userId)).toBeNull();
	});
});
