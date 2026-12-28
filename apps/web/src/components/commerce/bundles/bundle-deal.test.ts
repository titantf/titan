/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { ShopBundle } from "@hype/contracts/shop-bundles";

import {
	bundleBlock,
	bundleDeal,
	dealPrice,
	hasWholeBundle,
} from "./bundle-deal";

const item = (id: string, salePrice: number, quantity = 1) =>
	({ id, quantity, salePrice }) as ShopBundle["items"][number];

const BUNDLE = {
	items: [item("theme", 60_000), item("frame", 60_000), item("crate", 100, 3)],
	price: 90_000,
};

describe("a bundle with an item that cannot be bought", () => {
	const rules = {
		endsAt: null,
		left: null,
		limit: null,
		plusOnly: false,
		startsAt: null,
	};
	const limited = (left: number) => ({ ...rules, left, limit: 5 });
	const pack = { ...item("pack", 100, 3), saleRules: limited(3) };
	const plus = {
		...item("plus", 100),
		saleRules: { ...rules, plusOnly: true },
	};
	const none = { owned: new Set<string>() };
	const later = new Date(Date.now() + 86_400_000).toISOString();

	test("sold out counts the copies the bundle needs", () => {
		expect(bundleBlock(BUNDLE, none, null)).toBeNull();
		expect(bundleBlock({ items: [pack] }, none, null)).toBeNull();
		const short = { ...pack, saleRules: limited(2) };
		expect(bundleBlock({ items: [short] }, none, null)).toBe("soldOut");
		// Titan+ would not help here.
		expect(bundleBlock({ items: [plus, short] }, none, null)).toBe("soldOut");
	});

	test("Titan+ only, unless the player has Titan+ or the item", () => {
		const items = [pack, plus];
		expect(bundleBlock({ items }, none, null)).toBe("plus");
		expect(bundleBlock({ items }, none, later)).toBeNull();
		const owned = new Set(["plus"]);
		expect(bundleBlock({ items }, { owned }, null)).toBeNull();
	});
});

describe("a bundle's price on the page (#1850)", () => {
	test("full price, price and saving for a player without any of it", () => {
		const deal = bundleDeal(BUNDLE);
		expect(deal).toEqual({
			full: 120_300,
			owned: new Set(),
			price: 90_000,
			sale: 30_300 / 120_300,
			saving: 30_300,
		});
		expect(hasWholeBundle(BUNDLE, deal)).toBe(false);
		expect(dealPrice(deal)).toEqual({
			price: 120_300,
			sale: 30_300 / 120_300,
			salePrice: 90_000,
		});
	});

	test("owned items leave both prices", () => {
		const deal = bundleDeal(BUNDLE, { owned: ["frame"], price: 45_000 });
		expect(deal.full).toBe(60_300);
		expect(deal.saving).toBe(15_300);
	});

	test("nothing is left once all of it is owned", () => {
		const deal = bundleDeal(BUNDLE, {
			owned: ["theme", "frame", "crate"],
			price: 0,
		});
		expect(deal).toMatchObject({ full: 0, price: 0, sale: 0, saving: 0 });
		expect(hasWholeBundle(BUNDLE, deal)).toBe(true);
	});

	test("a price over the items' own is no saving", () => {
		const items = [item("frame", 100)];
		expect(bundleDeal({ items, price: 200 }).saving).toBe(0);
	});
});
