// Season Flair rewards are earned with season contracts, never given on a
// request: the unlock is written only by grantSeasonContractRewards (called by
// the contract turn-in), once, after the season's number of turn-ins, only for
// contracts of that season, only while it is open, only from the player's own
// rewarded runs. GET /api/flair/mine reads the progress and writes nothing.
import { describe, expect, setSystemTime, test } from "bun:test";
import { CHRISTMAS_2026 } from "@hype/contracts/flair-catalog";
import type { mongoose } from "@hype/db";
import { ContractModel, ContractRunModel, FlairUnlockModel } from "@hype/db";

import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { runEventTransaction } from "../game/core/tx";
import { getMyFlair } from "./flair";
import { grantSeasonContractRewards, seasonContractsDone } from "./season";

setupTestDb("flair-season");

type Id = mongoose.Types.ObjectId;

const SANTA = "hat-santa-2026";
const NEED = CHRISTMAS_2026.contracts;
const BEFORE = new Date(CHRISTMAS_2026.from - 1);
const DURING = new Date(Date.UTC(2026, 11, 20, 12));
const LAST = new Date(CHRISTMAS_2026.until - 1);
const AFTER = new Date(CHRISTMAS_2026.until);

async function player() {
	const userId = (await makeUser()) as Id;
	const steamId = (await profileOf(userId))?.steamId ?? "";
	return { steamId, userId };
}

async function contract(season?: string): Promise<Id> {
	const doc = await ContractModel.create({
		name: season ? "Naughty List" : "Plain job",
		...(season ? { season } : {}),
	});
	return doc._id as Id;
}

/** What the turn-in does: mark one run rewarded, then call the grant. */
async function turnIn(
	who: { steamId: string; userId: Id },
	contractId: Id,
	at: Date,
	status: "rewarded" | "complete" | "abandoned" = "rewarded"
): Promise<string[]> {
	await ContractRunModel.create({
		contractId,
		rewardedAt: status === "rewarded" ? at : undefined,
		status,
		steamId: who.steamId,
		userId: who.userId,
	});
	return grantSeasonContractRewards({
		at,
		contractId,
		steamId: who.steamId,
		userId: who.userId,
	});
}

const unlocks = (steamId: string) =>
	FlairUnlockModel.find({ steamId }).lean<
		{ itemId: string; source?: string }[]
	>();

