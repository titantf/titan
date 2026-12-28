/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { stockFields, stockPatch, typeStock } from "./stock-draft";

const loaded = { priceCents: 180, quantity: 12 };

describe("the stock form (#4259)", () => {
	test("a price change does not send the quantity", () => {
		const draft = typeStock({}, "price", "1.95", loaded);
		expect(stockPatch(draft, loaded)).toEqual({ patch: { priceCents: 195 } });
	});

	test("a quantity goes with the one it was typed over", () => {
		let draft = typeStock({}, "qty", "2", loaded);
		// Two keys were sold while staff typed the rest.
		const now = { ...loaded, quantity: 10 };
		draft = typeStock(draft, "qty", "20", now);
		expect(stockFields(draft, now)).toEqual({ price: "1.8", qty: "20" });
		expect(stockPatch(draft, now)).toEqual({
			patch: { quantity: 20, seenQuantity: 12 },
		});
	});

	test("an untouched field follows the stock", () => {
		const draft = typeStock({}, "price", "2", loaded);
		const now = { ...loaded, quantity: 7 };
		expect(stockFields(draft, now)).toEqual({ price: "2", qty: "7" });
	});

	test("says what is wrong instead of sending it", () => {
		const problem = "Enter a valid price and a whole quantity";
		const empty = typeStock({}, "qty", "", loaded);
		expect(stockPatch(empty, loaded)).toEqual({ problem });
		expect(stockPatch({}, loaded)).toEqual({ problem: "Nothing changed" });
	});
});
