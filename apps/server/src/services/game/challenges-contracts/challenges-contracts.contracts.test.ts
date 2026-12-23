// challenges-contracts domain suite, contracts part: accept, progress,
// complete, abandon, overdue sweep and the contract read endpoints. Shared
// setup in challenges-contracts.fixtures.ts.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_challenges-contracts?replicaSet=rs0 \
//      bun test src/services/game/challenges-contracts
import { describe, expect, setSystemTime, spyOn, test } from "bun:test";
import { CHRISTMAS_2026 } from "@hype/contracts/flair-catalog";

import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	FlairUnlockModel,
	GameContractMetaModel,
	GameContractRewardModel,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import {
	ContractOfferDetailSchema,
	ContractOffersSchema,
	ContractsSectionSchema,
	contractAbandonFeeCents,
	contractOverdueFeeCents,
} from "@hype/game-contract";

import { takeContract } from "../../progression/hub/hub-actions";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	counters,
	credits,
	DAY,
	dataOf,
	emit,
	items,
	join,
	result,
	resultOf,
	sectionOf,
	seedModules,
	seedStore,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import { sweepOverdueContracts } from "./contract-sweep";

setupSuite();

/* -------------------------------- contracts -------------------------------- */

async function seedContract(
	options: { scoreGoal?: number; offers?: number } = {}
) {
	const store = await seedStore();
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
		scoreGoal: options.scoreGoal ?? 0,
		timeLimitSeconds: 86_400,
	});
	await ContractTaskModel.insertMany([
		{
			contractId: contract._id,
			description: "Kills",
			goal: 5,
			lawModuleId: modules.kill,
		},
		{
			contractId: contract._id,
			description: "Damage",
			goal: 500,
			lawModuleId: modules.damage,
		},
	]);
	await GameContractRewardModel.insertMany([
		{ contractId: contract._id, itemId: store.get(2301), quantity: 20 },
		{ contractId: contract._id, itemId: store.get(2302), quantity: 2 },
		{ contractId: contract._id, itemId: store.get(5000), quantity: 2 },
	]);
	const offers = await ContractOfferModel.insertMany(
		Array.from({ length: options.offers ?? 2 }, (_, slot) => ({
			contractId: contract._id,
			expiresAt: new Date(Date.now() + DAY + slot * 1000),
			slot,
			stockedAt: new Date(),
		}))
	);
	return {
		contractId: String(contract._id),
		offerIds: offers.map((o) => String(o._id)),
	};
}

async function accept(steamId: string, offerId: string, contractId?: string) {
	return await emit("contracts.accept", steamId, { contractId, offerId }, true);
}

async function activeSection(steamId: string) {
	const snap = await suite.sim.snapshot(steamId, { sections: ["contracts"] });
	return ContractsSectionSchema.parse(sectionOf(snap, "contracts")).active;
}

