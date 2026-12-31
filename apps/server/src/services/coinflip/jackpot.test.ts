// Super Jackpot tests (local replica set, the shared server test database).
// Players put in Lucky Coins and the winner gets all of them; a round that
// still holds items from before is drawn or refunded in items.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	AccountDeletionModel,
	BankItemModel,
	FoundEntryModel,
	JackpotItemModel,
	JackpotModel,
	LedgerEntryModel,
	LotteryModel,
	NotificationModel,
} from "@hype/db";

import {
	clearCollections,
	codeOf,
	makeUser,
	profileOf,
	setupTestDb,
	type TestUser,
} from "../casino/test-helpers";
import { createCoinflip } from "./coinflips";
import { winningTicket } from "./fair";
import {
	depositToJackpot,
	drawDueRounds,
	ensureCurrentRound,
	JACKPOT_LONE_REFUND_MS,
} from "./jackpot";
import {
	getCurrentRound,
	getJackpotHistory,
	getRoundResult,
	verifyJackpot,
} from "./jackpot-queries";
import { refundLoneParticipant, refundStaleRounds } from "./jackpot-refund";
import {
	clearInventory,
	enterRoundWithItems,
	inventoryOf,
	makeStakeItems,
} from "./stake-test-helpers";

setupTestDb("jackpot");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
});

const player = (luckycoins = 1000) => makeUser({ luckycoins });

const coinsOf = async (user: TestUser) =>
	(await profileOf(user.id))?.luckycoins;

/** Draw the round `jackpotId` now. */
const draw = async (jackpotId: unknown) => {
	await JackpotModel.updateOne(
		{ _id: jackpotId },
		{ $set: { drawAt: new Date(Date.now() - 1000) } }
	);
	return drawDueRounds();
};

