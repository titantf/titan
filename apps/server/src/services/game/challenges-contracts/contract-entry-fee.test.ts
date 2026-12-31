// The entry fee of a contract (#214) through the game API: taken once with the
// accept, never at a price the player did not confirm, never without a run,
// and given back once when the contract ends for no fault of the player.
//
// Run: bun test src/services/game/challenges-contracts/contract-entry-fee.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { EntryFee } from "@hype/contracts/contract-entry-fee";
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	GameContractMetaModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import { contractOverdueFeeCents, type EventResult } from "@hype/game-contract";
import type { App } from "../../../app";
import { purgeDisabledRuns } from "../../progression/contracts";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { sweepOverdueContracts } from "./contract-sweep";

setDefaultTimeout(30_000);

const A = "76561198000004322";
const DAY = 86_400_000;
const FEE: EntryFee = { amount: 500, currency: "credits" };
const GEMS: EntryFee = { amount: 30, currency: "gems" };
const PAID = "game:contracts.entryFee";
const RETURNED = "game:contracts.entryFeeReturn";
type Id = mongoose.Types.ObjectId;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		"Contract",
		"ContractOffer",
		"ContractRun",
		"ContractTask",
		"ContractsConfig",
		"GameContractMeta",
		"LawModule",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
});

async function join(balance: {
	credits?: number;
	gems?: number;
	gemsWithdrawable?: number;
}) {
	sim.connect(A, undefined, sim.now() - 15);
	await sim.drain();
	await ProfileModel.updateOne({ steamId: A }, { $set: balance });
}

const profile = async () => await ProfileModel.findOne({ steamId: A }).lean();
const credits = async () => (await profile())?.credits;
const rows = async (reason: string) =>
	await LedgerEntryModel.countDocuments({ reason });

async function seed(
	entryFee: EntryFee | null,
	category: "job" | "side" = "side"
) {
	const [kill] = await LawModuleModel.insertMany([{ code: "kill" }]);
	const contract = await ContractModel.create({ enabled: true, name: "Run" });
	await GameContractMetaModel.create({
		category,
		contractId: contract._id,
		entryFee,
		level: 3,
		timeLimitSeconds: 3600,
	});
	await ContractTaskModel.create({
		contractId: contract._id,
		description: "Kills",
		goal: 5,
		lawModuleId: kill?._id,
	});
	const offers = await ContractOfferModel.insertMany(
		Array.from({ length: 3 }, (_, slot) => ({
			contractId: contract._id,
			expiresAt: new Date(Date.now() + DAY),
			slot,
			stockedAt: new Date(),
		}))
	);
	return {
		contractId: contract._id as Id,
		offerIds: offers.map((o) => String(o._id)),
	};
}

async function emit(type: string, payload: Record<string, unknown>) {
	const row = sim.emit(type, A, payload, { immediate: true });
	const out = await sim.flush();
	return out.results.get(sim.eventId(row.seq)) as EventResult;
}

const accept = (offerId: string | undefined, fee?: EntryFee) =>
	emit("contracts.accept", { ...(fee ? { fee } : {}), offerId });

/** Accept at `fee` and answer the run id. */
async function taken(offerId: string | undefined, fee: EntryFee) {
	const res = await accept(offerId, fee);
	expect(res.status).toBe("applied");
	return (res.result as { runId: string }).runId;
}

/** Nothing started, nothing left the board and nothing was charged. */
async function expectUntouched(balance: number) {
	expect(await ContractRunModel.countDocuments()).toBe(0);
	expect(await ContractOfferModel.countDocuments()).toBe(3);
	expect(await rows(PAID)).toBe(0);
	expect(await credits()).toBe(balance);
}

