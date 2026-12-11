// The offer rule of the trading board: text may offer TF2 items, keys and
// metal, never real money, gift cards, crypto or titan.tf currency.
import { describe, expect, test } from "bun:test";
import type { ForbiddenOfferKind } from "./offer-rule";
import {
	FORBIDDEN_OFFER_KINDS,
	findForbiddenOffer,
	forbiddenOfferMessage,
} from "./offer-rule";

const kindOf = (text: string): ForbiddenOfferKind | null =>
	findForbiddenOffer(text)?.kind ?? null;

describe("findForbiddenOffer", () => {
	test.each([
		"$20",
		"selling for $ 20",
		"20 usd",
		"20usd",
		"15 dollars",
		"5 bucks",
		"10 euros",
		"€15",
		"paypal",
		"PayPal only",
		"pay-pal",
		"my pay pal",
		"cash",
		"the cash 4 keys",
		"money",
		"venmo",
		"cash app",
		"bank transfer",
		"credit card",
		"rmt",
	])("real money: %p", (text) => {
		expect(kindOf(text)).toBe("real-money");
	});

	test.each([
		"steam wallet code",
		"steam wallet",
		"amazon gift card",
		"gift card",
		"giftcards",
		"gift-code",
		"psn code",
		"google play card",
		"wallet funds",
	])("gift cards and wallet codes: %p", (text) => {
		expect(kindOf(text)).toBe("gift-card");
	});

	test.each([
		"btc",
		"bitcoin",
		"Bitcoins",
		"eth",
		"ether",
		"ethereum",
		"usdt",
		"crypto",
		"cryptocurrency",
		"doge",
		"nft",
	])("crypto: %p", (text) => {
		expect(kindOf(text)).toBe("crypto");
	});

	test.each([
		"titan credits",
		"titan.tf gems",
		"Titan.TF Plus",
		"titan+",
		"site credits",
		"store items",
		"black market gems",
		"credits",
		"credit to craig",
		"gems",
		"lucky coin",
	])("titan.tf currency: %p", (text) => {
		expect(kindOf(text)).toBe("site-currency");
	});

	test("answers the words that broke the rule, as folded", () => {
		expect(findForbiddenOffer("Will pay PayPal for it")).toEqual({
			kind: "real-money",
			match: "paypal",
		});
		expect(findForbiddenOffer("amazon gift card")).toEqual({
			kind: "gift-card",
			match: "amazon gift card",
		});
		expect(findForbiddenOffer("5 bucks")).toEqual({
			kind: "real-money",
			match: "5 bucks",
		});
	});

	test("look-alike characters inside a word are read as letters", () => {
		expect(findForbiddenOffer("p@ypal")).toEqual({
			kind: "real-money",
			match: "paypal",
		});
		expect(findForbiddenOffer("c@sh")?.match).toBe("cash");
		expect(findForbiddenOffer("venm0")?.match).toBe("venmo");
		expect(findForbiddenOffer("b1tcoin")).toEqual({
			kind: "crypto",
			match: "bitcoin",
		});
		expect(findForbiddenOffer("eth3reum")?.match).toBe("ethereum");
		// A "1" stands for an i or an l: both readings are tried.
		expect(kindOf("paypa1")).toBe("real-money");
		expect(kindOf("g1ft card")).toBe("gift-card");
	});

	test("invisible characters and compatibility forms do not hide a word", () => {
		expect(kindOf("pa​ypal")).toBe("real-money");
		expect(kindOf("pay­pal")).toBe("real-money");
		expect(kindOf("bit﻿coin")).toBe("crypto");
		// Full-width letters fold to ASCII under NFKC.
		expect(findForbiddenOffer("ｐａｙｐａｌ")).toEqual({
			kind: "real-money",
			match: "paypal",
		});
		expect(kindOf("ＢＴＣ")).toBe("crypto");
	});

	test("kinds are reported in the order of the rule", () => {
		// A wallet code is a gift card, although "steam wallet" could read as money.
		expect(kindOf("steam wallet code or paypal")).toBe("gift-card");
		expect(kindOf("paypal or btc")).toBe("crypto");
		expect(kindOf("paypal or titan credits")).toBe("real-money");
		expect(kindOf("visa gift card")).toBe("gift-card");
		expect(kindOf("credit card")).toBe("real-money");
	});

	test.each([
		"",
		"2 keys and 1.33 ref",
		"any craft hat",
		"buying unusual captain",
		"keys or pure",
		"pure only",
		"3 keys",
		"1 key 5 ref",
		"key5",
		"keys only, no item overpay",
		"unusual burning team captain",
		"strange festive",
		"100% legit",
		"under < 5 keys",
		// Words that only contain a refused word are fine.
		"cashmere",
		"moneyshot hat",
		"b1ll",
	])("keys, metal and items pass: %p", (text) => {
		expect(findForbiddenOffer(text)).toBeNull();
	});
});

describe("forbiddenOfferMessage", () => {
	test("names what was offered and the words that offered it", () => {
		expect(forbiddenOfferMessage({ kind: "real-money", match: "paypal" })).toBe(
			'Trades here are for TF2 items, keys and metal only; offers of real money are not allowed ("paypal")'
		);
		expect(forbiddenOfferMessage({ kind: "crypto", match: "btc" })).toContain(
			'offers of crypto are not allowed ("btc")'
		);
		expect(
			forbiddenOfferMessage({ kind: "gift-card", match: "steam wallet" })
		).toContain(
			'offers of gift cards or wallet codes are not allowed ("steam wallet")'
		);
		expect(
			forbiddenOfferMessage({ kind: "site-currency", match: "gems" })
		).toContain(
			'offers of titan.tf credits, gems or site items are not allowed ("gems")'
		);
	});

	test("every kind has its own words", () => {
		const messages = FORBIDDEN_OFFER_KINDS.map((kind) =>
			forbiddenOfferMessage({ kind, match: "x" })
		);
		expect(new Set(messages).size).toBe(FORBIDDEN_OFFER_KINDS.length);
		for (const message of messages) {
			expect(message).not.toContain("undefined");
		}
	});
});
