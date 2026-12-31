// Gems exchange spend paths and staff tools.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ExchangeOrderModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
	StockModel,
} from "@hype/db";

import { getStock, orderHistory, sellGems, withdrawGems } from "./exchange";
import { processOrders } from "./exchange-admin";
import { adminAddCredits, adminAddGems } from "./exchange-grants";
import { createTf2Order, expireUnpaidOrders } from "./exchange-tf2";
import {
	ledgerOf,
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { openWithdrawals } from "./testing/open-withdrawals";
import { getProfileByUserId } from "./users";

setupTestDb("exchange");
beforeAll(openWithdrawals);

const { ObjectId } = mongoose.Types;
const key = () => crypto.randomUUID();

beforeEach(async () => {
	await StockModel.deleteMany({});
});

describe("sell gems", () => {
	test("1 gem = 30 cents, atomically, with the order as ledger ref", async () => {
		const userId = await makeUser({ gems: 100 });
		const res = await sellGems(userId, 100, key());
		const p = await profileOf(userId);
		expect(p?.gems).toBe(0);
		expect(p?.credits).toBe(3000);
		const rows = await ledgerOf(userId, "exchange.sell");
		expect(rows.map((r) => r.refId)).toEqual([res.order.id, res.order.id]);
	});

	test("insufficient gems → no order, no credits", async () => {
		const userId = await makeUser({ gems: 99 });
		await expect(sellGems(userId, 100, key())).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect((await profileOf(userId))?.credits).toBe(0);
		expect(await ExchangeOrderModel.countDocuments({ userId })).toBe(0);
	});

	test("concurrent sells with gems for one → exactly one", async () => {
		const userId = await makeUser({ gems: 100 });
		const { ok } = await race(8, () => sellGems(userId, 100, key()));
		expect(ok).toHaveLength(1);
		expect((await profileOf(userId))?.credits).toBe(3000);
	});

	test("order history uses the standard page shape", async () => {
		const userId = await makeUser({ gems: 300 });
		await sellGems(userId, 100, key());
		await sellGems(userId, 100, key());
		const page = await orderHistory(userId, "history", 1, 1);
		expect(page).toMatchObject({ limit: 1, page: 1, pages: 2, total: 2 });
		expect(page.items).toHaveLength(1);
		expect(page.pendingCount).toBe(0);
	});

	test("replay returns the stored order; a different amount under the key → 422", async () => {
		const userId = await makeUser({ gems: 100 });
		const k = key();
		const first = await sellGems(userId, 100, k);
		// Balance is now 0: a re-run would fail with INSUFFICIENT_FUNDS.
		const again = await sellGems(userId, 100, k);
		expect(again.replayed).toBe(true);
		expect(again.order.id).toBe(first.order.id);
		await expect(sellGems(userId, 50, k)).rejects.toMatchObject({
			code: "IDEMPOTENCY_KEY_REUSED",
		});
	});
});

describe("withdraw gems", () => {
	test("reserves stock; refund restores gems + stock once, per-order ledger refs", async () => {
		await StockModel.create({ priceCents: 5, quantity: 3, type: "refined" });
		const userId = await makeUser({ gems: 5000 });
		const res = await withdrawGems(userId, 2, key());
		expect(res.order.amount).toBe(18); // scrap
		expect((await profileOf(userId))?.gems).toBe(3000);
		expect((await getStock()).refined.quantity).toBe(1);
		await expect(withdrawGems(userId, 2, key())).rejects.toMatchObject({
			code: "OUT_OF_STOCK",
		});
		const admin = { id: new ObjectId(), name: "admin" };
		const refunds = await race(3, () =>
			processOrders("refund", { userId: String(userId) }, admin)
		);
		expect(refunds.ok).toHaveLength(1);
		expect((await profileOf(userId))?.gems).toBe(5000);
		expect((await getStock()).refined.quantity).toBe(3);
		const [refund] = await ledgerOf(userId, "exchange.refund");
		expect(refund?.refId).toBe(res.order.id);
	});

	test("replay after stock ran out returns the stored order (not OUT_OF_STOCK)", async () => {
		await StockModel.create({ priceCents: 5, quantity: 1, type: "refined" });
		const userId = await makeUser({ gems: 5000 });
		const k = key();
		const first = await withdrawGems(userId, 1, k);
		const again = await withdrawGems(userId, 1, k);
		expect(again.replayed).toBe(true);
		expect(again.order.id).toBe(first.order.id);
		expect((await profileOf(userId))?.gems).toBe(4000);
	});

	test("concurrent withdrawals cannot oversell stock", async () => {
		await StockModel.create({ priceCents: 5, quantity: 2, type: "refined" });
		const userId = await makeUser({ gems: 100_000 });
		const { ok } = await race(6, () => withdrawGems(userId, 1, key()));
		expect(ok).toHaveLength(2);
		expect((await getStock()).refined.quantity).toBe(0);
		expect((await profileOf(userId))?.gems).toBe(98_000);
	});

	test("insufficient gems reserves no stock", async () => {
		await StockModel.create({ priceCents: 5, quantity: 2, type: "refined" });
		const userId = await makeUser({ gems: 999 });
		await expect(withdrawGems(userId, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
			details: { requirements: [{ have: 999, key: "gems", need: 1000 }] },
		});
		expect((await getStock()).refined.quantity).toBe(2);
	});

	test("deliver and fail notify the user; fail does not refund", async () => {
		await StockModel.create({ priceCents: 5, quantity: 5, type: "refined" });
		const userId = await makeUser({ gems: 3000 });
		const a = await withdrawGems(userId, 1, key());
		const b = await withdrawGems(userId, 1, key());
		const admin = { id: new ObjectId(), name: "admin" };
		await processOrders("deliver", { orderId: a.order.id }, admin);
		await processOrders("fail", { orderId: b.order.id }, admin);
		expect((await profileOf(userId))?.gems).toBe(1000);
		const notes = await NotificationModel.find({ recipientId: userId }).lean();
		expect(notes.map((n) => n.type).sort()).toEqual([
			"exchange.delivered",
			"exchange.failed",
		]);
		// The same words go to buyers of keys and metal (#4325).
		for (const note of notes) {
			expect(note.message).toStartWith("Your exchange order ");
		}
	});
});

describe("staff grants", () => {
	test("adminAddGems credits once with a delivered order as ledger ref", async () => {
		const userId = await makeUser();
		const target = await getProfileByUserId(userId);
		const adminId = new ObjectId();
		const res = await adminAddGems(target, 1500, true, {
			id: adminId,
			name: "root",
		});
		expect(res.balance).toBe(1500);
		const [entry] = await ledgerOf(userId, "promotion.gems");
		expect(entry?.refId).toBe(res.order?.id);
		expect(entry?.meta).toMatchObject({ by: String(adminId) });
		// The grant is in the staff log, attributed to the admin.
		const staffLog = await ServerLogModel.findOne({ actorId: adminId }).lean();
		expect(staffLog?.message).toContain(
			`gave away 1500 gems to "${target.steamId}"`
		);
		await expect(
			adminAddGems(target, 0, false, { id: new ObjectId(), name: "root" })
		).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
	});

	test("gems that staff add cannot be withdrawn, and say so in the ledger", async () => {
		const userId = await makeUser();
		const target = await getProfileByUserId(userId);
		const admin = { id: new ObjectId(), name: "root" };
		await adminAddGems(target, 500, false, admin);
		expect(await ledgerOf(userId, "exchange.staff-gems")).toHaveLength(1);
		expect(await ledgerOf(userId, "exchange.buy")).toHaveLength(0);
		expect(await profileOf(userId)).toMatchObject({
			gems: 500,
			gemsWithdrawable: 0,
		});
	});

	test("adminAddCredits takes integer cents", async () => {
		const userId = await makeUser({ credits: 50 });
		const target = await getProfileByUserId(userId);
		const adminId = new ObjectId();
		const res = await adminAddCredits(target, 1234, {
			id: adminId,
			name: "root",
		});
		expect(res.balance).toBe(1284);
		expect(
			(await ServerLogModel.findOne({ actorId: adminId }).lean())?.message
		).toContain("added $12.34 credits");
		expect(res.order?.amount).toBe(1234);
		await expect(
			adminAddCredits(target, 12.5, { id: new ObjectId(), name: "root" })
		).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
		expect((await profileOf(userId))?.credits).toBe(1284);
	});

	test("a staff grant runs once per request id; a repeat returns the stored order (chaos-01)", async () => {
		const userId = await makeUser({ credits: 0, gems: 0 });
		const target = await getProfileByUserId(userId);
		const admin = { id: new ObjectId(), name: "root" };
		const requestId = key();
		const [a, b] = await Promise.all([
			adminAddCredits(target, 100, admin, requestId),
			adminAddCredits(target, 100, admin, requestId),
		]);
		const again = await adminAddCredits(target, 100, admin, requestId);
		expect(a.order?.id).toBe(b.order?.id as string);
		expect(again.order?.id).toBe(a.order?.id as string);
		expect(again.balance).toBe(100);
		expect((await profileOf(userId))?.credits).toBe(100);
		expect(await ledgerOf(userId, "exchange.staff-credits")).toHaveLength(1);
		expect(await ledgerOf(userId, "exchange.buy-credits")).toHaveLength(0);
		await expect(
			adminAddCredits(target, 200, admin, requestId)
		).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });

		const gemsId = key();
		await adminAddGems(target, 500, true, admin, gemsId);
		const replay = await adminAddGems(target, 500, true, admin, gemsId);
		expect(replay.balance).toBe(500);
		expect((await profileOf(userId))?.gems).toBe(500);
	});
});

describe("tf2 orders", () => {
	test("priced from stock, needs a trade URL, unpaid orders expire", async () => {
		await StockModel.create({ priceCents: 250, quantity: 5, type: "key" });
		const u = await makeUser();
		const order = await createTf2Order(u, "key", 2);
		expect(order.priceCents).toBe(500);
		expect(order.status).toBe("awaiting_payment");
		await expect(createTf2Order(u, "key", 6)).rejects.toMatchObject({
			code: "OUT_OF_STOCK",
		});
		const noTrade = await makeUser({}, { tradeUrl: "" });
		await expect(createTf2Order(noTrade, "key", 1)).rejects.toMatchObject({
			code: "TRADE_URL_REQUIRED",
		});
		expect(
			await expireUnpaidOrders(0, new Date(Date.now() + 1000))
		).toBeGreaterThanOrEqual(1);
		expect(await ExchangeOrderModel.exists({ _id: order.id })).toBeNull();
	});
});
