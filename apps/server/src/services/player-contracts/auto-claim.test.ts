// Finished runs of player contracts that nobody turns in: paid by themselves 30
// days after they were finished, once (also with two sweeps, a claim or a
// takedown at the same moment, and after a sweep that failed half way). A player
// with a ban that never ends, or without an account, is not paid and the author
// gets the slot back; a ban that ends waits. Runs of other contracts are never
// touched.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	BanModel,
	ContractOfferModel,
	ContractRunModel,
	InventoryItemModel,
	mongoose,
	NotificationModel,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
	StoreItemModel,
	TradeBanModel,
} from "@hype/db";

import { giveTestTradeBan } from "../commerce/testing/trade-standing";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { claimContract } from "../progression/hub/hub-actions";
import { payUnclaimedRuns } from "./auto-claim";
import { createPlayerContract } from "./create";
import { runPlayerContractLifecycle } from "./lifecycle";
import { approveContract, takeDownContract } from "./review";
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

const START = 100_000;
const HOUR = 3_600_000;
const ITEMS_NOTE = /paid to you by itself: \$20\.00 and 2 Rare Party Hats\.$/;

beforeAll(async () => {
	await setupGameTests([
		"BankItem",
		"ContractOffer",
		"ContractRun",
		"InventoryItem",
		"PlayerContract",
		"PlayerContractAuthor",
		"PlayerContractPayout",
		"StoreItem",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedLaw();
});

const inDays = (days: number) => new Date(Date.now() + days * DAY);

/** A run finished now, an hour after it was taken. */
async function finishedRun(contractId: Id) {
	const player = await makeProfile();
	const now = Date.now();
	const run = await ContractRunModel.create({
		acceptedAt: new Date(now - HOUR),
		completedAt: new Date(now),
		contractId,
		status: "complete",
		userId: player.userId,
	});
	await ContractOfferModel.deleteOne({ contractId });
	return { player, runId: run._id as Id };
}

/** A live contract ($20 x 3) with one finished run nobody turned in. */
async function unclaimed(
	over: Parameters<typeof design>[0] = {},
	author?: { userId: Id }
) {
	const by = author ?? (await makeProfile({ credits: START }));
	const { contract } = await createPlayerContract(
		String(by.userId),
		design(over)
	);
	await approveContract(contract.id, STAFF, "Looks fine");
	const oid = new mongoose.Types.ObjectId(contract.id);
	const pc = await PlayerContractModel.findById(oid).lean();
	const contractId = pc?.contractId as Id;
	return {
		authorId: by.userId,
		contractId,
		id: contract.id,
		oid,
		...(await finishedRun(contractId)),
	};
}

/** The lifecycle ended it: only its finished run holds it open. */
const endNow = (oid: Id) =>
	PlayerContractModel.updateOne({ _id: oid }, { $set: { status: "ended" } });

const statusOf = async (runId: Id) =>
	(await ContractRunModel.findById(runId).lean())?.status;

const notesOf = (userId: Id) =>
	NotificationModel.find({ recipientId: userId }).lean();

describe("a finished run nobody turns in", () => {
	test("is paid once after 30 days, and the rest goes back to the author", async () => {
		const job = await unclaimed();
		expect(await runPlayerContractLifecycle(inDays(29))).toMatchObject({
			autoPaid: 0,
			ended: 1,
			settled: 0,
		});
		expect(await creditsOf(job.player.userId)).toBe(0);
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			autoPaid: 1,
			failed: 0,
			returned: 0,
			settled: 1,
		});
		expect(await runPlayerContractLifecycle(inDays(32))).toMatchObject({
			autoPaid: 0,
			settled: 0,
		});
		expect(await statusOf(job.runId)).toBe("rewarded");
		expect(await creditsOf(job.player.userId)).toBe(2000);
		expect(await creditsOf(job.authorId)).toBe(START - 600 - 2000);
		expect((await expectBalanced(job.oid)).completions).toBe(1);
		const notes = await notesOf(job.player.userId);
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({ type: "player_contract.completed" });
	});

	test("pays the reward items too", async () => {
		const author = await makeProfile({ credits: START });
		const item = await StoreItemModel.create({
			name: "Party Hat",
			quality: "Rare",
			type: "Miscellaneous",
		});
		const itemId = item._id as Id;
		await InventoryItemModel.insertMany(
			Array.from({ length: 6 }, () => ({ itemId, userId: author.userId }))
		);
		const job = await unclaimed(
			{ itemRewards: [{ itemId: String(itemId), quantity: 2 }] },
			author
		);
		await runPlayerContractLifecycle(inDays(31));
		const owned = (userId: Id) =>
			InventoryItemModel.countDocuments({ itemId, userId });
		expect(await owned(job.player.userId)).toBe(2);
		expect(await owned(author.userId)).toBe(4);
		// The items also come with their own note, as with a claim on the website.
		const note = (await notesOf(job.player.userId)).find(
			({ type }) => type === "player_contract.completed"
		);
		expect(note?.message).toMatch(ITEMS_NOTE);
	});

	test("two sweeps and the player's own claim at once pay it once", async () => {
		const job = await unclaimed();
		await endNow(job.oid);
		const later = inDays(31);
		await Promise.allSettled([
			runPlayerContractLifecycle(later),
			runPlayerContractLifecycle(later),
			claimContract(String(job.player.userId), String(job.runId)),
		]);
		await runPlayerContractLifecycle(later);
		expect(await creditsOf(job.player.userId)).toBe(2000);
		expect(await creditsOf(job.authorId)).toBe(START - 600 - 2000);
		expect((await expectBalanced(job.oid)).completions).toBe(1);
	});

	test("a takedown at the same moment: paid once or refunded, never both", async () => {
		const job = await unclaimed();
		await endNow(job.oid);
		await Promise.all([
			payUnclaimedRuns(inDays(31)),
			takeDownContract(job.id, STAFF, "Abusive name"),
		]);
		const { completions, escrowCents } = await expectBalanced(job.oid);
		expect(escrowCents).toBe(0);
		expect(await statusOf(job.runId)).toBe(
			completions === 1 ? "rewarded" : "abandoned"
		);
		expect(await creditsOf(job.player.userId)).toBe(completions * 2000);
		expect(await creditsOf(job.authorId)).toBe(
			START - 600 - completions * 2000
		);
	});

	test("a payment that fails half way leaves nothing behind and is tried again", async () => {
		const job = await unclaimed();
		// The payout row is written after the credits moved: this one is in its way.
		const blocker = await PlayerContractPayoutModel.create({
			authorId: job.authorId,
			cents: 2000,
			completerId: new mongoose.Types.ObjectId(),
			completerSteamId: job.player.steamId,
			paidAt: new Date(),
			playerContractId: job.oid,
			runId: job.runId,
		});
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			autoPaid: 0,
			failed: 1,
			settled: 0,
		});
		expect(await statusOf(job.runId)).toBe("complete");
		expect(await creditsOf(job.player.userId)).toBe(0);
		expect(await notesOf(job.player.userId)).toHaveLength(0);
		await PlayerContractPayoutModel.deleteOne({ _id: blocker._id });
		expect((await expectBalanced(job.oid)).escrowCents).toBe(6000);
		expect((await runPlayerContractLifecycle(inDays(31))).autoPaid).toBe(1);
		expect(await creditsOf(job.player.userId)).toBe(2000);
	});

	test("one sweep takes a limited number", async () => {
		const job = await unclaimed();
		await finishedRun(job.contractId);
		await endNow(job.oid);
		const later = inDays(31);
		expect((await payUnclaimedRuns(later, 1)).autoPaid).toBe(1);
		expect((await payUnclaimedRuns(later, 1)).autoPaid).toBe(1);
		expect((await payUnclaimedRuns(later, 1)).autoPaid).toBe(0);
		expect((await expectBalanced(job.oid)).completions).toBe(2);
	});
});

