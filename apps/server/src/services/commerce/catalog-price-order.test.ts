// The shop's price sorts go by the price on the card: the one after the sale.
// Requires the local replica set: bun test apps/server/src/services/commerce
import { describe, expect, test } from "bun:test";

import { listCatalog } from "./catalog";
import { makeItem, setupTestDb } from "./test-helpers";

setupTestDb("catalog-price-order");

const find = async (order: 5 | 6) =>
	(
		await listCatalog({
			category: "Any",
			limit: 20,
			order,
			page: 1,
			search: "Priceprobe",
		})
	).items;

describe("the shop sorted by price", () => {
	test("an item on sale stands where its sale price belongs, gems last", async () => {
		await makeItem({ name: "Priceprobe Half", price: 1000, sale: 0.5 });
		await makeItem({ name: "Priceprobe Plain", price: 600 });
		// 45 at 30% off is 32, a half rounded up as on the card.
		await makeItem({ name: "Priceprobe Rounded", price: 45, sale: 0.3 });
		await makeItem({ name: "Priceprobe Cheap", price: 31 });
		await makeItem({
			currency: "gems",
			currencyPrice: 5,
			name: "Priceprobe Gems",
			price: 0,
		});
		const seen = async (order: 5 | 6) =>
			(await find(order)).map((item) => [
				item.name.replace("Priceprobe ", ""),
				item.salePrice,
			]);
		const rows = [
			["Cheap", 31],
			["Rounded", 32],
			["Half", 500],
			["Plain", 600],
		];
		expect(await seen(6)).toEqual([...rows, ["Gems", 5]]);
		expect(await seen(5)).toEqual([...rows.toReversed(), ["Gems", 5]]);
	});
});
