/// <reference types="bun" />
// After a lost answer the pay button stayed off until the window closed (#6066).
import { expect, test } from "bun:test";
import type { SupplyOffer } from "@hype/contracts/supply";

import { ApiError } from "@/lib/api-client";

import { refusalOf } from "./buy-dialog-view";

const NOW = "2026-12-01T12:00:00.000Z";

const OFFER: SupplyOffer = {
	bought: 0,
	compareAtPrice: null,
	currency: "credits",
	deliveryHours: 24,
	endsAt: null,
	exclusive: false,
	id: "a1",
	items: [],
	limitPeriod: "offer",
	perPlayerLimit: null,
	pitch: "",
	price: 2500,
	rotation: null,
	soldOutAt: null,
	sort: 0,
	startsAt: NOW,
	state: "live",
	stock: null,
	title: "Crate",
};

const refused = (code: string, offer = OFFER) =>
	refusalOf(offer, false, new ApiError(409, code, "No"), OFFER.id);

for (const code of ["IN_PROGRESS", "PRICE_CHANGED"]) {
	test(`${code} says why and may be paid again`, () => {
		expect(refused(code)).toEqual({ reason: "No", stopped: false });
	});
}

for (const code of ["SOLD_OUT", "LIMIT_REACHED", "SALE_ENDED"]) {
	test(`${code} stops the order`, () => {
		expect(refused(code)).toEqual({ reason: "No", stopped: true });
	});
}

test("a sold out offer stays off, whatever the last answer was", () => {
	const soldOut = { ...OFFER, state: "sold_out" as const };
	expect(refused("IN_PROGRESS", soldOut).stopped).toBe(true);
});
