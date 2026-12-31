// Supply Store, after the buy: the delivery job delivers once, a cancel
// refunds exactly once and returns the stock unit, cancel and delivery cannot
// both win, gifts reach the other player, staff actions move money once, and
// the ledger of every order adds up.
import { describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	ItemDropModel,
	ItemHistoryModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
	SupplyBuyerCountModel,
	SupplyOrderModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { sellPrice } from "../../inventory/catalog";
import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "../test-helpers";
import { deliverDueOrders, deliverOrder } from "./delivery";
import { actOnOrder } from "./order-admin";
import { buySupplyOffer, cancelSupplyOrder, listMyOrders } from "./orders";
import {
	HOUR,
	isConflict,
	key,
	ledgerSumOf,
	makeOffer,
	offerOf,
	ordersOf,
} from "./supply-fixtures";

setupTestDb("supply-delivery");

const credits = { currency: "credits" as const, price: 500 };
const staff = {
	id: String(new mongoose.Types.ObjectId()),
	name: "Staff",
	steamId: "76561198000000001",
};
const later = (hours: number) => new Date(Date.now() + hours * HOUR);
const inventoryCount = (userId: Oid) =>
	InventoryItemModel.countDocuments({ userId });

async function queuedOrder(
	buyer: Oid,
	fields: Parameters<typeof makeOffer>[0] = {},
	recipientId?: Oid,
	offFeed?: boolean
) {
	const offerId = await makeOffer({ deliveryHours: 24, ...fields });
	const res = await buySupplyOffer(
		buyer,
		offerId,
		{
			...credits,
			offFeed,
			recipientId: recipientId ? String(recipientId) : null,
		},
		key()
	);
	return { offerId, orderId: res.order.id };
}

describe("delivery job", () => {
	test("leaves an order alone until its delivery time", async () => {
		const u = await makeUser({ credits: 500 });
		await queuedOrder(u);
		await deliverDueOrders(later(23.99));
		expect(await inventoryCount(u)).toBe(0);
		expect((await ordersOf(u))[0]?.status).toBe("queued");
	});

	test("delivers a due order once, also when it runs twice or twice at once", async () => {
		const u = await makeUser({ credits: 500 });
		const itemId = await makeItem({ price: 2000 });
		const { orderId } = await queuedOrder(u, {
			items: [{ itemId, quantity: 3 }],
		});
		const due = later(24.01);
		const first = await deliverDueOrders(due);
		expect(first.failed).toEqual([]);
		expect(first.delivered).toBeGreaterThanOrEqual(1);
		await deliverDueOrders(due);
		await Promise.all([deliverDueOrders(due), deliverDueOrders(due)]);
		expect(await inventoryCount(u)).toBe(3);
		const order = await SupplyOrderModel.findById(orderId).lean();
		expect(order?.status).toBe("delivered");
		expect(order?.inventoryIds).toHaveLength(3);
		expect(
			await NotificationModel.countDocuments({
				recipientId: u,
				type: "supply.delivered",
			})
		).toBe(1);
		// Delivery moves no money: the ledger still holds only the price.
		expect(await ledgerSumOf(order as NonNullable<typeof order>)).toBe(-500);
		expect((await profileOf(u))?.credits).toBe(0);
	});

	test("an arrived order names the copies the buyer still has", async () => {
		const u = await makeUser({ credits: 500 });
		const itemId = await makeItem({ price: 2000 });
		await queuedOrder(u, { items: [{ itemId, quantity: 2 }] });
		const got = async () =>
			(await listMyOrders(u, { limit: 20 })).items[0]?.got;
		expect(await got()).toEqual([]);
		await deliverDueOrders(later(25));
		const rows = await InventoryItemModel.find({ userId: u }).lean();
		const names = rows.map((row) => ({
			copyId: String(row._id),
			itemId: String(itemId),
		}));
		expect(await got()).toHaveLength(2);
		expect(await got()).toEqual(expect.arrayContaining(names));
		// Given away since: the buttons may not act on it any more.
		await InventoryItemModel.updateOne(
			{ _id: rows[0]?._id },
			{ $set: { userId: await makeUser() } }
		);
		expect(await got()).toEqual(names.slice(1));
	});

	test("supply goods sell back for at most 60% of what was paid", async () => {
		const u = await makeUser({ gems: 10 });
		// A 20.00 item bought for 10 gems (worth 3.00): the buy-back is 1.80.
		const itemId = await makeItem({ price: 2000 });
		const offerId = await makeOffer({
			currency: "gems",
			items: [{ itemId, quantity: 1 }],
			price: 10,
		});
		await buySupplyOffer(u, offerId, { currency: "gems", price: 10 }, key());
		await deliverDueOrders(later(25));
		const row = await InventoryItemModel.findOne({ userId: u }).lean();
		expect(row?.paidPrice).toBe(300);
		expect(sellPrice({ price: 2000 }, row?.paidPrice)).toBe(180);
	});
});

describe("cancelling", () => {
	test("refunds the full price once and returns the stock unit and the limit slot", async () => {
		const u = await makeUser({ credits: 500 });
		const { offerId, orderId } = await queuedOrder(u, {
			perPlayerLimit: 1,
			stock: 1,
		});
		expect((await offerOf(offerId))?.stockRemaining).toBe(0);
		expect((await offerOf(offerId))?.soldOutAt).toBeInstanceOf(Date);
		const res = await cancelSupplyOrder(u, orderId);
		expect(res.refunded).toBe(500);
		expect(res.order.status).toBe("cancelled");
		expect((await profileOf(u))?.credits).toBe(500);
		const offer = await offerOf(offerId);
		expect(offer?.stockRemaining).toBe(1);
		expect(offer?.soldOutAt).toBeNull();
		expect(
			(await SupplyBuyerCountModel.findOne({ offerId, userId: u }).lean())
				?.count
		).toBe(0);
		// A second cancel returns the same order and moves nothing.
		const again = await cancelSupplyOrder(u, orderId);
		expect(again.refunded).toBe(0);
		expect(again.order.status).toBe("cancelled");
		expect((await profileOf(u))?.credits).toBe(500);
		expect((await offerOf(offerId))?.stockRemaining).toBe(1);
		const order = await SupplyOrderModel.findById(orderId).lean();
		expect(order?.refundedAmount).toBe(500);
		expect(await ledgerSumOf(order as NonNullable<typeof order>)).toBe(0);
		expect(
			await LedgerEntryModel.countDocuments({
				refId: orderId,
				refType: "SupplyOrder",
			})
		).toBe(1);
		// The freed unit and slot can be ordered again.
		await buySupplyOffer(u, offerId, credits, key());
		expect((await offerOf(offerId))?.stockRemaining).toBe(0);
	});

	test("copies of a limited item go back on sale, once, and only those the order took", async () => {
		const u = await makeUser({ credits: 1000 });
		const sold = async (id: string) =>
			(await StoreItemModel.findById(id).lean())?.limitSold;
		const itemId = await makeItem({ limitSold: 1, shopLimit: 3 });
		const items = [{ itemId, quantity: 2 }];
		const { orderId } = await queuedOrder(u, { items });
		expect(await sold(itemId)).toBe(3);
		await cancelSupplyOrder(u, orderId);
		await cancelSupplyOrder(u, orderId);
		expect(await sold(itemId)).toBe(1);
		// Limited only after the order: its copies were never counted.
		const late = await makeItem();
		const second = await queuedOrder(u, {
			items: [{ itemId: late, quantity: 1 }],
		});
		const rule = { limitSold: 1, shopLimit: 3 };
		await StoreItemModel.updateOne({ _id: late }, { $set: rule });
		await cancelSupplyOrder(u, second.orderId);
		expect(await sold(late)).toBe(1);
		// Counted under a limit that ended: the new one has its own count (#6111).
		const old = await queuedOrder(u, { items });
		const fresh = { limitSold: 3, limitStartedAt: later(1) };
		await StoreItemModel.updateOne({ _id: itemId }, { $set: fresh });
		await cancelSupplyOrder(u, old.orderId);
		expect(await sold(itemId)).toBe(3);
	});

	test("10 cancels at once refund once", async () => {
		const u = await makeUser({ credits: 500 });
		const { offerId, orderId } = await queuedOrder(u, { stock: 3 });
		const { ok, failed } = await race(10, () => cancelSupplyOrder(u, orderId));
		expect(failed.every(isConflict)).toBe(true);
		expect(ok.reduce((sum, r) => sum + r.refunded, 0)).toBe(500);
		expect((await profileOf(u))?.credits).toBe(500);
		expect((await offerOf(offerId))?.stockRemaining).toBe(3);
		expect(
			await LedgerEntryModel.countDocuments({
				refId: orderId,
				refType: "SupplyOrder",
			})
		).toBe(1);
	});

	test("only the buyer can cancel; a delivered order cannot be cancelled", async () => {
		const u = await makeUser({ credits: 500 });
		const other = await makeUser();
		const { orderId } = await queuedOrder(u);
		await expect(cancelSupplyOrder(other, orderId)).rejects.toMatchObject({
			code: "ORDER_NOT_FOUND",
		});
		await deliverDueOrders(later(25));
		await expect(cancelSupplyOrder(u, orderId)).rejects.toMatchObject({
			code: "ORDER_NOT_CANCELLABLE",
		});
		expect((await profileOf(u))?.credits).toBe(0);
		expect(await inventoryCount(u)).toBe(1);
	});

	test("cancel racing delivery: the player ends with the items or the money, never both", async () => {
		for (let round = 0; round < 8; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: independent rounds of one race
			const u = await makeUser({ credits: 500 });
			const { offerId, orderId } = await queuedOrder(u, { stock: 1 });
			const [cancelled, delivered] = await Promise.allSettled([
				cancelSupplyOrder(u, orderId),
				withTransaction((session) =>
					deliverOrder(orderId, session, { from: ["queued"], now: new Date() })
				),
			]);
			const order = await SupplyOrderModel.findById(orderId).lean();
			const balance = (await profileOf(u))?.credits;
			const items = await inventoryCount(u);
			if (order?.status === "delivered") {
				expect(cancelled.status).toBe("rejected");
				expect({ balance, items }).toEqual({ balance: 0, items: 1 });
				expect((await offerOf(offerId))?.stockRemaining).toBe(0);
			} else {
				expect(order?.status).toBe("cancelled");
				expect(
					delivered.status === "fulfilled" ? delivered.value : null
				).toBeNull();
				expect({ balance, items }).toEqual({ balance: 500, items: 0 });
				expect((await offerOf(offerId))?.stockRemaining).toBe(1);
			}
			expect(
				(await ledgerSumOf(order as NonNullable<typeof order>)) +
					(order?.status === "delivered" ? 500 : 0)
			).toBe(0);
		}
	});
});

describe("gifting", () => {
	test("the buyer pays, the other player gets the items and is told who sent them", async () => {
		const buyer = await makeUser({ credits: 500 }, { name: "Giver" });
		const friend = await makeUser({}, { name: "Friend" });
		const { orderId } = await queuedOrder(buyer, {}, friend);
		const mine = await listMyOrders(buyer, { limit: 20 });
		expect(mine.items[0]?.recipient?.id).toBe(String(friend));
		expect((await listMyOrders(friend, { limit: 20 })).items).toHaveLength(0);
		await deliverDueOrders(later(25));
		expect(await inventoryCount(friend)).toBe(1);
		expect(await inventoryCount(buyer)).toBe(0);
		// The sender gets no buttons for the friend's items.
		const [sent] = (await listMyOrders(buyer, { limit: 20 })).items;
		expect(sent).toMatchObject({ got: [], status: "delivered" });
		expect((await profileOf(buyer))?.credits).toBe(0);
		const note = await NotificationModel.findOne({
			recipientId: friend,
			type: "supply.gift",
		}).lean();
		expect(note?.message).toContain("Giver sent you a supply order");
		expect(String(note?.senderId)).toBe(String(buyer));
		expect(
			await NotificationModel.countDocuments({
				recipientId: buyer,
				type: "supply.delivered",
			})
		).toBe(1);
		// The recipient cannot cancel or see the buyer's order.
		await expect(cancelSupplyOrder(friend, orderId)).rejects.toMatchObject({
			code: "ORDER_NOT_FOUND",
		});
	});

	test("a gift kept off the drops feed arrives without a feed row", async () => {
		const buyer = await makeUser({ credits: 1000 });
		const friend = await makeUser();
		await queuedOrder(buyer, {}, friend, true);
		await deliverDueOrders(later(25));
		expect(await inventoryCount(friend)).toBe(1);
		expect(await ItemDropModel.countDocuments({ userId: friend })).toBe(0);
		const created = await ItemHistoryModel.findOne({
			event: "created",
			holderId: friend,
		}).lean();
		expect(created?.offFeed).toBe(true);
		await queuedOrder(buyer, {}, friend);
		await deliverDueOrders(later(25));
		expect(await ItemDropModel.countDocuments({ userId: friend })).toBe(1);
	});

	test("a cancelled gift refunds the buyer; picking yourself is a plain order", async () => {
		const buyer = await makeUser({ credits: 1000 });
		const friend = await makeUser();
		const { orderId } = await queuedOrder(buyer, {}, friend);
		await cancelSupplyOrder(buyer, orderId);
		expect((await profileOf(buyer))?.credits).toBe(1000);
		expect((await profileOf(friend))?.credits).toBe(0);
		const self = await queuedOrder(buyer, {}, buyer);
		const order = await SupplyOrderModel.findById(self.orderId).lean();
		expect(String(order?.recipientId)).toBe(String(buyer));
		await expect(
			buySupplyOffer(
				buyer,
				await makeOffer(),
				{ ...credits, recipientId: "a".repeat(24) },
				key()
			)
		).rejects.toMatchObject({ code: "INVALID_RECIPIENT" });
	});
});

describe("a recipient who deleted their account", () => {
	test("the buyer gets the full price back and a notice, once", async () => {
		const buyer = await makeUser({ credits: 500 });
		const friend = await makeUser();
		const { orderId } = await queuedOrder(buyer, {}, friend);
		expect((await profileOf(buyer))?.credits).toBe(0);
		await ProfileModel.deleteOne({ userId: friend });
		const { failed } = await deliverDueOrders(later(25));
		expect(failed.map((f) => f.orderId)).not.toContain(orderId);
		await deliverDueOrders(later(26));
		expect((await profileOf(buyer))?.credits).toBe(500);
		expect(await inventoryCount(friend)).toBe(0);
		expect(await SupplyOrderModel.findById(orderId).lean()).toMatchObject({
			refundedAmount: 500,
			status: "refunded",
		});
		expect(
			await NotificationModel.countDocuments({
				recipientId: buyer,
				type: "supply.refunded",
			})
		).toBe(1);
	});

	test("an order of a buyer who is gone too is reported once and not tried again", async () => {
		const buyer = await makeUser({ credits: 500 });
		const { orderId } = await queuedOrder(buyer);
		await ProfileModel.deleteOne({ userId: buyer });
		const failedIds = async (hours: number) =>
			(await deliverDueOrders(later(hours))).failed.map((f) => f.orderId);
		expect(await failedIds(25)).toContain(orderId);
		expect(await failedIds(26)).not.toContain(orderId);
		expect((await SupplyOrderModel.findById(orderId).lean())?.status).toBe(
			"failed"
		);
	});
});

describe("staff order actions", () => {
	test("refund: full price back once, stock returned, logged with the reason", async () => {
		const u = await makeUser({ credits: 500 });
		const { offerId, orderId } = await queuedOrder(u, { stock: 2 });
		const res = await actOnOrder("refund", orderId, staff, "Wrong item listed");
		expect(res.refunded).toBe(500);
		expect(res.order.status).toBe("refunded");
		expect(res.order.reason).toBe("Wrong item listed");
		expect((await profileOf(u))?.credits).toBe(500);
		expect((await offerOf(offerId))?.stockRemaining).toBe(2);
		await expect(
			actOnOrder("refund", orderId, staff, "Again")
		).rejects.toMatchObject({ code: "ORDER_NOT_ACTIONABLE" });
		await expect(cancelSupplyOrder(u, orderId)).rejects.toMatchObject({
			code: "ORDER_NOT_CANCELLABLE",
		});
		expect((await profileOf(u))?.credits).toBe(500);
		const order = await SupplyOrderModel.findById(orderId).lean();
		expect(await ledgerSumOf(order as NonNullable<typeof order>)).toBe(0);
		const log = await ServerLogModel.findOne({
			message: { $regex: orderId },
		}).lean();
		expect(log?.message).toContain("refunded supply order");
		expect(log?.message).toContain("reason: Wrong item listed");
		// The job has nothing to deliver for it.
		await deliverDueOrders(later(25));
		expect(await inventoryCount(u)).toBe(0);
	});

	test("fail holds the order and the money; the job skips it; staff then deliver or refund", async () => {
		const u = await makeUser({ credits: 1000 });
		const a = await queuedOrder(u);
		const b = await queuedOrder(u);
		await actOnOrder("fail", a.orderId, staff, "Checking the buyer");
		await actOnOrder("fail", b.orderId, staff, "Checking the buyer");
		await deliverDueOrders(later(25));
		expect(await inventoryCount(u)).toBe(0);
		expect((await profileOf(u))?.credits).toBe(0);
		await expect(cancelSupplyOrder(u, a.orderId)).rejects.toMatchObject({
			code: "ORDER_NOT_CANCELLABLE",
		});
		await actOnOrder("deliver", a.orderId, staff, "Buyer is fine");
		expect(await inventoryCount(u)).toBe(1);
		await expect(
			actOnOrder("refund", a.orderId, staff, "Too late")
		).rejects.toMatchObject({ code: "ORDER_NOT_ACTIONABLE" });
		await actOnOrder("refund", b.orderId, staff, "Buyer asked");
		expect((await profileOf(u))?.credits).toBe(500);
		expect(await inventoryCount(u)).toBe(1);
	});

	test("deliver now and refund at once: one of them wins", async () => {
		const u = await makeUser({ credits: 500 });
		const { orderId } = await queuedOrder(u);
		await Promise.allSettled([
			actOnOrder("deliver", orderId, staff, "Deliver early"),
			actOnOrder("refund", orderId, staff, "Refund it"),
		]);
		const order = await SupplyOrderModel.findById(orderId).lean();
		const balance = (await profileOf(u))?.credits;
		const items = await inventoryCount(u);
		expect(["delivered", "refunded"]).toContain(String(order?.status));
		expect({ balance, items }).toEqual(
			order?.status === "delivered"
				? { balance: 0, items: 1 }
				: { balance: 500, items: 0 }
		);
	});
});

describe("ledger", () => {
	test("for one buyer, the ledger deltas equal what was paid minus what was refunded", async () => {
		const u = await makeUser({ credits: 5000 });
		const kept = await queuedOrder(u, { price: 500 });
		const cancelled = await queuedOrder(u, { price: 500 });
		const refunded = await queuedOrder(u, { price: 500 });
		await cancelSupplyOrder(u, cancelled.orderId);
		await actOnOrder("refund", refunded.orderId, staff, "Staff refund");
		await deliverDueOrders(later(25));
		const rows = await LedgerEntryModel.find({ userId: u }).lean();
		const sum = rows.reduce((n, r) => n + (r.delta ?? 0), 0);
		// Paid 3 × 500, got 2 × 500 back.
		expect(sum).toBe(-500);
		expect((await profileOf(u))?.credits).toBe(4500);
		expect(rows.filter((r) => r.reason === "supply.order")).toHaveLength(3);
		expect(rows.filter((r) => r.reason === "supply.cancel")).toHaveLength(1);
		expect(rows.filter((r) => r.reason === "supply.refund")).toHaveLength(1);
		expect(await inventoryCount(u)).toBe(1);
		expect((await SupplyOrderModel.findById(kept.orderId).lean())?.status).toBe(
			"delivered"
		);
	});
});
