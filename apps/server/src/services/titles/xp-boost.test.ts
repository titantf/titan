// The region owner's XP boost through the reward kernel: applied to a real
// XP award only while the title is held, on top of the other boosts, never
// more than the catalogue's number, and gone the moment staff revokes it.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { DailyTitleModel, ProfileModel, ServerLogModel } from "@hype/db";

import type { App } from "../../app";
import type { EventCtx } from "../game/core/registry";
import type { XpBoostInput } from "../game/core/rewards";
import { clearBoostCache } from "../game/economy/boosts";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import type { SimServer } from "../game/testing/sim";
import { createSimServer } from "../game/testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
/**
 * 20 XP of kills per award: far inside the plausibility cap of one session,
 * a whole number of XP under every other boost (they are multiples of 5%),
 * and too little to level anybody up (level-up rewards need seeded chests).
 */
const BASE_MILLI = 20_000;

let app: App;
let holders: typeof import("./holders");
let boost: typeof import("./xp-boost");
let revoke: typeof import("./revoke");
let periods: typeof import("./periods");

beforeAll(async () => {
	app = await setupGameTests(["DailyTitle"], { rewardPlugins: true });
	holders = await import("./holders");
	boost = await import("./xp-boost");
	revoke = await import("./revoke");
	periods = await import("./periods");
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	clearBoostCache();
	holders.clearTitleHolders();
});

const userIdOf = async (steamId: string) => {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile) {
		throw new Error(`no profile for ${steamId}`);
	}
	return profile.userId;
};

const scoreOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }).lean())?.score ?? 0;

/** Connect and flush so the players have a profile. */
async function joined(sim: SimServer, ...steamIds: string[]) {
	for (const id of steamIds) {
		sim.connect(id);
	}
	await sim.flush();
}

/** `steamId` owns a region this week (as the award job writes it). */
async function ownRegion(steamId: string, boostPct = 15, now = new Date()) {
	const period = periods.weekPeriod(periods.weekStartKey(now));
	const row = await DailyTitleModel.create({
		awardedAt: now,
		boostPct,
		day: period.key,
		endsAt: period.end,
		period: "week",
		startsAt: period.start,
		steamId,
		titleId: "region-owner:sea",
		userId: await userIdOf(steamId),
		value: 50_000,
	});
	holders.clearTitleHolders();
	return String(row._id);
}

const input = (
	userId: unknown,
	reason = "kill",
	receivedAt = new Date()
): XpBoostInput => ({
	baseMilliXp: 1000,
	ctx: { receivedAt } as EventCtx,
	reason,
	userId: userId as XpBoostInput["userId"],
});

/** The same base XP for both players, in one batch on one server. */
async function earn(sim: SimServer, milli: number) {
	const before = [await scoreOf(A), await scoreOf(B)] as const;
	sim.counter(A, "xp:kill", milli);
	sim.counter(B, "xp:kill", milli);
	sim.flushCounters(A);
	sim.flushCounters(B);
	await sim.flush();
	return {
		a: (await scoreOf(A)) - before[0],
		b: (await scoreOf(B)) - before[1],
	};
}

describe("the provider", () => {
	test("1.15 for the owner, 1 for everybody else and for rewards that are never boosted", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		await ownRegion(A);
		expect(await boost.regionOwnerXpBoost(input(await userIdOf(A)))).toBe(1.15);
		expect(await boost.regionOwnerXpBoost(input(await userIdOf(B)))).toBe(1);
		expect(
			await boost.regionOwnerXpBoost(input(await userIdOf(A), "loot:xpVial"))
		).toBe(1);
		expect(
			await boost.regionOwnerXpBoost(input(await userIdOf(A), "loot:faucet"))
		).toBe(1);
	});

	test("never more than the catalogue's 15%, whatever a stored row says", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		await ownRegion(A, 900);
		expect(await boost.regionOwnerXpBoost(input(await userIdOf(A)))).toBe(1.15);
	});

	test("ends with the week", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		await ownRegion(A);
		const userId = await userIdOf(A);
		const now = new Date();
		const { end } = periods.weekPeriod(periods.weekStartKey(now));
		const lastMoment = new Date(end.getTime() - 1);
		expect(
			await boost.regionOwnerXpBoost(input(userId, "kill", lastMoment))
		).toBe(1.15);
		expect(await boost.regionOwnerXpBoost(input(userId, "kill", end))).toBe(1);
	});
});

describe("a kernel XP award", () => {
	test("the owner earns 15% more than another player for the same play, on top of the other boosts", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);

		// Nobody holds a title: the same award for both.
		const plain = await earn(sim, BASE_MILLI);
		expect(plain.b).toBeGreaterThan(0);
		expect(plain.a).toBe(plain.b);

		await ownRegion(A);
		const boosted = await earn(sim, BASE_MILLI);
		// B's award already carries every other boost in force (twilight,
		// Friday, low player count...). A's is that times 1.15, within the
		// one XP that rounding milli-XP can move.
		expect(boosted.b).toBe(plain.b);
		expect(boosted.a).toBeGreaterThanOrEqual(Math.floor(boosted.b * 1.15) - 1);
		expect(boosted.a).toBeLessThanOrEqual(Math.ceil(boosted.b * 1.15) + 1);
		expect(boosted.a).toBeGreaterThan(boosted.b);
	});

	test("a staff revoke ends the boost at once and is logged", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		const rowId = await ownRegion(A);
		const held = await earn(sim, BASE_MILLI);
		expect(held.a).toBeGreaterThan(held.b);

		const staff = await userIdOf(B);
		const result = await revoke.revokeTitle(
			rowId,
			{ id: staff, name: "Admin", steamId: B },
			"XP farming with a bot"
		);
		expect(result).toEqual({
			id: rowId,
			revoked: true,
			titleId: "region-owner:sea",
		});
		// No waiting for the cache: the very next award is unboosted.
		const after = await earn(sim, BASE_MILLI);
		expect(Math.abs(after.a - after.b)).toBeLessThanOrEqual(1);
		expect(await holders.titleXpBoostPctOf(await userIdOf(A))).toBe(0);

		const row = await DailyTitleModel.findById(rowId).lean();
		expect(row?.revokedReason).toBe("XP farming with a bot");
		expect(String(row?.revokedById)).toBe(String(staff));
		// The row keeps the player and the number for the record.
		expect(row?.steamId).toBe(A);
		const log = await ServerLogModel.findOne({}).sort({ _id: -1 }).lean();
		expect(log?.message).toContain('took the title "SEA Owner"');
		expect(log?.message).toContain("Reason: XP farming with a bot");
		await expect(
			revoke.revokeTitle(rowId, { id: staff, name: "Admin" }, "again")
		).rejects.toMatchObject({ code: "TITLE_ALREADY_REVOKED", status: 409 });
	});
});
