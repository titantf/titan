// Which currency and price staff may give an item (#233).
import { describe, expect, test } from "bun:test";
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";

import { currencyProblem } from "./currency-rule";
import { bulkPlan } from "./lifecycle";
import { BASE } from "./rules.fixtures";

const code = (set: Partial<StaffItemValues>) =>
	currencyProblem({ ...BASE, ...set })?.code ?? null;
const GEMS = { currency: "gems", currencyPrice: 200, price: 0 } as const;

describe("the currency of an item", () => {
	test("credits and gems, each with its own price", () => {
		expect(code({})).toBeNull();
		expect(code(GEMS)).toBeNull();
		// Without a price it is simply not in the shop.
		expect(code({ ...GEMS, currencyPrice: 0 })).toBeNull();
	});

	test("never lucky coins (#1770) or real money", () => {
		for (const currency of ["luckycoins", "usd"]) {
			expect(code({ ...GEMS, currency })).toBe("ITEM_CURRENCY_UNKNOWN");
		}
	});

	test("the price is a whole number that is not below 0", () => {
		for (const currencyPrice of [-1, 0.5, Number.NaN, 10_000_001]) {
			expect(code({ ...GEMS, currencyPrice })).toBe(
				"ITEM_CURRENCY_PRICE_INVALID"
			);
		}
	});

	test("one item has one price, and only credits have a sale", () => {
		expect(code({ currencyPrice: 200 })).toBe("ITEM_CURRENCY_MIXED");
		expect(code({ ...GEMS, price: 1000 })).toBe("ITEM_CURRENCY_MIXED");
		expect(code({ ...GEMS, sale: 0.25 })).toBe("ITEM_CURRENCY_MIXED");
	});

	test("a bulk sale leaves an item that costs gems alone", () => {
		const plan = (set: Partial<StaffItemValues>) =>
			bulkPlan(
				{ action: "sale", sale: 0.25 },
				{ retired: false, values: { ...BASE, ...set } }
			);
		expect(plan(GEMS)).toEqual({
			skip: "priced in gems, which have no sales",
		});
		expect(plan({ price: 1000, sale: 0 })).toEqual({ set: { sale: 0.25 } });
	});

	test("a bulk sale skips an item after its last day, not before its first", () => {
		const DAY_MS = 86_400_000;
		const plan = (saleStartsAt: number, saleEndsAt: number) =>
			bulkPlan(
				{ action: "sale", sale: 0.25 },
				{
					retired: false,
					values: { ...BASE, price: 1000, sale: 0, saleEndsAt, saleStartsAt },
				}
			);
		const now = Date.now();
		expect(plan(0, now - DAY_MS)).toEqual({ skip: "no longer sold" });
		expect(plan(now + DAY_MS, 0)).toEqual({ set: { sale: 0.25 } });
		expect(plan(now - DAY_MS, now + DAY_MS)).toEqual({ set: { sale: 0.25 } });
	});

	test("an item with its own way of selling keeps it", () => {
		expect(code({ ...GEMS, function: "Item_Gift25" })).toBe(
			"ITEM_CURRENCY_NOT_SOLD"
		);
	});
});
