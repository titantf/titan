/// <reference types="bun" />
// Which list each place of a pair opens, and what it says when it is cut.
import { describe, expect, test } from "bun:test";
import { PET_PARTNERS_LISTED } from "@hype/contracts/pets/breeding-api";

import { choosesFromAll, leadPlaceOf, listNote } from "./pair-places";

describe("the list a place opens", () => {
	test("is all pets in both places while nobody is picked", () => {
		const ids = { first: null, partner: null };
		expect(choosesFromAll(ids, "first")).toBe(true);
		expect(choosesFromAll(ids, "partner")).toBe(true);
	});

	test("is those that fit the pet in the other place", () => {
		const first = { first: "rex", partner: null };
		expect(leadPlaceOf(first)).toBe("first");
		expect(choosesFromAll(first, "first")).toBe(true);
		expect(choosesFromAll(first, "partner")).toBe(false);

		const partner = { first: null, partner: "bob" };
		expect(leadPlaceOf(partner)).toBe("partner");
		expect(choosesFromAll(partner, "partner")).toBe(true);
		expect(choosesFromAll(partner, "first")).toBe(false);
	});

	test("follows the first place when both are filled", () => {
		const ids = { first: "rex", partner: "bob" };
		expect(leadPlaceOf(ids)).toBe("first");
		expect(choosesFromAll(ids, "partner")).toBe(false);
	});
});

describe("the note under the list", () => {
	const partners = (count: number | null) =>
		listNote({ fromAll: false, pages: 1, partners: count });

	test("says that the partners are cut", () => {
		expect(partners(PET_PARTNERS_LISTED)).toContain(
			`ends at ${PET_PARTNERS_LISTED} pets`
		);
		expect(partners(PET_PARTNERS_LISTED - 1)).toBeNull();
		expect(partners(null)).toBeNull();
	});

	test("says that all pets are more than one page", () => {
		const all = (pages: number) =>
			listNote({ fromAll: true, pages, partners: PET_PARTNERS_LISTED });
		expect(all(2)).toContain("highest level pets");
		expect(all(1)).toBeNull();
	});
});
