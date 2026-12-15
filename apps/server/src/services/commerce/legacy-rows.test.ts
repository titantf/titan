// Readers of the gems exchange and the payment history on rows exactly as
// the legacy import wrote them (production, 9 Dec 2026): exchange orders
// with no createdAt, one whose legacy date was NULL (no `date` either), and
// a gift card coupon without createdAt. None may throw; the missing date is
// the time the import wrote the row (its ObjectId).
import { describe, expect, test } from "bun:test";

import { CouponModel, ExchangeOrderModel, mongoose } from "@hype/db";
import { objectIdHexAt } from "@hype/db/testing";

import { billingHistory } from "./billing";
import {
	type ExchangeOrderLean,
	exchangeOverview,
	orderHistory,
} from "./exchange";
import { toMetalOrder } from "./metal-orders";
import { makeUser, setupTestDb } from "./test-helpers";

setupTestDb("legacy-rows");

const WRITTEN = new Date("2026-12-09T00:42:00.000Z");
const LEGACY = new Date("2019-05-01T10:00:00.000Z");
// One id per row, each with the import's time (see objectIdHexAt).
const importedId = () => new mongoose.Types.ObjectId(objectIdHexAt(WRITTEN));

async function seed() {
	// Each test seeds the same legacy ids and coupon code (unique indexes).
	await Promise.all([
		ExchangeOrderModel.collection.deleteMany({}),
		CouponModel.collection.deleteMany({}),
	]);
	const userId = await makeUser();
	const dated = importedId();
	const undated = importedId();
	await ExchangeOrderModel.collection.insertMany([
		{
			_id: dated,
			amount: 100,
			date: LEGACY,
			legacyId: 501,
			status: "delivered",
			type: "Buy Gems",
			userId,
		},
		{
			_id: undated,
			amount: 50,
			legacyId: 502,
			status: "delivered",
			type: "Buy Gems",
			userId,
		},
	]);
	await CouponModel.collection.insertOne({
		_id: importedId(),
		code: "LEGACYGIFT",
		kind: "giftcard",
		legacyId: 77,
		purchasedById: userId,
		rewardAmount: 500,
		usesRemaining: 1,
	});
	return { dated, undated, userId };
}

describe("legacy rows without timestamps", () => {
	test("order history and the exchange dashboard answer, the NULL date is the import time", async () => {
		const { dated, undated, userId } = await seed();
		const page = await orderHistory(userId, "history", 1, 10);
		const dates = new Map(page.items.map((o) => [o.id, o.date]));
		expect(dates.get(String(dated))).toBe(LEGACY.toISOString());
		expect(dates.get(String(undated))).toBe(WRITTEN.toISOString());
		const overview = await exchangeOverview(userId);
		expect(overview.recent).toHaveLength(2);
		expect(overview.recent.every((o) => o.txHash.length === 64)).toBe(true);
	});

	test("payment history lists the imported gift card and gem orders", async () => {
		const { userId } = await seed();
		const history = await billingHistory(userId);
		expect(history.giftcards).toEqual([
			expect.objectContaining({
				code: "LEGACYGIFT",
				createdAt: WRITTEN.toISOString(),
			}),
		]);
		expect(history.gems).toHaveLength(2);
	});

	test("a metal order view without a date uses the import time", () => {
		const order: ExchangeOrderLean = {
			_id: importedId(),
			amount: 1,
			status: "awaiting_trade",
			type: "Buy Gems",
			userId: new mongoose.Types.ObjectId(),
		};
		const view = toMetalOrder(order);
		expect(view.createdAt).toBe(WRITTEN.toISOString());
	});
});
