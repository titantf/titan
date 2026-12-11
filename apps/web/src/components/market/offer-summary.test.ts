/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { acceptSummary, describeSide } from "./offer-summary";
import type { OfferSide, TradeOffer } from "./types";

const side = (name: string, items: number, credits = 0, gems = 0): OfferSide =>
	({
		credits,
		gems,
		items: Array.from({ length: items }, (_, i) => ({
			inventoryItemId: `${name}${i}`,
			item: null,
		})),
		user: { name },
	}) as unknown as OfferSide;

const offer = (
	role: "sender" | "partner",
	sender: OfferSide,
	partner: OfferSide
) => ({ partner, role, sender }) as unknown as TradeOffer;

describe("describeSide", () => {
	test("lists items, credits and gems", () => {
		expect(describeSide(side("a", 2, 150, 10))).toBe(
			"2 items, $1.50 credits and 10 Gems"
		);
		expect(describeSide(side("a", 1))).toBe("1 item");
		expect(describeSide(side("a", 0))).toBe("nothing");
	});
});

describe("acceptSummary", () => {
	test("is phrased from the accepting partner's side", () => {
		const s = acceptSummary(offer("partner", side("s", 3), side("p", 1)));
		expect(s).toEqual({ get: "3 items", give: "1 item", oneSided: false });
	});

	test("flags offers where the viewer gets nothing", () => {
		const s = acceptSummary(offer("partner", side("s", 0), side("p", 2)));
		expect(s.oneSided).toBe(true);
		expect(s.get).toBe("nothing");
	});
});