describe("a player who cannot be paid", () => {
	const ban = (steamId: string) =>
		BanModel.create({ permanent: true, reason: "Aimbot", steamId });

	test("banned, also with a trade ban: the author gets the slot back", async () => {
		const job = await unclaimed();
		const { player } = job;
		await ban(player.steamId);
		await giveTestTradeBan(player.userId, player.steamId);
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			autoPaid: 0,
			failed: 0,
			returned: 1,
			settled: 1,
		});
		expect(await statusOf(job.runId)).toBe("abandoned");
		expect(await creditsOf(player.userId)).toBe(0);
		expect(await creditsOf(job.authorId)).toBe(START - 600);
		await expectBalanced(job.oid);
		const notes = await notesOf(player.userId);
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({ type: "player_contract.run_closed" });
	});

	test("a trade ban without an end: the author gets the slot back", async () => {
		const job = await unclaimed();
		const { player } = job;
		await giveTestTradeBan(player.userId, player.steamId);
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			autoPaid: 0,
			returned: 1,
			settled: 1,
		});
		expect(await statusOf(job.runId)).toBe("abandoned");
		expect(await creditsOf(player.userId)).toBe(0);
		expect(await creditsOf(job.authorId)).toBe(START - 600);
		await expectBalanced(job.oid);
	});

	test("a site ban that ends waits, and is paid after it", async () => {
		const job = await unclaimed();
		const { player } = job;
		await BanModel.create({
			expiresAt: inDays(33),
			permanent: false,
			reason: "Spam",
			steamId: player.steamId,
		});
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			autoPaid: 0,
			failed: 0,
			returned: 0,
			settled: 0,
		});
		expect(await statusOf(job.runId)).toBe("complete");
		expect(await notesOf(player.userId)).toHaveLength(0);
		expect(await runPlayerContractLifecycle(inDays(34))).toMatchObject({
			autoPaid: 1,
			settled: 1,
		});
		expect(await creditsOf(player.userId)).toBe(2000);
		await expectBalanced(job.oid);
	});

	test("the account is gone: the author gets the slot back", async () => {
		const job = await unclaimed();
		await ProfileModel.deleteOne({ userId: job.player.userId });
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			returned: 1,
			settled: 1,
		});
		expect(await creditsOf(job.authorId)).toBe(START - 600);
		expect(await notesOf(job.player.userId)).toHaveLength(0);
		await expectBalanced(job.oid);
	});

	test("a trade ban that ends waits, holds up nobody, and is paid after it", async () => {
		const job = await unclaimed();
		const { player } = job;
		const other = await finishedRun(job.contractId);
		await giveTestTradeBan(player.userId, player.steamId, {
			expiresAt: inDays(60),
		});
		expect(await runPlayerContractLifecycle(inDays(31))).toMatchObject({
			autoPaid: 1,
			failed: 0,
			returned: 0,
			settled: 0,
		});
		expect(await creditsOf(other.player.userId)).toBe(2000);
		expect(await statusOf(job.runId)).toBe("complete");
		expect(await notesOf(player.userId)).toHaveLength(0);
		await TradeBanModel.updateOne(
			{ userId: player.userId },
			{ $set: { liftedAt: new Date() } }
		);
		expect(await runPlayerContractLifecycle(inDays(32))).toMatchObject({
			autoPaid: 1,
			settled: 1,
		});
		expect(await creditsOf(player.userId)).toBe(2000);
		await expectBalanced(job.oid);
	});
});

test("finished runs of staff, season and team contracts are never touched", async () => {
	const job = await unclaimed();
	const staff = await finishedRun(new mongoose.Types.ObjectId());
	const team = await finishedRun(new mongoose.Types.ObjectId());
	await ContractRunModel.updateOne(
		{ _id: team.runId },
		{ $set: { category: "team" } }
	);
	expect((await runPlayerContractLifecycle(inDays(31))).autoPaid).toBe(1);
	expect(await statusOf(job.runId)).toBe("rewarded");
	expect(await statusOf(staff.runId)).toBe("complete");
	expect(await statusOf(team.runId)).toBe("complete");
});
