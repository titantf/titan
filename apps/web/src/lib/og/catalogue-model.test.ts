/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import type {
	CatalogDetail,
	CatalogRow,
} from "@hype/contracts/item-catalog-schemas";
import type { MarketItem } from "@hype/contracts/market";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { catalogItemCard, loadCatalogItem, loadMarketItem, marketItemCard } =
	await import("./catalogue-model");

const row = {
	currency: "credits",
	description: "A card of\\nthe Scout.",
	image: "/assets/images/items/cards/scout.png",
	market: { listed: 1204, lowest: 400 },
	name: "#ff0000The Scout",
	price: 500,
	quality: "Epic",
	retired: false,
	sale: 0,
	salePrice: 500,
	sources: ["shop", "market"],
	type: "Trading Card",
} as unknown as CatalogRow;

const detail = (over: Partial<CatalogRow> = {}, sales = {}) =>
	({
		circulation: { copies: 5321, owners: 900 },
		item: { ...row, ...over },
		sales: { market: null, shop: null, ...sales },
	}) as unknown as CatalogDetail;

const item = {
	description: row.description,
	image: row.image,
	name: row.name,
	price: 500,
	quality: row.quality,
	type: row.type,
} as unknown as MarketItem;

describe("catalogItemCard", () => {
	test("shows the picture, quality, price and number for sale", () => {
		const card = catalogItemCard(detail());
		expect(card).toMatchObject({
			alt: "Epic The Scout in the titan.tf item catalog: $5.00 in the shop, 1,204 for sale from $4.00",
			art: { kind: "item", src: row.image },
			facts: [
				{ label: "Price now", value: "$5.00" },
				{ label: "For sale", value: "1,204" },
				{ label: "Lowest listing", value: "$4.00" },
			],
			text: "Epic Trading Card. A card of the Scout.",
			title: "The Scout",
		});
	});

	test("a profile theme fills the panel with its scene", () => {
		const image = "/site-look/theme-badlands";
		expect(catalogItemCard(detail({ image })).art).toEqual({
			kind: "cover",
			src: "/themes/badlands/day.webp",
		});
	});

	test("takes the sale price, and gems for an item sold for gems", () => {
		const onSale = catalogItemCard(detail({ sale: 0.2, salePrice: 400 }));
		expect(onSale.facts?.[0]).toEqual({ label: "Price now", value: "$4.00" });
		const gems = catalogItemCard(
			detail({ currency: "gems", price: 1200, sources: ["giftShop"] })
		);
		expect(gems.facts?.[0]).toEqual({
			label: "Price now",
			value: "1,200 gems",
		});
	});

	test("an item no shop sells costs its lowest listing", () => {
		for (const over of [{ sources: [] }, { retired: true }, { price: 0 }]) {
			expect(catalogItemCard(detail(over)).facts).toEqual([
				{ label: "Price now", value: "$4.00" },
				{ label: "For sale", value: "1,204" },
				{ label: "In circulation", value: "5,321" },
			]);
		}
	});

	test("leaves out what nobody sells", () => {
		const card = catalogItemCard(
			detail({ market: { listed: 0, lowest: null }, price: 0 })
		);
		expect(card.alt).toBe("Epic The Scout in the titan.tf item catalog");
		expect(card.facts).toEqual([{ label: "In circulation", value: "5,321" }]);
	});
});

describe("marketItemCard", () => {
	test("shows the lowest price, number for sale and shop price", () => {
		expect(marketItemCard(item, detail())).toMatchObject({
			alt: "Epic The Scout on the titan.tf Market: 1,204 for sale from $4.00, $5.00 in the shop",
			facts: [
				{ label: "Lowest price", value: "$4.00" },
				{ label: "For sale", value: "1,204" },
				{ label: "Shop price", value: "$5.00" },
			],
			title: "The Scout",
		});
	});

	test("says the last sale when nobody sells one now", () => {
		const none = detail(
			{ market: { listed: 0, lowest: null }, price: 0 },
			{ market: { lastPrice: 350, lastSoldAt: "2026-12-01", sold: 3 } }
		);
		expect(marketItemCard(item, none).facts).toEqual([
			{ label: "Last sold for", value: "$3.50" },
		]);
	});

	test("has no figures without the catalog", () => {
		const card = marketItemCard(item, null);
		expect(card.alt).toBe("Epic The Scout on the titan.tf Market");
		expect(card.facts).toBeUndefined();
	});
});

describe("an address that names no item", () => {
	test("gives no card, without a read", async () => {
		const cards = await Promise.all(
			[undefined, "", "the-scout", "%E0%A4%A"].flatMap((ref) => [
				loadCatalogItem(ref),
				loadMarketItem(ref),
			])
		);
		expect(cards.filter(Boolean)).toEqual([]);
	});
});
