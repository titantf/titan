// The player docs of the Marketplace quote the limits of buy orders, item
// listings and the price history. Pin them to the constants the server uses:
// change both together (docs/CONVENTIONS.md "Runtime testing").
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	BUY_ORDER_MAX_OPEN,
	BUY_ORDER_MAX_QUANTITY,
	BUY_ORDER_TTL_DAYS,
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
	MARKET_FEE_BPS,
	OUTLIER_MEDIAN_PERCENT,
	RECENT_SALES_LIMIT,
	WASH_PAIR_WINDOW_DAYS,
} from "@hype/contracts/market-exchange-limits";
import { LISTING_PRICE_MULTIPLIER } from "@hype/contracts/market-limits";

import { BUY_ORDER_TTL_MS } from "./services/market/buy-orders";
import { sellerProceeds } from "./services/market/settlement";

const page = readFileSync(
	join(import.meta.dir, "../../fumadocs/content/docs/economy/market.mdx"),
	"utf8"
);

describe("economy/market.mdx matches the Marketplace constants", () => {
	test("buy order limits", () => {
		expect(page).toContain(
			`| Quantity per order | **1 to ${BUY_ORDER_MAX_QUANTITY}** |`
		);
		expect(page).toContain(
			`| Open orders per player | Up to **${BUY_ORDER_MAX_OPEN}**, one per item |`
		);
		expect(page).toContain(
			`| Order lifetime | **${BUY_ORDER_TTL_DAYS} days** |`
		);
		expect(page).toContain(
			`still open after **${BUY_ORDER_TTL_DAYS} days** is closed`
		);
		expect(BUY_ORDER_TTL_MS).toBe(BUY_ORDER_TTL_DAYS * 24 * 60 * 60 * 1000);
		expect(page).toContain(
			`The same cap as a listing: ${LISTING_PRICE_MULTIPLIER}× the item's shop price`
		);
	});

	test("no fee: the docs say none and the payout keeps nothing", () => {
		expect(Number(MARKET_FEE_BPS)).toBe(0);
		expect(sellerProceeds(1234)).toEqual({ fee: 0, net: 1234 });
		expect(page).toContain(
			"| Sale fee | None. The seller receives the full price. |"
		);
		expect(page).toContain("| Fee | None |");
	});

	test("selling for items", () => {
		expect(page).toContain(
			`Pick **1 to ${LISTING_WANT_MAX_KINDS}** different items from the catalogue, **1 to ${LISTING_WANT_MAX_QUANTITY}** of each`
		);
	});

	test("sales history and what is left out of prices", () => {
		expect(page).toContain(`the **${RECENT_SALES_LIMIT}** newest sales`);
		expect(page).toContain(
			`traded with each other in the last **${WASH_PAIR_WINDOW_DAYS} days**`
		);
		expect(page).toContain(
			`for less than **${OUTLIER_MEDIAN_PERCENT}%** of the item's median price of the last 30 days`
		);
	});

	test("the old name is gone, the rename is explained once", () => {
		expect(page).toContain("title: Marketplace");
		expect(page.match(/Black Market/gu) ?? []).toHaveLength(1);
		expect(page).not.toContain("—");
	});
});
