// An approval that was reversed after the player spent its tickets, then made
// again: the player keeps what the tickets bought, so the second approval
// pays only what the reversal did take back.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	LedgerEntryModel,
	ProfileModel,
	RewardTicketEntryModel,
	RewardTicketGrantModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../fortune/test-helpers";
import { grantForApproval, reverseApproval } from "./grants";
import { debitTickets } from "./ledger";

setupTestDb("reward-ticket-grants");

type Player = Awaited<ReturnType<typeof player>>;
const AMOUNT = 3;
let staff: Player;
let author: Player;

const approve = () =>
	withTransaction((session) =>
		grantForApproval(
			{
				actorId: staff.userId,
				amount: AMOUNT,
				source: "report",
				sourceId: "42",
				userId: author.userId,
			},
			session
		)
	);
const reverse = () =>
	withTransaction((session) =>
		reverseApproval(
			{ actorId: staff.userId, source: "report", sourceId: "42" },
			session
		)
	);
const spend = (amount: number) =>
	withTransaction((session) =>
		debitTickets(
			author.userId,
			amount,
			{ reason: "redeem.plus", refType: "plus" },
			session
		)
	);
const held = async () =>
	(await ProfileModel.findOne({ userId: author.userId }).lean())?.tickets ?? 0;

beforeEach(async () => {
	await Promise.all([
		LedgerEntryModel.deleteMany({}),
		RewardTicketEntryModel.deleteMany({}),
		RewardTicketGrantModel.deleteMany({}),
	]);
	staff = await player();
	author = await player();
});

describe("approving again after a reversal", () => {
	test("pays everything again when nothing was spent", async () => {
		expect(await approve()).toBe(AMOUNT);
		expect(await reverse()).toBe(AMOUNT);
		expect(await held()).toBe(0);
		expect(await approve()).toBe(AMOUNT);
		expect(await held()).toBe(AMOUNT);
	});

	test("pays nothing when all of it was spent, with a row that says so", async () => {
		await approve();
		await spend(AMOUNT);
		await reverse();
		expect(await approve()).toBe(0);
		expect(await held()).toBe(0);
		const rows = await LedgerEntryModel.find({
			reason: "report.approved",
			userId: author.userId,
		})
			.sort({ createdAt: 1, _id: 1 })
			.lean();
		expect(rows.map(({ delta }) => delta)).toEqual([AMOUNT, 0]);
	});

	test("pays the part the reversal took back, however often it happens", async () => {
		await approve();
		await spend(1);
		for (const _round of [1, 2, 3]) {
			// biome-ignore lint/performance/noAwaitInLoops: one press after the other
			await reverse();
			expect(await held()).toBe(0);
			await approve();
			expect(await held()).toBe(AMOUNT - 1);
		}
	});
});
