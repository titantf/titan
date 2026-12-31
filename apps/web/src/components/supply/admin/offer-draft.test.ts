/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { SupplyAdminOffer } from "@hype/contracts/supply";

import {
	draftErrors,
	draftOf,
	type OfferDraft,
	offerBody,
	priceOf,
	whole,
} from "./offer-draft";

const line = {
	id: "a".repeat(24),
	image: "",
	name: "Wonder Trail",
	quality: "Sacred",
	quantity: 2,
};

const draft = (fields: Partial<OfferDraft> = {}): OfferDraft => ({
	...draftOf(null, "UTC"),
	lines: [line],
	price: "4.50",
	title: " Wonder Trail drop ",
	...fields,
});

describe("offer draft", () => {
	test("a new offer: dollars become cents, empty fields mean none", () => {
		expect(offerBody(draft(), false)).toEqual({
			currency: "credits",
			deliveryHours: 24,
			endsAt: null,
			exclusive: true,
			items: [{ itemId: line.id, quantity: 2 }],
			limitPeriod: "offer",
			perPlayerLimit: null,
			pitch: "",
			price: 450,
			sort: 0,
			startsAt: null,
			stockTotal: null,
			title: "Wonder Trail drop",
		});
	});

	test("gems are whole, dates are read in the form's zone", () => {
		const typed = draft({
			currency: "gems",
			endsAt: "2027-03-05T12:00",
			limit: "2",
			price: "250",
			startsAt: "2027-03-04T12:00",
			stock: "100",
		});
		expect(offerBody(typed, false)).toMatchObject({
			endsAt: "2027-03-05T12:00:00.000Z",
			perPlayerLimit: 2,
			price: 250,
			startsAt: "2027-03-04T12:00:00.000Z",
			stockTotal: 100,
		});
		expect(
			offerBody({ ...typed, zone: "Asia/Singapore" }, false)
		).toMatchObject({
			endsAt: "2027-03-05T04:00:00.000Z",
			startsAt: "2027-03-04T04:00:00.000Z",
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
		).toHaveProperty("startsAt", "2027-03-04T12:00:00.000Z");
	});

	test("the limit counts the whole sale or one day, only when there is one", () => {
		expect(
			offerBody(draft({ limit: "2", limitPeriod: "day" }), false)
		).toMatchObject({ limitPeriod: "day", perPlayerLimit: 2 });
		expect(
			offerBody(draft({ limit: "2", limitPeriod: "day" }), true)
		).toMatchObject({ limitPeriod: "day", perPlayerLimit: 2 });
		// No limit: "per day" has nothing to count, the sale default is sent.
		expect(
			offerBody(draft({ limit: "", limitPeriod: "day" }), false)
		).toMatchObject({ limitPeriod: "offer", perPlayerLimit: null });
		expect(draftOf(null).limitPeriod).toBe("offer");
	});

	test("delivery takes at least a day", () => {
		expect(draftOf(null).hours).toBe("24");
		// An offer saved before the floor opens at it.
		const old = { deliveryHours: 0 } as SupplyAdminOffer;
		expect(draftOf(old).hours).toBe("24");
		expect(offerBody(draft({ hours: "72" }), false)).toMatchObject({
			deliveryHours: 72,
		});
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
			hours: null,
			items: null,
			limit: null,
			price: null,
			starts: null,
			stock: null,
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
		// Emptied on an edit, the old date would stay without a word (#6094).
		expect(draftErrors(draft({ startsAt: "" }), true, now).starts).toBe(
			"Choose when the sale opens."
		);
		expect(
			draftErrors(draft({ startsAt: "2027-03-04T12:00" }), true, now).starts
		).toBeNull();
	});

	test("a number the browser takes but the form cannot read is refused", () => {
		const now = Date.parse("2027-03-04T12:00:00Z");
		for (const typed of ["50.0", "1e3"]) {
			const fields = { hours: typed, limit: typed, stock: typed };
			expect(draftErrors(draft(fields), false, now)).toMatchObject({
				hours: "Enter a whole number.",
				limit: "Enter a whole number.",
				stock: "Enter a whole number.",
			});
		}
		const fine = { hours: "48", limit: "2", stock: "50" };
		expect(draftErrors(draft(fine), false, now)).toMatchObject({
			hours: null,
			limit: null,
			stock: null,
		});
	});

	test("editing opens with the offer's values", () => {
		const offer = {
			currency: "credits",
			deliveryHours: 96,
			endsAt: "2027-03-05T12:00:30.000Z",
			exclusive: false,
			limitPeriod: "day",
			perPlayerLimit: 3,
			pitch: "Pitch",
			price: 450,
			sort: 4,
			startsAt: "2027-03-04T12:00:00.000Z",
			title: "Crate",
		} as SupplyAdminOffer;
		expect(draftOf(offer, "UTC")).toMatchObject({
			endsAt: "2027-03-05T12:00",
			exclusive: false,
			hours: "96",
			limit: "3",
			limitPeriod: "day",
			price: "4.50",
			sort: "4",
			startsAt: "2027-03-04T12:00",
			title: "Crate",
		});
		const evening = draftOf(offer, "Asia/Singapore");
		expect(evening).toMatchObject({
			endsAt: "2027-03-05T20:00",
			startsAt: "2027-03-04T20:00",
		});
		// Nothing was touched, the seconds the field hides included.
		expect(offerBody(evening, true, offer)).toEqual({});
		// An old form must not put a sale back on that somebody ended since.
		expect(offerBody({ ...evening, title: "Box" }, true, offer)).toEqual({
			title: "Box",
		});
		expect(offerBody({ ...evening, endsAt: "" }, true, offer)).toEqual({
			endsAt: null,
		});
	});
});
