/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	billingAction,
	cardPrice,
	goalSummary,
	subscriptionText,
} from "./format";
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
			subscription: null,
		}) as unknown as BillingHistory;

	test("the Polar portal only for accounts with card payments", () => {
		expect(billingAction(history(1))).toBe("receipts");
		expect(
			billingAction({
				...history(1),
				subscription: {
					cancelAtPeriodEnd: false,
					currentPeriodEnd: null,
					status: "active",
				},
			})
		).toBe("subscription");
		expect(billingAction(history(0))).toBe("plus");
		expect(billingAction(null)).toBe("plus");
	});
});

describe("cardPrice", () => {
	const plan = {
		amountCents: 239,
		currency: "USD",
		interval: "month",
		intervalCount: 1,
	};

	test("names the price and how often it is paid", () => {
		expect(cardPrice(plan)).toBe("$2.39 per month");
		expect(cardPrice({ ...plan, amountCents: 699, intervalCount: 3 })).toBe(
			"$6.99 every 3 months"
		);
	});
});

describe("subscriptionText", () => {
	const sub = {
		cancelAtPeriodEnd: false,
		currentPeriodEnd: "2027-01-23T12:00:00.000Z",
		status: "active",
	};

	test("says when it renews, when it ends, or that a payment failed", () => {
		expect(subscriptionText(sub)).toStartWith("Titan+ renews on Jan 23, 2027.");
		expect(subscriptionText({ ...sub, cancelAtPeriodEnd: true })).toBe(
			"Cancelled: your card is not charged again. Your paid month runs until Jan 23, 2027."
		);
		expect(subscriptionText({ ...sub, status: "past_due" })).toContain(
			"did not go through"
		);
	});
});