describe("contracts", () => {
	test("accept consumes the offer, creates the run, one active contract", async () => {
		await join(A);
		const { contractId, offerIds } = await seedContract();
		const row = suite.sim.emit(
			"contracts.accept",
			A,
			{ offerId: offerIds[0] },
			{ immediate: true }
		);
		const out = await suite.sim.flush({ concurrent: 3 });
		expect(out.responses.map((r) => r.body?.results[0]?.status).sort()).toEqual(
			["applied", "duplicate", "duplicate"]
		);
		const res = out.results.get(suite.sim.eventId(row.seq));
		expect(resultOf<{ level: number }>(res).level).toBe(3);
		expect(await ContractOfferModel.countDocuments()).toBe(1);
		expect(await ContractRunModel.countDocuments()).toBe(1);
		expect(
			await ContractTaskModel.countDocuments({ runId: { $ne: null } })
		).toBe(2);
		const active = await activeSection(A);
		expect(active?.name).toBe("Street Sweeper");
		expect(active?.author).toBe("Saxton Hale");
		expect(active?.tasks.map((t) => t.name)).toEqual(["Damage", "Kills"]);
		expect(active?.tasks[1]?.module).toBe("kill");
		expect(active?.rewards.map((r) => r.kind).sort()).toEqual([
			"credits",
			"item",
			"xp",
		]);
		const second = await accept(A, offerIds[1] as string);
		expect(second.result?.code).toBe("ALREADY_ACTIVE");
		expect(await ContractOfferModel.countDocuments()).toBe(1);
		expect(contractId).toBeTruthy();
	});

	test("a website take reaches the game with its tasks and rules, now and at the next join (#1501)", async () => {
		const userId = await join(A);
		const { contractId } = await seedContract();
		expect(await activeSection(A)).toBeNull();
		const taken = await takeContract(String(userId), contractId);

		const check = async () => {
			// The full snapshot, as the plugin fetches it when a player joins.
			const snap = await suite.sim.snapshot(A);
			expect(snap.status).toBe(200);
			const raw = sectionOf(snap, "contracts");
			const { active } = ContractsSectionSchema.parse(raw);
			expect(active?.runId).toBe(taken.runId);
			expect(active?.tasks.map((t) => t.module)).toEqual(["damage", "kill"]);
			for (const task of active?.tasks ?? []) {
				expect(task.filter).toBeTruthy();
			}
			return active;
		};
		// Taken while the player is in game.
		const active = await check();
		counters(A, { [`contract:${taken.runId}:${active?.tasks[1]?.id}`]: 3 });
		await suite.sim.flush();

		// Carried over by a join, with the saved progress.
		suite.sim.disconnect(A);
		await suite.sim.drain();
		await join(A);
		expect((await check())?.tasks[1]?.progress).toBe(3);
	});

	test("a taken offer falls back to another offer of the contract", async () => {
		await join(A);
		await join(B);
		const { contractId, offerIds } = await seedContract({ offers: 2 });
		expect((await accept(A, offerIds[0] as string)).result?.status).toBe(
			"applied"
		);
		const b = await accept(B, offerIds[0] as string, contractId);
		expect(b.result?.status).toBe("applied");
		expect(await ContractOfferModel.countDocuments()).toBe(0);
		await ContractOfferModel.create({
			contractId,
			expiresAt: new Date(Date.now() - 1000),
			stockedAt: new Date(),
		});
		const late = await accept(A, offerIds[1] as string);
		expect(late.result?.code).toBe("ALREADY_ACTIVE");
	});

	test("task counters complete the run; turn-in rewards once", async () => {
		await join(A);
		const { offerIds } = await seedContract();
		await accept(A, offerIds[0] as string);
		const active = await activeSection(A);
		const [damage, kills] = active?.tasks ?? [];
		const runId = active?.runId as string;
		counters(A, { [`contract:${runId}:${kills?.id}`]: 3 });
		const step = await suite.sim.flush();
		expect(
			step.responses[0]?.body?.hot[A]?.["contracts.active.tasks.1.progress"]
		).toBe("3");
		counters(A, {
			[`contract:${runId}:${damage?.id}`]: 900,
			[`contract:${runId}:${kills?.id}`]: 2,
			[`contract:${runId}`]: 1,
		});
		const done = await suite.sim.flush({ duplicate: true });
		const notice = done.responses[0]?.body?.notices.find(
			(n) => n.kind === "contracts.completed"
		);
		expect(dataOf<{ onTime: boolean }>(notice).onTime).toBe(true);
		expect((await activeSection(A))?.status).toBe("complete");
		const premature = await emit("contracts.abandon", A, { runId }, true);
		expect(premature.result?.code).toBe("NOT_ACTIVE");

		const turnIn = suite.sim.emit(
			"contracts.turnIn",
			A,
			{ runId },
			{ immediate: true }
		);
		await suite.sim.flush({ dropResponse: true });
		const retried = await suite.sim.flush();
		expect(retried.results.get(suite.sim.eventId(turnIn.seq))?.status).toBe(
			"duplicate"
		);
		expect(await credits(A)).toBe(2000);
		expect(await items(A)).toBe(2);
		const xp = await ProfileModel.findOne({ steamId: A }, { score: 1 }).lean();
		expect(xp?.score).toBe(2);
		expect(await activeSection(A)).toBeNull();
		const again = await emit("contracts.turnIn", A, { runId }, true);
		expect(again.result?.code).toBe("NOT_COMPLETE");
	});

	test("counters on several tasks write them in one bulkWrite (#41)", async () => {
		await join(A);
		const { offerIds } = await seedContract();
		await accept(A, offerIds[0] as string);
		const active = await activeSection(A);
		const [damage, kills] = active?.tasks ?? [];
		const runId = active?.runId as string;
		const bulk = spyOn(ContractTaskModel, "bulkWrite");
		const single = spyOn(ContractTaskModel, "updateOne");
		counters(A, {
			[`contract:${runId}:${damage?.id}`]: 300,
			[`contract:${runId}:${kills?.id}`]: 2,
		});
		const step = await suite.sim.flush();
		expect(bulk).toHaveBeenCalledTimes(1);
		expect(bulk.mock.calls[0]?.[0]).toHaveLength(2);
		expect(single).not.toHaveBeenCalled();
		bulk.mockRestore();
		single.mockRestore();
		const hot = step.responses[0]?.body?.hot[A];
		expect(hot?.["contracts.active.tasks.0.progress"]).toBe("300");
		expect(hot?.["contracts.active.tasks.1.progress"]).toBe("2");
		const after = await activeSection(A);
		expect(after?.status).toBe("active");
		expect(after?.tasks.map((t) => t.progress)).toEqual([300, 2]);
	});

	test("turning in season contracts gives the season Flair item at the goal, through the game event", async () => {
		// The middle of the season, with a sim server started at that time.
		setSystemTime(new Date((CHRISTMAS_2026.from + CHRISTMAS_2026.until) / 2));
		try {
			suite.sim = await createSimServer(suite.app);
			const userId = await join(A);
			const { contractId, offerIds } = await seedContract({ scoreGoal: 20 });
			await ContractModel.updateOne(
				{ _id: contractId },
				{ $set: { season: CHRISTMAS_2026.id } }
			);
			// Two short of the goal before the two turn-ins below.
			await ContractRunModel.insertMany(
				Array.from({ length: CHRISTMAS_2026.contracts - 2 }, () => ({
					contractId,
					rewardedAt: new Date(),
					status: "rewarded",
					steamId: A,
					userId,
				}))
			);
			const owned = () => FlairUnlockModel.find({ steamId: A }).lean();
			const finishAndTurnIn = async (offerId: string) => {
				await accept(A, offerId);
				const active = await activeSection(A);
				const kills = active?.tasks.find((t) => t.name === "Kills");
				counters(A, { [`contract:${active?.runId}:${kills?.id}`]: 11 });
				await suite.sim.flush();
				// A finished contract that is not turned in gives nothing.
				const before = (await owned()).length;
				const turnIn = await emit(
					"contracts.turnIn",
					A,
					{ runId: active?.runId },
					true
				);
				expect(turnIn.result?.status).toBe("applied");
				return before;
			};
			expect(await finishAndTurnIn(offerIds[0] as string)).toBe(0);
			expect(await owned()).toHaveLength(0);
			expect(await finishAndTurnIn(offerIds[1] as string)).toBe(0);
			const rows = await owned();
			expect(rows).toHaveLength(1);
			expect(rows[0]).toMatchObject({
				itemId: "hat-santa-2026",
				source: "contract",
			});
		} finally {
			setSystemTime();
		}
	});

	test("score contracts: each hit adds the task CP", async () => {
		await join(A);
		const { offerIds } = await seedContract({ scoreGoal: 20 });
		await accept(A, offerIds[0] as string);
		const active = await activeSection(A);
		expect(active?.kind).toBe("score");
		const kills = active?.tasks.find((t) => t.name === "Kills");
		counters(A, { [`contract:${active?.runId}:${kills?.id}`]: 2 });
		const step = await suite.sim.flush();
		expect(step.responses[0]?.body?.hot[A]?.["contracts.active.score"]).toBe(
			"10"
		);
		counters(A, { [`contract:${active?.runId}:${kills?.id}`]: 9 });
		await suite.sim.flush();
		const run = await ContractRunModel.findById(active?.runId).lean();
		expect(run?.score).toBe(20);
		expect(run?.status).toBe("complete");
	});

	test("abandon charges the fee; insufficient funds rejected", async () => {
		await join(A, 0);
		const { offerIds } = await seedContract();
		await accept(A, offerIds[0] as string);
		const runId = (await activeSection(A))?.runId as string;
		const poor = await emit("contracts.abandon", A, { runId }, true);
		expect(poor.result?.code).toBe("INSUFFICIENT_FUNDS");
		expect((await ContractRunModel.findById(runId).lean())?.status).toBe(
			"active"
		);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { credits: 1_000_000 } }
		);
		const ok = await emit("contracts.abandon", A, { runId }, true);
		expect(ok.result?.status).toBe("applied");
		const fee = resultOf<{ chargedCents: number }>(ok.result).chargedCents;
		expect(fee).toBeGreaterThan(contractAbandonFeeCents(86_300, 3));
		expect(fee).toBeLessThanOrEqual(contractAbandonFeeCents(86_400, 3));
		expect(await credits(A)).toBe(1_000_000 - fee);
		expect((await ContractRunModel.findById(runId).lean())?.status).toBe(
			"abandoned"
		);
	});

	test("counters of another player's run are ignored", async () => {
		await join(A);
		await join(B);
		const { offerIds } = await seedContract();
		await accept(A, offerIds[0] as string);
		const active = await activeSection(A);
		const id = counters(B, {
			[`contract:${active?.runId}:${active?.tasks[0]?.id}`]: 5,
		});
		const res = await result(id);
		expect(resultOf<{ ignored: string[] }>(res).ignored).toHaveLength(1);
	});

	test("offers endpoints", async () => {
		await join(A);
		const { contractId } = await seedContract({ offers: 2 });
		const res = await suite.sim.request("GET", "/contracts/offers");
		const body = ContractOffersSchema.parse(await res.json());
		expect(body.total).toBe(2);
		expect(body.authors).toEqual([{ author: "Saxton Hale", count: 2 }]);
		expect(body.offers[0]?.available).toBe(2);
		const detail = await suite.sim.request(
			"GET",
			`/contracts/offers/${contractId}`
		);
		const d = ContractOfferDetailSchema.parse(await detail.json());
		expect(d.tasks).toEqual([
			{ goal: 500, name: "Damage" },
			{ goal: 5, name: "Kills" },
		]);
		expect(d.rewards.map((r) => r.label)).toContain("20 Credits");
		const missing = await suite.sim.request(
			"GET",
			"/contracts/offers/000000000000000000000000"
		);
		expect(missing.status).toBe(404);
	});

	test("overdue job marks and charges once", async () => {
		const userId = await join(A, 100_000);
		const { contractId } = await seedContract();
		const run = await ContractRunModel.create({
			acceptedAt: new Date(Date.now() - 4 * DAY),
			contractId,
			status: "active",
			steamId: A,
			userId,
		});
		const fresh = await ContractRunModel.create({
			acceptedAt: new Date(),
			contractId,
			status: "active",
			steamId: A,
			userId,
		});
		const [first, second] = await Promise.all([
			sweepOverdueContracts(),
			sweepOverdueContracts(),
		]);
		expect((first?.marked ?? 0) + (second?.marked ?? 0)).toBe(1);
		expect((await ContractRunModel.findById(run._id).lean())?.status).toBe(
			"overdue"
		);
		expect((await ContractRunModel.findById(fresh._id).lean())?.status).toBe(
			"active"
		);
		expect(await credits(A)).toBe(100_000 - contractOverdueFeeCents(3));
		expect(
			await NotificationModel.countDocuments({ type: "contracts.overdue" })
		).toBe(1);
	});
});
