/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	billingAction,
	cardPrice,
	describeOrder,
	goalSummary,
	subscriptionText,
} from "./format";
import type { BillingHistory, ExchangeOrder } from "./types";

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
		expect(subscriptionText(sub, "UTC")).toStartWith(
			"Titan+ renews on Jan 23, 2027."
		);
		expect(subscriptionText({ ...sub, cancelAtPeriodEnd: true }, "UTC")).toBe(
			"Cancelled: your card is not charged again. Your paid month runs until Jan 23, 2027."
		);
		expect(subscriptionText({ ...sub, status: "past_due" }, "UTC")).toContain(
			"did not go through"
		);
	});

	test("the day is the one in the zone the page shows (#5955)", () => {
		const newYear = { ...sub, currentPeriodEnd: "2026-12-31T22:00:00.000Z" };
		expect(subscriptionText(newYear, "UTC")).toContain("on Dec 31, 2026.");
		expect(subscriptionText(newYear, "Asia/Singapore")).toContain(
			"on Jan 1, 2027."
		);
	});
});

describe("describeOrder", () => {
	const item = (name: string) => ({
		assetId: name,
		classes: [],
		gems: 500,
		iconUrl: "",
		name,
		quality: 6,
	});
	const withdrawal = (names: string[]): ExchangeOrder => ({
		amount: 9,
		date: "2026-12-23T10:00:00Z",
		gemsSpent: 1000,
		id: "o1",
		invoice: null,
		items: names.map(item),
		priceCents: 0,
		status: "pending",
		txHash: "",
		type: "Withdraw Gems",
	});

	test("names a picked TF2 item, or counts them, and the gems paid", () => {
		expect(describeOrder(withdrawal(["Holy Mackerel"]))).toEqual({
			get: { label: "Holy Mackerel", sign: "+" },
			give: { amount: 1000, currency: "gems", sign: "-" },
		});
		expect(describeOrder(withdrawal(["Hat", "Hat"])).get).toEqual({
			label: "2 TF2 items",
			sign: "+",
		});
	});

	test("a withdrawal of metal states its refined", () => {
		expect(describeOrder(withdrawal([])).get).toEqual({
			label: "1 Refined Metal",
			sign: "+",
		});
	});

	test("gems name what was given for them: metal, keys or nothing", () => {
		const give = (order: Partial<ExchangeOrder>) =>
			describeOrder({
				...withdrawal([]),
				amount: 4500,
				status: "delivered",
				type: "Buy Gems",
				...order,
			}).give;
		expect(give({ given: "5 Refined Metal", metalRefined: 5 })).toEqual({
			label: "5 Refined Metal",
			sign: "-",
		});
		expect(give({ amount: 38_025, given: "1 key", metalRefined: 0 })).toEqual({
			label: "1 key",
			sign: "-",
		});
		// Added by staff, or a giveaway.
		expect(give({ given: "", metalRefined: 0 })).toBeNull();
		// The old site stored the gems only.
		expect(give({ invoice: 12 })).toEqual({
			label: "4.50 Refined Metal",
			sign: "-",
		});
	});
});
