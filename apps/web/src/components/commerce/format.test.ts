/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { billingAction, goalSummary } from "./format";
import type { BillingHistory } from "./types";

describe("goalSummary", () => {
	test("shows the goal in its own currency, other currencies apart", () => {
		expect(
			goalSummary({
				currency: "SGD",
				otherCurrencies: [{ amountCents: 3000, currency: "USD" }],
				raisedCents: 5000,
				targetCents: 20_000,
			})
		).toEqual({
			others: "$30.00",
			percent: 25,
			raised: "SGD\u00a050.00",
			target: "SGD\u00a0200.00",
		});
	});

	test("clamps to 0–100 and survives a zero goal", () => {
		expect(
			goalSummary({ currency: "SGD", raisedCents: 50_000, targetCents: 20_000 })
				.percent
		).toBe(100);
		expect(
			goalSummary({ currency: "SGD", raisedCents: 100, targetCents: 0 }).percent
		).toBe(0);
	});
});

describe("billingAction", () => {
	const history = (payments: number): BillingHistory =>
		({
			donations: [],
			gems: [],
			giftcards: [],
			payments: Array.from({ length: payments }, (_, i) => ({
				amountCents: 100,
				createdAt: "2026-01-01T00:00:00.000Z",
				currency: "usd",
				id: String(i),
				productName: "Titan+",
				slug: "titan-plus",
				status: "fulfilled",
			})),
		}) as unknown as BillingHistory;

	test("the Polar portal only for accounts with card payments", () => {
		expect(billingAction(history(1))).toBe("portal");
		expect(billingAction(history(0))).toBe("plus");
		expect(billingAction(null)).toBe("plus");
	});
});
