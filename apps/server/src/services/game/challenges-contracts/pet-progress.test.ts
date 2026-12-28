// The contracts perk of a worn pet (#1608): the same play fills a contract
// faster, after the cap of an event and never past the goal, and not while AFK.
//
// Run: bun test src/services/game/challenges-contracts/pet-progress.test.ts
import { beforeAll, describe, expect, test } from "bun:test";
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	GameContractMetaModel,
} from "@hype/db";

import { onePerk, playedAt, wearPet } from "../economy/pet.fixtures";
import { setupGameTests } from "../testing/setup";
import {
	A,
	B,
	counters,
	DAY,
	emit,
	type Id,
	join,
	result,
	seedModules,
	setupSuite,
} from "./challenges-contracts.fixtures";

setupSuite();

beforeAll(async () => {
	await setupGameTests(["LoadoutSlot"]);
}, 120_000);

const GOAL = 1_000_000;
/** More than one event may count, so both players get the cap. */
const OVER_CAP = 900_000;

/** A contract for damage with one offer for each of two players. */
async function seedOffers(goal: number): Promise<[string, string]> {
	const modules = await seedModules();
	const contract = await ContractModel.create({
		description: "Clean up the streets",
		enabled: true,
		name: "Street Sweeper",
	});
	await GameContractMetaModel.create({
		author: "Saxton Hale",
		contractId: contract._id,
		level: 3,
		scoreGoal: 0,
		timeLimitSeconds: 86_400,
	});
	await ContractTaskModel.create({
		contractId: contract._id,
		description: "Damage",
		goal,
		lawModuleId: modules.damage,
	});
	const offers = await ContractOfferModel.insertMany(
		[0, 1].map((slot) => ({
			contractId: contract._id as Id,
			expiresAt: new Date(Date.now() + DAY + slot * 1000),
			slot,
			stockedAt: new Date(),
		}))
	);
	return [String(offers[0]?._id), String(offers[1]?._id)];
}

/** `steamId` takes the offer; the task of their run. */
async function accept(steamId: string, offerId: string) {
	const reply = await emit("contracts.accept", steamId, { offerId }, true);
	expect(reply.result?.status).toBe("applied");
	const run = reply.result?.result as { runId: string } | undefined;
	const runId = String(run?.runId);
	const task = await ContractTaskModel.findOne({ runId }).lean();
	return { runId, steamId, taskId: String(task?._id) };
}

/** Report `damage` for a run; the progress it has then. */
async function work(run: Awaited<ReturnType<typeof accept>>, damage: number) {
	const key = `contract:${run.runId}:${run.taskId}`;
	await result(counters(run.steamId, { [key]: damage }));
	const task = await ContractTaskModel.findById(run.taskId).lean();
	return task?.progress ?? 0;
}

describe("a run over the end of a week (#4069)", () => {
	test("keeps what it was worth when the first points of a week come", async () => {
		await join(A);
		const [offer] = await seedOffers(100);
		const run = await accept(A, offer);
		const markOf = async () =>
			(await ContractRunModel.findById(run.runId).lean())?.weekMark;
		expect(await work(run, 40)).toBe(40);
		expect(await markOf()).toBeUndefined();

		// Those points were made last week.
		await ContractRunModel.updateOne(
			{ _id: run.runId },
			{ $set: { lastProgressAt: new Date(Date.now() - 7 * DAY) } }
		);
		expect(await work(run, 10)).toBe(50);
		expect((await markOf())?.points).toBe(40);
		expect(await work(run, 10)).toBe(60);
		expect((await markOf())?.points).toBe(40);
	});
});

describe("the contracts perk", () => {
	test("adds 10 % after the cap", async () => {
		await join(A);
		await join(B);
		await wearPet(A, { genes: onePerk("contracts") });
		await playedAt(A, new Date());
		const [offerA, offerB] = await seedOffers(GOAL);
		const runA = await accept(A, offerA);
		const runB = await accept(B, offerB);
		const mine = await work(runA, OVER_CAP);
		const capped = await work(runB, OVER_CAP);
		expect(capped).toBeGreaterThan(100);
		expect(capped).toBeLessThan(OVER_CAP);
		const more = mine - capped;
		// The part below one point is a chance of one.
		expect(more).toBeGreaterThanOrEqual(Math.floor(capped / 10));
		expect(more).toBeLessThanOrEqual(Math.ceil(capped / 10));
	});

	test("adds nothing without a report of play, or with another perk", async () => {
		await join(A);
		await join(B);
		await wearPet(A, { genes: onePerk("contracts") });
		await wearPet(B, { genes: onePerk("xp") });
		await playedAt(B, new Date());
		const [offerA, offerB] = await seedOffers(GOAL);
		const runA = await accept(A, offerA);
		const runB = await accept(B, offerB);
		const afk = await work(runA, OVER_CAP);
		expect(afk).toBeGreaterThan(100);
		expect(await work(runB, OVER_CAP)).toBe(afk);
	});

	test("stops at the goal", async () => {
		await join(A);
		await wearPet(A, { genes: onePerk("contracts") });
		await playedAt(A, new Date());
		const [offerA] = await seedOffers(100);
		expect(await work(await accept(A, offerA), 100)).toBe(100);
	});
});