describe("super jackpot", () => {
	test("one deposit per round, a fair draw, the whole pot to the winner", async () => {
		const { _id, round } = await ensureCurrentRound();
		const a = await player();
		const b = await player();
		await depositToJackpot(a, round, 100);
		expect(await coinsOf(a)).toBe(900);
		expect(await codeOf(depositToJackpot(a, round, 50))).toBe("DEPOSITED");
		expect(await codeOf(depositToJackpot(b, round, 1001))).toBe("INSUFFICIENT");
		expect(await coinsOf(b)).toBe(1000);
		expect((await getCurrentRound(a.id)).round.drawAt).toBeNull();
		await depositToJackpot(b, round, 300);

		const view = await getCurrentRound(a.id);
		expect(view.round.coins).toBe(400);
		expect(view.viewer).toEqual({ chance: 25, coins: 100, entered: true });
		// Newest first; one ticket for each coin.
		expect(view.round.participants.map((p) => [p.coins, p.tickets])).toEqual([
			[300, { from: 101, to: 400 }],
			[100, { from: 1, to: 100 }],
		]);
		expect(view.round.drawAt).not.toBeNull();
		expect(await drawDueRounds(new Date())).toHaveLength(0);

		const later = new Date(new Date(view.round.drawAt ?? 0).getTime() + 1000);
		const drawn = await Promise.all([
			drawDueRounds(later),
			drawDueRounds(later),
		]);
		expect(drawn.flat()).toMatchObject([{ coins: 400, round }]);
		expect(await drawDueRounds(later)).toHaveLength(0);

		const ended = await JackpotModel.findById(_id)
			.select("+winningFactor")
			.lean();
		const ticket = winningTicket(
			{ first: 1, total: 400 },
			ended?.winningFactor ?? ""
		);
		expect(ended?.winningTicket).toBe(ticket);
		const [winner, loser] = ticket <= 100 ? [a, b] : [b, a];
		expect(String(ended?.winnerId)).toBe(winner.id);
		const kept = winner === a ? 900 : 700;
		expect(await coinsOf(winner)).toBe(kept + 400);
		expect(await coinsOf(loser)).toBe(winner === a ? 700 : 900);
		// Nothing but Lucky Coins moved, and the lottery got no share.
		expect(
			await LedgerEntryModel.countDocuments({
				currency: { $ne: "luckycoins" },
			})
		).toBe(0);
		expect(await LotteryModel.countDocuments({})).toBe(0);

		expect((await verifyJackpot(ended?.hash ?? ""))?.matches).toBe(true);
		expect((await getRoundResult(round, winner.id))?.message).toContain(
			"YOU have won the 400 Lucky Coins jackpot"
		);
		const history = await getJackpotHistory(undefined, 10);
		expect(history.items.map((r) => [r.round, r.coins])).toEqual([
			[round, 400],
		]);
		const next = await JackpotModel.findOne({ ended: false }).lean();
		expect(next?.round).toBe(round + 1);
	});

	test("concurrent deposits by one user: exactly one succeeds", async () => {
		const { _id, round } = await ensureCurrentRound();
		const u = await player();
		const results = await Promise.all(
			Array.from({ length: 6 }, () => codeOf(depositToJackpot(u, round, 100)))
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		const jp = await JackpotModel.findById(_id).lean();
		expect(jp?.participants).toHaveLength(1);
		expect(jp?.coins).toBe(100);
		expect(await coinsOf(u)).toBe(900);
	});

	test("an account that is being deleted stakes nothing, until the run is put off", async () => {
		const { _id, round } = await ensureCurrentRound();
		const u = await player();
		const request = await AccountDeletionModel.create({
			keepUntil: new Date(Date.now() + 30 * 86_400_000),
			runAfter: new Date(),
			status: "running",
			userId: u.userId,
		});
		expect(await codeOf(depositToJackpot(u, round, 100))).toBe(
			"DELETION_STARTED"
		);
		expect(await codeOf(createCoinflip(u, 1, 100))).toBe("DELETION_STARTED");
		const jp = await JackpotModel.findById(_id).lean();
		expect(jp?.participants).toHaveLength(0);
		expect(await coinsOf(u)).toBe(1000);

		await AccountDeletionModel.updateOne(
			{ _id: request._id },
			{ $set: { status: "pending" } }
		);
		expect(await codeOf(depositToJackpot(u, round, 100))).toBe("OK");
		expect(await coinsOf(u)).toBe(900);
	});

	test("a lone participant is refunded after the wait, the round stays open", async () => {
		const { _id, round } = await ensureCurrentRound();
		const u = await player();
		await depositToJackpot(u, round, 400);
		expect(await refundStaleRounds(new Date())).toBe(0);
		const later = new Date(Date.now() + JACKPOT_LONE_REFUND_MS + 1000);
		const runs = await Promise.all([
			refundStaleRounds(later),
			refundStaleRounds(later),
		]);
		expect(runs.reduce((n, r) => n + r, 0)).toBe(1);
		expect(await JackpotModel.findById(_id).lean()).toMatchObject({
			coins: 0,
			ended: false,
			participants: [],
		});
		expect(await coinsOf(u)).toBe(1000);
		const notices = await NotificationModel.find({
			recipientId: u.userId,
			type: "jackpot.refunded",
		}).lean();
		expect(notices.map((n) => n.message)).toEqual([
			"Nobody else joined the jackpot, so you got back what you put in.",
		]);
		// The same user can enter again.
		await depositToJackpot(u, round, 50);
		expect(await coinsOf(u)).toBe(950);
	});

	test("refund vs second deposit race: never both", async () => {
		const { _id, round } = await ensureCurrentRound();
		const a = await player();
		const b = await player();
		await depositToJackpot(a, round, 500);
		const [refund, deposit] = await Promise.all([
			refundLoneParticipant(_id),
			codeOf(depositToJackpot(b, round, 500)),
		]);
		expect(deposit).toBe("OK");
		expect(await coinsOf(b)).toBe(500);
		const jp = await JackpotModel.findById(_id).lean();
		// Refunded first: b's deposit then landed in the emptied round.
		expect(jp?.participants.map((p) => String(p.userId))).toEqual(
			refund ? [b.id] : [a.id, b.id]
		);
		expect(jp?.coins).toBe(refund ? 500 : 1000);
		expect(await coinsOf(a)).toBe(refund ? 1000 : 500);
	});
});

describe("a round from before, with items", () => {
	test("takes no coins, and its draw hands every item to the winner", async () => {
		const { _id, round } = await ensureCurrentRound();
		const a = await makeUser();
		const b = await makeUser();
		await enterRoundWithItems(a, _id, await makeStakeItems(a, [700, 300]));
		await enterRoundWithItems(b, _id, await makeStakeItems(b, [900, 100]));
		const late = await player();
		expect(await codeOf(depositToJackpot(late, round, 10))).toBe("CLOSED");
		expect(await coinsOf(late)).toBe(1000);

		expect(await draw(_id)).toMatchObject([{ coins: 0, round, sum: 2000 }]);
		const ended = await JackpotModel.findById(_id)
			.select("+winningFactor")
			.lean();
		const ticket = winningTicket(
			{ first: 0, total: 2000 },
			ended?.winningFactor ?? ""
		);
		const [winner, loser] = ticket <= 1000 ? [a, b] : [b, a];
		expect(String(ended?.winnerId)).toBe(winner.id);
		expect(await inventoryOf(winner)).toHaveLength(4);
		expect(await inventoryOf(loser)).toHaveLength(0);
		expect(await BankItemModel.countDocuments({ locked: true })).toBe(0);
		// Only the other player's items reach the winner's found-items inbox.
		expect(
			await FoundEntryModel.countDocuments({ userId: winner.userId })
		).toBe(2);
		expect((await verifyJackpot(ended?.hash ?? ""))?.matches).toBe(true);
	});

	test("a lone entry goes back into the inventory", async () => {
		const { _id } = await ensureCurrentRound();
		const u = await makeUser();
		const ids = (await makeStakeItems(u, [400, 600])).sort();
		await enterRoundWithItems(u, _id, ids);
		expect(await refundLoneParticipant(_id)).toEqual({
			coins: 0,
			items: 2,
			userIds: [u.id],
		});
		const back = await inventoryOf(u);
		expect(back.map((r) => String(r._id)).sort()).toEqual(ids);
		expect(await JackpotItemModel.countDocuments({ jackpotId: _id })).toBe(0);
	});
});
