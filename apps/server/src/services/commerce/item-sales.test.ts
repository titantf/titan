// The shop's sold counts per item (#1631): counted from the orders, shown on
// the item, the tiles and in the "Best selling" order.
import { describe, expect, test } from "bun:test";

import {
	ItemSalesModel,
	mongoose,
	ShopPurchaseModel,
	SupplyOrderModel,
	type SupplyOrderStatusValue,
} from "@hype/db";
import { objectIdHexAt } from "@hype/db/testing";

import { clearCache } from "../stats/cache";
import { getItemDetail, listCatalog } from "./catalog";
import {
	chartDays,
	countItemSales,
	itemNumbers,
	withSoldThisWeek,
} from "./item-sales";
import { makeItem, setupTestDb } from "./test-helpers";

setupTestDb("item-sales");

const { ObjectId } = mongoose.Types;
const DAY_MS = 86_400_000;

/** One order of `copies` of an item, `daysAgo` days ago. */
function bought(itemId: string, copies: number, daysAgo = 0, price = 500) {
	const at = new Date(Date.now() - daysAgo * DAY_MS);
	return ShopPurchaseModel.create({
		_id: new ObjectId(objectIdHexAt(at)),
		createdAt: at,
		currency: "credits",
		items: Array.from({ length: copies }, () => ({ itemId, price })),
		kind: "cart",
		requestId: String(new ObjectId()),
		total: price * copies,
		userId: new ObjectId(),
	});
}

describe("chartDays", () => {
	const now = new Date("2026-12-23T09:00:00.000Z");

	test("starts at the first order and fills the empty days", () => {
		const since = new Date("2026-12-21T23:00:00.000Z");
		expect(chartDays([{ day: "2026-12-22", n: 4 }], since, now)).toEqual([
			{ day: "2026-12-21", sold: 0 },
			{ day: "2026-12-22", sold: 4 },
			{ day: "2026-12-23", sold: 0 },
		]);
	});

	test("is 30 days at most", () => {
		const days = chartDays([], new Date("2025-01-01T00:00:00.000Z"), now);
		expect(days).toHaveLength(30);
		expect(days[0]?.day).toBe("2026-11-24");
		expect(days.at(-1)?.day).toBe("2026-12-23");
	});
});

describe("the sold counts", () => {
	test("paid copies this week and in total, on the item, its tile and the order", async () => {
		const [often, once, free, never] = await Promise.all([
			makeItem({ name: "Often" }),
			makeItem({ name: "Once" }),
			makeItem({ name: "Free" }),
			makeItem({ name: "Never" }),
		]);
		await Promise.all([
			bought(often, 8),
			bought(often, 4, 2),
			bought(often, 3, 40),
			bought(once, 1),
			bought(once, 20, 9),
			bought(free, 5, 1, 0),
		]);
		expect(await countItemSales()).toEqual({ items: 2 });
		clearCache();

		const { sales } = await itemNumbers(often);
		expect(sales.shop).toMatchObject({ total: 15, week: 12 });
		expect(sales.shop?.days).toHaveLength(30);
		expect(sales.shop?.days.reduce((sum, day) => sum + day.sold, 0)).toBe(12);
		expect(sales.market).toBeNull();
		expect((await itemNumbers(free)).sales.shop).toBeNull();
		expect((await getItemDetail(once)).numbers.sales.shop).toMatchObject({
			total: 21,
			week: 1,
		});

		// A tile only says it for an item that sells well.
		expect(
			await withSoldThisWeek([{ id: often }, { id: once }, { id: never }])
		).toEqual([{ id: often, soldThisWeek: 12 }, { id: once }, { id: never }]);

		const page = { category: "Any", limit: 2, page: 1, search: "" };
		const week = await listCatalog({ ...page, order: 9 });
		expect(week.items.map((item) => item.id)).toEqual([often, once]);
		expect(week.items[0]?.soldThisWeek).toBe(12);
		const total = await listCatalog({ ...page, order: 10 });
		expect(total.items.map((item) => item.id)).toEqual([once, often]);
	});

	test("a supply order that was cancelled or refunded is no sale", async () => {
		const itemId = await makeItem({ name: "Supply crate" });
		const order = async (copies: number, status: SupplyOrderStatusValue) => {
			const purchase = await bought(itemId, copies);
			await SupplyOrderModel.create({
				buyerId: purchase.userId,
				currency: "credits",
				deliverAt: new Date(),
				offerId: new ObjectId(),
				price: 500 * copies,
				purchaseId: purchase._id,
				recipientId: purchase.userId,
				status,
			});
		};
		await order(1, "queued");
		await order(2, "delivered");
		await order(4, "cancelled");
		await order(8, "refunded");
		await countItemSales();
		clearCache();
		expect((await itemNumbers(itemId)).sales.shop).toMatchObject({
			total: 3,
			week: 3,
		});
	});

	test("a count that has no order any more is dropped", async () => {
		await ItemSalesModel.create({
			_id: new ObjectId(),
			countedAt: new Date(0),
			total: 3,
			week: 3,
		});
		const { items } = await countItemSales();
		expect(await ItemSalesModel.countDocuments()).toBe(items);
	});
});
