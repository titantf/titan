/// <reference types="bun" />
// "A buyer is waiting at $5" is about one copy. Picking another copy used to
// keep that sentence, and its price, for an item nobody had offered $5 for.
import { describe, expect, test } from "bun:test";

import { offerFor } from "./sell-extras";

describe("offerFor", () => {
	const asked = { cents: 500, copyId: "scattergun" };

	test("holds for the copy the seller was asked about", () => {
		expect(offerFor(asked, "scattergun", 500)).toBe(500);
		expect(offerFor(asked, "scattergun", 700)).toBe(500);
	});

	test("is gone for another copy, no copy, or no question", () => {
		expect(offerFor(asked, "bat", 500)).toBeNull();
		expect(offerFor(asked, undefined, 500)).toBeNull();
		expect(offerFor(null, "scattergun", 500)).toBeNull();
		expect(offerFor(null, undefined, 500)).toBeNull();
	});

	test("is gone once the buyer is gone or pays less", () => {
		expect(offerFor(asked, "scattergun", null)).toBeNull();
		expect(offerFor(asked, "scattergun", 400)).toBeNull();
	});
});
