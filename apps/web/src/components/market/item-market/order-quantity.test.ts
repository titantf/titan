import { describe, expect, test } from "bun:test";
import { BUY_ORDER_MAX_QUANTITY } from "@hype/contracts/market-exchange-limits";
import { ORDER_QUANTITY_HINT, orderQuantity } from "./order-quantity";

describe("orderQuantity", () => {
	test("whole numbers from 1 to the cap", () => {
		expect(orderQuantity("1")).toBe(1);
		expect(orderQuantity("12")).toBe(12);
		expect(orderQuantity(String(BUY_ORDER_MAX_QUANTITY))).toBe(
			BUY_ORDER_MAX_QUANTITY
		);
	});

	test("anything else is null, never NaN", () => {
		for (const input of [
			"",
			"  ",
			"0",
			"-3",
			"2.5",
			"abc",
			"1e400",
			"NaN",
			"1e2",
			"0x10",
			"+5",
			String(BUY_ORDER_MAX_QUANTITY + 1),
		]) {
			expect(orderQuantity(input)).toBeNull();
		}
	});

	test("the hint names the cap", () => {
		expect(ORDER_QUANTITY_HINT).toBe(
			`Enter a whole number from 1 to ${BUY_ORDER_MAX_QUANTITY}.`
		);
	});
});
