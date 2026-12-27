// Player contracts through the real game event pipeline (SimServer): the
// job is offered and shown in game as is, accept gates (own job, alts under
// level or age, one run per player, the author payout limit), turn-in pays
// from escrow exactly once under duplicate and concurrent delivery, never
// through the reward kernel, and the money adds up in every end state.
// Player jobs are off by default; this suite tests them switched on.
import "./player-jobs-on.testing";
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	ContractOfferModel,
	ContractRunModel,
	LedgerEntryModel,
	type mongoose,
	NotificationModel,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
	TradeBanModel,
} from "@hype/db";
import {
	ContractOffersSchema,
	ContractsSectionSchema,
	type EventResult,
} from "@hype/game-contract";

import type { App } from "../../app";
import { giveTestTradeBan } from "../commerce/testing/trade-standing";
import { contractOffers } from "../game/challenges-contracts/contract-offers";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer, type SimServer } from "../game/testing/sim";
import { claimContract } from "../progression/hub/hub-actions";
import { boardContracts, heldContracts } from "../progression/hub/hub-runs";
import { createPlayerContract } from "./create";
import { takeBlockers } from "./game";
import { takeFromEscrow } from "./money";
import { approveContract } from "./review";
import {
	creditsOf,
	DAY,
	design,
	expectBalanced,
	qualify,
	STAFF,
	seedLaw,
} from "./test-helpers";

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;

const AUTHOR = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";

const KERNEL_TURN_IN = /contracts\.turnIn/;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"ContractOffer",
		"ContractRun",
		"ContractTask",
		"GameContractMeta",
		"LawModule",
		"PlayerContract",
		"PlayerContractAuthor",
		"PlayerContractPayout",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
});

async function join(steamId: string) {
	sim.connect(steamId, undefined, sim.now() - 15);
	// More than 2 sessions need a heartbeat to corroborate presence (§5.4).
	await sim.heartbeat();
	await sim.drain();
}

async function result(id: string): Promise<EventResult | undefined> {
	return (await sim.flush()).results.get(id);
}

async function emit(type: string, steamId: string, payload: object) {
	const row = sim.emit(type, steamId, payload as Record<string, unknown>, {
		immediate: true,
	});
	return {
		id: sim.eventId(row.seq),
		result: await result(sim.eventId(row.seq)),
	};
}

async function section(steamId: string) {
	const snap = await sim.snapshot(steamId, { sections: ["contracts"] });
	const sections = snap.body?.sections as Record<string, unknown> | undefined;
	return ContractsSectionSchema.parse(sections?.contracts).active;
}

/** A live job by AUTHOR ($20 x 3) with B (and C) qualified to take it. */
async function liveJob(over: Parameters<typeof design>[0] = {}) {
	await seedLaw();
	await join(AUTHOR);
	await join(B);
	await join(C);
	const authorId = await qualify({ steamId: AUTHOR }, { credits: 100_000 });
	const bId = await qualify({ steamId: B }, { level: 5, days: 7 });
	const cId = await qualify({ steamId: C }, { level: 5, days: 7 });
	const created = await createPlayerContract(String(authorId), design(over));
	await approveContract(created.contract.id, STAFF, "Looks fine");
	const pc = await PlayerContractModel.findById(created.contract.id).lean();
	if (!pc) {
		throw new Error("no contract");
	}
	return { authorId, bId, cId, pc };
}

async function acceptJob(steamId: string, contractId: Id) {
	const offer = await ContractOfferModel.findOne({ contractId }).lean();
	return await emit("contracts.accept", steamId, {
		contractId: String(contractId),
		offerId: String(offer?._id),
	});
}

/** Accept and finish every task of the job as `steamId`; returns the run id. */
async function completeJob(steamId: string, contractId: Id) {
	await acceptJob(steamId, contractId);
	const active = await section(steamId);
	const runId = active?.runId as string;
	for (const t of active?.tasks ?? []) {
		sim.counter(steamId, `contract:${runId}:${t.id}`, t.goal);
	}
	sim.flushCounters(steamId);
	const out = await sim.flush();
	const notices = out.responses.flatMap((r) => r.body?.notices ?? []);
	return { notices, runId };
}

