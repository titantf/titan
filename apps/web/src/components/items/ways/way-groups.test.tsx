/// <reference types="bun" />
// "How to get it" as players read it (#1622): each way a link with its price
// or chance, an item that is gone with its history, and no known source.
import { describe, expect, test } from "bun:test";
import type { CatalogWay } from "@hype/contracts/item-catalog-schemas";
import { renderToStaticMarkup } from "react-dom/server";

import { WayGroups } from "./way-groups";
import { groupWays, wayNote } from "./way-text";

const way = (over: Partial<CatalogWay>): CatalogWay => ({
	chance: null,
	detail: "",
	href: null,
	label: "Shop",
	price: null,
	source: "shop",
	state: "now",
	...over,
});
const CHEST = way({
	chance: 1.5,
	href: "/items/870-chest",
	label: "Rare Chest",
	source: "chest",
});
const WAS_TIER = way({
	label: "Was tier 12 of the Killing Camp Battle Pass",
	source: "battlePass",
	state: "past",
});
const MARKET = way({
	detail: "2 for sale",
	href: "/market/id",
	label: "Market",
	price: { amount: 450, currency: "credits" },
	source: "market",
	state: "info",
});

describe("the ways of an item", () => {
	test("a chest links to its page and tells the chance", () => {
		const html = renderToStaticMarkup(
			<WayGroups status="now" ways={[CHEST]} />
		);
		expect(html).toContain('href="/items/870-chest"');
		expect(html).toContain("1.5% chance");
		expect(html).not.toContain("No longer obtainable");
	});

	test("an item that is gone tells its history and where one is for sale", () => {
		const html = renderToStaticMarkup(
			<WayGroups status="gone" ways={[WAS_TIER, MARKET]} />
		);
		expect(html).toContain("No longer obtainable");
		expect(html).toContain(WAS_TIER.label);
		expect(html).toContain('href="/market/id"');
		expect(html).toContain("4.50");
	});

	test("no known source is said in words", () => {
		const html = renderToStaticMarkup(<WayGroups status="unknown" ways={[]} />);
		expect(html).toContain("No known source");
	});

	test("groups count the ways before them", () => {
		const groups = groupWays([MARKET, CHEST, WAS_TIER]);
		expect(groups.map(({ state }) => state)).toEqual(["now", "past", "info"]);
		expect(groups.map(({ start }) => start)).toEqual([0, 1, 2]);
	});

	test("the note joins what is known", () => {
		expect(wayNote(way({ chance: 0.001, detail: "x2" }))).toBe(
			"x2, under 0.01% chance"
		);
		expect(wayNote(way({}))).toBe("");
	});
});
