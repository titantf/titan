// Super Jackpot tests (local replica set, the shared server test database).
// A deposit starts as inventory rows; the round holds it as locked BankItem
// rows until the draw or the refund.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BankItemModel,
	FoundEntryModel,
	InventoryItemModel,
	JackpotItemModel,
	JackpotModel,
	LotteryModel,
	NotificationModel,
} from "@hype/db";
import type { TestUser } from "../casino/test-helpers";
import {
	clearCollections,
	codeOf,
	makeUser,
	setupTestDb,
} from "../casino/test-helpers";
import { winningTicket } from "./fair";
import {
	depositToJackpot,
	drawDueRounds,
	ensureCurrentRound,
	JACKPOT_LONE_REFUND_MS,
	refundLoneParticipant,
	refundStaleRounds,
} from "./jackpot";
import {
	getCurrentRound,
	getJackpotHistory,
	verifyJackpot,
} from "./jackpot-queries";
import {
	clearInventory,
	inventoryOf,
	makeStakeItems,
} from "./stake-test-helpers";

setupTestDb("jackpot");
beforeEach(async () => {
	await clearCollections();
	await clearInventory();
});

const item = async (user: TestUser, price: number) =>
	(await makeStakeItems(user, [price]))[0] as string;

const heldCount = (user: TestUser) =>
	BankItemModel.countDocuments({
		deleted: false,
		locked: true,
		userId: user.userId,
	});

