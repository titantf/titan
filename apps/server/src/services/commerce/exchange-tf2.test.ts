// Keys and metal by card (./exchange-tf2.ts) are held from the order on: two
// buyers never pay for the same last key, and a key that is being paid for is
// not given away for gems, nor the other way round.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { ExchangeOrderModel, mongoose, StockModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { key } from "../tf2/trading/testing/board";
import {
	createTf2Order,
	dropUnstartedOrder,
	expireUnpaidOrders,
	markTf2OrderPaid,
	UNPAID_ORDER_MAX_AGE_MS,
} from "./exchange-tf2";
import { readBotItems, withdrawStock } from "./item-stock";
import { withdrawItems } from "./item-withdraw";
import { makeUser, type Oid, race, setupTestDb } from "./test-helpers";
import {
	botConfig,
	botHolds,
	closeBotStock,
	openBotStock,
} from "./testing/bot-stock";
import { openWithdrawals } from "./testing/open-withdrawals";

setupTestDb("exchange-tf2");
beforeAll(openWithdrawals);
afterAll(closeBotStock);

/** 380 scrap at 1,000 gems per nine, rounded up. */
const KEY_GEMS = 42_223;
const GONE = { code: "OUT_OF_STOCK", status: 409 };

const keysInStock = async () =>
	(await StockModel.findOne({ type: "key" }).lean())?.quantity;
const setKeys = (quantity: number) =>
	StockModel.updateOne({ type: "key" }, { $set: { quantity } });
const orderRow = (id: string) => ExchangeOrderModel.findById(id).lean();

const pay = (orderId: string, userId: Oid, cents: number) =>
	withTransaction((session) =>
		markTf2OrderPaid(
			orderId,
			String(userId),
			cents,
			new mongoose.Types.ObjectId(),
			session
		)
	);

async function keyForGems(userId: Oid, rowKey: string) {
	return await withdrawItems(
		botConfig,
		userId,
		{ items: [{ key: rowKey, quantity: 1 }], total: KEY_GEMS },
		crypto.randomUUID()
	);
}
const keyRow = async () => (await withdrawStock(botConfig)).items[0];

beforeEach(async () => {
	await ExchangeOrderModel.deleteMany({});
	await openBotStock();
});

test("two buyers at once: one gets the last key, and paying takes no second one", async () => {
	await setKeys(1);
	const buyers = [await makeUser(), await makeUser()] as const;
	const { failed, ok } = await race(2, async (i) => {
		const userId = buyers[i as 0 | 1];
		return { order: await createTf2Order(userId, "key", 1), userId };
	});
	expect(failed).toHaveLength(1);
	expect(failed[0]).toMatchObject(GONE);
	expect(await keysInStock()).toBe(0);
	const [won] = ok;
	if (!won) {
		throw new Error("nobody got the key");
	}
	expect(await pay(won.order.id, won.userId, 169)).toEqual({ ok: true });
	expect(await keysInStock()).toBe(0);
	expect(await orderRow(won.order.id)).toMatchObject({
		note: "",
		status: "pending",
		stockReserved: 1,
	});
});

test("a checkout that is not made or never paid gives its keys back once", async () => {
	await setKeys(3);
	const player = await makeUser();
	const first = await createTf2Order(player, "key", 2);
	expect(await keysInStock()).toBe(1);
	expect(await dropUnstartedOrder(first.id, player)).toBe(true);
	expect(await dropUnstartedOrder(first.id, player)).toBe(false);
	expect(await keysInStock()).toBe(3);

	await createTf2Order(player, "key", 3);
	expect(await expireUnpaidOrders()).toBe(0);
	const later = new Date(Date.now() + UNPAID_ORDER_MAX_AGE_MS + 60_000);
	expect(await expireUnpaidOrders(UNPAID_ORDER_MAX_AGE_MS, later)).toBe(1);
	expect(await expireUnpaidOrders(UNPAID_ORDER_MAX_AGE_MS, later)).toBe(0);
	expect(await keysInStock()).toBe(3);
});

test("a player holds keys for the newest checkout only; the older one can still be paid", async () => {
	await setKeys(3);
	const player = await makeUser();
	const older = await createTf2Order(player, "key", 3);
	const newest = await createTf2Order(player, "key", 1);
	expect(await keysInStock()).toBe(2);
	expect((await orderRow(older.id))?.stockReserved).toBe(0);
	expect((await orderRow(newest.id))?.stockReserved).toBe(1);

	// Three are not there any more: staff see why.
	expect(await pay(older.id, player, 3 * 169)).toEqual({ ok: true });
	expect(await orderRow(older.id)).toMatchObject({
		note: "paid while out of stock",
		status: "pending",
		stockReserved: 0,
	});
	expect(await keysInStock()).toBe(2);
});

test("a key that is being paid for is not given away for gems", async () => {
	await botHolds([key("1")]);
	const row = await keyRow();
	expect(row?.available).toBe(1);
	const buyer = await makeUser();
	const order = await createTf2Order(
		buyer,
		"key",
		1,
		await readBotItems(botConfig)
	);
	expect(await keyRow()).toBeUndefined();
	const player = await makeUser({ gems: KEY_GEMS });
	await expect(keyForGems(player, row?.key ?? "")).rejects.toMatchObject({
		code: "ITEMS_TAKEN",
	});
	await dropUnstartedOrder(order.id, buyer);
	expect((await keyRow())?.available).toBe(1);
});

test("a key that went for gems is not sold by card", async () => {
	await botHolds([key("1")]);
	const row = await keyRow();
	await keyForGems(await makeUser({ gems: KEY_GEMS }), row?.key ?? "");
	const buyer = await makeUser();
	await expect(
		createTf2Order(buyer, "key", 1, await readBotItems(botConfig))
	).rejects.toMatchObject(GONE);
	expect(await keysInStock()).toBe(10);
	expect(await ExchangeOrderModel.countDocuments({ userId: buyer })).toBe(0);

	// While the bot hands nothing out for gems, the number in stock decides.
	const off = {
		...botConfig,
		payouts: { ...botConfig.payouts, items: false },
	};
	await createTf2Order(buyer, "key", 1, await readBotItems(off));
	expect(await keysInStock()).toBe(9);
});

test("by card and for gems at the same moment: one of them gets the last key", async () => {
	await botHolds([key("1")]);
	const row = await keyRow();
	const bot = await readBotItems(botConfig);
	const buyer = await makeUser();
	const player = await makeUser({ gems: KEY_GEMS });
	const { failed, ok } = await race<unknown>(2, (i) =>
		i === 0
			? createTf2Order(buyer, "key", 1, bot)
			: keyForGems(player, row?.key ?? "")
	);
	expect([ok.length, failed.length]).toEqual([1, 1]);
	expect(["OUT_OF_STOCK", "ITEMS_TAKEN"]).toContain(
		(failed[0] as { code: string }).code
	);
});
