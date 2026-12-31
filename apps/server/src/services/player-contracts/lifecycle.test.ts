// Player contract lifecycle and staff actions: review timeout (full refund),
// reject (full refund), takedown (unpaid escrow back, fee kept, runs closed
// without the abandon fee), the author's cancel (refused while a run is
// held), end and final settlement (exactly once, also when run twice at the
// same time), trusted authors skip review, and the staff restock never
// touches player offers or runs.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
	ServerLogModel,
} from "@hype/db";

import { giveTestTradeBan } from "../commerce/testing/trade-standing";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import {
	purgeDisabledRuns,
	purgeOffers,
	restockContracts,
} from "../progression/contracts";
import { createPlayerContract } from "./create";
import { runPlayerContractLifecycle, settleIfDone } from "./lifecycle";
import { playerContractDetail } from "./read";
import {
	approveContract,
	cancelContract,
	rejectContract,
	takeDownContract,
} from "./review";
import {
	creditsOf,
	DAY,
	design,
	expectBalanced,
	makeProfile,
	STAFF,
	seedLaw,
} from "./test-helpers";

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;

beforeAll(async () => {
	await setupGameTests([
		"ContractOffer",
		"ContractRun",
		"PlayerContract",
		"PlayerContractAuthor",
		"PlayerContractPayout",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedLaw();
});

const START = 100_000;
const REJECTED_LOG = /rejected player contract/;
const TAKEDOWN_LOG = /took down player contract/;

async function pending(over: Parameters<typeof design>[0] = {}) {
	const author = await makeProfile({ credits: START });
	const { contract } = await createPlayerContract(
		String(author.userId),
		design(over)
	);
	return {
		author,
		id: contract.id,
		oid: new mongoose.Types.ObjectId(contract.id),
	};
}

async function live() {
	const job = await pending();
	await approveContract(job.id, STAFF, "Looks fine");
	return job;
}

async function holdRun(
	contractId: Id,
	status: "active" | "complete" | "abandoned" | "overdue" = "active",
	acceptedAt = new Date()
) {
	const player = await makeProfile();
	const [run] = await ContractRunModel.create([
		{ acceptedAt, contractId, status, userId: player.userId },
	]);
	await ContractOfferModel.deleteOne({ contractId });
	return { player, run };
}

const contractIdOf = async (id: Id) =>
	(await PlayerContractModel.findById(id).lean())?.contractId as Id;

describe("player contract lifecycle", () => {
	test("create charges pool + fee; a new author waits for review", async () => {
		const job = await pending();
		const pc = await expectBalanced(job.oid);
		expect(pc.status).toBe("pending");
		expect(pc.poolCents).toBe(6000);
		expect(pc.feeCents).toBe(600);
		expect(await creditsOf(job.author.userId)).toBe(START - 6600);
		expect(await ContractOfferModel.countDocuments()).toBe(0);
	});

	test("staff cannot approve a contract of their own (#2184)", async () => {
		const job = await pending();
		const author = { ...STAFF, id: job.author.userId };
		await expect(
			approveContract(job.id, author, "Looks fine")
		).rejects.toMatchObject({ code: "PLAYER_CONTRACT_OWN", status: 403 });
		expect((await expectBalanced(job.oid)).status).toBe("pending");
		await approveContract(job.id, STAFF, "Looks fine");
		expect((await expectBalanced(job.oid)).status).toBe("live");
	});

	test("a player with a trade ban cannot post one", async () => {
		const author = await makeProfile({ credits: START });
		await giveTestTradeBan(author.userId, author.steamId);
		await expect(
			createPlayerContract(String(author.userId), design())
		).rejects.toMatchObject({
			code: "PLAYER_CONTRACT_NOT_ELIGIBLE",
			message: "Players with a trade ban cannot post a workshop contract.",
			status: 403,
		});
		expect(await creditsOf(author.userId)).toBe(START);
	});

	test("72 hours without review: rejected with a full refund, once", async () => {
		const job = await pending();
		const later = new Date(Date.now() + 73 * 3_600_000);
		expect((await runPlayerContractLifecycle(later)).expired).toBe(1);
		expect((await runPlayerContractLifecycle(later)).expired).toBe(0);
		const pc = await expectBalanced(job.oid);
		expect(pc.status).toBe("rejected");
		expect(pc.feeRefundedCents).toBe(600);
		expect(await creditsOf(job.author.userId)).toBe(START);
		expect(
			await NotificationModel.countDocuments({
				type: "player_contract.expired",
			})
		).toBe(1);
	});

	test("an author whose account is gone does not hold up the others", async () => {
		const gone = await pending();
		const other = await pending();
		const over = await live();
		await PlayerContractModel.updateOne(
			{ _id: over.oid },
			{ $set: { endsAt: new Date(Date.now() + 1000) } }
		);
		await ProfileModel.deleteOne({ userId: gone.author.userId });
		const later = new Date(Date.now() + 73 * 3_600_000);
		expect(await runPlayerContractLifecycle(later)).toMatchObject({
			ended: 1,
			expired: 1,
			failed: 1,
			settled: 1,
		});
		expect(await creditsOf(other.author.userId)).toBe(START);
		expect(await creditsOf(over.author.userId)).toBe(START - 600);
		const left = await PlayerContractModel.findById(gone.oid).lean();
		expect(left?.status).toBe("pending");
		expect(left?.settledAt ?? null).toBeNull();
	});

	test("staff reject refunds pool and fee and is logged", async () => {
		const job = await pending();
		const res = await rejectContract(job.id, STAFF, "Not a real objective");
		expect(res.refundedCents).toBe(6600);
		expect(await creditsOf(job.author.userId)).toBe(START);
		await expectBalanced(job.oid);
		expect(
			await ServerLogModel.countDocuments({
				message: REJECTED_LOG,
			})
		).toBe(1);
		await expect(rejectContract(job.id, STAFF, "again")).rejects.toThrow();
	});

	test("takedown closes runs without the abandon fee, refunds the unpaid escrow, keeps the fee", async () => {
		const job = await live();
		const contractId = await contractIdOf(job.oid);
		const { player, run } = await holdRun(contractId);
		const res = await takeDownContract(job.id, STAFF, "Abusive name");
		expect(res.refundedCents).toBe(6000);
		expect((await ContractRunModel.findById(run?._id).lean())?.status).toBe(
			"abandoned"
		);
		expect(await creditsOf(player.userId)).toBe(0);
		expect(await creditsOf(job.author.userId)).toBe(START - 600);
		expect(await ContractOfferModel.countDocuments({ contractId })).toBe(0);
		expect((await ContractModel.findById(contractId).lean())?.enabled).toBe(
			false
		);
		const pc = await expectBalanced(job.oid);
		expect(pc.status).toBe("taken_down");
		const closed = await NotificationModel.find({
			type: "player_contract.run_closed",
		}).lean();
		// Its own page is only for the author and staff now.
		expect(closed).toHaveLength(1);
		expect(closed[0]?.payload).toMatchObject({ href: "/contracts" });
		const down = await NotificationModel.findOne({
			type: "player_contract.taken_down",
		}).lean();
		expect(down?.payload).toMatchObject({
			href: `/workshop/contracts/${job.id}`,
		});
		expect(
			await ServerLogModel.countDocuments({
				message: TAKEDOWN_LOG,
			})
		).toBe(1);
	});

	test("cancel is refused while a run is held, then refunds the escrow and keeps the fee", async () => {
		const job = await live();
		const contractId = await contractIdOf(job.oid);
		const { run } = await holdRun(contractId);
		await expect(
			cancelContract(job.id, String(job.author.userId))
		).rejects.toMatchObject({ code: "PLAYER_CONTRACT_RUNS_ACTIVE" });
		expect((await PlayerContractModel.findById(job.oid).lean())?.status).toBe(
			"live"
		);
		const other = await makeProfile();
		await expect(
			cancelContract(job.id, String(other.userId))
		).rejects.toMatchObject({
			code: "PLAYER_CONTRACT_NOT_AUTHOR",
		});
		await ContractRunModel.updateOne(
			{ _id: run?._id },
			{ $set: { status: "abandoned" } }
		);
		const res = await cancelContract(job.id, String(job.author.userId));
		expect(res.refundedCents).toBe(6000);
		expect(await creditsOf(job.author.userId)).toBe(START - 600);
		await expectBalanced(job.oid);
	});

	test("runs past their time limit do not keep the author from cancelling (#5975)", async () => {
		const job = await live();
		const contractId = await contractIdOf(job.oid);
		const author = { staff: false, userId: String(job.author.userId) };
		const hoursAgo = (hours: number) =>
			new Date(Date.now() - hours * 3_600_000);
		// The limit is 24 hours: one finished after 29, one never did.
		const late = await holdRun(contractId, "complete", hoursAgo(30));
		await ContractRunModel.updateOne(
			{ _id: late.run?._id },
			{ $set: { completedAt: hoursAgo(1) } }
		);
		await holdRun(contractId, "active", hoursAgo(30));
		const inTime = await holdRun(contractId, "complete", hoursAgo(30));
		await ContractRunModel.updateOne(
			{ _id: inTime.run?._id },
			{ $set: { completedAt: hoursAgo(20) } }
		);
		expect(await playerContractDetail(job.id, author)).toMatchObject({
			activeRuns: 1,
			canCancel: false,
		});
		await expect(cancelContract(job.id, author.userId)).rejects.toMatchObject({
			code: "PLAYER_CONTRACT_RUNS_ACTIVE",
		});
		await ContractRunModel.updateOne(
			{ _id: inTime.run?._id },
			{ $set: { status: "abandoned" } }
		);
		expect(await playerContractDetail(job.id, author)).toMatchObject({
			activeRuns: 0,
			canCancel: true,
		});
		const res = await cancelContract(job.id, author.userId);
		expect(res.refundedCents).toBe(6000);
		await expectBalanced(job.oid);
	});

	test("end, wait for the payable run, then settle exactly once (also concurrently)", async () => {
		const job = await live();
		const contractId = await contractIdOf(job.oid);
		const { run } = await holdRun(contractId);
		const after = new Date(Date.now() + 8 * DAY);
		await PlayerContractModel.updateOne(
			{ _id: job.oid },
			{ $set: { endsAt: new Date(Date.now() + 1000) } }
		);
		await ContractRunModel.updateOne(
			{ _id: run?._id },
			{ $set: { acceptedAt: new Date(after.getTime() - 3_600_000) } }
		);
		const first = await runPlayerContractLifecycle(after);
		expect(first.ended).toBe(1);
		expect(first.settled).toBe(0);
		expect(await ContractOfferModel.countDocuments({ contractId })).toBe(0);
		await ContractRunModel.updateOne(
			{ _id: run?._id },
			{ $set: { status: "abandoned" } }
		);
		const both = await Promise.all([
			settleIfDone(job.oid, after),
			settleIfDone(job.oid, after),
		]);
		expect(both.filter(Boolean)).toHaveLength(1);
		expect((await runPlayerContractLifecycle(after)).settled).toBe(0);
		expect(await creditsOf(job.author.userId)).toBe(START - 600);
		const pc = await expectBalanced(job.oid);
		expect(pc.escrowCents).toBe(0);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "player_contract.refund",
			})
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				type: "player_contract.settled",
			})
		).toBe(1);
	});

	test("an author with 3 published jobs and no takedown publishes straight to live", async () => {
		const author = await makeProfile({ credits: START });
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates of one author
			const { contract } = await createPlayerContract(
				String(author.userId),
				design()
			);
			await approveContract(contract.id, STAFF, "ok");
			await cancelContract(contract.id, String(author.userId));
		}
		const { contract } = await createPlayerContract(
			String(author.userId),
			design()
		);
		expect(contract.status).toBe("live");
		expect(contract.slotsLeft).toBe(3);
	});

	test("a second payout for the same run or the same player is refused by unique indexes", async () => {
		const job = await live();
		const player = await makeProfile();
		const row = {
			authorId: job.author.userId,
			cents: 2000,
			completerId: player.userId,
			completerSteamId: player.steamId,
			paidAt: new Date(),
			playerContractId: job.oid,
			runId: new mongoose.Types.ObjectId(),
		};
		await PlayerContractPayoutModel.create(row);
		await expect(
			PlayerContractPayoutModel.create({
				...row,
				runId: new mongoose.Types.ObjectId(),
			})
		).rejects.toThrow();
		await expect(
			PlayerContractPayoutModel.create({
				...row,
				completerId: new mongoose.Types.ObjectId(),
			})
		).rejects.toThrow();
		expect(await PlayerContractPayoutModel.countDocuments()).toBe(1);
	});

	test("the staff restock and purges never touch player offers or runs", async () => {
		const job = await live();
		const contractId = await contractIdOf(job.oid);
		await holdRun(contractId);
		await PlayerContractModel.updateOne(
			{ _id: job.oid },
			{ $set: { status: "ended" } }
		);
		await ContractModel.updateOne(
			{ _id: contractId },
			{ $set: { enabled: false } }
		);
		const offersBefore = await ContractOfferModel.countDocuments({
			contractId,
		});
		await restockContracts({ rollPercent: () => 1 });
		await purgeOffers();
		await purgeDisabledRuns();
		expect(await ContractOfferModel.countDocuments({ contractId })).toBe(
			offersBefore
		);
		expect(await ContractRunModel.countDocuments({ contractId })).toBe(1);
	});
});
