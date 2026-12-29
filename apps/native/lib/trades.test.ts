/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { OfferSide, TradeOffer } from "@hype/contracts/market";

import {
	acceptQuestion,
	describeSide,
	STATUS_AFTER,
	STATUS_LABEL,
	sidesOf,
	taxNote,
	tradeActions,
} from "./trades";

const user = (name: string) => ({
	avatar: "",
	legacyId: null,
	name,
	nameColor: "",
	steamId: "1",
	userId: name,
});
const side = (name: string, over: Partial<OfferSide> = {}): OfferSide => ({
	credits: 0,
	gems: 0,
	items: [],
	user: user(name),
	...over,
});

describe("tradeActions", () => {
	test("partner may accept/decline, sender may cancel, only while pending", () => {
		expect(tradeActions({ role: "partner", status: "pending" })).toEqual([
			"accept",
			"decline",
		]);
		expect(tradeActions({ role: "sender", status: "pending" })).toEqual([
			"cancel",
		]);
		expect(tradeActions({ role: "partner", status: "accepted" })).toEqual([]);
		expect(STATUS_AFTER.decline).toBe("declined");
	});
});

test("an offer that cannot go on says the website's word", () => {
	expect(STATUS_LABEL.invalid).toBe("Ended");
});

describe("sidesOf / describeSide", () => {
	const offer = {
		partner: side("bob", { gems: 1 }),
		role: "sender" as TradeOffer["role"],
		sender: side("ann", {
			credits: 150,
			items: [
				{ inventoryItemId: "a", item: null },
				{ inventoryItemId: "b", item: null },
			],
		}),
	};

	test("the viewer's side depends on the role", () => {
		expect(sidesOf(offer).mine.user.name).toBe("ann");
		expect(sidesOf({ ...offer, role: "partner" }).mine.user.name).toBe("bob");
	});

	test("summaries", () => {
		expect(describeSide(offer.sender)).toBe("2 items · $1.50 credits");
		expect(describeSide(offer.partner)).toBe("1 gem");
		expect(describeSide(side("x"))).toBe("nothing");
	});

	test("a large amount is exact, not cut to $12.3K", () => {
		const large = side("ann", { credits: 1_239_999, gems: 12_399 });
		expect(describeSide(large)).toBe("$12,399.99 credits · 12,399 gems");
		expect(
			acceptQuestion({
				partner: large,
				role: "partner",
				sender: side("bob", { gems: 1 }),
			} as unknown as TradeOffer)
		).toBe(
			"You give $12,399.99 credits · 12,399 gems and get 1 gem. This cannot be undone."
		);
	});

	test("the trade tax is in the note and in the question", () => {
		expect(taxNote(offer.sender, 0)).toBeNull();
		expect(taxNote(offer.sender, 10)).toBe("$1.35 credits after 10% tax");
		// 10% of one gem is less than a gem: nothing is taken.
		expect(taxNote(offer.partner, 10)).toBeNull();
		const received = { ...offer, role: "partner" } as unknown as TradeOffer;
		expect(acceptQuestion({ ...received, taxPercent: 10 })).toBe(
			"You give 1 gem and get 2 items · $1.35 credits after 10% tax. This cannot be undone."
		);
		expect(acceptQuestion(received)).toBe(
			"You give 1 gem and get 2 items · $1.50 credits. This cannot be undone."
		);
	});
});