describe("season contract rewards", () => {
	test("the hat is given at the turn-in that reaches the goal, once", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 1; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			expect(await turnIn(p, festive, DURING)).toEqual([]);
		}
		expect(await unlocks(p.steamId)).toHaveLength(0);
		expect(await turnIn(p, festive, DURING)).toEqual([SANTA]);
		expect(await turnIn(p, festive, LAST)).toEqual([]);
		const rows = await unlocks(p.steamId);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ itemId: SANTA, source: "contract" });
	});

	test("other contracts and other seasons do not count", async () => {
		const p = await player();
		const plain = await contract();
		const other = await contract("easter-2027");
		for (let i = 0; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			await turnIn(p, plain, DURING);
			await turnIn(p, other, DURING);
		}
		expect(await seasonContractsDone(p.userId, CHRISTMAS_2026)).toBe(0);
		expect(await unlocks(p.steamId)).toHaveLength(0);
	});

	test("only turn-ins inside the season count, and nothing is given after it", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 0; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			await turnIn(p, festive, BEFORE);
		}
		expect(await seasonContractsDone(p.userId, CHRISTMAS_2026)).toBe(0);
		expect(await unlocks(p.steamId)).toHaveLength(0);

		const late = await player();
		for (let i = 0; i < NEED - 1; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			await turnIn(late, festive, DURING);
		}
		// The goal would be met, but the season is over.
		expect(await turnIn(late, festive, AFTER)).toEqual([]);
		expect(await unlocks(late.steamId)).toHaveLength(0);
	});

	test("runs that were not turned in do not count", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 0; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one run at a time
			await turnIn(p, festive, DURING, i % 2 ? "complete" : "abandoned");
		}
		expect(await seasonContractsDone(p.userId, CHRISTMAS_2026)).toBe(0);
		expect(await unlocks(p.steamId)).toHaveLength(0);
	});

	test("another player's turn-ins do not count toward yours", async () => {
		const a = await player();
		const b = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 0; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			await turnIn(a, festive, DURING);
		}
		expect(await turnIn(b, festive, DURING)).toEqual([]);
		expect(await unlocks(a.steamId)).toHaveLength(1);
		expect(await unlocks(b.steamId)).toHaveLength(0);
	});

	test("the final turn-ins at the same moment end with one unlock", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 0; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: seed rows
			await ContractRunModel.create({
				contractId: festive,
				rewardedAt: DURING,
				status: "rewarded",
				userId: p.userId,
			});
		}
		const grant = () =>
			grantSeasonContractRewards({
				at: DURING,
				contractId: festive,
				steamId: p.steamId,
				userId: p.userId,
			});
		const results = await Promise.allSettled([grant(), grant(), grant()]);
		expect(await unlocks(p.steamId)).toHaveLength(1);
		const given = results
			.filter((r) => r.status === "fulfilled")
			.flatMap((r) => (r as PromiseFulfilledResult<string[]>).value);
		expect(given.length).toBeLessThanOrEqual(1);
	});

	test("the fourth and fifth turn-in in two transactions at once still give the hat", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 0; i < NEED - 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			await turnIn(p, festive, DURING);
		}
		const runs = await ContractRunModel.create([
			{ contractId: festive, status: "complete", userId: p.userId },
			{ contractId: festive, status: "complete", userId: p.userId },
		]);
		// What applyTurnIn does, each in its own event transaction.
		const inTransaction = (runId: Id) =>
			runEventTransaction(async (session) => {
				await ContractRunModel.updateOne(
					{ _id: runId, status: "complete" },
					{ $set: { rewardedAt: DURING, status: "rewarded" } },
					{ session }
				);
				return grantSeasonContractRewards({
					at: DURING,
					contractId: festive,
					session,
					steamId: p.steamId,
					userId: p.userId,
				});
			});
		const results = await Promise.all(
			runs.map((r) => inTransaction(r._id as Id))
		);
		expect(results.flatMap((r) => r.value)).toEqual([SANTA]);
		expect(await seasonContractsDone(p.userId, CHRISTMAS_2026)).toBe(NEED);
		expect(await unlocks(p.steamId)).toHaveLength(1);
	});

	test("an empty SteamID gets nothing", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		for (let i = 0; i < NEED; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: turn-ins happen one after another
			await turnIn({ steamId: "", userId: p.userId }, festive, DURING);
		}
		expect(await unlocks("")).toHaveLength(0);
	});
});

describe("progress on GET /mine", () => {
	test("in the season it counts the player's turn-ins and writes nothing", async () => {
		const p = await player();
		const festive = await contract(CHRISTMAS_2026.id);
		await turnIn(p, festive, DURING);
		await turnIn(p, festive, DURING);
		setSystemTime(DURING);
		const mine = await getMyFlair(p.steamId);
		setSystemTime();
		expect(mine.seasonProgress).toEqual([
			{ done: 2, itemId: SANTA, need: NEED, open: true },
		]);
		// The season item is never given here. The two turn-ins are finished
		// contracts, so the earned contract item (./earn.ts, "name-glow" for
		// one contract) is: opening the flair gives earned items whose goal is met.
		expect(mine.owned).not.toContain(SANTA);
		const written = (await unlocks(p.steamId)).map((u) => u.itemId);
		expect(written).not.toContain(SANTA);
		expect(written).toEqual(mine.owned);
	});

	test("it says so while no contract of the season is on offer", async () => {
		const p = await player();
		// Earlier tests in this file leave festive contracts behind.
		await ContractModel.deleteMany({ season: CHRISTMAS_2026.id });
		setSystemTime(DURING);
		const none = (await getMyFlair(p.steamId)).seasonProgress;
		const off = await ContractModel.create({
			enabled: false,
			name: "Coal Delivery",
			season: CHRISTMAS_2026.id,
		});
		const disabled = (await getMyFlair(p.steamId)).seasonProgress;
		await ContractModel.updateOne(
			{ _id: off._id },
			{ $set: { enabled: true } }
		);
		const on = (await getMyFlair(p.steamId)).seasonProgress;
		setSystemTime();
		expect(none[0]?.open).toBe(false);
		expect(disabled[0]?.open).toBe(false);
		expect(on[0]?.open).toBe(true);
	});

	test("outside the season there is no progress to show", async () => {
		const p = await player();
		for (const now of [BEFORE, AFTER]) {
			setSystemTime(now);
			// biome-ignore lint/performance/noAwaitInLoops: one date at a time
			expect((await getMyFlair(p.steamId)).seasonProgress).toEqual([]);
		}
		setSystemTime();
	});
});
