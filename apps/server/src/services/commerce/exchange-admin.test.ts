// The staff queue of exchange orders: what a confirm covers (#4258) and how the
// rows are ordered (#4265).
import { describe, expect, test } from "bun:test";
import {
	ExchangeOrderModel,
	type ExchangeOrderStatus,
	mongoose,
} from "@hype/db";

import { adminQueue, previewOrders, processOrders } from "./exchange-admin";
import { makeUser, setupTestDb } from "./test-helpers";

setupTestDb("exchange-admin");

const actor = { id: new mongoose.Types.ObjectId(), name: "admin" };

const placeKeys = async (
	userId: mongoose.Types.ObjectId,
	amount: number,
	status: ExchangeOrderStatus = "pending"
) => {
	const [order] = await ExchangeOrderModel.create([
		{ amount, status, type: "Buy Keys", userId },
	]);
	return String(order?._id);
};
const statusOf = async (id: string) =>
	(await ExchangeOrderModel.findById(id).lean())?.status;

describe("confirming a row of the queue", () => {
	test("changes the orders that the preview showed", async () => {
		const userId = await makeUser();
		const ids = [await placeKeys(userId, 1), await placeKeys(userId, 2)];
		const row = { type: "Buy Keys" as const, userId: String(userId) };
		const { orderIds } = await previewOrders("deliver", row);
		expect(orderIds).toEqual(ids);
		const target = { ...row, seenOrderIds: orderIds };
		const done = await processOrders("deliver", target, actor);
		expect(done.updated).toBe(2);
	});

	test("is refused when an order came or went since the preview", async () => {
		const userId = await makeUser();
		const first = await placeKeys(userId, 1);
		const row = { type: "Buy Keys" as const, userId: String(userId) };
		const shown = (await previewOrders("deliver", row)).orderIds;
		const later = await placeKeys(userId, 5);
		await expect(
			processOrders("deliver", { ...row, seenOrderIds: shown }, actor)
		).rejects.toMatchObject({ code: "ORDERS_CHANGED", status: 409 });
		expect(await statusOf(first)).toBe("pending");
		expect(await statusOf(later)).toBe("pending");

		const both = (await previewOrders("deliver", row)).orderIds;
		await processOrders("fail", { orderId: first }, actor);
		await processOrders("refund", { orderId: first }, actor);
		await expect(
			processOrders("deliver", { ...row, seenOrderIds: both }, actor)
		).rejects.toMatchObject({ code: "ORDERS_CHANGED" });
		expect(await statusOf(later)).toBe("pending");
	});
});

describe("the queue", () => {
	test("a player with a pending and a failed order is pending, above failed ones", async () => {
		await ExchangeOrderModel.deleteMany({});
		const [failed, mixed, small] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		await placeKeys(failed, 90, "failed");
		await placeKeys(mixed, 4, "failed");
		await placeKeys(mixed, 6);
		await placeKeys(small, 1);
		const rows = await adminQueue();
		expect(rows.map((r) => [r.user.id, r.status, r.amount])).toEqual([
			[String(mixed), "pending", 10],
			[String(small), "pending", 1],
			[String(failed), "failed", 90],
		]);
	});
});