describe("accept with an entry fee", () => {
	test("the confirmed fee is charged with the accept and kept on the run", async () => {
		await join({ credits: 2000 });
		const { offerIds } = await seed(FEE);
		const runId = await taken(offerIds[0], FEE);
		expect(await credits()).toBe(1500);
		const run = await ContractRunModel.findById(runId).lean();
		expect(run?.entryFee).toMatchObject(FEE);
		const entries = await LedgerEntryModel.find({ reason: PAID }).lean();
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			currency: "credits",
			delta: -500,
			refType: "ContractRun",
		});
		expect(String(entries[0]?.refId)).toBe(runId);
	});

	test("a second press charges nothing more", async () => {
		await join({ credits: 2000 });
		const { offerIds } = await seed(FEE);
		const one = sim.emit(
			"contracts.accept",
			A,
			{ fee: FEE, offerId: offerIds[0] },
			{ immediate: true }
		);
		const two = sim.emit(
			"contracts.accept",
			A,
			{ fee: FEE, offerId: offerIds[1] },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(one.seq))?.status).toBe("applied");
		expect(results.get(sim.eventId(two.seq))?.code).toBe("ALREADY_HELD");
		expect(await credits()).toBe(1500);
		expect(await rows(PAID)).toBe(1);
		expect(await ContractRunModel.countDocuments()).toBe(1);
		expect(await ContractOfferModel.countDocuments()).toBe(2);
	});

	test("a price the player did not confirm is refused", async () => {
		await join({ credits: 2000 });
		const { contractId, offerIds } = await seed(FEE);
		// An older plugin sends no price at all.
		expect((await accept(offerIds[0])).code).toBe("FEE_UNCONFIRMED");
		const cheaper = { ...FEE, amount: 100 };
		expect((await accept(offerIds[0], cheaper)).code).toBe("FEE_CHANGED");
		const gems = { ...FEE, currency: "gems" as const };
		expect((await accept(offerIds[0], gems)).code).toBe("FEE_CHANGED");
		// Staff took the fee off in between: say so rather than charge it.
		await GameContractMetaModel.updateOne(
			{ contractId },
			{ $set: { entryFee: null } }
		);
		expect((await accept(offerIds[0], FEE)).code).toBe("FEE_CHANGED");
		await expectUntouched(2000);
		expect((await accept(offerIds[0])).status).toBe("applied");
		expect(await credits()).toBe(2000);
	});

	test("too low a balance starts nothing", async () => {
		await join({ credits: 499 });
		const { offerIds } = await seed(FEE);
		const res = await accept(offerIds[0], FEE);
		expect(res.status).toBe("rejected");
		expect(res.code).toBe("INSUFFICIENT_FUNDS");
		await expectUntouched(499);
	});

	test("a community server cannot charge it", async () => {
		sim = await createSimServer(app, { trust: "community" });
		await join({ credits: 2000 });
		const { offerIds } = await seed(FEE);
		expect((await accept(offerIds[0], FEE)).code).toBe("FEE_NOT_HERE");
		await expectUntouched(2000);
	});
});

