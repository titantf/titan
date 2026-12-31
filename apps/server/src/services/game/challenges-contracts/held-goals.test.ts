// A counter batch that finishes goals while its server is over a value budget
// (#1945): it is held and counted later. The game must hear then what was
// completed and that the batch is settled, for every kind of contract that
// counts points: a campaign contract, a challenge card and a market contract.
import { beforeAll, expect, test } from "bun:test";
import {
	ContractModel,
	ContractOfferModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	GameServerModel,
	LawModuleModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import {
	type BatchResponse,
	CardsSectionSchema,
	COUNTERS_SETTLED_NOTICE,
	ContractsSectionSchema,
} from "@hype/game-contract";

import { replayHeldEvents } from "../core/budget-replay";
import { BUDGET_HOLD_HOURS } from "../core/budget-text";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	counters,
	credits,
	DAY,
	emit,
	join,
	result,
	resultOf,
	sectionOf,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();

beforeAll(async () => {
	await setupGameTests([
		"ChallengeCard",
		"ChallengeCardRating",
		"ChallengeCardRun",
	]);
}, 120_000);

const HOUR = 3_600_000;

const creditsLimit = (cents: number) =>
	GameServerModel.updateOne(
		{ _id: suite.sim.serverId },
		{ $set: { "budgets.creditsOutCents": cents } }
	);

/** The notices of the player's next revs answer. */
async function told(steamId: string) {
	const { notices = [] } = (await suite.sim.revs([steamId])) as {
		notices?: BatchResponse["notices"];
	};
	return notices;
}

/** A card of B that A plays; its counter key. */
async function playCard(): Promise<string> {
	await join(B);
	const card = { code: "kill", goal: 10, name: "Ten quick kills" };
	const made = await emit("cards.create", B, card, true);
	const { cardId } = resultOf<{ cardId: string }>(made.result);
	await emit("cards.start", A, { cardId }, true);
	const snap = await suite.sim.snapshot(A, { sections: ["cards"] });
	const [item] = CardsSectionSchema.parse(sectionOf(snap, "cards")).items;
	return `card:${item?.id}`;
}

/** A contract of five kills that A has accepted; its counter key. */
async function acceptContract(): Promise<string> {
	const kill = await LawModuleModel.findOne({ code: "kill" }).lean();
	const money = await StoreItemModel.findOne({ legacyId: 2301 }).lean();
	const contract = await ContractModel.create({
		description: "Clean up the streets",
		enabled: true,
		name: "Street Sweeper",
	});
	const contractId = contract._id;
	await GameContractMetaModel.create({
		author: "Saxton Hale",
		contractId,
		level: 1,
		scoreGoal: 0,
		timeLimitSeconds: 86_400,
	});
	await ContractTaskModel.create({
		contractId,
		description: "Kills",
		goal: 5,
		lawModuleId: kill?._id,
	});
	await GameContractRewardModel.create({
		contractId,
		itemId: money?._id,
		quantity: 20,
	});
	const offer = await ContractOfferModel.create({
		contractId,
		expiresAt: new Date(Date.now() + DAY),
		slot: 0,
		stockedAt: new Date(),
	});
	await emit("contracts.accept", A, { offerId: String(offer._id) }, true);
	const snap = await suite.sim.snapshot(A, { sections: ["contracts"] });
	const { active } = ContractsSectionSchema.parse(sectionOf(snap, "contracts"));
	return `contract:${active?.runId}:${active?.tasks[0]?.id}`;
}

test("a held batch that finishes every kind of contract tells the game when it counts", async () => {
	const userId = await join(A);
	const { u1 } = await seedChallenges(userId, A);
	const card = await playCard();
	const contract = await acceptContract();
	// The campaign contract pays 500 cents: no room for it on this server.
	await creditsLimit(400);
	const id = counters(A, {
		[`challenge:${u1}`]: 10,
		[card]: 10,
		[contract]: 5,
	});
	expect(await result(id)).toMatchObject({
		code: "BUDGET_HELD",
		status: "rejected",
	});
	expect((await UserChallengeModel.findById(u1).lean())?.progress).toBe(0);
	expect(await told(A)).toEqual([]);

	await creditsLimit(5000);
	expect(await replayHeldEvents()).toEqual({ applied: 1 });
	expect((await UserChallengeModel.findById(u1).lean())?.status).toBe(
		"completed"
	);
	expect(await credits(A)).toBe(500);

	const notices = await told(A);
	const kinds = notices.map((n) => n.kind);
	expect(kinds).toContain("challenges.completed");
	expect(kinds).toContain("cards.completed");
	expect(kinds).toContain("contracts.completed");
	// Last, so the game knows what is complete before it lets the points go.
	expect(notices.at(-1)).toEqual({
		data: { code: "", status: "applied" },
		eventId: id,
		kind: COUNTERS_SETTLED_NOTICE,
		steamId: A,
	});
	expect(new Set(notices.map((n) => n.eventId))).toEqual(new Set([id]));

	// Once: not in the next answer, and not by another run of the job.
	expect(await told(A)).toEqual([]);
	expect(await replayHeldEvents()).toEqual({});
	expect(await credits(A)).toBe(500);
});

test("a full snapshot lists the points still held, so they show after a map change", async () => {
	const userId = await join(A);
	const { u1 } = await seedChallenges(userId, A);
	const before = await suite.sim.snapshot(A);
	expect(before.body?.held).toEqual([]);

	await creditsLimit(400);
	const id = counters(A, { [`challenge:${u1}`]: 10 });
	expect((await result(id))?.code).toBe("BUDGET_HELD");
	const waiting = await suite.sim.snapshot(A);
	expect(waiting.body?.held).toEqual([
		{ counters: { [`challenge:${u1}`]: 10 }, eventId: id },
	]);
	expect(waiting.etag).not.toBe(before.etag);
	// Not in an answer about some sections, nor for a server without the player.
	const part = await suite.sim.snapshot(A, { sections: ["challenges"] });
	expect(part.body).not.toHaveProperty("held");
	const other = await createSimServer(suite.app);
	expect((await other.snapshot(A)).body).not.toHaveProperty("held");

	await creditsLimit(5000);
	expect(await replayHeldEvents()).toEqual({ applied: 1 });
	const after = await suite.sim.snapshot(A);
	expect(after.body?.held).toEqual([]);
});

test("a held batch that is given up tells the game that nothing was counted", async () => {
	const userId = await join(A);
	const { u1 } = await seedChallenges(userId, A);
	await creditsLimit(400);
	const id = counters(A, { [`challenge:${u1}`]: 10 });
	expect((await result(id))?.code).toBe("BUDGET_HELD");
	const late = new Date(Date.now() + (BUDGET_HOLD_HOURS + 1) * HOUR);
	expect(await replayHeldEvents(late)).toEqual({ gaveUp: 1 });
	expect(await told(A)).toEqual([
		{
			data: { code: "BUDGET_EXCEEDED", status: "rejected" },
			eventId: id,
			kind: COUNTERS_SETTLED_NOTICE,
			steamId: A,
		},
	]);
	expect(await credits(A)).toBe(0);
});