describe("super jackpot", () => {
	test("deposit once per round, draw after drawAt, idempotent draw, house cut", async () => {
		const current = await ensureCurrentRound();
		const a = await makeUser();
		const b = await makeUser();
		const aItems = [await item(a, 700), await item(a, 300)];
		await depositToJackpot(a, current.round, aItems);
		// The deposit left the inventory and is held by the round.
		expect(
			await InventoryItemModel.countDocuments({ _id: { $in: aItems } })
		).toBe(0);
		expect(await heldCount(a)).toBe(2);
		const spare = await item(a, 100);
		expect(await codeOf(depositToJackpot(a, current.round, [spare]))).toBe(
			"DEPOSITED"
		);
		const worthless = await item(b, 0);
		expect(await codeOf(depositToJackpot(b, current.round, [worthless]))).toBe(
			"ITEM_UNAVAILABLE"
		);
		// A refused deposit leaves the items in the inventory.
		expect(
			await InventoryItemModel.countDocuments({
				_id: { $in: [spare, worthless] },
			})
		).toBe(2);
		await depositToJackpot(b, current.round, [
			await item(b, 850),
			await item(b, 150),
		]);

		const view = await getCurrentRound(a.id);
		expect(view.round.sum).toBe(2000);
		expect(view.viewer?.chance).toBe(50);
		expect(view.round.drawAt).not.toBeNull();

		expect(await drawDueRounds(new Date())).toHaveLength(0);
		const later = new Date(new Date(view.round.drawAt ?? 0).getTime() + 1000);
		const [result] = await drawDueRounds(later);
		expect(result?.round).toBe(current.round);
		expect(await drawDueRounds(later)).toHaveLength(0);

		const ended = await JackpotModel.findOne({ round: current.round })
			.select("+winningFactor")
			.lean();
		expect(ended?.ended).toBe(true);
		const ticket = winningTicket(2000, ended?.winningFactor ?? "0");
		const expectedWinner = ticket <= 1000 ? a : b;
		expect(String(ended?.winnerId)).toBe(expectedWinner.id);
		expect(ended?.houseCut?.price).toBe(150);
		const pot = await JackpotItemModel.find({ jackpotId: ended?._id }).lean();
		const cutRow = pot.find((p) => p.price === 150);
		const cut = await BankItemModel.findById(cutRow?.bankItemId).lean();
		expect(cut?.locked).toBe(true);
		expect(cut?.lockRef?.refType).toBe("Lottery");
		expect((await LotteryModel.findOne({ status: "open" }).lean())?.pot).toBe(
			150
		);
		const next = await JackpotModel.findOne({ ended: false }).lean();
		expect(next?.round).toBe(current.round + 1);
		// The whole pot but the house cut is in the winner's inventory, next to
		// the item they kept out of the round.
		const paid = pot.filter((p) => p.price !== 150);
		const kept = expectedWinner === a ? spare : worthless;
		const won = (await inventoryOf(expectedWinner)).filter(
			(r) => String(r._id) !== kept
		);
		expect(won.map((r) => String(r.itemId)).sort()).toEqual(
			paid.map((p) => String(p.storeItemId)).sort()
		);
		const loser = expectedWinner === a ? b : a;
		expect(await inventoryOf(loser)).toHaveLength(1);
		expect(await heldCount(a)).toBe(0);
		// Only the other player's items reached the winner's found-items inbox.
		expect(
			await FoundEntryModel.countDocuments({ userId: expectedWinner.userId })
		).toBe(paid.filter((p) => !p.userId.equals(expectedWinner.userId)).length);
		expect((await verifyJackpot(ended?.hash ?? ""))?.matches).toBe(true);
		const history = await getJackpotHistory(undefined, 10);
		expect(history.items.map((r) => r.round)).toEqual([current.round]);
	});

	test("concurrent deposits by one user: exactly one succeeds", async () => {
		const current = await ensureCurrentRound();
		const u = await makeUser();
		const items = await makeStakeItems(u, [100, 100, 100, 100, 100, 100]);
		const results = await Promise.all(
			items.map((id) => codeOf(depositToJackpot(u, current.round, [id])))
		);
		expect(results.filter((r) => r === "OK")).toHaveLength(1);
		const jp = await JackpotModel.findById(current._id).lean();
		expect(jp?.participants).toHaveLength(1);
		expect(jp?.sum).toBe(100);
		expect(await heldCount(u)).toBe(1);
		expect(await inventoryOf(u)).toHaveLength(5);
	});

	test("a lone participant is refunded after the wait, the round stays open", async () => {
		const current = await ensureCurrentRound();
		const u = await makeUser();
		const items = await makeStakeItems(u, [400, 600]);
		await depositToJackpot(u, current.round, items);
		expect(await refundStaleRounds(new Date())).toBe(0);
		const later = new Date(Date.now() + JACKPOT_LONE_REFUND_MS + 1000);
		expect(await refundStaleRounds(later)).toBe(1);
		const jp = await JackpotModel.findById(current._id).lean();
		expect(jp?.ended).toBe(false);
		expect(jp?.participants).toHaveLength(0);
		expect(jp?.sum).toBe(0);
		expect(
			await JackpotItemModel.countDocuments({ jackpotId: current._id })
		).toBe(0);
		// Back in the inventory, under the rows they had before.
		const back = await InventoryItemModel.find({ _id: { $in: items } }).lean();
		expect(back).toHaveLength(2);
		expect(back.every((r) => String(r.userId) === u.id)).toBe(true);
		expect(await heldCount(u)).toBe(0);
		const notice = await NotificationModel.findOne({
			recipientId: u.userId,
			type: "jackpot.refunded",
		}).lean();
		expect(notice?.message).toBe(
			"Nobody else joined the jackpot, so your items were returned to your inventory."
		);
		// The same user can enter again.
		await depositToJackpot(u, current.round, [await item(u, 50)]);
	});

	test("refund vs second deposit race: never both", async () => {
		const current = await ensureCurrentRound();
		const a = await makeUser();
		const b = await makeUser();
		const aItem = await item(a, 500);
		await depositToJackpot(a, current.round, [aItem]);
		const bItem = await item(b, 500);
		const [refund, deposit] = await Promise.all([
			refundLoneParticipant(current._id),
			codeOf(depositToJackpot(b, current.round, [bItem])),
		]);
		const jp = await JackpotModel.findById(current._id).lean();
		if (refund) {
			// Refunded first → b's deposit then landed in the emptied round.
			expect(jp?.participants.map((p) => String(p.userId))).toEqual(
				deposit === "OK" ? [b.id] : []
			);
			expect(await InventoryItemModel.exists({ _id: aItem })).not.toBeNull();
			expect(await heldCount(a)).toBe(0);
		} else {
			expect(deposit).toBe("OK");
			expect(jp?.participants).toHaveLength(2);
			expect(await InventoryItemModel.exists({ _id: aItem })).toBeNull();
			expect(await heldCount(a)).toBe(1);
		}
	});
});
