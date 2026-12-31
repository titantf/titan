/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { CHECKOUT_STATES } from "@hype/contracts/commerce";

import {
	CHECKOUT_TEXT,
	checkoutDescription,
	checkoutName,
	checkoutPath,
	giftCardStatus,
	paymentStatus,
} from "./checkout-text";

describe("checkout text", () => {
	test("only a payment we have is called received", () => {
		const received = CHECKOUT_STATES.filter(
			(state) => CHECKOUT_TEXT[state].title === "Payment received"
		);
		expect(received).toEqual(["paid", "delivered"]);
		expect(CHECKOUT_TEXT.unknown.title).not.toContain("received");
	});

	test("a checkout nobody paid is not left looking like a payment", () => {
		expect(CHECKOUT_TEXT.waiting.description).toContain(
			"without paying, nothing was charged"
		);
	});

	test("a gift card for a friend is not called on your account", () => {
		const mine = CHECKOUT_TEXT.delivered.description;
		expect(checkoutDescription("delivered")).toBe(mine);
		expect(
			checkoutDescription("delivered", { name: "Ann", sent: true })
		).toContain("to Ann");
		expect(
			checkoutDescription("delivered", { name: "", sent: false })
		).toContain("to your friend, so the code is yours");
		expect(checkoutDescription("refunded", { name: "Ann", sent: true })).toBe(
			CHECKOUT_TEXT.refunded.description
		);
	});

	test("the link of a checkout carries its id, escaped", () => {
		expect(checkoutPath("co_1&x=2") as string).toBe(
			"/success?checkout_id=co_1%26x%3D2"
		);
	});

	test("names what a checkout is for", () => {
		expect(checkoutName("titan-plus")).toBe("Titan+");
		expect(checkoutName("something-new")).toBe("Card payment");
	});
});

test("a refunded gift card is not called redeemed", () => {
	const label = (redeemed: boolean, refunded?: boolean) =>
		giftCardStatus({ redeemed, refunded }).label;
	expect(label(true, true)).toBe("Refunded");
	expect(label(true, false)).toBe("Redeemed");
	expect(label(false)).toBe("Unused");
});

describe("paymentStatus", () => {
	const label = (status: string, slug = "titan-plus") =>
		paymentStatus({ slug, status }).label;

	test("says delivered, not delivered, waiting or refunded", () => {
		expect(label("fulfilled")).toBe("Delivered");
		expect(label("failed")).toBe("Not delivered");
		expect(label("processing")).toBe("Waiting");
		expect(label("refunded")).toBe("Refunded");
		expect(label("partially_refunded")).toBe("Partly refunded");
	});

	test("paid TF2 items are not called delivered: staff send them later", () => {
		expect(label("fulfilled", "exchange")).toBe("Paid");
		expect(label("failed", "exchange")).toBe("Not delivered");
	});
});
