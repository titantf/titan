// Fort Fortune's map reward against a real replica set: XP and credits once
// per map, the credits only inside the weekly cap Titan Farm uses (one
// FarmWeek row counts both games), and a farm harvest and a finished map at
// the same moment never pass that cap.
import { beforeEach, describe, expect, test } from "bun:test";
import { FARM_RULES, farmCrop } from "@hype/contracts/farm-catalog";
import { fortuneMap } from "@hype/contracts/fortune-catalog";
import { fortuneMapCredits, fortuneMapXp } from "@hype/contracts/fortune-rules";
import { FarmWeekModel } from "@hype/db";

import { profileOf, setupTestDb } from "../commerce/test-helpers";
import { getFarm, harvestFarm } from "../farm/farm";
import {
	creditsOf,
	opts as farmOpts,
	ledger,
	ripe,
} from "../farm/test-helpers";
import { buildFortune } from "./fortune";
import type { Player } from "./test-helpers";
import {
	built,
	onlyCodes,
	opts,
	player,
	race,
	resetFortune,
	setBoard,
	T0,
} from "./test-helpers";

setupTestDb("fortune-reward");
beforeEach(resetFortune);

const CAP = FARM_RULES.weeklyCapCents;
/** The UTC week of T0: Monday 30 Nov 2026. */
const WEEK = "2026-11-30";

const paidBefore = (p: Player, paidCents: number) =>
	FarmWeekModel.create({ paidCents, userId: p.userId, week: WEEK });

async function paidOf(p: Player): Promise<number> {
	const filter = { userId: p.userId, week: WEEK };
	const row = await FarmWeekModel.findOne(filter).lean();
	return row?.paidCents ?? 0;
}

/** A board one build away from finishing the map at `mapIndex`; returns that build's landmark. */
async function almostDone(p: Player, mapIndex = 0): Promise<string> {
	await setBoard(p, {
		coins: 1_000_000,
		landmarks: built(3, 3, 3, 3, 2),
		mapIndex,
		mapsDone: mapIndex,
	});
	return fortuneMap(mapIndex).landmarks[4]?.id ?? "";
}

describe("the map reward", () => {
	test("pays the map's credits and XP once, counted on the farm's week", async () => {
		const p = await player();
		const last = await almostDone(p);
		const score = (await profileOf(p.userId))?.score ?? 0;
		const result = await buildFortune(p.id, last, opts(T0));
		expect(result.reward).toEqual({
			cappedCents: 0,
			creditsCents: fortuneMapCredits(0),
			xp: fortuneMapXp(0),
		});
		expect(await creditsOf(p.userId)).toBe(fortuneMapCredits(0));
		expect((await profileOf(p.userId))?.score).toBe(score + fortuneMapXp(0));
		const rows = await ledger(p.userId, "fortune.map_reward");
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			currency: "credits",
			delta: fortuneMapCredits(0),
			meta: { mapId: fortuneMap(0).id },
			refType: "FortuneBoard",
		});
		expect(await paidOf(p)).toBe(fortuneMapCredits(0));
		const farm = await getFarm(p.id, farmOpts(T0));
		expect(result.state.week).toEqual(farm.week);
	});

	test("stops exactly at the weekly cap, and the farm then pays nothing", async () => {
		const p = await player();
		await paidBefore(p, CAP - 100);
		const first = await buildFortune(p.id, await almostDone(p), opts(T0));
		expect(first.reward).toEqual({
			cappedCents: fortuneMapCredits(0) - 100,
			creditsCents: 100,
			xp: fortuneMapXp(0),
		});
		expect(first.state.week.paidCents).toBe(CAP);
		expect(await paidOf(p)).toBe(CAP);
		expect(await creditsOf(p.userId)).toBe(100);

		// The next map in the same week: XP only, no zero ledger row.
		const second = await buildFortune(p.id, await almostDone(p, 1), opts(T0));
		expect(second.reward).toEqual({
			cappedCents: fortuneMapCredits(1),
			creditsCents: 0,
			xp: fortuneMapXp(1),
		});
		expect(await ledger(p.userId, "fortune.map_reward")).toHaveLength(1);

		await ripe(p.userId, "squash");
		const harvest = await harvestFarm(p.id, farmOpts(T0));
		expect(harvest.harvest.creditsCents).toBe(0);
		expect(await paidOf(p)).toBe(CAP);
		expect(await creditsOf(p.userId)).toBe(100);
	});

	test("a farm harvest and a finished map at once never pass the cap", async () => {
		const players = await Promise.all([player(), player(), player()]);
		const maps = await Promise.all(
			players.map(async (p) => {
				await paidBefore(p, CAP - 100);
				await ripe(p.userId, "squash");
				return await almostDone(p);
			})
		);
		expect(farmCrop("squash").creditsCents).toBeGreaterThan(100);
		const { codes, ok } = await race<unknown>(players.length * 2, (i) => {
			const p = players[Math.floor(i / 2)] as Player;
			const map = maps[Math.floor(i / 2)] ?? "";
			return i % 2 === 0
				? buildFortune(p.id, map, opts(T0))
				: harvestFarm(p.id, farmOpts(T0));
		});
		onlyCodes(codes, ["FORTUNE_BUSY", "FARM_BUSY"]);
		expect(ok).toBeGreaterThanOrEqual(players.length);
		for (const p of players) {
			// biome-ignore lint/performance/noAwaitInLoops: checks per player, in order
			const paid = await paidOf(p);
			// Any call that went through fills the last 100 exactly: never past it.
			expect([CAP - 100, CAP]).toContain(paid);
			// Every credit paid is on the counter, and nothing more.
			expect(await creditsOf(p.userId)).toBe(paid - (CAP - 100));
		}
	});
});