describe("player contracts in game", () => {
	test("offered and shown: author, tasks that say who counts, filters, credits reward, level 0", async () => {
		const { pc } = await liveJob();
		const offers = ContractOffersSchema.parse(await contractOffers());
		const offer = offers.offers.find(
			(o) => o.contractId === String(pc.contractId)
		);
		expect(offer?.available).toBe(3);
		expect(offer?.author).toBe(pc.authorName);
		expect(pc.authorName.length).toBeGreaterThan(0);
		expect(offer?.level).toBe(0);
		expect((await acceptJob(B, pc.contractId)).result?.status).toBe("applied");
		const active = await section(B);
		expect(active?.name).toBe("Rocket Practice");
		expect(active?.description).toBe("Rocket practice for soldiers, see");
		expect(active?.timeLimit).toBe(24 * 3600);
		expect(active?.tasks.map((t) => [t.name, t.module, t.goal])).toEqual([
			["1. Kills as Soldier (real players)", "kill", 10],
			["2. Damage (real players)", "damage", 2000],
		]);
		expect(active?.tasks[0]?.filter?.self?.classes).toEqual(["soldier"]);
		expect(active?.tasks[0]?.filter?.target?.kind).toBe("human");
		expect(active?.rewards).toEqual([
			{
				itemId: null,
				kind: "credits",
				label: "20 Credits",
				name: "Credits",
				quality: "",
				quantity: 20,
			},
		]);
	});

	test("a task in order has no rule and counts nothing until the one before it is done", async () => {
		const task = { classes: [], gamemodes: [], maps: [], teams: [] };
		const { pc } = await liveJob({
			tasks: [
				{
					...task,
					code: "kill",
					goal: 2,
					pace: { count: 5, within: "life" },
				},
				{ ...task, after: true, code: "damage", goal: 2000 },
			],
		});
		await acceptJob(B, pc.contractId);
		const before = await section(B);
		const [first, second] = before?.tasks ?? [];
		expect(first?.filter?.streak).toEqual({ kind: "onelife", max: 4 });
		expect(second?.filter).toBeUndefined();
		const count = async (id: string | undefined, n: number) => {
			sim.counter(B, `contract:${before?.runId}:${id}`, n);
			sim.flushCounters(B);
			await sim.flush();
			return await section(B);
		};
		const early = await count(second?.id, 500);
		expect(early?.tasks.map((t) => t.progress)).toEqual([0, 0]);
		const opened = await count(first?.id, 2);
		expect(opened?.tasks.map((t) => t.progress)).toEqual([2, 0]);
		expect(opened?.tasks[1]?.filter).toBeDefined();
		const done = await count(second?.id, 2000);
		expect(done?.status).toBe("complete");
	});

	test("a contract is done without its bonus, and a stacked pace is a streak and a timer", async () => {
		const task = { classes: [], gamemodes: [], maps: [], teams: [] };
		const { pc } = await liveJob({
			tasks: [
				{ ...task, code: "kill", goal: 10 },
				{
					...task,
					bonus: true,
					code: "kill",
					goal: 2,
					pace: { count: 5, during: "life", within: "s60" },
				},
			],
		});
		await acceptJob(B, pc.contractId);
		const before = await section(B);
		expect(before?.tasks.map((t) => t.bonus === true)).toEqual([false, true]);
		expect(before?.tasks[1]?.name).toBe(
			"2. Bonus: 5 Kills in one life within 1 minute (real players)"
		);
		expect(before?.tasks[1]?.filter).toMatchObject({
			streak: { kind: "onelife", max: 4 },
			timer: { count: 4, seconds: 60 },
		});
		const count = async (id: string | undefined, n: number) => {
			sim.counter(B, `contract:${before?.runId}:${id}`, n);
			sim.flushCounters(B);
			await sim.flush();
			return await section(B);
		};
		const bonus = await count(before?.tasks[1]?.id, 1);
		expect(bonus?.tasks.map((t) => t.progress)).toEqual([0, 1]);
		expect(bonus?.status).not.toBe("complete");
		const done = await count(before?.tasks[0]?.id, 10);
		expect(done?.status).toBe("complete");
	});

	test("turn-in pays the reward from escrow once (duplicate and concurrent), no kernel grant, no completion notice", async () => {
		const { authorId, bId, pc } = await liveJob();
		const authorBefore = await creditsOf(authorId);
		const { notices, runId } = await completeJob(B, pc.contractId);
		expect(notices.map((n) => n.kind)).not.toContain("contracts.completed");
		expect((await section(B))?.status).toBe("complete");
		sim.emit("contracts.turnIn", B, { runId }, { immediate: true });
		const out = await sim.flush({ concurrent: 3 });
		expect(out.responses.map((r) => r.body?.results[0]?.status).sort()).toEqual(
			["applied", "duplicate", "duplicate"]
		);
		const again = await emit("contracts.turnIn", B, { runId });
		expect(again.result?.code).toBe("NOT_COMPLETE");
		sim.emit("contracts.turnIn", B, { runId }, { immediate: true });
		await sim.flush({ duplicate: true });
		expect(await creditsOf(bId)).toBe(2000);
		expect(await creditsOf(authorId)).toBe(authorBefore);
		expect(await PlayerContractPayoutModel.countDocuments()).toBe(1);
		expect(
			await LedgerEntryModel.countDocuments({ reason: KERNEL_TURN_IN })
		).toBe(0);
		// A player's contract pays no yellow gems: it could be made to farm them.
		expect(
			await LedgerEntryModel.countDocuments({ currency: "yellowgems" })
		).toBe(0);
		const after = await expectBalanced(pc._id);
		expect(after.escrowCents).toBe(4000);
		const note = await NotificationModel.findOne({
			recipientId: authorId,
			type: "player_contract.completed",
		}).lean();
		expect(note?.message).toContain("was paid $20.00 from its escrow");
	});

	test("the author can never take their own job (user id or steam id)", async () => {
		const { authorId, bId, pc } = await liveJob();
		const own = await acceptJob(AUTHOR, pc.contractId);
		expect(own.result?.code).toBe("OWN_CONTRACT");
		const bySteam = await takeBlockers(
			pc,
			{ steamId: AUTHOR, userId: bId },
			new Date()
		);
		expect(bySteam.code).toBe("OWN_CONTRACT");
		expect(String(authorId)).not.toBe(String(bId));
		expect(await ContractOfferModel.countDocuments()).toBe(3);
	});

	test("the hub board locks a job the accept refuses and drops it once it ends", async () => {
		const { authorId, bId, pc } = await liveJob();
		const id = String(pc.contractId);
		const cardOf = async (userId: Id) => {
			const board = await boardContracts({ level: 5, userId }, new Date());
			return board.cards.find((c) => c.id === id);
		};
		expect(await cardOf(bId)).toMatchObject({
			lockedReason: null,
			// $20 from the author's pot: it has no reward rows of its own.
			rewards: [{ amount: 2000, kind: "credits" }],
			status: "offered",
		});
		expect(await cardOf(authorId)).toMatchObject({
			lockedReason: "You cannot take your own contract.",
			status: "locked",
		});
		expect((await acceptJob(B, pc.contractId)).result?.status).toBe("applied");
		expect((await cardOf(bId))?.lockedReason).toBe(
			"You already took this contract. Each player gets one run."
		);
		await PlayerContractModel.updateOne(
			{ _id: pc._id },
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		expect(await cardOf(bId)).toBeUndefined();
	});

	test("an author with a trade ban: nobody takes the job, a run held before is paid", async () => {
		const { authorId, bId, cId, pc } = await liveJob();
		const { runId } = await completeJob(C, pc.contractId);
		await giveTestTradeBan(authorId, AUTHOR);
		expect((await acceptJob(B, pc.contractId)).result?.code).toBe(
			"AUTHOR_BLOCKED"
		);
		const board = await boardContracts({ level: 5, userId: bId }, new Date());
		expect(
			board.cards.find((c) => c.id === String(pc.contractId))
		).toMatchObject({
			lockedReason: "The author of this contract cannot trade right now.",
			status: "locked",
		});
		const turnIn = await emit("contracts.turnIn", C, { runId });
		expect(turnIn.result?.status).toBe("applied");
		expect(await creditsOf(cId)).toBe(2000);
		await expectBalanced(pc._id);
	});

	test("a player with a trade ban takes no job, and is paid for a finished one after it", async () => {
		const { bId, cId, pc } = await liveJob();
		const { runId } = await completeJob(C, pc.contractId);
		await giveTestTradeBan(bId, B);
		await giveTestTradeBan(cId, C);
		expect((await acceptJob(B, pc.contractId)).result?.code).toBe(
			"NOT_ELIGIBLE"
		);
		const early = await emit("contracts.turnIn", C, { runId });
		expect(early.result?.code).toBe("TRADE_BANNED");
		expect(await creditsOf(cId)).toBe(0);
		await TradeBanModel.deleteMany({});
		const after = await emit("contracts.turnIn", C, { runId });
		expect(after.result?.status).toBe("applied");
		expect(await creditsOf(cId)).toBe(2000);
		await expectBalanced(pc._id);
	});

	test("alts under the level or account age are refused", async () => {
		const { pc } = await liveJob();
		await qualify({ steamId: B }, { level: 4, days: 30 });
		const low = await acceptJob(B, pc.contractId);
		expect(low.result?.code).toBe("NOT_ELIGIBLE");
		await qualify({ steamId: C }, { level: 30, days: 6 });
		const young = await acceptJob(C, pc.contractId);
		expect(young.result?.code).toBe("NOT_ELIGIBLE");
		expect(await ContractRunModel.countDocuments()).toBe(0);
		expect(await ContractOfferModel.countDocuments()).toBe(3);
	});

	test("one run per player per job; an abandoned run gives its slot back", async () => {
		const { pc } = await liveJob();
		await ProfileModel.updateOne(
			{ steamId: B },
			{ $set: { credits: 100_000 } }
		);
		await acceptJob(B, pc.contractId);
		expect(await ContractOfferModel.countDocuments()).toBe(2);
		const runId = (await section(B))?.runId as string;
		const abandon = await emit("contracts.abandon", B, { runId });
		expect(abandon.result?.status).toBe("applied");
		expect(await ContractOfferModel.countDocuments()).toBe(3);
		const second = await acceptJob(B, pc.contractId);
		expect(second.result?.code).toBe("ALREADY_TAKEN");
		await expectBalanced(pc._id);
	});

	test("a 4th payout from one author in 7 days is refused at accept and at turn-in", async () => {
		const { authorId, bId, cId, pc } = await liveJob();
		const { runId } = await completeJob(C, pc.contractId);
		const past = (n: number) => ({
			authorId,
			cents: 100,
			completerId: n === 0 ? bId : cId,
			completerSteamId: n === 0 ? B : C,
			paidAt: new Date(Date.now() - DAY),
			playerContractId: new PlayerContractModel()._id,
			runId: new ContractRunModel()._id,
		});
		await PlayerContractPayoutModel.insertMany([past(0), past(0), past(0)]);
		expect((await acceptJob(B, pc.contractId)).result?.code).toBe(
			"AUTHOR_PAYOUT_LIMIT"
		);
		// C finished before reaching the limit; it is reached before the turn-in.
		await PlayerContractPayoutModel.insertMany([past(1), past(1), past(1)]);
		const turnIn = await emit("contracts.turnIn", C, { runId });
		expect(turnIn.result?.status).toBe("applied");
		const paid = turnIn.result?.result as { skipped: string[] } | undefined;
		expect(paid?.skipped[0]).toContain("payout limit");
		expect(await creditsOf(cId)).toBe(0);
		const after = await expectBalanced(pc._id);
		expect(after.escrowCents).toBe(6000);
		expect(await ContractOfferModel.countDocuments()).toBe(3);
	});

	test("a run finished after its time limit is not paid", async () => {
		const { bId, pc } = await liveJob({ runLimitHours: 1 });
		await acceptJob(B, pc.contractId);
		const active = await section(B);
		await ContractRunModel.updateOne(
			{ _id: active?.runId },
			{ $set: { acceptedAt: new Date(Date.now() - 2 * 3_600_000) } }
		);
		for (const t of active?.tasks ?? []) {
			sim.counter(B, `contract:${active?.runId}:${t.id}`, t.goal);
		}
		sim.flushCounters(B);
		await sim.flush();
		const runId = String(active?.runId);
		const { cards } = await heldContracts(bId, new Date());
		expect(cards.find((c) => c.id === runId)).toMatchObject({
			lateUnpaid: true,
			status: "complete",
		});
		// The website is told why the claim paid nothing.
		expect(await claimContract(String(bId), runId)).toMatchObject({
			rewards: [],
			unpaid: "Finished after the time limit: not paid.",
		});
		expect(await creditsOf(bId)).toBe(0);
		await expectBalanced(pc._id);
	});

	test("the escrow never goes below zero", async () => {
		const { pc } = await liveJob();
		expect(
			await takeFromEscrow(
				pc._id,
				6001,
				{ paidCents: 6001 },
				undefined as never
			)
		).toBe(false);
		expect(
			await takeFromEscrow(
				pc._id,
				6000,
				{ paidCents: 6000 },
				undefined as never
			)
		).toBe(true);
		expect(
			await takeFromEscrow(pc._id, 1, { paidCents: 1 }, undefined as never)
		).toBe(false);
		const after = await PlayerContractModel.findById(pc._id).lean();
		expect(after?.escrowCents).toBe(0);
	});
});
