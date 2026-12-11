/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { SupplyAdminOffer } from "@hype/contracts/supply";
import type { OfferDraft } from "./offer-draft";
import { draftErrors, draftOf, offerBody, priceOf, whole } from "./offer-draft";

const line = {
	id: "a".repeat(24),
	image: "",
	name: "Wonder Trail",
	quality: "Sacred",
	quantity: 2,
};

const draft = (fields: Partial<OfferDraft> = {}): OfferDraft => ({
	...draftOf(null),
	lines: [line],
	price: "4.50",
	title: " Wonder Trail drop ",
	...fields,
});

describe("offer draft", () => {
	test("a new offer: dollars become cents, empty fields mean none", () => {
		expect(offerBody(draft(), false)).toEqual({
			currency: "credits",
			deliveryHours: 6,
			endsAt: null,
			exclusive: true,
			items: [{ itemId: line.id, quantity: 2 }],
			perPlayerLimit: null,
			pitch: "",
			price: 450,
			sort: 0,
			startsAt: null,
			stockTotal: null,
			title: "Wonder Trail drop",
		});
	});

	test("gems are whole, dates are read as UTC", () => {
		const body = offerBody(
			draft({
				currency: "gems",
				endsAt: "2027-03-05T12:00",
				limit: "2",
				price: "250",
				startsAt: "2027-03-04T12:00",
				stock: "100",
			}),
			false
		);
		expect(body).toMatchObject({
			endsAt: "2027-03-05T12:00:00Z",
			perPlayerLimit: 2,
			price: 250,
			startsAt: "2027-03-04T12:00:00Z",
			stockTotal: 100,
		});
	});

	test("an edit sends the terms only, and no start when the field is empty", () => {
		const body = offerBody(draft({ startsAt: "" }), true);
		expect(body).not.toHaveProperty("items");
		expect(body).not.toHaveProperty("currency");
		expect(body).not.toHaveProperty("stockTotal");
		expect(body).not.toHaveProperty("startsAt");
		expect(
			offerBody(draft({ startsAt: "2027-03-04T12:00" }), true)
		).toHaveProperty("startsAt", "2027-03-04T12:00:00Z");
	});

	test("prices that cannot be charged are refused", () => {
		expect(priceOf(draft({ price: "4.505" }))).toBeNull();
		expect(priceOf(draft({ price: "0" }))).toBeNull();
		expect(priceOf(draft({ price: "-1" }))).toBeNull();
		expect(priceOf(draft({ currency: "gems", price: "2.5" }))).toBeNull();
		expect(priceOf(draft({ currency: "gems", price: "0" }))).toBeNull();
		expect(whole(" 12 ")).toBe(12);
		expect(whole("1e3")).toBeNull();
	});

	test("the form's own checks", () => {
		const now = Date.parse("2027-03-04T12:00:00Z");
		expect(draftErrors(draft(), false, now)).toEqual({
			ends: null,
			items: null,
			price: null,
		});
		const bad = draftErrors(
			draft({ endsAt: "2027-03-04T11:00", lines: [], price: "" }),
			false,
			now
		);
		expect(bad.ends).toBe("The sale must end after it starts.");
		expect(bad.items).toBe("Add at least one item.");
		expect(bad.price).not.toBeNull();
		// An edit has no item list to check.
		expect(draftErrors(draft({ lines: [] }), true, now).items).toBeNull();
	});

	test("editing opens with the offer's values", () => {
		const offer = {
			currency: "credits",
			deliveryHours: 0,
			endsAt: "2027-03-05T12:00:00.000Z",
			exclusive: false,
			perPlayerLimit: 3,
			pitch: "Pitch",
			price: 450,
			sort: 4,
			startsAt: "2027-03-04T12:00:00.000Z",
			title: "Crate",
		} as SupplyAdminOffer;
		expect(draftOf(offer)).toMatchObject({
			endsAt: "2027-03-05T12:00",
			exclusive: false,
			hours: "0",
			limit: "3",
			price: "4.50",
			sort: "4",
			startsAt: "2027-03-04T12:00",
			title: "Crate",
		});
	});
});