describe("return of the entry fee", () => {
	/** The sweep, twice at once and once more after it. */
	async function sweep(later: Date) {
		await Promise.all([
			sweepOverdueContracts(later),
			sweepOverdueContracts(later),
		]);
		await sweepOverdueContracts(later);
	}

	test("a contract that ran out untouched gives it back once", async () => {
		await join({ credits: 2000 });
		const { offerIds } = await seed(FEE);
		const runId = await taken(offerIds[0], FEE);
		await sweep(new Date(Date.now() + DAY));
		const run = await ContractRunModel.findById(runId).lean();
		expect(run?.status).toBe("expired");
		expect(run?.entryFee?.refundedAt).toBeInstanceOf(Date);
		expect(await credits()).toBe(2000);
		expect(await rows(RETURNED)).toBe(1);
		const notices = await NotificationModel.find({
			type: "contracts.feeReturned",
		}).lean();
		expect(notices).toHaveLength(1);
		expect(notices[0]?.message).toStartWith(
			"You got $5.00 credits back. The time ran out"
		);
	});

	test("a run that cannot be closed does not keep back the fee of the next (#4032)", async () => {
		await join({ credits: 2000 });
		const { offerIds } = await seed(FEE);
		const runId = await taken(offerIds[0], FEE);
		// An older run of a player who has no profile any more.
		const run = await ContractRunModel.findById(runId).lean();
		const gone = new mongoose.Types.ObjectId();
		await ContractRunModel.collection.insertOne({
			...run,
			_id: gone,
			acceptedAt: new Date(Date.now() - DAY),
			userId: new mongoose.Types.ObjectId(),
		});
		const later = new Date(Date.now() + DAY);
		await expect(sweepOverdueContracts(later)).rejects.toThrow(
			"1 contracts that ran out could not be closed"
		);
		expect(await credits()).toBe(2000);
		expect((await ContractRunModel.findById(runId).lean())?.status).toBe(
			"expired"
		);
		// Not marked as closed: the next sweep finds it again.
		expect((await ContractRunModel.findById(gone).lean())?.status).toBe(
			"active"
		);
	});

	test("progress keeps it, and so does dropping the contract", async () => {
		await join({ credits: 2000 });
		const { offerIds } = await seed(FEE);
		const played = await taken(offerIds[0], FEE);
		await ContractRunModel.updateOne(
			{ _id: played },
			{ $set: { lastProgressAt: new Date() } }
		);
		await sweep(new Date(Date.now() + DAY));
		expect((await ContractRunModel.findById(played).lean())?.status).toBe(
			"expired"
		);
		expect(await credits()).toBe(1500);

		const dropped = await taken(offerIds[1], FEE);
		const res = await emit("contracts.abandon", { runId: dropped });
		expect(res.status).toBe("applied");
		expect(await credits()).toBe(1000);
		expect(await rows(RETURNED)).toBe(0);
	});

	test("an overdue job pays its late fee and gets the entry fee back", async () => {
		await join({ credits: 100_000 });
		const { offerIds } = await seed(FEE, "job");
		await taken(offerIds[0], FEE);
		await sweep(new Date(Date.now() + 4 * DAY));
		expect(await credits()).toBe(100_000 - contractOverdueFeeCents(3));
		expect(await rows(RETURNED)).toBe(1);
	});

	test("a run keeps the late fee that was really taken (#5944)", async () => {
		const { offerIds } = await seed(null, "job");
		await join({ credits: 0 });
		for (const [slot, balance] of [200, 0].entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: one contract after the other
			await ProfileModel.updateOne(
				{ steamId: A },
				{ $set: { credits: balance } }
			);
			const res = await accept(offerIds[slot]);
			expect(res.status).toBe("applied");
			const { runId } = res.result as { runId: string };
			await sweep(new Date(Date.now() + 4 * DAY));
			expect(await credits()).toBe(0);
			expect(await ContractRunModel.findById(runId).lean()).toMatchObject({
				lateFeeCents: balance,
				status: "overdue",
			});
			const notice = await NotificationModel.findOne({
				"payload.runId": runId,
				type: "contracts.overdue",
			}).lean();
			expect(notice?.message).toContain(
				balance ? "charged $2.00" : "Nothing was charged"
			);
		}
	});

	test("a contract staff switched off gives it back, gems to the part that paid", async () => {
		await join({ gems: 100, gemsWithdrawable: 100 });
		const { contractId, offerIds } = await seed(GEMS);
		await taken(offerIds[0], GEMS);
		expect(await profile()).toMatchObject({ gems: 70, gemsWithdrawable: 70 });
		await ContractModel.updateOne(
			{ _id: contractId },
			{ $set: { enabled: false } }
		);
		await purgeDisabledRuns();
		await purgeDisabledRuns();
		expect(await ContractRunModel.countDocuments()).toBe(0);
		expect(await profile()).toMatchObject({ gems: 100, gemsWithdrawable: 100 });
		expect(await rows(RETURNED)).toBe(1);
	});

	test("gems that come back pay what the player still owes first", async () => {
		await join({ gems: 100, gemsWithdrawable: 100 });
		const { contractId, offerIds } = await seed(GEMS);
		await taken(offerIds[0], GEMS);
		await LedgerEntryModel.create({
			balanceAfter: 0,
			currency: "gems",
			delta: 0,
			meta: { owed: 10 },
			reason: "exchange.card-refunded-owed",
			userId: (await profile())?.userId,
		});
		await ContractModel.updateOne(
			{ _id: contractId },
			{ $set: { enabled: false } }
		);
		await purgeDisabledRuns();
		await purgeDisabledRuns();
		expect(await profile()).toMatchObject({ gems: 90, gemsWithdrawable: 90 });
		expect(await rows("exchange.owed-paid")).toBe(1);
		const notice = await NotificationModel.findOne({
			type: "contracts.feeReturned",
		}).lean();
		expect(notice?.message).toStartWith(
			"You got 30 gems back. 10 gems of that paid what you still owed"
		);
	});
});
