// A gift order arrives days after it was paid. A ban, a trade ban or a block
// that came in between stops it: the buyer gets the price back, once, and the
// notice does not say why.
import { describe, expect, test } from "bun:test";
import {
	BanModel,
	BlockModel,
	InventoryItemModel,
	NotificationModel,
	SupplyOrderModel,
} from "@hype/db";

import { makeUser, type Oid, profileOf, setupTestDb } from "../test-helpers";
import { giveTestTradeBan } from "../testing/trade-standing";
import { deliverDueOrders } from "./delivery";
import { actOnOrder } from "./order-admin";
import { buySupplyOffer } from "./orders";
import { HOUR, key, ledgerSumOf, makeOffer, offerOf } from "./supply-fixtures";

setupTestDb("supply-gift-stopped");

/** What the notice keeps to itself. */
const CAUSE = /\bban|\bblock/i;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);
const itemsOf = (userId: Oid) => InventoryItemModel.countDocuments({ userId });
const steamIdOf = async (userId: Oid) =>
	(await profileOf(userId))?.steamId ?? "";
const tradeBan = async (userId: Oid) =>
	giveTestTradeBan(userId, await steamIdOf(userId));

async function order(buyer: Oid, recipient: Oid | null) {
	const offerId = await makeOffer({ deliveryHours: 24, stock: 2 });
	const res = await buySupplyOffer(
		buyer,
		offerId,
		{
			currency: "credits",
			price: 500,
			recipientId: recipient ? String(recipient) : null,
		},
		key()
	);
	return { offerId, orderId: res.order.id };
}

type Stop = (buyer: Oid, friend: Oid) => Promise<unknown>;
const STOPS: [string, Stop][] = [
	[
		"a ban of the recipient",
		async (_buyer, friend) =>
			BanModel.create({
				createdAt: new Date(),
				permanent: true,
				reason: "test",
				steamId: await steamIdOf(friend),
				userId: friend,
			}),
	],
	["a trade ban of the recipient", (_buyer, friend) => tradeBan(friend)],
	["a trade ban of the buyer", (buyer) => tradeBan(buyer)],
	[
		"a block by the recipient",
		(buyer, friend) =>
			BlockModel.create({ blockedId: buyer, blockerId: friend }),
	],
];

describe("a gift order stopped after it was paid", () => {
	for (const [what, stop] of STOPS) {
		test(`${what} gives the buyer the price back, once`, async () => {
			const buyer = await makeUser({ credits: 500 });
			const friend = await makeUser();
			const { offerId, orderId } = await order(buyer, friend);
			await stop(buyer, friend);
			const { failed } = await deliverDueOrders(later(25));
			expect(failed.map((f) => f.orderId)).not.toContain(orderId);
			await deliverDueOrders(later(26));
			expect(await itemsOf(friend)).toBe(0);
			expect((await profileOf(buyer))?.credits).toBe(500);
			expect((await offerOf(offerId))?.stockRemaining).toBe(2);
			const settled = await SupplyOrderModel.findById(orderId).lean();
			expect(settled).toMatchObject({
				refundedAmount: 500,
				status: "refunded",
			});
			expect(await ledgerSumOf(settled as NonNullable<typeof settled>)).toBe(0);
			const notes = await NotificationModel.find({
				recipientId: { $in: [buyer, friend] },
				type: { $in: ["supply.gift", "supply.refunded"] },
			}).lean();
			expect(notes.map((n) => String(n.recipientId))).toEqual([String(buyer)]);
			expect(notes[0]?.message).not.toMatch(CAUSE);
		});
	}

	test("an order for yourself still arrives", async () => {
		const buyer = await makeUser({ credits: 500 });
		await order(buyer, null);
		await tradeBan(buyer);
		await deliverDueOrders(later(25));
		expect(await itemsOf(buyer)).toBe(1);
	});

	test("staff can still deliver it by hand", async () => {
		const buyer = await makeUser({ credits: 500 });
		const friend = await makeUser();
		const { orderId } = await order(buyer, friend);
		await tradeBan(friend);
		const staff = {
			id: String(await makeUser()),
			name: "Staff",
			steamId: "76561198000000001",
		};
		const res = await actOnOrder("deliver", orderId, staff, "Checked");
		expect(res.order.status).toBe("delivered");
		expect(await itemsOf(friend)).toBe(1);
	});
});
